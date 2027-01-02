import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { mkdir, mkdtemp, writeFile, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import { tmpdir } from "node:os";
import { check } from "./check.js";
import { render } from "./render.js";

/**
 * `karasu check` (#2911) against the real compiler — no mocks, because the
 * contract under test is agreement with `karasu render`, and a mock would only
 * agree with itself.
 */

let tmpDir: string;

beforeEach(async () => {
  tmpDir = await mkdtemp(join(tmpdir(), "karasu-check-test-"));
});

afterEach(async () => {
  await rm(tmpDir, { recursive: true, force: true });
  vi.restoreAllMocks();
});

interface Outcome {
  exitCode: number | undefined;
  stderr: string;
  stdout: string;
}

async function run(fn: () => Promise<void>): Promise<Outcome> {
  let stderr = "";
  let stdout = "";
  let exitCode: number | undefined;
  vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  vi.spyOn(process, "exit").mockImplementation((code) => {
    exitCode = Number(code ?? 0);
    throw new Error("process.exit");
  });
  try {
    await fn();
  } catch (e) {
    if (!(e instanceof Error) || e.message !== "process.exit") throw e;
  }
  vi.restoreAllMocks();
  return { exitCode, stderr, stdout };
}

async function krsFile(name: string, source: string): Promise<string> {
  const path = join(tmpDir, name);
  await writeFile(path, source, "utf-8");
  return path;
}

const VALID = `system S {
  service A { label "A" }
  service B { label "B" }
  A -> B "calls"
}
`;

const PARSE_ERROR = `system S {
  service A { label: "A" }
}
`;

// Parses cleanly; the error only exists at the project level.
const DUPLICATE_EDGE_ID = `system S {
  service A {}
  service B {}
  service C {}
  A -> B "x" #e1
  A -> C "y" #e1
}
`;

// A tag outside the tool vocabulary parses and warns (tag-not-builtin). A
// usecase directly under a service used to be the warning-only fixture, but
// `.krs language v2.0` makes that an error (#2924).
const WARNING_ONLY = `system S {
  service A [pci] {}
}
`;

describe("karasu check", () => {
  it("exits 0 and writes nothing for a valid file", async () => {
    const file = await krsFile("index.krs", VALID);
    const out = await run(() => check(file));
    expect(out.exitCode).toBeUndefined();
    expect(out.stdout).toBe("");
    expect(out.stderr).toBe("");
  });

  it("exits 1 on a parse error and reports its position", async () => {
    const file = await krsFile("index.krs", PARSE_ERROR);
    const out = await run(() => check(file));
    expect(out.exitCode).toBe(1);
    expect(out.stderr).toMatch(/^Error\[KRS\d{3}\]: .*index\.krs:2:\d+: /m);
    expect(out.stdout).toBe("");
  });

  it("exits 1 on a project-level error the parser does not see", async () => {
    const file = await krsFile("index.krs", DUPLICATE_EDGE_ID);
    const out = await run(() => check(file));
    expect(out.exitCode).toBe(1);
    expect(out.stderr).toContain('Duplicate edge id "#e1"');
  });

  it("prints warnings without failing", async () => {
    const file = await krsFile("index.krs", WARNING_ONLY);
    const out = await run(() => check(file));
    expect(out.exitCode).toBeUndefined();
    expect(out.stderr).toMatch(/^Warning\[KRS\d{3}\]: /m);
  });

  it("exits 1 when the file does not exist", async () => {
    const out = await run(() => check(join(tmpDir, "missing.krs")));
    expect(out.exitCode).toBe(1);
    expect(out.stderr).toContain("File not found");
  });

  // A directory is read as its index.krs, the entry `serve` and the app open
  // (#2942). It used to pass the existence guard and then fail in the import
  // resolver as "File not found: <dir>", which was false.
  describe("given a directory", () => {
    it("checks the directory's index.krs", async () => {
      await krsFile("index.krs", VALID);
      const out = await run(() => check(tmpDir));
      expect(out.exitCode).toBeUndefined();
      expect(out.stderr).toBe("");
    });

    // A position must name a file the reader can open: `dir/index.krs:2:5`,
    // never `dir:2:5` (TPL-2715). The relative spelling is kept as typed.
    it("names dir/index.krs in a diagnostic's location", async () => {
      await krsFile("index.krs", PARSE_ERROR);
      const dir = relative(process.cwd(), tmpDir);
      const out = await run(() => check(dir));
      expect(out.exitCode).toBe(1);
      expect(out.stderr).toMatch(
        new RegExp(
          `^Error\\[KRS\\d{3}\\]: ${join(dir, "index.krs").replace(/\./g, "\\.")}:2:\\d+: `,
          "m",
        ),
      );
    });

    it("exits 1 and says the directory has no index.krs", async () => {
      await krsFile("other.krs", VALID);
      const out = await run(() => check(tmpDir));
      expect(out.exitCode).toBe(1);
      expect(out.stderr).toBe(`Error: ${tmpDir} has no index.krs; pass the entry .krs file\n`);
    });

    it("does not take a directory named index.krs as the entry", async () => {
      await mkdir(join(tmpDir, "index.krs"));
      const out = await run(() => check(tmpDir));
      expect(out.exitCode).toBe(1);
      expect(out.stderr).toContain("has no index.krs");
    });

    it("agrees with karasu render", async () => {
      await krsFile("index.krs", PARSE_ERROR);
      const checked = await run(() => check(tmpDir));
      const rendered = await run(() => render(tmpDir, {}));
      expect(checked.exitCode).toBe(rendered.exitCode);
      expect(checked.stderr).toBe(rendered.stderr);
    });
  });

  // An import that cannot be resolved is an error diagnostic from the import
  // resolver, not the entry-file guard: the entry exists, so check must still
  // compile and fail on what it could not load.
  it.each([
    ["a wildcard .krs import", 'import "./nope.krs"\nsystem S { service A {} }\n', "nope.krs"],
    [
      "a named .krs import",
      'import { Pay } from "./nope.krs"\nsystem S { service A {} }\n',
      "nope.krs",
    ],
  ])("exits 1 when %s points at a missing file", async (_name, source, missing) => {
    const file = await krsFile("index.krs", source);
    const out = await run(() => check(file));
    expect(out.exitCode).toBe(1);
    expect(out.stderr).toMatch(
      new RegExp(`^Error\\[KRS080\\]: .*File not found: .*${missing.replace(/\./g, "\\.")}$`, "m"),
    );
    expect(out.stdout).toBe("");
  });

  // A style sheet is imported with `@import`, and a missing one is a warning
  // (`style-file-not-found`, docs/spec/diagnostics.md): the model still
  // renders with the sheets that did load, so check must not fail on it.
  it("warns but exits 0 when an @import style sheet is missing", async () => {
    const file = await krsFile(
      "index.krs",
      '@import "./nope.krs.style"\nsystem S { service A {} }\n',
    );
    const out = await run(() => check(file));
    expect(out.exitCode).toBeUndefined();
    expect(out.stderr).toMatch(/^Warning\[KRS082\]: .*Style file not found: .*nope\.krs\.style$/m);
    expect(out.stderr).not.toMatch(/^Error(\[KRS[0-9]{3}\])?:/m);
    expect(out.stdout).toBe("");
  });

  it("exits 1 when a named import's id is not in the imported file", async () => {
    await krsFile("other.krs", "system T { service Other {} }\n");
    const file = await krsFile(
      "index.krs",
      'import { Pay } from "./other.krs"\nsystem S { service A {} }\n',
    );
    const out = await run(() => check(file));
    expect(out.exitCode).toBe(1);
    expect(out.stderr).toMatch(/^Error\[KRS039\]: .*index\.krs:1:\d+: .*"Pay"/m);
  });

  // The point of `check`: "check passes" must mean "render succeeds", and the
  // two must print the same findings.
  it.each([
    ["valid", VALID],
    ["parse error", PARSE_ERROR],
    ["duplicate edge id", DUPLICATE_EDGE_ID],
    ["warning only", WARNING_ONLY],
    ["missing import", 'import "./nope.krs"\nsystem S { service A {} }\n'],
    ["missing style sheet", '@import "./nope.krs.style"\nsystem S { service A {} }\n'],
  ])("agrees with karasu render on a %s file", async (_name, source) => {
    const file = await krsFile("index.krs", source);
    const checked = await run(() => check(file));
    const rendered = await run(() => render(file, {}));
    expect(checked.exitCode).toBe(rendered.exitCode);
    expect(checked.stderr).toBe(rendered.stderr);
  });

  it("warns about a linked document that is missing or outside the project (#4479)", async () => {
    await mkdir(join(tmpDir, "notes"));
    await writeFile(join(tmpDir, "notes/a.md"), "# A");
    const file = join(tmpDir, "index.krs");
    await writeFile(
      file,
      `system S {
  service A { link "./notes/a.md" }
  service B { link "./notes/b.md" }
  service C { link "../c.md" }
}
`,
    );
    const { exitCode, stderr } = await run(() => check(file));
    expect(exitCode).toBeUndefined();
    const lines = stderr.split("\n").filter((line) => line.includes("KRS121"));
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(":3:");
    expect(lines[1]).toContain(":4:");
    expect(lines[1]).toContain("outside the project");
    const rendered = await run(() => render(file, { output: join(tmpDir, "out.svg") }));
    expect(rendered.stderr).toContain("KRS121");
  });
});

// AT-4501 (docs/acceptance/4501-svg-file-as-shape.md)
describe("karasu render and check — an SVG file as a shape", () => {
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1 1"><path d="M0 0z"/></svg>';

  async function shop(shape: string): Promise<string> {
    await mkdir(join(tmpDir, "theme/icons"), { recursive: true });
    await krsFile("theme/icons/pay.svg", SVG);
    await krsFile("theme/icons/notes.svg", "secret notes");
    await krsFile("theme/main.krs.style", `#Payment { shape: url("${shape}"); }`);
    return krsFile(
      "index.krs",
      '@import "theme/main.krs.style"\nsystem Shop { label "Shop" service Payment { label "Pay" } }\n',
    );
  }

  it("draws the file, by its path from the sheet, in one view and in all", async () => {
    const entry = await shop("./icons/pay.svg");
    for (const options of [{}, { view: "system" as const }]) {
      const { stdout, stderr } = await run(() => render(entry, options));
      expect(stdout).toContain(`href="data:image/svg+xml,${encodeURIComponent(SVG)}"`);
      expect(stderr).not.toContain("style-shape-file");
      expect(stderr).not.toContain("SVG file");
    }
  });

  it.each([
    ["./icons/gone.svg", "SVG file not found"],
    ["./icons/notes.svg", "its root element is not <svg"],
    ["https://example.com/pay.svg", "not an address"],
  ])("warns of %s at the line of the sheet, and still draws the node", async (shape, message) => {
    const entry = await shop(shape);
    const checked = await run(() => check(entry));
    expect(checked.stdout + checked.stderr).toMatch(/main\.krs\.style:1/);
    expect(checked.stdout + checked.stderr).toContain(message);
    const { stdout } = await run(() => render(entry, { view: "system" }));
    expect(stdout).toContain('data-node-id="Payment"');
    expect(stdout).not.toContain("<image");
    expect(stdout).not.toContain("secret");
  });
});
