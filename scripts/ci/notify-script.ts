import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";

// Runs the script a workflow hands to `actions/github-script`. It is inline
// JavaScript inside YAML, so nothing else can see it: it is extracted and run
// here against stubs, the way the action runs it, as an async function body
// with `github`, `context` and `core` in scope.

const REPO_ROOT = resolve(import.meta.dirname, "../..");

export const readWorkflowText = (workflow: string): string =>
  readFileSync(join(REPO_ROOT, ".github/workflows", workflow), "utf8");

/** Pulls the `script: |` block out of the notify step and dedents it. */
function readNotifyScript(workflow: string): string {
  const lines = readWorkflowText(workflow).split("\n");
  const start = lines.findIndex((line) => /^ {10}script: \|\s*$/.test(line));
  if (start === -1) throw new Error("notify step's `script: |` block not found");
  const body: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.trim() !== "" && !/^ {12}/.test(line)) break;
    body.push(line.slice(12));
  }
  return body.join("\n");
}

const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor as new (
  ...args: string[]
) => (...args: unknown[]) => Promise<unknown>;

export type IssueCall = {
  readonly method: string;
  readonly number?: number;
  readonly body?: string;
  readonly state?: string;
  readonly labels?: readonly string[];
};

/** Runs `workflow`'s notify script; the caller stubs the env it reads. */
export async function runNotifyScript(
  workflow: string,
  openIssues: readonly { number: number }[] = [],
): Promise<{ calls: IssueCall[]; notices: string[] }> {
  const calls: IssueCall[] = [];
  const notices: string[] = [];
  const github = {
    rest: {
      issues: {
        listForRepo: async () => ({ data: openIssues }),
        create: async (args: { body: string; labels: string[] }) => {
          calls.push({ method: "create", body: args.body, labels: args.labels });
        },
        createComment: async (args: { body: string; issue_number: number }) => {
          calls.push({ method: "createComment", number: args.issue_number, body: args.body });
        },
        update: async (args: { state: string; issue_number: number }) => {
          calls.push({ method: "update", number: args.issue_number, state: args.state });
        },
      },
    },
  };
  const context = {
    serverUrl: "https://github.com",
    repo: { owner: "kompiro", repo: "karasu" },
    runId: 42,
    sha: "abc1234def5678",
  };
  const core = {
    notice: (message: string) => {
      notices.push(message);
    },
  };
  await new AsyncFunction("github", "context", "core", readNotifyScript(workflow))(
    github,
    context,
    core,
  );
  return { calls, notices };
}
