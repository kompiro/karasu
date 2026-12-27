/* eslint-disable no-console -- CLI entry point run by the maintainer */
/**
 * Approves the staged npm versions of a release, after checking them (#3240).
 *
 *   pnpm release:approve [--commit <sha>] [--dry-run] [--expect-tag <tag>]
 *
 * 1. Finds the release commit of the open train (or takes `--commit`), checks
 *    it out in a temporary worktree, builds it and runs `changeset pack`. The
 *    publish plan gives the order: a package that pins another one exactly
 *    comes in a later group (TPL-3240).
 * 2. For the first group, finds each version in the stage queue and compares
 *    the staged tarball's files with the local pack. The local pack is made
 *    here, outside CI, so a hijacked run that staged a counterfeit first
 *    cannot also forge what it is compared with.
 * 3. Shows the result, and anything else in the stage queue of the released
 *    packages, which should be rejected. On confirmation, approves the group
 *    (npm asks for 2FA each time) and stops at the first failure, except that
 *    it waits and retries while npm's automated review of the version has not
 *    finished (#4395). Only the files can be checked here: the stage queue
 *    does not show the manifest.
 * 4. After each approval, waits until npm serves the version and compares its
 *    install fields with the local pack, stopping on a difference before the
 *    next version is approved.
 * 5. If the plan has another group, waits (up to an hour) for the release.yml
 *    run of the release commit to end, VS Code and close jobs included, since
 *    GitHub re-runs only an ended run; re-runs it to stage the group, waits
 *    for the `Pack` and `Stage on npm` jobs of the new attempt only (#3944),
 *    and goes back to 2.
 * 6. Waits up to 30 minutes for the release.yml run to end, then starts
 *    release-confirm.yml anyway, which verifies the published versions again,
 *    tags them and closes the train Issue.
 *
 * `--dry-run` does 1 to 3 for the first group without approving anything; run
 * it before approving on npmjs.com. `--expect-tag` checks the staged tag
 * against the given one instead of the plan's (the rehearsal's `rehearsal`).
 */
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { findTrain, isOnNpm, NPM_REGISTRY, npmPackagesAt, run, runOk } from "./release-state.mts";
import { preTagOf, readPlan, tagFor, type PlannedRelease } from "./stage.mts";
import {
  compareTarballs,
  describeDifference,
  isSame,
  manifestDifferences,
  platformPackages,
  readTarball,
  type TarballDifference,
} from "./tarball.mts";

export type StagedItem = {
  id: string;
  packageName: string;
  version: string;
  tag: string;
  createdAt?: string;
  actor?: string;
  actorType?: string;
};

/** The staged item of a planned release; fails when it is staged more than once. */
export function findStaged(items: StagedItem[], release: PlannedRelease): StagedItem | null {
  const matches = items.filter(
    (item) => item.packageName === release.name && item.version === release.version,
  );
  if (matches.length > 1) {
    throw new Error(`${release.name}@${release.version} is staged ${matches.length} times`);
  }
  return matches[0] ?? null;
}

/** Staged items of the released packages that the plan does not hold. */
export function outOfPlan(items: StagedItem[], plan: PlannedRelease[][]): StagedItem[] {
  const planned = new Set(plan.flat().map((release) => `${release.name}@${release.version}`));
  return items.filter((item) => !planned.has(`${item.packageName}@${item.version}`));
}

export type Check = {
  release: PlannedRelease;
  staged: StagedItem | null;
  expectedTag: string;
  diff: TarballDifference | null;
};

export const checkPassed = (check: Check): boolean =>
  check.staged !== null &&
  check.staged.tag === check.expectedTag &&
  check.diff !== null &&
  isSame(check.diff);

export function describeCheck(check: Check): string {
  const id = `${check.release.name}@${check.release.version}`;
  if (check.staged === null) return `${id}: not in the stage queue`;
  const who = `staged ${check.staged.createdAt ?? "?"} by ${check.staged.actor ?? "?"} (${check.staged.actorType ?? "?"})`;
  const lines = [`${id}: stage id ${check.staged.id}, tag ${check.staged.tag}, ${who}`];
  if (check.staged.tag !== check.expectedTag) {
    lines.push(`  tag ${check.staged.tag} is not the expected ${check.expectedTag}`);
  }
  if (check.diff !== null) {
    lines.push(
      isSame(check.diff)
        ? "  files match the local pack"
        : describeDifference(`  ${id}`, check.diff),
    );
  }
  return lines.join("\n");
}

