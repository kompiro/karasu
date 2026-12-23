import { readFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { ROOT, trackedFiles } from "./workflow-yaml";

// Where the E2E suites live, found rather than listed. Read by the two guards that
// keep them free of retries: `e2e-retries-policy.test.ts` (settings) and
// `e2e-commands-policy.test.ts` (how CI runs them).

/** Dependencies, beside Playwright, that bring a test runner with a `retries` option. */
const RUNNERS = ["mocha", "@vscode/test-cli", "vscode-extension-tester"];
const RUNNER_CONFIG =
  /^(?:playwright(?:[.-][\w-]+)?\.config|\.vscode-test|\.mocharc)\.[cm]?[jt]s$|^\.mocharc\.(?:jsonc?|ya?ml)$/;

export interface E2ePackage {
  readonly dir: string;
  readonly name: string;
  readonly playwright: boolean;
  readonly scripts: Readonly<Record<string, string>>;
}

/** Every package but the root that depends on one of the runners (the root has them for its scripts). */
export function e2ePackages(): E2ePackage[] {
  return trackedFiles()
    .filter((file) => /\/package\.json$/.test(file))
    .flatMap((file) => {
      const pkg = JSON.parse(readFileSync(resolve(ROOT, file), "utf-8")) as {
        name: string;
        scripts?: Record<string, string>;
      } & Record<string, Record<string, string> | undefined>;
      const deps = { ...pkg.dependencies, ...pkg.devDependencies, ...pkg.peerDependencies };
      // The component-testing packages (`@playwright/experimental-ct-react`) run it too.
      const playwright = Object.keys(deps).some((dep) =>
        /^@playwright\/(?:test$|experimental-ct-)/.test(dep),
      );
      if (!playwright && !RUNNERS.some((runner) => runner in deps)) return [];
      return [{ dir: dirname(file), name: pkg.name, playwright, scripts: pkg.scripts ?? {} }];
    });
}

/** Those packages' directories, and the directory of any runner config file. */
export function e2eRoots(): string[] {
  const configs = trackedFiles()
    .filter((file) => RUNNER_CONFIG.test(basename(file)))
    .map(dirname);
  return [...new Set([...e2ePackages().map(({ dir }) => dir), ...configs])].sort();
}
