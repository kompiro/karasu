import { describe, it, expect } from "vitest";
import { resolveTranslateCliOptions, type RawTranslateCliOptions } from "./cli-options.js";

/**
 * Unit coverage for the translate CLI's `--from` / `--granularity` /
 * `--emit-bindings` / `--emit-crud-decoration` / `--system` cross-validation
 * ladder, extracted from `index.ts`'s commander action into a pure function
 * (Issue #2016 point 6) so the flag-combination matrix can be exercised
 * directly instead of only through `program.parseAsync`
 * (`cli-arg-validation.test.ts`). Every message asserted here must stay
 * byte-identical to the pre-extraction inline ladder.
 */

function raw(overrides: Partial<RawTranslateCliOptions> = {}): RawTranslateCliOptions {
  return { from: "compose", ...overrides };
}

describe("resolveTranslateCliOptions", () => {
  describe("valid combinations", () => {
    it("accepts --from compose with no other flags and defaults granularity/bindings", () => {
      const result = resolveTranslateCliOptions(raw({ from: "compose" }));
      expect(result).toEqual({
        ok: true,
        options: {
          from: "compose",
          map: undefined,
          output: undefined,
          service: undefined,
          database: undefined,
          granularity: undefined,
          emitBindings: false,
          emitCrudDecoration: false,
          system: undefined,
        },
        warnings: [],
      });
    });

    it("accepts --from k8s", () => {
      const result = resolveTranslateCliOptions(raw({ from: "k8s" }));
      expect(result.ok).toBe(true);
      expect(result.warnings).toEqual([]);
    });

    it("accepts --from wrangler", () => {
      const result = resolveTranslateCliOptions(raw({ from: "wrangler" }));
      expect(result.ok).toBe(true);
      expect(result.warnings).toEqual([]);
    });

    it("accepts --from openapi --granularity resource", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", granularity: "resource" }));
      expect(result).toMatchObject({
        ok: true,
        options: { granularity: "resource" },
        warnings: [],
      });
    });

    it("accepts --from openapi --granularity operation", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", granularity: "operation" }));
      expect(result).toMatchObject({
        ok: true,
        options: { granularity: "operation" },
        warnings: [],
      });
    });

    it("accepts --from db --granularity aggregate", () => {
      const result = resolveTranslateCliOptions(raw({ from: "db", granularity: "aggregate" }));
      expect(result).toMatchObject({
        ok: true,
        options: { granularity: "aggregate" },
        warnings: [],
      });
    });

    it("accepts --from db --granularity table", () => {
      const result = resolveTranslateCliOptions(raw({ from: "db", granularity: "table" }));
      expect(result).toMatchObject({ ok: true, options: { granularity: "table" }, warnings: [] });
    });

    it("accepts --emit-bindings with --from openapi (default resource granularity)", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", emitBindings: true }));
      expect(result).toMatchObject({
        ok: true,
        options: { emitBindings: true, emitCrudDecoration: false },
        warnings: [],
      });
    });

    it("accepts --emit-bindings with --from db (default aggregate granularity)", () => {
      const result = resolveTranslateCliOptions(raw({ from: "db", emitBindings: true }));
      expect(result).toMatchObject({
        ok: true,
        options: { emitBindings: true },
        warnings: [],
      });
    });

    it("--emit-crud-decoration implies --emit-bindings", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", emitCrudDecoration: true }));
      expect(result).toMatchObject({
        ok: true,
        options: { emitBindings: true, emitCrudDecoration: true },
        warnings: [],
      });
    });

    it("accepts a valid --system identifier with --from openapi", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", system: "Orders" }));
      expect(result).toMatchObject({ ok: true, options: { system: "Orders" }, warnings: [] });
    });

    // Any id the lexer reads, as for --service / --database (#3790).
    it.each(["openapi", "db", "wrangler"])(
      "accepts a non-ASCII --system id with --from %s",
      (from) => {
        const result = resolveTranslateCliOptions(raw({ from, system: "注文" }));
        expect(result).toMatchObject({ ok: true, options: { system: "注文" }, warnings: [] });
      },
    );

    it("passes through --map / --output / --service / --database verbatim", () => {
      const result = resolveTranslateCliOptions(
        raw({
          from: "openapi",
          map: "karasu.map.yaml",
          output: "out.krs",
          service: "ECommerce",
          database: "OrderDB",
        }),
      );
      expect(result).toMatchObject({
        ok: true,
        options: {
          map: "karasu.map.yaml",
          output: "out.krs",
          service: "ECommerce",
          database: "OrderDB",
        },
      });
    });
  });

  describe("invalid --from", () => {
    it("rejects an unknown --from value", () => {
      const result = resolveTranslateCliOptions(raw({ from: "yaml" }));
      expect(result).toEqual({
        ok: false,
        message: `Error: --from must be "compose", "k8s", "openapi", "db", or "wrangler"\n`,
        warnings: [],
      });
    });
  });

  describe("invalid --granularity", () => {
    it("rejects --granularity for --from openapi outside resource|operation", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", granularity: "table" }));
      expect(result).toEqual({
        ok: false,
        message: `Error: --granularity for --from openapi must be "resource" or "operation"\n`,
        warnings: [],
      });
    });

    it("rejects --granularity for --from db outside aggregate|table", () => {
      const result = resolveTranslateCliOptions(raw({ from: "db", granularity: "operation" }));
      expect(result).toEqual({
        ok: false,
        message: `Error: --granularity for --from db must be "aggregate" or "table"\n`,
        warnings: [],
      });
    });

    it.each(["compose", "k8s", "wrangler"] as const)(
      "rejects --granularity with --from %s",
      (from) => {
        const result = resolveTranslateCliOptions(raw({ from, granularity: "resource" }));
        expect(result).toEqual({
          ok: false,
          message: `Error: --granularity is only valid with --from openapi or --from db\n`,
          warnings: [],
        });
      },
    );
  });

  describe("--emit-bindings / --emit-crud-decoration warning downgrades", () => {
    it.each(["compose", "k8s", "wrangler"] as const)(
      "warns and disables --emit-bindings when --from is %s",
      (from) => {
        const result = resolveTranslateCliOptions(raw({ from, emitBindings: true }));
        expect(result).toMatchObject({
          ok: true,
          options: { emitBindings: false, emitCrudDecoration: false },
          warnings: [
            `Warning: --emit-bindings / --emit-crud-decoration are only supported with --from openapi or --from db; ignoring.\n`,
          ],
        });
      },
    );

    it("warns and disables --emit-crud-decoration when --from is compose", () => {
      const result = resolveTranslateCliOptions(raw({ from: "compose", emitCrudDecoration: true }));
      expect(result).toMatchObject({
        ok: true,
        options: { emitBindings: false, emitCrudDecoration: false },
        warnings: [
          `Warning: --emit-bindings / --emit-crud-decoration are only supported with --from openapi or --from db; ignoring.\n`,
        ],
      });
    });

    it("warns and disables --emit-bindings when --granularity operation is used with openapi", () => {
      const result = resolveTranslateCliOptions(
        raw({ from: "openapi", granularity: "operation", emitBindings: true }),
      );
      expect(result).toMatchObject({
        ok: true,
        options: { emitBindings: false, emitCrudDecoration: false },
        warnings: [
          `Warning: --emit-bindings / --emit-crud-decoration are ignored with --granularity operation.\n`,
        ],
      });
    });

    it("warns and disables --emit-bindings when --granularity table is used with db", () => {
      const result = resolveTranslateCliOptions(
        raw({ from: "db", granularity: "table", emitCrudDecoration: true }),
      );
      expect(result).toMatchObject({
        ok: true,
        options: { emitBindings: false, emitCrudDecoration: false },
        warnings: [
          `Warning: --emit-bindings / --emit-crud-decoration are ignored with --granularity table.\n`,
        ],
      });
    });

    it("does not warn when --emit-bindings is used with --from openapi and default (resource) granularity", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", emitBindings: true }));
      expect(result.warnings).toEqual([]);
    });
  });

  // #3790: `--service` / `--database` are emitted as ids as given, so one
  // that is not an id is refused like `--system`, not rewritten.
  describe("--service / --database", () => {
    const reason = "(letters, digits and _, not starting with a digit, and not a keyword)";

    it.each([
      ["openapi", { service: "Orders }" }, `--service value "Orders }"`],
      ["openapi", { service: "1Orders" }, `--service value "1Orders"`],
      ["openapi", { service: "service" }, `--service value "service"`],
      ["db", { database: "app db" }, `--database value "app db"`],
    ] as const)("rejects with --from %s: %j", (from, flags, what) => {
      const result = resolveTranslateCliOptions(raw({ from, ...flags }));
      expect(result).toEqual({
        ok: false,
        message: `Error: ${what} is not a valid identifier ${reason}\n`,
        warnings: [],
      });
    });

    it("accepts an id the lexer reads, ASCII or not", () => {
      for (const service of ["Orders", "order_service", "注文"]) {
        expect(resolveTranslateCliOptions(raw({ from: "openapi", service }))).toMatchObject({
          ok: true,
          options: { service },
        });
      }
    });

    it("does not check a name the format does not use", () => {
      expect(
        resolveTranslateCliOptions(raw({ from: "compose", service: "a b", database: "c d" })),
      ).toMatchObject({ ok: true });
    });
  });

  describe("invalid --system", () => {
    it("rejects a keyword, which the identifier pattern admits (#3790)", () => {
      expect(resolveTranslateCliOptions(raw({ from: "openapi", system: "service" }))).toEqual({
        ok: false,
        message: `Error: --system value "service" is a keyword; choose another name\n`,
        warnings: [],
      });
    });

    it("leaves a keyword --system to wrangler, which canonicalizes it as the App does", () => {
      expect(
        resolveTranslateCliOptions(raw({ from: "wrangler", system: "service" })),
      ).toMatchObject({
        ok: true,
        options: { system: "service" },
      });
    });

    it("rejects a --system value that is not a valid identifier", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", system: "not valid" }));
      expect(result).toEqual({
        ok: false,
        message: `Error: --system value "not valid" is not a valid identifier (letters, digits and _, not starting with a digit)\n`,
        warnings: [],
      });
    });

    it("rejects a --system value starting with a digit", () => {
      const result = resolveTranslateCliOptions(raw({ from: "openapi", system: "1System" }));
      expect(result).toEqual({
        ok: false,
        message: `Error: --system value "1System" is not a valid identifier (letters, digits and _, not starting with a digit)\n`,
        warnings: [],
      });
    });

    it("carries prior warnings through into an --system error result", () => {
      // --emit-bindings is downgraded (warning), then --system fails
      // validation (error): both must surface, warning first.
      const result = resolveTranslateCliOptions(
        raw({ from: "compose", emitBindings: true, system: "bad name" }),
      );
      expect(result).toEqual({
        ok: false,
        message: `Error: --system value "bad name" is not a valid identifier (letters, digits and _, not starting with a digit)\n`,
        warnings: [
          `Warning: --emit-bindings / --emit-crud-decoration are only supported with --from openapi or --from db; ignoring.\n`,
        ],
      });
    });
  });

  describe("combined-error inputs surface the first applicable error", () => {
    it("an invalid --from wins over an invalid --system", () => {
      const result = resolveTranslateCliOptions(raw({ from: "yaml", system: "also bad" }));
      expect(result).toEqual({
        ok: false,
        message: `Error: --from must be "compose", "k8s", "openapi", "db", or "wrangler"\n`,
        warnings: [],
      });
    });

    it("an invalid --granularity wins over an invalid --system", () => {
      const result = resolveTranslateCliOptions(
        raw({ from: "openapi", granularity: "table", system: "also bad" }),
      );
      expect(result).toEqual({
        ok: false,
        message: `Error: --granularity for --from openapi must be "resource" or "operation"\n`,
        warnings: [],
      });
    });
  });
});
