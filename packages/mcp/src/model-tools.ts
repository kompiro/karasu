import {
  compileProject,
  createEmptyKrsFile,
  extractCoverage,
  format,
  FormatError,
  InMemoryFileSystemProvider,
  type KrsNode,
  serializeKrsFile,
  type ServiceNode,
  type SystemNode,
  type DomainNode,
  translateInfraConfig,
  type TranslateInfraOptions,
} from "@karasu-tools/core";

import { bindTranslate, renderTranslateWarning } from "@karasu-tools/i18n";
import { findGaps } from "./gaps.js";

/** Text for the agent; `isError` when it has to change its input and retry. */
export interface ToolText {
  text: string;
  isError?: boolean;
}

const ENTRY = "/index.krs";
const t = bindTranslate("en");
/** core says what is wrong with an input in a plain `Error`, not in a subclass. */
export const isRefusal = (error: unknown): error is Error =>
  error instanceof Error && error.name === "Error";

const refuse = (text: string): ToolText => ({ text, isError: true });

async function compile(krs: string) {
  const fs = new InMemoryFileSystemProvider();
  await fs.writeFile(ENTRY, krs);
  const result = await compileProject(ENTRY, fs, { diagramType: "system" });
  if (result.diagramType !== "system") return undefined;
  return result.diagnostics.some((d) => d.severity === "error") ? undefined : result;
}

const BROKEN = "The model has errors. Call check and fix them first.";

/** `karasu fmt`, on one file. `sent` is what the agent has: `krs` before any parts. */
export function formatModel(krs: string, sent: string): ToolText {
  try {
    const formatted = format(krs);
    // Sending an unchanged model back would only cost the agent context.
    return { text: formatted === sent ? "Already formatted. Keep your file." : formatted };
  } catch (error) {
    if (error instanceof FormatError) return refuse(`${BROKEN} ${error.message}`);
    throw error;
  }
}

/** `karasu coverage --format json`, on one file. */
export async function coverModel(krs: string): Promise<ToolText> {
  const result = await compile(krs);
  if (!result) return refuse(BROKEN);
  return { text: JSON.stringify(extractCoverage(result.systems, {}, result.physicalTargets)) };
}

/** What a valid model still lacks, for `check`; empty for one that stops at domains. */
export async function modelGaps(krs: string): Promise<string[]> {
  const result = await compile(krs);
  return result ? findGaps(result.systems, result.physicalTargets) : [];
}

/** For `show`: the domains a click cannot open, because nothing is inside them. */
export async function closedDomains(krs: string): Promise<string | undefined> {
  const result = await compile(krs);
  if (!result) return undefined;
  const { domains } = extractCoverage(result.systems, {}, result.physicalTargets);
  const closed = domains.filter((d) => d.usecases + d.entities === 0).map((d) => d.domainId);
  if (closed.length === 0) return undefined;
  return closed.length === domains.length
    ? "This is only the outline: no domain has usecases yet, so the user cannot open one. Say so."
    : `The user cannot open these domains, because they have no usecases yet: ${closed.join(", ")}. Say so.`;
}

/**
 * `karasu subtree`, on one file, without its `--with-ancestors`. The command
 * (`packages/cli/src/subtree.ts`) reads files and exits; this answers in text.
 */
export async function sliceModel(krs: string, id: string): Promise<ToolText> {
  const result = await compile(krs);
  if (!result) return refuse(BROKEN);
  const chains: KrsNode[][] = [];
  const walk = (node: KrsNode, ancestors: KrsNode[]): void => {
    const chain = [...ancestors, node];
    if (node.id === id) chains.push(chain);
    for (const child of node.children) walk(child, chain);
  };
  for (const system of result.systems) walk(system, []);
  if (chains.length === 0) return refuse(`No node has the id "${id}".`);
  if (chains.length > 1) {
    const paths = chains.map((chain) => `- ${chain.map((n) => n.id).join(" > ")}`);
    return refuse(`The id "${id}" is ambiguous:\n${paths.join("\n")}`);
  }

  const chain = chains[0];
  const file = createEmptyKrsFile();
  let node = chain[chain.length - 1];
  for (let i = chain.length - 1; i >= 0; i--) {
    if (i < chain.length - 1) node = { ...chain[i], children: [node], edges: [] } as KrsNode;
    if (node.kind === "system") file.systems.push(node as SystemNode);
    else if (node.kind === "service") file.services.push(node as ServiceNode);
    else if (node.kind === "domain") file.domains.push(node as DomainNode);
    else continue;
    break;
  }
  return { text: serializeKrsFile(file) };
}

/** `karasu translate`: the one tool whose input comes from the repository. */
export async function translateConfig(
  content: string,
  options: TranslateInfraOptions,
): Promise<ToolText> {
  try {
    const { krs, warnings } = await translateInfraConfig(content, options);
    return {
      text: [krs, ...warnings.map((w) => `Warning: ${renderTranslateWarning(w, t)}`)].join("\n"),
    };
  } catch (error) {
    // The translators refuse a file with a plain `Error`. The rest is a fault.
    if (!isRefusal(error)) throw error;
    return refuse(`Cannot translate: ${error.message}`);
  }
}
