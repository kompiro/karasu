# Review rules for .github

Adds to the root `REVIEW.md` and to the workflow rule in `.coderabbit.yaml` (secrets on bot PRs).
Only rules a program cannot decide. Rules end with their source TPLs (`docs/test-perspectives/`).

## Gates that must not pass without running

- When a diff adds or narrows a `paths:` filter (or a lefthook `glob:`) on a consistency or drift
  check, list the files the check reads and check that a change to any of them still triggers it.
  _(Important)_ (TPL-1480)
- When a diff adds `continue-on-error`, `if: always()`, `|| true`, `set +e` or a caught error around
  a gate, check that a gate that cannot reach a verdict fails the run and that later steps with
  side effects stop. When a script waits on another job, only an explicit `success` continues.
  _(Important)_ (TPL-2786, TPL-3944)
- When a diff moves or retires a check, or adds a Required step that lists packages one by one,
  check that the destination is a Required job triggered by the changes that can break it, and
  whether it should run over the whole workspace. _(Important)_ (TPL-2810, TPL-2446)
- When a diff makes a workflow skip a side effect that already happened (publish, release), check
  that it decides from its own record first, fails when nothing can decide, and still runs the
  idempotent follow-up steps. (TPL-3944)

## Privileged workflows

- When a diff adds or changes a `workflow_run`, `pull_request_target` or write-token workflow,
  check that it decides from state re-read from the API rather than the event payload, passes
  branch names and titles to shell only through `env`, and pins merges and labels to the verified
  head SHA. _(Important)_ (TPL-3673)
- When a diff gives a job a secret or App key used for writes, check that it lives in an
  environment restricted to the default branch. Automation that pushes to `main` uses an identity
  whose push triggers workflows, not `GITHUB_TOKEN`. _(Important)_ (TPL-3673)
- When a diff adds or widens a workflow that runs an AI agent, check that its write scope is limited
  by declared `permissions:`/safe-outputs rather than prompt text, and that the PR names the human
  decision being handed over. _(Important)_ (TPL-2658)
