import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

/** Where a user finds the newest skill. */
export const RELEASES_URL = "https://github.com/kompiro/karasu/releases?q=karasu-reverse-sandbox";

/** What the bundled CLI needs (`engines` of `packages/cli/package.json`). */
export const NEEDED_NODE = [22, 12] as const;

export function nodeIsTooOld(version: string): boolean {
  const [major = 0, minor = 0] = version.replace(/^v/, "").split(".").map(Number);
  return major < NEEDED_NODE[0] || (major === NEEDED_NODE[0] && minor < NEEDED_NODE[1]);
}

/** Whether `latest` is a released version above `bundled`. Anything unreadable is not. */
export function isNewer(latest: string, bundled: string): boolean {
  const release = /^(\d+)\.(\d+)\.(\d+)$/.exec(latest);
  const carried = /^(\d+)\.(\d+)\.(\d+)(-.+)?$/.exec(bundled);
  if (!release || !carried) return false;
  for (let part = 1; part <= 3; part++) {
    const difference = Number(release[part]) - Number(carried[part]);
    if (difference !== 0) return difference > 0;
  }
  return carried[4] !== undefined;
}

/**
 * The newest `karasu` on npm, or undefined when npm does not say within
 * `timeoutMs`. npm's own time limits do not hold against a host that never
 * answers, so its whole process group is ended.
 */
export function latestKarasu(timeoutMs = 5000): Promise<string | undefined> {
  return new Promise((done) => {
    // Away from the working folder: a project's `.npmrc` is not for this.
    const npm = spawn("npm", ["view", "karasu", "version"], {
      cwd: tmpdir(),
      detached: true,
      stdio: ["ignore", "pipe", "ignore"],
    });
    let output = "";
    const finish = (version?: string) => {
      clearTimeout(timer);
      npm.stdout.destroy();
      done(version);
    };
    const timer = setTimeout(() => {
      try {
        if (npm.pid !== undefined) process.kill(-npm.pid, "SIGKILL");
      } catch {
        // It ended by itself.
      }
      finish();
    }, timeoutMs);
    npm.stdout.on("data", (chunk) => (output += String(chunk)));
    npm.on("error", () => finish());
    npm.on("close", (code) => finish(code === 0 ? output.trim() : undefined));
  });
}

function shellQuote(path: string): string {
  return `'${path.replaceAll("'", `'\\''`)}'`;
}

/** Puts `./karasu` and `./handover` into the working folder: no later step has to know where the skill is. */
export function writeCommands(skillDir: string, workDir: string): void {
  mkdirSync(workDir, { recursive: true });
  // The Node.js that was just checked, which need not be the one on the PATH.
  const node = shellQuote(process.execPath);
  const commands = { karasu: "vendor/karasu/dist/index.js", handover: "scripts/handover.mjs" };
  for (const [name, script] of Object.entries(commands)) {
    const file = join(workDir, name);
    writeFileSync(file, `#!/bin/sh\nexec ${node} ${shellQuote(join(skillDir, script))} "$@"\n`);
    chmodSync(file, 0o755);
  }
}
