import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

let dir: string;

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "karasu-translate-locale-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.doUnmock("commander");
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

/** `karasu translate` through the commander program; the locale is read on import. */
async function translateStderr(lcAll: string, args: string[]): Promise<string> {
  vi.stubEnv("LC_ALL", lcAll);
  vi.resetModules();
  // commander's `program` is one instance per process and refuses a second
  // registration, so each import of the CLI gets its own.
  vi.doMock("commander", async (importOriginal) => {
    const real = await importOriginal<typeof import("commander")>();
    return { ...real, program: new real.Command() };
  });
  const input = join(dir, "docker-compose.yml");
  writeFileSync(input, "services:\n  app:\n    image: app:1.0.0\n");
  let err = "";
  vi.spyOn(process.stdout, "write").mockReturnValue(true);
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    err += String(chunk);
    return true;
  });
  const { program } = await import("../index.js");
  await program.parseAsync(["node", "karasu", "translate", "--from", "compose", input, ...args]);
  return err;
}

describe("karasu translate warnings follow the locale (#3280)", () => {
  // One warning from the flag check, one from `--system`, one from the adapter.
  const args = ["--emit-bindings", "--system", "Shop"];

  it("prints them in Japanese under a ja locale", async () => {
    expect((await translateStderr("ja_JP.UTF-8", args)).trimEnd().split("\n")).toEqual([
      "Warning: --emit-bindings / --emit-crud-decoration は --from openapi / db でだけ使えるため、無視しました",
      'Warning: "app" の realizes を解決できませんでした',
      "Warning: --system は --from openapi / db / wrangler でだけ使えるため、無視しました",
    ]);
  });

  it("prints the same English lines as before under an en locale", async () => {
    expect((await translateStderr("en_US.UTF-8", args)).trimEnd().split("\n")).toEqual([
      "Warning: --emit-bindings / --emit-crud-decoration are only supported with --from openapi or --from db; ignoring.",
      'Warning: Could not resolve realizes for "app"',
      "Warning: --system is only supported with --from openapi, db, or wrangler; ignoring.",
    ]);
  });
});
