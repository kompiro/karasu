import type { EdgeDirection, FileSystemProvider, StyleRule } from "@karasu-tools/core";
import { Parser, StyleParser, basename, resolvePath } from "@karasu-tools/core";

/**
 * Resolve the path of the `.krs.style` file the GUI append writer should
 * land its rules in. Two cases:
 *
 *  1. The user is editing a `.krs.style` file directly — the open file
 *     *is* the target. Append straight there.
 *  2. The user is editing a `.krs` source — look at the file's
 *     `@import` declarations and pick the *last* one so appended rules
 *     sit at the bottom of the cascade and win against earlier imports.
 *
 * Returns `undefined` when neither case applies (no `.krs.style` open
 * and the active `.krs` has no `@import`). Callers should surface the
 * GUI write path as disabled in that situation rather than guess a
 * path.
 */
export function resolveStyleAppendTarget(
  fileContent: string | undefined,
  filePath: string | undefined,
): string | undefined {
  if (!filePath) return undefined;
  // Case 1: editing a .krs.style directly. Skip the @import lookup and
  // use the open file itself — that's the file the user is looking at.
  if (filePath.endsWith(".krs.style")) return filePath;
  // Case 2: editing a .krs source. Need the parsed @import list.
  if (!fileContent) return undefined;
  const parsed = Parser.parse(fileContent);
  const imports = parsed.value.styleImports;
  if (imports.length === 0) return undefined;
  return resolvePath(filePath, imports[imports.length - 1]);
}

/**
 * Derive the `.krs.style` filename a GUI-driven edit should bootstrap when
 * the active `.krs` source has no `@import` yet. Strips a trailing `.krs`
 * from the source's basename so `flow.krs` → `flow.krs.style` and
 * `index.krs` → `index.krs.style`. Returns the absolute path resolved
 * relative to the source file's directory.
 */
export function deriveStyleFilePath(krsPath: string): string {
  const name = basename(krsPath);
  const stem = name.endsWith(".krs") ? name.slice(0, -".krs".length) : name;
  const styleFileName = `${stem}.krs.style`;
  return resolvePath(krsPath, styleFileName);
}

/**
 * Resolve the existing append target if the source has an `@import`,
 * otherwise fall back to the basename-derived path. The returned path may
 * not exist on disk yet — callers writing through `upsertEdgeDirectionRule`
 * tolerate that. Returns `undefined` only when there is no source file at
 * all (`krsPath` missing).
 */
export function resolveOrDeriveStyleAppendTarget(
  krsContent: string | undefined,
  krsPath: string | undefined,
): string | undefined {
  if (!krsPath) return undefined;
  const existing = resolveStyleAppendTarget(krsContent, krsPath);
  if (existing) return existing;
  return deriveStyleFilePath(krsPath);
}

/**
 * Inject `@import "<styleFileName>"` at the very top of a `.krs` source so a
 * brand-new diagram becomes self-bootstrapping for GUI style edits. Skips
 * when the same import is already present (idempotent — second click should
 * not stack duplicate directives). Existing content is preserved verbatim
 * after the new line.
 */
export function injectStyleImport(krsContent: string, styleFileName: string): string {
  const directive = `@import "${styleFileName}"`;
  const escaped = styleFileName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const alreadyImported = new RegExp(`^\\s*@import\\s+"${escaped}"`, "m");
  if (alreadyImported.test(krsContent)) return krsContent;
  return krsContent.length === 0 ? `${directive}\n` : `${directive}\n${krsContent}`;
}

/**
 * Update the value of `property` inside the last block matching `selector`
 * that sets it, or append a fresh single-line rule when that block cannot be rewritten. The
 * block is eligible for in-place rewrite when:
 *
 *   - it declares exactly the requested selector, and no other,
 *   - it contains no block or line comments, and
 *   - the targeted property is its one declaration.
 *
 * Only that last block counts: rewriting an earlier one would leave the later
 * one in effect. Any other shape falls through to append. The cascade puts
 * the new rule last, so behavior is preserved either way — the upgrade is
 * that GUI-emitted single-line rules collapse into one entry instead of
 * stacking on every edit (see ADR-1142, supersedes ADR-1076).
 */