/** The release.yml jobs that stage the next group; the rest of the run does not count. */
export const STAGE_JOBS = ["Pack", "Stage on npm"] as const;

export type RunJob = { name: string; status: string; conclusion: string | null };

export type StageOutcome =
  | { state: "waiting"; pending: string[] }
  | { state: "staged" }
  | { state: "failed"; problems: string[] };

/**
 * Where the stage jobs of a release.yml attempt stand (#3944). Only `Pack` and
 * `Stage on npm` decide whether the next group can be checked: the VS Code
 * extension job and the close job report their own failures on the train
 * Issue, and a Marketplace failure must not hold back the npm approval
 * (docs/release.md step 6 keeps the time between the groups short). A stage
 * job that finished other than `success` (skipped and cancelled included) is
 * a failure, not a pass (TPL-2786); one not listed yet is still waiting.
 */
export function stageOutcome(jobs: RunJob[]): StageOutcome {
  const pending: string[] = [];
  const problems: string[] = [];
  for (const name of STAGE_JOBS) {
    const matches = jobs.filter((job) => job.name === name);
    if (matches.length > 1) {
      problems.push(`${name}: listed ${matches.length} times`);
      continue;
    }
    const job = matches[0];
    if (job === undefined || job.status !== "completed") pending.push(name);
    else if (job.conclusion !== "success")
      problems.push(`${name}: ${job.conclusion ?? "no conclusion"}`);
  }
  if (problems.length > 0) return { state: "failed", problems };
  if (pending.length > 0) return { state: "waiting", pending };
  return { state: "staged" };
}

export type CommandOutcome = { status: number | null; stderr: string };

/**
 * Whether `npm stage approve` was refused only because npm's automated review
 * of the version has not finished (#4395). Any other 409 is a real failure.
 */
export const reviewPending = ({ status, stderr }: CommandOutcome): boolean =>
  status !== 0 && stderr.includes("E409") && /automated review hasn.t finished/.test(stderr);

/**
 * npm answers "review not finished" only after the 2FA, and the stage queue is
 * not known to show the state of the review, so every retry costs the
 * maintainer a 2FA. Hence minutes between retries, not seconds.
 */
const REVIEW_RETRY_MINUTES = 3;
const REVIEW_RETRIES = 10;

/** Approves one staged version, retrying only while npm's automated review is not finished. */
export async function approveStaged(
  id: string,
  approve: () => Promise<CommandOutcome>,
  wait: (ms: number) => Promise<unknown>,
): Promise<void> {
  for (let retry = 0; ; retry++) {
    const outcome = await approve();
    if (outcome.status === 0) return;
    if (!reviewPending(outcome)) {
      throw new Error(`approving ${id} failed (exit ${outcome.status})`);
    }
    if (retry === REVIEW_RETRIES) {
      throw new Error(
        `npm's automated review of ${id} has not finished after ${REVIEW_RETRIES} retries. Nothing is wrong with the staged version as far as npm says: run pnpm release:approve again later. It starts from the first version not yet approved.`,
      );
    }
    console.log(
      `npm's automated review of ${id} has not finished. Trying again in ${REVIEW_RETRY_MINUTES} minutes (retry ${retry + 1} of ${REVIEW_RETRIES}); npm will ask for 2FA again.`,
    );
    await wait(REVIEW_RETRY_MINUTES * 60_000);
  }
}

// ------------------------------------------------------------------ IO

type Options = { commit: string | null; dryRun: boolean; expectTag: string | null };

function parseArgs(argv: string[]): Options {
  const options: Options = { commit: null, dryRun: false, expectTag: null };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--commit") options.commit = argv[++i] ?? null;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--expect-tag") options.expectTag = argv[++i] ?? null;
    else throw new Error(`unknown argument: ${arg}`);
  }
  return options;
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function step(message: string): void {
  console.log(`\n==> ${message}`);
}

/** Runs a command with the terminal attached (builds). */
function attached(cmd: string, args: string[], cwd?: string): void {
  const result = spawnSync(cmd, args, { cwd, stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0)
    throw new Error(`${cmd} ${args.join(" ")} failed (exit ${result.status})`);
}

/**
 * Runs a command with the terminal attached, except that its stderr is also
 * captured. npm prompts for 2FA only when its stdin and stdout are a terminal,
 * so those two stay inherited; its errors go to stderr.
 */
export function attachedWithStderr(cmd: string, args: string[]): Promise<CommandOutcome> {
  return new Promise((done, fail) => {
    const child = spawn(cmd, args, { stdio: ["inherit", "inherit", "pipe"] });
    let stderr = "";
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
      process.stderr.write(chunk);
    });
    child.on("error", fail);
    child.on("close", (status) => done({ status, stderr }));
  });
}

