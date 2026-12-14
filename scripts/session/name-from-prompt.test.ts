import { spawnSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { afterAll, describe, expect, it } from "vitest";

const HOOK = resolve(import.meta.dirname, "name-from-prompt.sh");
const work = realpathSync(mkdtempSync(join(tmpdir(), "session-name-hook-")));

afterAll(() => rmSync(work, { recursive: true, force: true }));

interface HookOutput {
  hookEventName: string;
  sessionTitle: string;
  additionalContext?: string;
}

/** Runs the hook on a hook input and returns its output, or null for no output. */
function output(input: unknown): HookOutput | null {
  const r = spawnSync(HOOK, [], {
    input: typeof input === "string" ? input : JSON.stringify(input),
    encoding: "utf8",
  });
  expect(r.status).toBe(0);
  if (r.stdout.trim() === "") return null;
  const out = JSON.parse(r.stdout);
  expect(out.hookSpecificOutput.hookEventName).toBe("UserPromptSubmit");
  return out.hookSpecificOutput;
}

/** The session name the hook sets, or null for no output. */
const run = (input: unknown): string | null => output(input)?.sessionTitle ?? null;

let n = 0;
/** A transcript whose custom-title lines name the session in this order. */
function transcript(...names: string[]): string {
  const path = join(work, `t${n++}.jsonl`);
  const lines = [
    JSON.stringify({ type: "user", message: { content: "hi" } }),
    ...names.map((name) =>
      JSON.stringify({ type: "custom-title", customTitle: name, sessionId: "s" }),
    ),
    JSON.stringify({ type: "assistant", message: { content: "ok" } }),
  ];
  writeFileSync(path, lines.join("\n") + "\n");
  return path;
}

describe("name-from-prompt hook (#3920)", () => {
  it("names a session after each start skill", () => {
    expect(run({ prompt: "/impl 3920" })).toBe("impl-3920");
    expect(run({ prompt: "/local-review 3920" })).toBe("review-3920");
    expect(run({ prompt: "/verify 3920" })).toBe("verify-3920");
  });

  it("names a session after a PR number the same way as after an Issue number (#3969)", () => {
    // Issues and PRs share one number sequence; the start skills, not the hook, tell them apart.
    expect(run({ prompt: "/impl #3948" })).toBe("impl-3948");
    expect(run({ prompt: "/local-review 3948" })).toBe("review-3948");
    expect(run({ prompt: "/verify 3948" })).toBe("verify-3948");
  });

  it("accepts a # before the number and trims surrounding whitespace and newlines", () => {
    expect(run({ prompt: "/impl #3920" })).toBe("impl-3920");
    expect(run({ prompt: "  /verify 12\n" })).toBe("verify-12");
    expect(run({ prompt: "\n\t/local-review #7 \n\n" })).toBe("review-7");
  });

  it("drops the editor context the VS Code extension puts in front of the prompt", () => {
    // The form seen on 2.1.332 when a file is open in the editor (#3920 manual check M1).
    const opened =
      "<ide_opened_file>The user opened the file /w/reports/pr-verify/3939/summary.md in the IDE. " +
      "This may or may not be related to the current task.</ide_opened_file>\n";
    const selection =
      "<ide_selection>The user selected the lines 1 to 2 from /w/a.ts:\nconst a = 1;\n" +
      "</ide_selection>\n";
    expect(run({ prompt: `${opened}/impl 3920` })).toBe("impl-3920");
    expect(run({ prompt: `${selection}/verify #3920` })).toBe("verify-3920");
    expect(run({ prompt: `${opened}${selection}\n/local-review 3920\n` })).toBe("review-3920");
  });

  describe("sets no name when the editor context is not just in front", () => {
    const opened = "<ide_opened_file>x</ide_opened_file>\n";
    it.each([
      `${opened}/impl`,
      `${opened}/impl 3920 please`,
      `${opened}please\n/impl 3920`,
      `/impl 3920\n${opened}`,
      `<ide_opened_file>unclosed\n/impl 3920`,
      `<ide_diagnostics>x</ide_diagnostics>\n/impl 3920`,
    ])("%j", (prompt) => {
      expect(run({ prompt })).toBeNull();
    });
  });

  describe("sets no name for any other prompt", () => {
    it.each([
      "hello",
      "/review 3920", // the built-in /code-review alias, not a start skill
      "/impl 3920 please",
      "please /impl 3920",
      "/impl",
      "/impl abc",
      "/impl 3920\n/verify 3920",
      "/impl  3920",
      "/IMPL 3920",
      "/pr-verify 3920",
    ])("%j", (prompt) => {
      expect(run({ prompt })).toBeNull();
    });
  });

  describe("the two-line prompt of the button that hands a PR over (#3923)", () => {
    const sha = "3be467f3f0b21ee52592a4eed6a9bd2bb6eb09b0";
    const line = `ready-for-verify PR #4033 head=${sha}`;

    it("names the session and tells Claude to call the verify skill first", () => {
      for (const prompt of [`/verify 3923\n${line}`, `  /verify #3923\n${line}\n\n`]) {
        const out = output({ prompt });
        expect(out?.sessionTitle).toBe("verify-3923");
        expect(out?.additionalContext).toContain("call the verify skill");
        expect(out?.additionalContext).toContain("impl-3923");
      }
    });

    it("drops the editor context in front of it", () => {
      const prompt = `<ide_opened_file>x</ide_opened_file>\n/verify 3923\n${line}`;
      expect(run({ prompt })).toBe("verify-3923");
    });

    it("adds no context to a start skill typed by hand", () => {
      for (const prompt of ["/verify 3923", "/impl 3923", "/local-review 3923"]) {
        expect(output({ prompt })).toEqual({
          hookEventName: "UserPromptSubmit",
          sessionTitle: expect.any(String),
        });
      }
    });

    it("does not move a session that carries another role's name", () => {
      const prompt = `/verify 3923\n${line}`;
      expect(output({ prompt, session_title: "impl-3923" })).toBeNull();
    });

    it.each([
      `/verify 3923\nready-for-verify PR #4033 head=${sha.slice(0, 9)}`,
      `/verify 3923\nready-for-verify PR #4033 head=${sha}0`,
      `/verify 3923\nready-for-verify PR #4033 head=${sha.toUpperCase()}`,
      `/verify 3923\nready-for-verify PR 4033 head=${sha}`,
      `/verify 3923\nready-for-verify PR #4033`,
      `/verify 3923\n\n${line}`,
      `/verify 3923 ${line}`,
      `/verify 3923\n${line}\nand merge it`,
      `/verify 3923\n${line} please`,
      `/impl 3923\n${line}`,
      `/local-review 3923\n${line}`,
      `${line}\n/verify 3923`,
      line,
    ])("sets no name for another shape: %j", (prompt) => {
      expect(output({ prompt })).toBeNull();
    });
  });

  it("does not move a session that carries another role's name", () => {
    const t = transcript("impl-3920");
    expect(run({ prompt: "/verify 3920", transcript_path: t })).toBeNull();
    expect(run({ prompt: "/local-review 3920", transcript_path: t })).toBeNull();
  });

  it("renames a session that has the same role, an automatic name or no name", () => {
    expect(run({ prompt: "/impl 3921", transcript_path: transcript("impl-3920") })).toBe(
      "impl-3921",
    );
    expect(run({ prompt: "/impl 3920", transcript_path: transcript("karasu-9b") })).toBe(
      "impl-3920",
    );
    expect(run({ prompt: "/impl 3920", transcript_path: transcript() })).toBe("impl-3920");
  });

  it("reads the last name in the transcript", () => {
    const renamed = transcript("verify-3920", "karasu-1f");
    expect(run({ prompt: "/impl 3920", transcript_path: renamed })).toBe("impl-3920");
    const named = transcript("karasu-1f", "verify-3920");
    expect(run({ prompt: "/impl 3920", transcript_path: named })).toBeNull();
  });

  it("reads only name records, not lines that merely contain the text", () => {
    const path = transcript("verify-3920");
    // A later tool call whose input is an object shaped like a name record must not pose as the name.
    writeFileSync(
      path,
      JSON.stringify({
        type: "assistant",
        message: {
          content: [
            { type: "tool_use", input: { type: "custom-title", customTitle: "karasu-1f" } },
          ],
        },
      }) + "\n",
      { flag: "a" },
    );
    expect(run({ prompt: "/impl 3920", transcript_path: path })).toBeNull();
  });

  it("reads the current name from session_title before the transcript", () => {
    // session_title is in the hook input once the session has a name (seen on 2.1.332).
    expect(run({ prompt: "/verify 3920", session_title: "impl-3920" })).toBeNull();
    expect(run({ prompt: "/impl 3921", session_title: "impl-3920" })).toBe("impl-3921");
    expect(run({ prompt: "/impl 3920", session_title: "karasu-9b" })).toBe("impl-3920");
    // session_title is the current name, so it wins over the transcript's record.
    const t = transcript("verify-3920");
    expect(run({ prompt: "/impl 3920", session_title: "karasu-1f", transcript_path: t })).toBe(
      "impl-3920",
    );
    expect(run({ prompt: "/impl 3920", session_title: "verify-3920" })).toBeNull();
  });

  it("falls back to the transcript when session_title is empty or not a string", () => {
    const t = transcript("verify-3920");
    expect(run({ prompt: "/impl 3920", session_title: "", transcript_path: t })).toBeNull();
    expect(run({ prompt: "/impl 3920", session_title: 7, transcript_path: t })).toBeNull();
  });

  it("names the session when the transcript is missing", () => {
    expect(run({ prompt: "/impl 3920", transcript_path: join(work, "missing.jsonl") })).toBe(
      "impl-3920",
    );
  });

  it("exits 0 silently on input it cannot read", () => {
    expect(run("not json")).toBeNull();
    expect(run({})).toBeNull();
    expect(run({ prompt: 3920 })).toBeNull();
  });
});
