import {
  buildAllViewsSvgProject,
  compileProject,
  diagnosticIdOf,
  InMemoryFileSystemProvider,
  warningSeverity,
} from "@karasu-tools/core";
import { bindTranslate, renderDiagnostic, renderWarning } from "@karasu-tools/i18n";

const ENTRY = "/index.krs";
const t = bindTranslate("en");

/** In characters. About the number of bytes a nest submission may have. */
export const MAX_KRS_LENGTH = 1024 * 1024;

export interface Finding {
  severity: "error" | "warning" | "info";
  id: string;
  code: string;
  line?: number;
  column?: number;
  message: string;
  /** What the message leaves out: where the edge belongs, which services. */
  details?: string[];
}

/** What `karasu check` finds for a single-file model, as data. */
export async function checkModel(krs: string): Promise<Finding[]> {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(ENTRY, krs);
  const { diagnostics, warnings } = await buildAllViewsSvgProject(ENTRY, fs);
  const findings: Finding[] = [
    ...diagnostics.map((d) => ({
      severity: d.severity,
      id: diagnosticIdOf(d.code),
      code: d.code,
      line: d.loc?.start.line,
      column: d.loc?.start.column,
      message: renderDiagnostic(d, t),
    })),
    ...warnings.map((w) => ({
      ...renderWarning(w, t),
      severity: warningSeverity(w.kind),
      id: diagnosticIdOf(w.kind),
      code: w.kind,
      line: w.loc?.start.line,
      column: w.loc?.start.column,
    })),
  ];
  const rank = { error: 0, warning: 1, info: 2 };
  return findings.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export function countErrors(findings: readonly Finding[]): number {
  return findings.filter((f) => f.severity === "error").length;
}

// A broken file can report one finding per line; the first ones are enough to
// start fixing, and the rest only cost the agent context.
const MAX_LISTED = 40;

/** With the source line: a position in an assembled model is not one in a part. */
export function formatFindings(findings: readonly Finding[], krs: string): string {
  if (findings.length === 0) return "No findings. The model is valid.";
  const errors = countErrors(findings);
  const source = krs.split("\n");
  const excerpt = (line?: number) =>
    line === undefined ? "" : `\n    > ${(source[line - 1] ?? "").trim().slice(0, 120)}`;
  const lines = findings
    .slice(0, MAX_LISTED)
    .map(
      (f) =>
        `${f.severity}[${f.id}] ${f.code}${f.line === undefined ? "" : ` at ${f.line}:${f.column}`}: ${f.message}${excerpt(f.line)}${(f.details ?? []).map((d) => `\n    - ${d}`).join("")}`,
    );
  const more = findings.length - lines.length;
  return [
    `${errors} error(s), ${findings.length - errors} other finding(s).`,
    ...lines,
    ...(more > 0 ? [`… and ${more} more`] : []),
  ].join("\n");
}

/** One line per service, so a host that draws nothing still gets an answer. */
export async function outlineModel(krs: string): Promise<string> {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(ENTRY, krs);
  const result = await compileProject(ENTRY, fs, { diagramType: "system" });
  if (result.diagramType !== "system") return "";
  const lines: string[] = [];
  for (const system of result.systems) {
    lines.push(`system ${system.label ?? system.id}`);
    for (const node of system.children) {
      const domains = node.children.filter((c) => c.kind === "domain").map((c) => c.label ?? c.id);
      lines.push(
        `- ${node.kind} ${node.label ?? node.id}${domains.length > 0 ? `: ${domains.join(", ")}` : ""}`,
      );
    }
  }
  return lines.join("\n");
}