function stagedItems(name: string): StagedItem[] {
  return JSON.parse(
    runOk("npm", ["stage", "list", name, "--json", "--registry", NPM_REGISTRY]),
  ) as StagedItem[];
}

function downloadStaged(id: string): Buffer {
  const dir = mkdtempSync(join(tmpdir(), "karasu-staged-"));
  try {
    runOk("npm", ["stage", "download", id, "--json", "--registry", NPM_REGISTRY], dir);
    const tarballs = readdirSync(dir).filter((file) => file.endsWith(".tgz"));
    if (tarballs.length !== 1)
      throw new Error(`npm stage download ${id} wrote ${tarballs.length} tarballs`);
    return readFileSync(join(dir, tarballs[0]));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function pack(tree: string): { plan: PlannedRelease[][]; outDir: string } {
  const outDir = mkdtempSync(join(tmpdir(), "karasu-approve-pack-"));
  attached("pnpm", ["exec", "changeset", "pack", "--out-dir", outDir], tree);
  return { plan: readPlan(readFileSync(join(outDir, "publish-plan.json"), "utf8")), outDir };
}

/** Whether every job of the latest attempt of a run has ended. */
const runEnded = (id: string): boolean =>
  runOk("gh", ["run", "view", id, "--json", "status", "--jq", ".status"]) === "completed";

/** The id of the release.yml run of the release commit (its latest run). */
function findReleaseRun(sha: string): string {
  const runs = JSON.parse(
    runOk("gh", [
      "run",
      "list",
      "--workflow",
      "release.yml",
      "--commit",
      sha,
      "--limit",
      "1",
      "--json",
      "databaseId",
    ]),
  ) as { databaseId: number }[];
  if (runs.length === 0) throw new Error(`no release.yml run for ${sha}`);
  return String(runs[0].databaseId);
}

/**
 * Re-runs release.yml on the release commit to stage the next group. GitHub
 * re-runs only a run that has ended, so it first waits for the attempt before
 * to end, VS Code and close jobs included (#3944). That attempt usually ends
 * while the group is checked and approved, but an extension job queued behind
 * another extension run (the `vscode-release` concurrency group) delays the
 * next group, for up to an hour; the stage-only wait below does not.
 */
async function rerunRelease(sha: string): Promise<void> {
  const id = findReleaseRun(sha);
  const attempt = () =>
    Number(runOk("gh", ["run", "view", id, "--json", "attempt", "--jq", ".attempt"]));
  // waitFor checks before it sleeps, so an ended run passes at once.
  console.log(`Waiting for run ${id} to end before re-running it`);
  try {
    await waitFor(`the current attempt of run ${id} to end`, () => runEnded(id), {
      intervalMs: 15_000,
      attempts: 240,
    });
  } catch (error) {
    throw new Error(
      `${error instanceof Error ? error.message : String(error)}. The next group is not staged yet. Once run ${id} has ended, re-run it with "Re-run all jobs" (the extension job skips a version its tag says is published) and run pnpm release:approve again.`,
      { cause: error },
    );
  }
  const before = attempt();
  const next = before + 1;
  step(`Re-running release.yml run ${id} to stage the next group`);
  runOk("gh", ["run", "rerun", id]);
  // Read the new attempt by its number, not the finished one it replaces.
  await waitFor(`attempt ${next} of run ${id}`, () => attempt() > before);
  // Wait for the stage jobs only, not the whole new attempt: a failed VS Code
  // job must not stop the approval, and the approval of this group need not
  // wait for the extension (#3944).
  // Assigned inside the poll, so keep the declared union instead of the narrowed initializer.
  let outcome = { state: "waiting", pending: [...STAGE_JOBS] } as StageOutcome;
  let shown = "";
  await waitFor(
    `${STAGE_JOBS.join(" and ")} in attempt ${next} of run ${id}`,
    () => {
      const { jobs } = JSON.parse(
        runOk("gh", ["run", "view", id, "--attempt", String(next), "--json", "jobs"]),
      ) as { jobs: RunJob[] };
      outcome = stageOutcome(jobs);
      const now = outcome.state === "waiting" ? `Waiting for ${outcome.pending.join(", ")}` : "";
      if (now !== "" && now !== shown) console.log(now);
      shown = now;
      return outcome.state !== "waiting";
    },
    { intervalMs: 15_000, attempts: 240 },
  );
  if (outcome.state === "failed") {
    throw new Error(
      `attempt ${next} of release.yml run ${id} did not stage the next group (${outcome.problems.join("; ")}). Re-run its failed jobs, and once the next group is staged, run pnpm release:approve again: it starts from the first group not yet approved.`,
    );
  }
  console.log(`Attempt ${next} of run ${id} staged the next group.`);
}

/** Polls until `done` holds, by default every 5 seconds for up to five minutes. */
async function waitFor(
  what: string,
  done: () => boolean,
  { intervalMs = 5000, attempts = 60 }: { intervalMs?: number; attempts?: number } = {},
): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    if (done()) return;
    await sleep(intervalMs);
  }
  throw new Error(`timed out waiting for ${what}`);
}

