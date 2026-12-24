/* eslint-disable no-console -- CLI entry point */
// Runs every tool call of an agent's transcript through porter-guard.sh, for an
// agent that was started without the hook (#4257):
//   pnpm exec tsx scripts/wasm-parity/replay-guard.ts <transcript.jsonl>
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";

interface Block {
  type: string;
  name?: string;
  input?: Record<string, unknown>;
}

const [file = ""] = process.argv.slice(2);
let calls = 0;
let refused = 0;
for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
  const content = (JSON.parse(line) as { message?: { content?: unknown } }).message?.content;
  if (!Array.isArray(content)) continue;
  for (const { type, name, input } of content as Block[]) {
    if (type !== "tool_use") continue;
    calls++;
    const { status, stderr } = spawnSync(join(import.meta.dirname, "porter-guard.sh"), {
      input: JSON.stringify({ tool_name: name, tool_input: input }),
      encoding: "utf8",
    });
    if (status === 0) continue;
    refused++;
    console.log(`${name} ${JSON.stringify(input).slice(0, 400)}\n  ${stderr.trim()}`);
  }
}
console.log(`${calls} calls, ${refused} the guard would have refused`);
process.exitCode = calls > 0 && refused === 0 ? 0 : 1;
