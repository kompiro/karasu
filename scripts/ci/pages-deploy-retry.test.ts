import { describe, expect, it } from "vitest";
import { asList, asMap, readWorkflow } from "./workflow-yaml.ts";

// Fences the retry decided in #4154: `actions/deploy-pages` sometimes starts
// before the artifact uploaded in the step before it is listed, and fails with
// "No artifacts named github-pages were found". A rerun with no change
// succeeds. The workflow therefore deploys once more after a short wait when
// the first attempt fails, and the run stays red only when both fail.
//
// The workflow runs only on a push to `main` and by hand, so a PR that breaks
// this shape would not show it until the next docs deploy fails. This test
// turns that into a failing test in the PR.

const workflow = readWorkflow("pages.yml");
const job = asMap(asMap(workflow.jobs).deploy);
const steps = asList(job.steps).map(asMap);
const deploys = steps.filter(
  (step) => typeof step.uses === "string" && step.uses.startsWith("actions/deploy-pages@"),
);

describe("pages.yml deploy retry (#4154)", () => {
  it("deploys in two attempts of the same action", () => {
    expect(deploys).toHaveLength(2);
    expect(deploys[0]!.uses).toBe(deploys[1]!.uses);
  });

  const [first, retry] = deploys;
  const failed = `steps.${String(first?.id)}.outcome == 'failure'`;

  it("always runs the first attempt and lets it fail without failing the job", () => {
    expect(typeof first?.id).toBe("string");
    expect(first?.if).toBeUndefined();
    expect(first?.["continue-on-error"]).toBe("true");
  });

  it("waits and retries only when the first attempt failed", () => {
    const between = steps.slice(steps.indexOf(first!) + 1, steps.indexOf(retry!));
    expect(between).toHaveLength(1);
    expect(between[0]!.if).toBe(failed);
    expect(between[0]!.run).toMatch(/^sleep [1-9]\d*$/);
    expect(retry?.if).toBe(failed);
  });

  it("fails the job when the retry fails too", () => {
    expect(retry?.["continue-on-error"]).toBeUndefined();
    expect(job["continue-on-error"]).toBeUndefined();
    expect(typeof retry?.id).toBe("string");
  });

  it("takes the environment URL from either attempt", () => {
    const url = asMap(job.environment).url;
    expect(url).toBe(
      `\${{ steps.${String(first?.id)}.outputs.page_url || steps.${String(retry?.id)}.outputs.page_url }}`,
    );
  });
});