export function upsertStyleProperty(
  content: string,
  selector: string,
  property: string,
  value: string,
): string {
  const updated = updateLastSingleProperty(content, selector, property, value);
  if (updated !== null) return updated;
  return appendSingleLineRule(content, selector, property, value);
}

function updateLastSingleProperty(
  content: string,
  selector: string,
  property: string,
  value: string,
): string | null {
  // Quotes and comments may hold `{`, `}` and whole rules, so the block comes
  // from the style parser's positions, not from a scan of the text (#3524).
  // Selectors compare parsed, so `edge#"a"->b` is found for `edge#a->b`.
  const target = selectorKey(StyleParser.parse(`${selector} {}`).value.rules[0]);
  const rule = StyleParser.parse(content)
    .value.rules.filter(
      (candidate) =>
        Object.hasOwn(candidate.properties, property) && selectorKey(candidate) === target,
    )
    .at(-1);
  const declaration = rule?.declarationLocs[property];
  if (!rule || !declaration) return null;

  // What is left of the rule around the declaration must be bare braces: no
  // second selector, declaration or comment, and a closed block.
  const declarationText = content.slice(declaration.start.offset, declaration.end.offset);
  const after = content.slice(declaration.end.offset, rule.loc.end.offset);
  const { start, end } = rule.selector.loc;
  const beforeSelector = content.slice(rule.loc.start.offset, start.offset);
  if (beforeSelector !== "" || content.slice(end.offset, declaration.start.offset).trim() !== "{") {
    return null;
  }
  if (!/^[\s;]*\}$/.test(after) || !isCommentFree(declarationText)) return null;

  const nameAndColon = /^[^:]*:\s*/.exec(declarationText)?.[0];
  if (!nameAndColon) return null;
  return (
    content.slice(0, declaration.start.offset) +
    `${nameAndColon}${value};` +
    content.slice(declaration.end.offset)
  );
}

/** What a rule's selector matches, without where or how it was written. */
function selectorKey({ selector }: StyleRule): string {
  return JSON.stringify({ ...selector, loc: undefined });
}

function appendSingleLineRule(
  content: string,
  selector: string,
  property: string,
  value: string,
): string {
  const block = `${selector} { ${property}: ${value}; }\n`;
  const separator = content.length === 0 || content.endsWith("\n") ? "" : "\n";
  return content + separator + block;
}

function isCommentFree(body: string): boolean {
  return !body.includes("/*") && !body.includes("*/") && !body.includes("//");
}

/**
 * Upsert `edge#<canonicalId> { direction: <direction>; }` into the given
 * `.krs.style` file. When an eligible single-property `edge#<canonicalId>`
 * block already exists, the existing direction value is rewritten in place
 * (no duplicate rule). Otherwise the rule is appended to the end of the
 * file. See `upsertStyleProperty` for the eligibility rules.
 */
export async function upsertEdgeDirectionRule(
  fs: FileSystemProvider,
  styleFilePath: string,
  canonicalId: string,
  direction: EdgeDirection,
): Promise<void> {
  const transform = (current: string): string =>
    upsertStyleProperty(current, `edge#${canonicalId}`, "direction", direction);

  // Prefer the provider's serialized read-modify-write so this append can't
  // race the editor's auto-save on the same open `.krs.style` file (#1563).
  if (fs.update) {
    await fs.update(styleFilePath, transform);
    return;
  }

  // Fallback for providers without a serialized RMW (no concurrency guarantee).
  let existing = "";
  try {
    existing = await fs.readFile(styleFilePath);
  } catch {
    existing = "";
  }
  await fs.writeFile(styleFilePath, transform(existing));
}
