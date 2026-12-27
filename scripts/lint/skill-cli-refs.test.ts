import { afterAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import {
  badReferences,
  check,
  CLI_INDEX,
  codeText,
  referencedCommands,
  referencedFlags,
  registeredCommands,
  PACKAGED_SKILLS_DIR,
  SKILLS_DIR,
} from "./skill-cli-refs.ts";

const REPO_ROOT = resolve(import.meta.dirname, "../..");

describe("registeredCommands", () => {
  it("reads the command names off the real CLI index", () => {
    const src = readFileSync(resolve(REPO_ROOT, CLI_INDEX), "utf8");
    const cmds = registeredCommands(src);
    // Spot-check the ones the affected skill references.
    for (const c of ["render", "translate", "coverage", "subtree", "fmt"]) {
      expect(cmds).toContain(c);
    }
    expect(cmds).toContain("lint-style"); // hyphenated names survive the regex
    expect(cmds.size).toBeGreaterThan(10);
  });

  it("takes the command name before the arg placeholder", () => {
    const cmds = registeredCommands('.command("serve [dir]")\n.command("remove <node-id> <file>")');
    expect([...cmds].sort()).toEqual(["remove", "serve"]);
  });
});

describe("codeText excludes prose", () => {
  it("keeps inline spans and drops surrounding prose", () => {
    const md = "a karasu architecture model with `karasu render x.krs` inline.";
    expect(codeText(md)).toContain("karasu render x.krs");
    expect(codeText(md)).not.toContain("architecture");
  });

  it("keeps fenced code blocks", () => {
    const md = "text\n```console\n$ karasu translate --from wrangler w.toml\n```\nmore text";
    expect(codeText(md)).toContain("karasu translate");
    expect(codeText(md)).not.toContain("more text");
  });
});

describe("referencedCommands", () => {
  it("collects only code-context invocations, not prose mentions", () => {
    const md = [
      "Reverse-engineer into a karasu model (prose — must be ignored).",
      "Validate with `karasu render <f>` and slice with `karasu subtree D f`.",
      "```",
      "karasu coverage index.krs --format json",
      "```",
    ].join("\n");
    expect([...referencedCommands(md)].sort()).toEqual(["coverage", "render", "subtree"]);
  });

  it("does not read two adjacent code spans as one invocation", () => {
    // `codeText` joins code contexts with a newline so they cannot run
    // together; the invocation regex used `\s`, which matched that very
    // separator, turning a line ending in the span `karasu` plus a line
    // starting with the span `reference/` into `karasu reference`. This
    // markdown contains no `karasu <cmd>` invocation at all.
    const markdown = [
      "- The target repository path, and the karasu CLI (`karasu`) available.",
      "- `reference/` beside this file holds the grammar.",
    ].join("\n");
    expect([...referencedCommands(markdown)]).toEqual([]);
  });
});

describe("referencedFlags", () => {
  it("pairs each long flag with the command on its invocation line", () => {
    const md = [
      "`karasu render a.krs --output a.svg --theme=light`",
      "```",
      "karasu coverage index.krs --format json | jq . --raw-output",
      "```",
    ].join("\n");
    expect(referencedFlags(md)).toEqual([
      { command: "render", flag: "--output" },
      { command: "render", flag: "--theme" },
      { command: "coverage", flag: "--format" },
    ]);
  });
});

describe("badReferences (#3015)", () => {
  it("passes the topics the CLI prints and the docs saved from them", () => {
    const md = [
      "```bash",
      'karasu reference syntax > "$ref/syntax.md"',
      "```",
      "Read `<reference>/syntax.md` and `<reference>/style.md`; run `karasu reference` for the list.",
    ].join("\n");
    expect(badReferences(md)).toEqual([]);
  });

  it("reports an unknown topic, an unknown saved doc, and the retired bundled path", () => {
    const md =
      "`karasu reference cookbook`, `<reference>/tags.md`, `reference/syntax.md`, `docs/reference/x.md`";
    expect(badReferences(md)).toEqual(["cookbook", "<reference>/tags.md", "reference/syntax.md"]);
  });

  it("reads the whole topic argument, not the known name it starts with", () => {
    const md =
      "`karasu reference syntax2`, `karasu reference syntax_typo`, `karasu reference syntax`";
    expect(badReferences(md)).toEqual(["syntax2", "syntax_typo"]);
    expect(badReferences("`karasu reference \"cookbook\"`, `karasu reference syntax'2'`")).toEqual([
      "cookbook",
      "syntax'2'",
    ]);
    expect(badReferences("`karasu reference \"syntax\"`, `karasu reference 'style'`")).toEqual([]);
  });

  it("reads no topic from a placeholder, an option, a comment or a shell variable", () => {
    const md = [
      "`karasu reference [topic]`, `karasu reference <topic>`, `karasu reference --help`",
      "```bash",
      "karasu reference # list the topics",
      'karasu reference "$t" > "$ref/$t.md"',
      "```",
    ].join("\n");
    expect(badReferences(md)).toEqual([]);
  });

  it.each([
    ["a link", "See [the syntax](reference/syntax.md).", "reference/syntax.md"],
    ["a ./ link", "See [the syntax](./reference/syntax.md).", "./reference/syntax.md"],
    ["prose", "Read reference/style.md first.", "reference/style.md"],
    [
      "a path from the root",
      "`packages/skills/skills/karasu-author/reference/syntax.md`",
      "skills/karasu-author/reference/syntax.md",
    ],
  ])("reports a retired path written as %s", (_, md, path) => {
    expect(badReferences(md)).toEqual([path]);
  });
});

describe("the real skills are in sync with the CLI registry", () => {
  it("references no unknown command", () => {
    expect(check(REPO_ROOT)).toEqual([]);
  });
});

describe("check (synthetic fixture)", () => {
  const root = mkdtempSync(join(tmpdir(), "skill-cli-refs-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  function writeFixture(skillBody: string, cliIndex = '.command("render <file>")') {
    const skillDir = join(root, SKILLS_DIR, "demo");
    mkdirSync(skillDir, { recursive: true });
    writeFileSync(join(skillDir, "SKILL.md"), skillBody);
    const cliDir = join(root, CLI_INDEX, "..");
    mkdirSync(cliDir, { recursive: true });
    writeFileSync(join(root, CLI_INDEX), cliIndex);
  }

  it("flags a reference to an unregistered command", () => {
    writeFixture("Validate with `karasu lint-style frag.krs` before returning.");
    expect(check(root)).toEqual([{ file: ".claude/skills/demo/SKILL.md", command: "lint-style" }]);
  });

  it("reports a doc path the skill no longer carries", () => {
    writeFixture("Follow `reference/syntax.md`.");
    expect(check(root)).toEqual([
      {
        file: ".claude/skills/demo/SKILL.md",
        command: "reference",
        reference: "reference/syntax.md",
      },
    ]);
  });

  it("passes when every referenced command is registered", () => {
    writeFixture("Validate with `karasu render frag.krs -o /dev/null`.");
    expect(check(root)).toEqual([]);
  });

  const table = [
    {
      kind: "command" as const,
      name: "draw",
      replacement: "render",
      since: "0.7.0",
      removal: "1.0.0",
    },
    {
      kind: "flag" as const,
      command: "render",
      name: "--out",
      replacement: "--output",
      since: "0.7.0",
      removal: "1.0.0",
      removed: true,
    },
  ];

  it("flags a deprecated command with its replacement (in-repo skills use current names)", () => {
    writeFixture("Render with `karasu draw frag.krs`.");
    expect(check(root, table)).toEqual([
      { file: ".claude/skills/demo/SKILL.md", command: "draw", replacement: "render" },
    ]);
  });

  it("flags a deprecated or removed flag of a registered command", () => {
    writeFixture(
      "Render with `karasu render frag.krs --out a.svg`, not `karasu diff a b --out x`.",
      '.command("render <file>")\n.command("diff <before> <after>")',
    );
    expect(check(root, table)).toEqual([
      {
        file: ".claude/skills/demo/SKILL.md",
        command: "render",
        flag: "--out",
        replacement: "--output",
        removed: true,
      },
    ]);
  });

  it("ignores a prose mention of a non-command word", () => {
    // "karasu architecture" and "karasu model" are prose, not invocations.
    writeFixture("Turn this repo into a karasu architecture model with `karasu render f`.");
    expect(check(root)).toEqual([]);
  });
});

describe("check (packaged skills and the dev symlink)", () => {
  const root = mkdtempSync(join(tmpdir(), "skill-cli-refs-pkg-"));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it("scans packages/skills/skills and reads a symlinked skill once, at its real path", () => {
    const real = join(root, PACKAGED_SKILLS_DIR, "demo");
    mkdirSync(real, { recursive: true });
    writeFileSync(join(real, "SKILL.md"), "Validate with `karasu lint-style frag.krs`.");
    mkdirSync(join(root, SKILLS_DIR), { recursive: true });
    symlinkSync(real, join(root, SKILLS_DIR, "demo"));
    mkdirSync(join(root, CLI_INDEX, ".."), { recursive: true });
    writeFileSync(join(root, CLI_INDEX), '.command("render <file>")');

    expect(check(root)).toEqual([
      { file: "packages/skills/skills/demo/SKILL.md", command: "lint-style" },
    ]);
  });
});