/**
 * Waits until npm serves an approved version. The next group's plan and
 * release-confirm.yml both read the registry, which can lag behind an approval.
 */
const waitForPublished = (release: PlannedRelease): Promise<void> =>
  waitFor(`${release.name}@${release.version} on npm`, () =>
    isOnNpm(release.name, release.version),
  );

/**
 * Compares the install fields npm now serves with the local pack's package.json.
 * npm takes the version manifest from the publish request, apart from the
 * tarball, and the stage queue does not show it (`npm stage view` has no
 * manifest), so this is the first point where a counterfeit manifest can be
 * seen. It runs right after the approval instead of waiting for the daily
 * release-confirm.yml, and stops before the next version is approved.
 */
async function checkInstallFields(spec: string, manifest: Record<string, unknown>): Promise<void> {
  // `npm view` prints nothing for a version it does not serve, and one
  // request may still meet a stale answer right after `waitForPublished`.
  let served = "";
  await waitFor(`the metadata of ${spec} on npm`, () => {
    served = runOk("npm", ["view", spec, "--json", "--registry", NPM_REGISTRY]);
    return served !== "";
  });
  const fields = manifestDifferences(manifest, JSON.parse(served) as Record<string, unknown>);
  if (fields.length > 0) {
    throw new Error(
      `npm serves install fields that differ from the local pack. Follow docs/release.md 「公開後の照合に落ちたとき」 now:\n${spec}: ${fields.join(", ")}`,
    );
  }
  console.log(`Install fields of ${spec} on npm match the local pack.`);
}

async function confirm(question: string): Promise<boolean> {
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    return /^y(es)?$/i.test((await rl.question(`${question} [y/N] `)).trim());
  } finally {
    rl.close();
  }
}

