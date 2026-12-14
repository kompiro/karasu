import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdtemp, writeFile, rm, mkdir } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "karasu-fmt-test-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

// ── helpers ───────────────────────────────────────────────────────────────────

async function writeKrs(name: string, content: string): Promise<string> {
  const p = join(tmpDir, name);
  await writeFile(p, content, "utf8");
  return p;
}

function mockExit(): ReturnType<typeof vi.spyOn> {
  return vi.spyOn(process, "exit").mockImplementation((_code) => {
    throw new Error(`process.exit(${_code})`);
  });
}

function captureStdout(): string[] {
  const calls: string[] = [];
  vi.spyOn(process.stdout, "write").mockImplementation((data) => {
    calls.push(String(data));
    return true;
  });
  return calls;
}

function captureStderr(): string[] {
  const calls: string[] = [];
  vi.spyOn(process.stderr, "write").mockImplementation((data) => {
    calls.push(String(data));
    return true;
  });
  return calls;
}

import { fmt } from "./fmt.js";

// ── fmt() — explicit files ────────────────────────────────────────────────────

describe("fmt() with explicit files", () => {
  it("rewrites an unformatted file and prints its path", async () => {
    const file = await writeKrs("a.krs", `system S{label "S"}`);
    const stdout = captureStdout();

    await fmt([file], {});

    const result = readFileSync(file, "utf8");
    expect(result).toContain(`system S {`);
    expect(result).toContain(`  label "S"`);
    expect(stdout.some((s) => s.includes("a.krs"))).toBe(true);
  });

  it("does not rewrite an already-formatted file", async () => {
    const src = `system S {}\n`;
    const file = await writeKrs("b.krs", src);
    captureStdout();

    await fmt([file], {});

    expect(readFileSync(file, "utf8")).toBe(src);
  });

  it("--check mode exits 1 when file would change", async () => {
    const file = await writeKrs("c.krs", `system S{}`);
    const stderr = captureStderr();
    const exitSpy = mockExit();

    await expect(fmt([file], { check: true })).rejects.toThrow("process.exit(1)");
    expect(exitSpy).toHaveBeenCalledWith(1);
    expect(stderr.some((s) => s.includes("would be reformatted"))).toBe(true);
  });

  it("--check mode exits 0 when file is already formatted", async () => {
    const file = await writeKrs("d.krs", `system S {}\n`);
    const stdout = captureStdout();

    await fmt([file], { check: true });

    // No reformatting message and no exit — stdout should be empty
    expect(stdout.filter((s) => s.includes("would be reformatted"))).toHaveLength(0);
  });

  it("reports parse error to stderr and exits 2", async () => {
    const file = await writeKrs("bad.krs", `system {`);
    const stderr = captureStderr();
    const exitSpy = mockExit();

    await expect(fmt([file], {})).rejects.toThrow("process.exit(2)");
    expect(exitSpy).toHaveBeenCalledWith(2);
    expect(stderr.some((s) => s.includes("bad.krs"))).toBe(true);
  });

  it("refuses a two-way arrow instead of writing it back one-way (#3655)", async () => {
    const src = `system S {\n  service A {}\n  service B {}\n  A <-> B\n}\n`;
    const file = await writeKrs("two-way.krs", src);
    const stderr = captureStderr();
    mockExit();

    await expect(fmt([file], {})).rejects.toThrow("process.exit(2)");
    expect(stderr.join("")).toContain("Cannot format");
    expect(readFileSync(file, "utf8")).toBe(src);
  });

  // #2076: `fmt` used to write back a file with top-level constructs deleted.
  // The per-construct coverage lives in
  // packages/core/src/formatter/formatter-top-level-coverage.test.ts; these two
  // fence the CLI path that actually overwrites the user's file on disk.
  it("preserves a top-level boundary block when writing back (#2076)", async () => {
    const src = [
      `system T {`,
      `  service A { label "A" }`,
      `}`,
      ``,
      `boundary g {`,
      `  label "G"`,
      `  contains A`,
      `}`,
      ``,
    ].join("\n");
    const file = await writeKrs("boundary.krs", src);
    captureStdout();

    await fmt([file], {});

    const result = readFileSync(file, "utf8");
    expect(result).toContain("boundary g {");
    expect(result).toContain("contains A");
  });

  it("does not empty a file made only of top-level infra blocks (#2076)", async () => {
    // `karasu translate --from db` emits exactly this shape (ADR-702),
    // so the old behaviour silently truncated translate output to nothing.
    const file = await writeKrs("infra.krs", `database DB{label "DB"}\nqueue Q{label "Q"}\n`);
    captureStdout();

    await fmt([file], {});

    const result = readFileSync(file, "utf8");
    expect(result).toContain("database DB {");
    expect(result).toContain("queue Q {");
  });

  // #2571: the same silent-deletion class one level down. The annotation
  // survived, everything inside its parentheses did not. It matters on this
  // path in particular because the reverse pipeline ends with `karasu fmt`,
  // so a run that recorded `@draft(confidence: …)` at a seam lost it on its
  // own last step. Per-key coverage lives in
  // packages/core/src/formatter/annotation-params-round-trip.test.ts.
  it("preserves annotation parameters when writing back (#2571)", async () => {
    const src = [
      `system S {`,
      `  service A @draft(confidence: "low") { label "A" }`,
      `  service B @deprecated(until: "2026-12-31") { label "B" }`,
      `}`,
      ``,
      `organization Acme {`,
      `  team Platform @migration_target(from: Legacy) { owns A }`,
      `}`,
      ``,
    ].join("\n");
    const file = await writeKrs("params.krs", src);
    captureStdout();

    await fmt([file], {});

    const result = readFileSync(file, "utf8");
    // The source already contains these annotation strings, so assert the
    // rewrite happened first: without this, a `fmt` that wrote nothing at all
    // would satisfy every assertion below.
    expect(result).not.toBe(src);
    expect(result).toContain(`@draft(confidence: "low")`);
    expect(result).toContain(`@deprecated(until: "2026-12-31")`);
    expect(result).toContain(`team Platform @migration_target(from: Legacy) {`);
  });

  // #2707: the lexer dropped the digits of an unquoted date, so this line was
  // written back as `@deprecated(until: "-")`; a repeated annotation was
  // written back with the second value over the first. Both are errors now, so
  // `fmt` must leave the file exactly as the author wrote it.
  it("leaves the file untouched when a parameter value cannot be kept (#2707)", async () => {
    for (const [name, line] of [
      ["unquoted.krs", `  service B @deprecated(until: 2026-12-31) { label "B" }`],
      [
        "conflict.krs",
        `  service B @deprecated(until: "2026-Q3") @deprecated(until: "2027-Q3") {}`,
      ],
    ]) {
      const src = [`system S {`, line, `}`, ``].join("\n");
      const file = await writeKrs(name, src);
      const stderr = captureStderr();
      const exitSpy = mockExit();

      await expect(fmt([file], {})).rejects.toThrow("process.exit(2)");
      expect(exitSpy).toHaveBeenCalledWith(2);
      expect(stderr.some((s) => s.includes(name))).toBe(true);
      expect(readFileSync(file, "utf8")).toBe(src);
      vi.restoreAllMocks();
    }
  });
});

