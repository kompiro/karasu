import { execFileSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isNewer, latestKarasu, NEEDED_NODE, nodeIsTooOld, writeCommands } from "./setup.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "karasu-setup-"));
});
afterEach(() => {
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("setup of the sandbox skill (#4569)", () => {
  it("asks for the Node.js that the CLI asks for", () => {
    const cli = join(import.meta.dirname, "../../cli/package.json");
    const { engines } = JSON.parse(readFileSync(cli, "utf8")) as { engines: { node: string } };
    expect(`>=${NEEDED_NODE.join(".")}`).toBe(engines.node);
  });

  it.each([
    ["v22.11.9", true],
    ["v20.19.0", true],
    ["v22.12.0", false],
    ["v24.0.0", false],
  ])("Node.js %s is too old: %s", (version, tooOld) => {
    expect(nodeIsTooOld(version)).toBe(tooOld);
  });

  it.each([
    ["0.13.0", "0.12.0", true],
    ["0.10.0", "0.9.9", true],
    ["0.12.0", "0.12.0", false],
    ["0.11.9", "0.12.0", false],
    ["0.12.0", "0.12.0-beta.1", true],
    ["0.13.0-beta.1", "0.12.0", false],
    ["", "0.12.0", false],
    ["run this: 9.9.9", "0.12.0", false],
  ])("npm's %s is newer than the skill's %s: %s", (latest, bundled, newer) => {
    expect(isNewer(latest, bundled)).toBe(newer);
  });

  /** Puts an `npm` of our own first on the PATH. */
  function fakeNpm(script: string) {
    writeFileSync(join(dir, "npm"), `#!/bin/sh\n${script}\n`);
    chmodSync(join(dir, "npm"), 0o755);
    vi.stubEnv("PATH", `${dir}:${process.env.PATH}`);
  }

  it("reads the newest version from npm", async () => {
    fakeNpm('[ "$*" = "view karasu version" ] && echo 9.9.9');
    expect(await latestKarasu()).toBe("9.9.9");
  });

  it("does not know it when npm fails or is not there", async () => {
    fakeNpm("echo 9.9.9; exit 1");
    expect(await latestKarasu()).toBeUndefined();
    vi.stubEnv("PATH", "/nowhere");
    expect(await latestKarasu()).toBeUndefined();
  });

  it("ends npm and what npm started when it does not answer in time", async () => {
    fakeNpm(`sleep 60 & echo $! > ${dir}/child; wait`);
    const started = Date.now();
    expect(await latestKarasu(1000)).toBeUndefined();
    expect(Date.now() - started).toBeLessThan(10_000);
    const child = execFileSync("cat", [join(dir, "child")], { encoding: "utf8" }).trim();
    // A killed process may stay as a zombie until its parent reads its end.
    const state = () => {
      try {
        return execFileSync("ps", ["-o", "stat=", "-p", child], { encoding: "utf8" }).trim();
      } catch {
        return "";
      }
    };
    await vi.waitFor(() => expect(state()).toMatch(/^Z|^$/), { timeout: 5000 });
  });

  it("writes commands that run from any folder, whatever the skill's path holds", () => {
    const skill = join(dir, "it's a $HOME skill");
    const work = join(dir, "work/here");
    for (const script of ["vendor/karasu/dist/index.js", "scripts/handover.mjs"]) {
      mkdirSync(join(skill, script, ".."), { recursive: true });
      writeFileSync(
        join(skill, script),
        `console.log(${JSON.stringify(script)}, process.argv.slice(2).join("|"))`,
      );
    }
    writeCommands(skill, work);
    // Without a `node` on the PATH: they use the one that ran the setup.
    const options = { cwd: dir, encoding: "utf8", env: { PATH: "/nowhere" } } as const;
    const run = (name: string) => execFileSync(join(work, name), ["a b", "$c"], options);
    expect(run("karasu")).toBe("vendor/karasu/dist/index.js a b|$c\n");
    expect(run("handover")).toBe("scripts/handover.mjs a b|$c\n");
  });
});