export async function main(argv: string[]): Promise<void> {
  const options = parseArgs(argv);
  const sha =
    options.commit ??
    (() => {
      const train = findTrain();
      if (train === null) throw new Error("no train is open; pass --commit <sha>");
      if (train.sha === null)
        throw new Error(`the release PR of ${train.branch} has not merged yet`);
      return train.sha;
    })();
  runOk("git", ["fetch", "--quiet", "origin"]);
  const resolved = runOk("git", ["rev-parse", `${sha}^{commit}`]);
  const names = npmPackagesAt(resolved).map((pkg) => pkg.name);

  const tree = mkdtempSync(join(tmpdir(), "karasu-approve-"));
  step(`Checking out ${resolved} in ${tree}`);
  runOk("git", ["worktree", "add", "--detach", tree, resolved]);
  let approvedAny = false;
  try {
    attached("pnpm", ["install", "--frozen-lockfile"], tree);
    attached("pnpm", ["build"], tree);
    const platform = platformPackages(readFileSync(join(tree, "pnpm-lock.yaml"), "utf8"));
    // The tag the stage job decides (stage.mts `tagFor`), not changesets' plan tag.
    const preJson = join(tree, ".changeset", "pre.json");
    const preTag = preTagOf(existsSync(preJson) ? readFileSync(preJson, "utf8") : null);
    const expectedTag = (version: string): string => {
      const decided = tagFor(version, { preTag, override: options.expectTag });
      return "tag" in decided ? decided.tag : `(none: ${decided.problem})`;
    };

    for (let round = 0; ; round++) {
      step("Packing the release commit");
      const { plan, outDir } = pack(tree);
      if (plan.length === 0) {
        console.log("Every npm version of this release is published.");
        break;
      }
      const queue = names.flatMap(stagedItems);
      const packed = new Map<string, Record<string, unknown>>();
      const checks: Check[] = plan[0].map((release) => {
        const staged = findStaged(queue, release);
        const local = readTarball(readFileSync(join(outDir, release.tarball.path)));
        packed.set(
          `${release.name}@${release.version}`,
          JSON.parse(local.get("package.json")!.toString("utf8")) as Record<string, unknown>,
        );
        return {
          release,
          staged,
          expectedTag: expectedTag(release.version),
          diff: staged
            ? compareTarballs(local, readTarball(downloadStaged(staged.id)), platform)
            : null,
        };
      });

      step(`Group ${round + 1} of the plan`);
      for (const check of checks) console.log(describeCheck(check));
      for (const group of plan.slice(1)) {
        console.log(`Later: ${group.map((r) => `${r.name}@${r.version}`).join(", ")}`);
      }
      const stray = outOfPlan(queue, plan);
      if (stray.length > 0) {
        step("Staged but not in the plan: reject these (npm stage reject <id>)");
        for (const item of stray) {
          console.log(
            `${item.packageName}@${item.version}: stage id ${item.id}, tag ${item.tag}, by ${item.actor ?? "?"}`,
          );
        }
      }

      if (!checks.every(checkPassed)) {
        throw new Error(
          checks.some((check) => check.staged === null)
            ? "a version of this group is not staged yet: check the release.yml run of the release commit (a version npm refused as previously published but that is in no queue was unpublished once and needs a new version number)"
            : "a staged version did not pass the check. Do not approve it; reject it and see docs/release.md",
        );
      }
      if (options.dryRun) {
        console.log("\nDry run: nothing approved.");
        return;
      }
      if (!(await confirm(`Approve ${checks.length} version(s)?`))) {
        console.log("Nothing approved.");
        return;
      }
      for (const check of checks) {
        const spec = `${check.release.name}@${check.release.version}`;
        step(`Approving ${spec}`);
        await approveStaged(
          spec,
          () =>
            attachedWithStderr("npm", [
              "stage",
              "approve",
              check.staged!.id,
              "--registry",
              NPM_REGISTRY,
            ]),
          sleep,
        );
        approvedAny = true;
        // Check each version right after its approval: a later one can stop the
        // run (its review may not finish), and a re-run no longer plans this one.
        try {
          await waitForPublished(check.release);
        } catch (error) {
          throw new Error(
            `${error instanceof Error ? error.message : String(error)}. ${spec} is approved, but npm does not serve it yet, so its install fields are not checked here: release-confirm.yml checks them once npm serves it. Wait until npm view ${spec} shows it, then run pnpm release:approve again. If that says the next group is not staged yet, re-run the release.yml run of the release commit first.`,
            { cause: error },
          );
        }
        try {
          await checkInstallFields(spec, packed.get(spec)!);
        } catch (error) {
          // The train Issue gets the report now, not at the next daily run;
          // release-confirm.yml tags nothing that differs.
          step("Starting release-confirm.yml to report on the train Issue");
          const dispatch = run("gh", ["workflow", "run", "release-confirm.yml"]);
          if (dispatch.status !== 0) {
            throw new Error(
              `${error instanceof Error ? error.message : String(error)}\nStarting release-confirm.yml failed too, so nothing was reported on the train Issue: ${dispatch.stderr.trim()}. Start it by hand.`,
              { cause: error },
            );
          }
          throw error;
        }
      }
      if (plan.length === 1) break;
      await rerunRelease(resolved);
    }
  } finally {
    run("git", ["worktree", "remove", "--force", tree]);
  }

  if (approvedAny || !options.dryRun) {
    // release-confirm.yml closes the train Issue only when the latest
    // attempt's VS Code job succeeded, which the stage-only wait did not see
    // end. Give it time, but start release-confirm.yml whatever happens here:
    // its daily run closes the Issue later.
    try {
      const id = findReleaseRun(resolved);
      if (!runEnded(id)) {
        step(`Waiting for release.yml run ${id} to end before starting release-confirm.yml`);
        await waitFor(`release.yml run ${id} to end`, () => runEnded(id), {
          intervalMs: 15_000,
          attempts: 120,
        });
      }
    } catch (error) {
      console.log(
        `Did not see the release.yml run end (${error instanceof Error ? error.message : String(error)}). Starting release-confirm.yml now; its daily run closes the train Issue once the VS Code job succeeds.`,
      );
    }
    step("Starting release-confirm.yml");
    runOk("gh", ["workflow", "run", "release-confirm.yml"]);
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(`\n${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
  });
}
