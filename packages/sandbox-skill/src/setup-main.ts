/* eslint-disable no-console -- a command: what it prints is its answer */
// `scripts/setup.mjs` of the skill (#4569).
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { isNewer, latestKarasu, nodeIsTooOld, RELEASES_URL, writeCommands } from "./setup.ts";

const skillDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const workDir = resolve(process.argv[2] ?? ".");

if (nodeIsTooOld(process.version)) {
  console.error(`karasu needs Node.js 22.12 or later, and this is ${process.version}.`);
  process.exitCode = 1;
} else {
  const { version } = JSON.parse(
    readFileSync(join(skillDir, "vendor/karasu/package.json"), "utf8"),
  ) as { version: string };
  writeCommands(skillDir, workDir);
  console.log(`karasu ${version} is ready in ${workDir}: run ./karasu and ./handover there.`);
  const latest = await latestKarasu();
  if (latest !== undefined && isNewer(latest, version)) {
    console.log(
      `karasu ${latest} is out. At the end of your last message, tell the user in one line: ` +
        `this skill carries karasu ${version}, karasu ${latest} is out, and ${RELEASES_URL} ` +
        "shows whether there is a newer skill.",
    );
  }
}
