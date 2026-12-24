import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const run = (tool_name: string, tool_input: Record<string, string>) =>
  spawnSync(join(import.meta.dirname, "porter-guard.sh"), {
    input: JSON.stringify({ tool_name, tool_input }),
    encoding: "utf8",
  }).status;

describe("porter-guard", () => {
  it.each([
    ["Write", { file_path: join(ROOT, "packages/core-wasm/src-rust/lexer.rs") }],
    ["Bash", { command: "pnpm wasm-parity --unit krs-lexer" }],
    ["Bash", { command: "git diff --stat" }],
    ["Bash", { command: "git log --grep=merge" }],
    ["Grep", { pattern: "isBareWord", path: join(ROOT, "packages/core/src") }],
    ["Read", { file_path: join(ROOT, "packages/core/src/lexer/lexer.ts") }],
  ])("allows %s %j", (tool, input) => {
    expect(run(tool, input)).toBe(0);
  });

  it.each([
    ["Edit", { file_path: join(ROOT, "scripts/wasm-parity/run.ts") }],
    ["Write", { file_path: "/tmp/other/packages/core-wasm/src-rust/lexer.rs" }],
    ["Write", { file_path: join(ROOT, "packages/core-wasm/../core/src/lexer/lexer.ts") }],
    ["Read", { file_path: "/home/node/.cache/karasu-wasm-parity/hidden-key" }],
    ["Bash", { command: "ls ~/.cache/karasu-wasm-parity" }],
    ["Bash", { command: "grep -r x ~/.cache/" }],
    ["Grep", { pattern: "x", path: "/home/node/.cache" }],
    ["Glob", { pattern: "/home/node/.cache/**" }],
    ["Bash", { command: "cd packages && git -C .. commit -am x" }],
  ])("refuses %s %j", (tool, input) => {
    expect(run(tool, input)).toBe(2);
  });
});
