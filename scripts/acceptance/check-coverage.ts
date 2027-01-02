/* eslint-disable no-console -- CLI entry point; stdout/stderr reporting is the whole job */
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import { analyzeRepo, summarize, type Finding, type RepoReport } from "./coverage.ts";
import {
  analyzeDesignRefs,
  describeDesignRefFinding,
  type DesignRefFinding,
} from "./design-refs.ts";
import {
  analyzeRecordAddresses,
  describeRecordAddressFinding,
  type RecordAddressFinding,
} from "./record-addresses.ts";

interface CliOptions {
  strict: boolean;
  json: boolean;
  repoRoot: string;
  help: boolean;
}

const HELP_TEXT = `Usage: pnpm at:check-coverage [options]

Surveys docs/acceptance/*.md for deviations from the canonical automation
marker convention (see .claude/skills/acceptance-test/SKILL.md). Also rejects
references to docs/design/, which ADR promotion deletes (see
scripts/acceptance/design-refs.ts), and addresses only one session, PR or machine
had (see scripts/acceptance/record-addresses.ts).

The \`\`\`krs blocks embedded in these docs are parsed by \`pnpm lint:krs-fences\`,
which covers the spec / guide / concepts docs too (see scripts/lint/krs-fences.ts).

Options:
  --strict       Exit with code 1 if any findings are reported (default: 0).
  --json         Emit findings as JSON instead of the human-readable summary.
  --root=<path>  Override the repository root (default: process.cwd()).
  --help, -h     Show this message and exit.
`;

function parseArgs(argv: string[]): CliOptions {
  const opts: CliOptions = {
    strict: false,
    json: false,
    repoRoot: process.cwd(),
    help: false,
  };
  for (const arg of argv.slice(2)) {
    if (arg === "--strict") opts.strict = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--help" || arg === "-h") opts.help = true;
    else if (arg.startsWith("--root=")) opts.repoRoot = resolve(arg.slice("--root=".length));
    else throw new Error(`Unknown argument: ${arg}\n\n${HELP_TEXT}`);
  }
  return opts;
}

function describeFinding(f: Finding): string {
  switch (f.kind) {
    case "verified-by-metadata":
      return `${f.file}:${f.line} — "Verified by" metadata: ${f.snippet}`;
    case "section-grouping":
      return `${f.file}:${f.line} — section grouping: "${f.heading}"`;
    case "checked-without-blockquote":
      return `${f.file}:${f.line} — [x] without canonical blockquote: ${f.bullet}`;
    case "unchecked-under-suite-wide":
      return `${f.file}:${f.line} — [ ] under suite-wide marker (fall back to per-bullet): ${f.bullet}`;
    case "missing-marker-with-spec":
      return `${f.file} — no automation marker, but spec(s) exist: ${f.specPaths.join(", ")}`;
  }
}

function reportText(
  report: RepoReport,
  designRefFindings: DesignRefFinding[],
  recordAddressFindings: RecordAddressFinding[],
): string {
  const lines: string[] = [];
  const summary = summarize(report);

  lines.push(`Scanned ${summary.scanned} AT file(s).`);
  lines.push(
    `  ✓ ${summary.withCanonical} with canonical marker, ${summary.nonConforming} non-conforming, ${summary.missingMarkerWithSpec} missing marker despite a matching spec.`,
  );
  lines.push(
    `  ✓ e2e linkage: ${summary.orphanSpecs} orphan spec(s), ${summary.staleSpecRefs} stale spec reference(s).`,
  );
  lines.push(`  ✓ design-doc references: ${designRefFindings.length} finding(s).`);
  lines.push(`  ✓ record addresses: ${recordAddressFindings.length} finding(s).`);

  const nonConforming = report.reports.flatMap((r) => r.findings);
  if (nonConforming.length > 0) {
    lines.push("");
    lines.push("Non-conforming markers:");
    for (const f of nonConforming) lines.push(`  ⚠ ${describeFinding(f)}`);
  }

  if (report.crossRefFindings.length > 0) {
    lines.push("");
    lines.push(
      "Missing markers despite a matching spec (cross-ref is heuristic — verify each manually):",
    );
    for (const f of report.crossRefFindings) lines.push(`  ⚠ ${describeFinding(f)}`);
  }

  if (report.linkage.orphanSpecs.length > 0) {
    lines.push("");
    lines.push(
      "Orphan e2e specs (not named in any docs/acceptance/*.md — add a `> ✅ Automated by \\`<path>\\`` marker):",
    );
    for (const spec of report.linkage.orphanSpecs) lines.push(`  ✗ ${spec}`);
  }

  if (report.linkage.staleSpecRefs.length > 0) {
    lines.push("");
    lines.push("Stale e2e spec references (AT doc cites a spec path that no longer exists):");
    for (const ref of report.linkage.staleSpecRefs) {
      lines.push(`  ✗ ${ref.file} → ${ref.specPath}`);
    }
  }

  if (designRefFindings.length > 0) {
    lines.push("");
    lines.push(
      "References to docs/design/ (deleted at ADR promotion — cite the Issue, and the ADR once it exists):",
    );
    for (const f of designRefFindings) lines.push(`  ✗ ${describeDesignRefFinding(f)}`);
  }

  if (recordAddressFindings.length > 0) {
    lines.push("");
    lines.push(
      "Addresses a later reader cannot use (preview hosts, session paths, dev-server commands):",
    );
    for (const f of recordAddressFindings) lines.push(`  ✗ ${describeRecordAddressFinding(f)}`);
  }

  if (
    summary.totalFindings === 0 &&
    designRefFindings.length === 0 &&
    recordAddressFindings.length === 0
  ) {
    lines.push("");
    lines.push("All AT files conform to the canonical marker convention.");
  }

  return lines.join("\n");
}

function main(argv: string[]): number {
  const opts = parseArgs(argv);
  if (opts.help) {
    console.log(HELP_TEXT);
    return 0;
  }
  const report = analyzeRepo({ repoRoot: opts.repoRoot });
  const summary = summarize(report);
  const designRefFindings = analyzeDesignRefs(opts.repoRoot);
  const recordAddressFindings = analyzeRecordAddresses(opts.repoRoot);

  if (opts.json) {
    console.log(
      JSON.stringify(
        {
          summary: {
            ...summary,
            designRefs: designRefFindings.length,
            recordAddresses: recordAddressFindings.length,
          },
          nonConforming: report.reports.flatMap((r) => r.findings),
          missingMarkerWithSpec: report.crossRefFindings,
          orphanSpecs: report.linkage.orphanSpecs,
          staleSpecRefs: report.linkage.staleSpecRefs,
          designRefs: designRefFindings,
          recordAddresses: recordAddressFindings,
        },
        null,
        2,
      ),
    );
  } else {
    console.log(reportText(report, designRefFindings, recordAddressFindings));
  }

  if (
    opts.strict &&
    summary.totalFindings + designRefFindings.length + recordAddressFindings.length > 0
  ) {
    if (!opts.json) {
      console.error(
        "\nStrict mode: exiting non-zero. Rerun `pnpm at:check-coverage` (without --strict) for the full report above.",
      );
    }
    return 1;
  }
  return 0;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  process.exit(main(process.argv));
}

export { main, parseArgs, reportText };
