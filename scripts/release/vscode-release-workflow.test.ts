import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

// Fences the pre-release path of vscode-release.yml (#2940) where it touches
// the stable release. Text checks on purpose, like release-workflow.test.ts:
// the invariants are a few expressions and names, and reading them as text
// keeps this test free of a YAML dependency.

const workflow = readFileSync(
  resolve(import.meta.dirname, "../../.github/workflows/vscode-release.yml"),
  "utf8",
);

describe("vscode-release.yml pre-release path", () => {
  it("never reports a pre-release as a stable publish, which `record` would tag", () => {
    expect(workflow).toContain(
      "published: ${{ steps.publish.outcome == 'success' && steps.channel.outputs.pre_release != 'true' }}",
    );
  });

  it("counts `schedule` only when this file's own cron fired, not a scheduled caller's", () => {
    expect(workflow).toContain(
      "(github.event_name == 'schedule' && contains(github.workflow_ref, '/vscode-release.yml@'))",
    );
  });

  it("tags a pre-release without `@`, so no package tag collector reads it as stable", () => {
    expect(workflow).toContain("TAG: karasu-vscode-pre/${{");
    expect(workflow).not.toMatch(/karasu-vscode-pre@/);
  });

  it("decides the version only after the comparison found a change", () => {
    const compare = workflow.indexOf("- name: Compare with the highest version on the Marketplace");
    const version = workflow.indexOf("- name: Set the pre-release version");
    expect(compare).toBeGreaterThan(-1);
    expect(version).toBeGreaterThan(compare);
    const versionStep = workflow.slice(version, workflow.indexOf("- name:", version + 1));
    expect(versionStep).toContain("if: steps.compare.outputs.publish == 'true'");
  });

  it("fails on a comparison result that is neither `same` nor `changed`", () => {
    const compare = workflow.indexOf("- name: Compare with the highest version on the Marketplace");
    const compareStep = workflow.slice(compare, workflow.indexOf("- name:", compare + 1));
    expect(compareStep).toMatch(/same\)\n[^]*publish=false/);
    expect(compareStep).toMatch(/changed\)\n[^]*publish=true/);
    expect(compareStep).toMatch(/\*\)\n[^]*exit 1/);
  });

  it("bounds the Marketplace download, so a stalled transfer cannot hold the release group", () => {
    const compare = workflow.indexOf("- name: Compare with the highest version on the Marketplace");
    const compareStep = workflow.slice(compare, workflow.indexOf("- name:", compare + 1));
    expect(compareStep).toMatch(/curl [^\n]*--max-time \d+/);
    expect(compareStep).toMatch(/curl [^\n]*--retry-max-time \d+/);
  });

  it("queues every waiting run, so a pre-release never replaces the train's pending call", () => {
    const start = workflow.indexOf("\nconcurrency:\n");
    const block = workflow.slice(start, workflow.indexOf("\npermissions:\n", start));
    expect(block).toContain("  group: vscode-release\n");
    expect(block).toContain("\n  queue: max\n");
  });
});

// Fences the stable path's re-run guard (#3944): a version an earlier attempt
// published and tagged is not published again, whatever `vsce show` says.
describe("vscode-release.yml stable re-run", () => {
  const stepOf = (name: string): string => {
    const start = workflow.indexOf(`- name: ${name}`);
    expect(start).toBeGreaterThan(-1);
    const next = workflow.indexOf("- name:", start + 1);
    return workflow.slice(start, next === -1 ? undefined : next);
  };

  it("reads the release tag before it asks the Marketplace, on the stable channel only", () => {
    const tag = workflow.indexOf("- name: Check the release tag");
    const marketplace = workflow.indexOf("- name: Check the Marketplace");
    expect(tag).toBeGreaterThan(-1);
    expect(marketplace).toBeGreaterThan(tag);
    expect(stepOf("Check the release tag")).toContain(
      "if: steps.channel.outputs.pre_release != 'true'",
    );
  });

  it("compares the tag with the build commit through train.mts", () => {
    const step = stepOf("Check the release tag");
    expect(step).toContain("COMMIT: ${{ steps.source.outputs.commit }}");
    expect(step).toContain("TAG: karasu-vscode@${{ steps.source.outputs.version }}");
    expect(step).toContain('train.mts" release-tag --tag-target "$target" --commit "$COMMIT"');
  });

  it("fails on a tag decision it does not know", () => {
    const step = stepOf("Check the release tag");
    expect(step).toMatch(/published\)\n[^]*published=true/);
    expect(step).toMatch(/untagged \| tagged-elsewhere\)\n[^]*published=false/);
    expect(step).toMatch(/\*\)\n[^]*exit 1/);
  });

  it("skips `vsce show`, and so the publish, when the tag says published", () => {
    expect(stepOf("Check the Marketplace")).toContain("if: steps.tag.outputs.published != 'true'");
    expect(stepOf("Check publish prerequisites")).toContain(
      "if: steps.marketplace.outputs.publish == 'true' || steps.compare.outputs.publish == 'true'",
    );
  });

  it("still records a tagged version, kept apart from `published`", () => {
    expect(workflow).toContain("tagged: ${{ steps.tag.outputs.published == 'true' }}");
    const record = workflow.slice(workflow.indexOf("\n  record:\n"));
    expect(record).toContain(
      "if: needs.release.outputs.published == 'true' || needs.release.outputs.tagged == 'true' || needs.release.outputs.unrecorded == 'true'",
    );
  });

  // An attempt that published but failed to push the tag left the re-run green
  // with no tag and no Release section (#4020).
  it("records a version the Marketplace has as stable when it has no tag at all", () => {
    expect(workflow).toContain("unrecorded: ${{ steps.marketplace.outputs.unrecorded == 'true' }}");
    expect(stepOf("Check the release tag")).toContain('echo "decision=${decision}"');
    const step = stepOf("Check the Marketplace");
    expect(step).toContain("TAG_DECISION: ${{ steps.tag.outputs.decision }}");
    const stable = step.slice(step.indexOf("stable)"), step.indexOf("*)"));
    expect(stable).toContain("publish=false");
    expect(stable).toMatch(/if \[ "\$TAG_DECISION" = "untagged" \]; then\n[^]*unrecorded=true/);
    // A tag made from another ref would sit on a commit main does not have.
    expect(step).toContain("REF: ${{ github.ref }}");
    expect(stable).toMatch(
      /if \[ "\$REF" != "refs\/heads\/main" \]; then\n[^]*exit 1\n[^]*unrecorded=true/,
    );
    // Only that branch says so: an `absent` version is recorded by its publish.
    expect(workflow.match(/unrecorded=true/g)).toHaveLength(1);
  });

  it("never moves a tag that is already on another commit", () => {
    const step = stepOf("Push the extension tag");
    expect(step).toMatch(/!= "\$COMMIT" \]; then\n[^]*exit 1/);
    expect(step).not.toMatch(/git tag (-f|--force)|git push (-f|--force)/);
  });
});