// ── fmt() — no files, default discovery ──────────────────────────────────────

describe("fmt() with no files (default discovery)", () => {
  it("discovers and formats .krs files under cwd", async () => {
    const file = await writeKrs("disco.krs", `system S{}`);
    captureStdout();

    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    await fmt([], {});
    cwdSpy.mockRestore();

    expect(readFileSync(file, "utf8")).toContain(`system S {`);
  });

  it("exits 0 with message when no .krs files found", async () => {
    const stderr = captureStderr();
    const exitSpy = mockExit();

    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    await expect(fmt([], {})).rejects.toThrow("process.exit(0)");
    cwdSpy.mockRestore();

    expect(exitSpy).toHaveBeenCalledWith(0);
    expect(stderr.some((s) => s.includes("No .krs files found"))).toBe(true);
  });

  it("skips node_modules directories", async () => {
    const nodeModules = join(tmpDir, "node_modules");
    await mkdir(nodeModules);
    await writeFile(join(nodeModules, "skip.krs"), `system S{}`, "utf8");
    captureStdout();

    const cwdSpy = vi.spyOn(process, "cwd").mockReturnValue(tmpDir);
    // No files found → exits 0
    const exitSpy = mockExit();
    await expect(fmt([], {})).rejects.toThrow("process.exit(0)");
    cwdSpy.mockRestore();

    expect(exitSpy).toHaveBeenCalledWith(0);
  });
});

// ── fmt() — stdin mode ────────────────────────────────────────────────────────

describe("fmt() --stdin mode", () => {
  it("reads stdin, formats, and writes to stdout", async () => {
    const src = `system S{label "S"}`;
    const stdout = captureStdout();

    // Mock stdin to emit data then end
    const fakeStdin = {
      setEncoding: vi.fn<(encoding: string) => void>(),
      on: vi.fn<(event: string, handler: (...args: unknown[]) => void) => void>(
        (event, handler) => {
          if (event === "data") handler(src);
          if (event === "end") handler();
        },
      ),
    };
    vi.spyOn(process, "stdin", "get").mockReturnValue(fakeStdin as unknown as typeof process.stdin);

    await fmt([], { stdin: true });

    const combined = stdout.join("");
    expect(combined).toContain(`system S {`);
    expect(combined).toContain(`  label "S"`);
  });

  it("reports parse error to stderr and exits 2 on stdin parse failure", async () => {
    const stderr = captureStderr();
    const exitSpy = mockExit();

    const fakeStdin = {
      setEncoding: vi.fn<(encoding: string) => void>(),
      on: vi.fn<(event: string, handler: (...args: unknown[]) => void) => void>(
        (event, handler) => {
          if (event === "data") handler(`system {`);
          if (event === "end") handler();
        },
      ),
    };
    vi.spyOn(process, "stdin", "get").mockReturnValue(fakeStdin as unknown as typeof process.stdin);

    await expect(fmt([], { stdin: true })).rejects.toThrow("process.exit(2)");
    expect(exitSpy).toHaveBeenCalledWith(2);
    expect(stderr.some((s) => s.includes("stdin"))).toBe(true);
  });
});
