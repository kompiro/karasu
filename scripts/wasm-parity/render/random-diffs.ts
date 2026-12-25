// Two versions of one model (#4257): a model and what an author made of it by a few
// edits of its text, so that everything a parsed file holds fits what it says.
import {
  buildAllViewsSvgDiffProject,
  compileDeployDiff,
  compileOrgDiff,
  compileSystemDiff,
} from "../../../packages/core/src/compile/compile-diff.ts";
import type { KrsFile } from "../../../packages/core/src/types/ast.ts";
import type { StyleSheet } from "../../../packages/core/src/types/style.ts";
import { randomFrom } from "../corpus.ts";

const LABELS = ["Label", "注文管理", "Renamed & <b>", "x", ""];

/** The text after one to eight edits: a block or a line taken out, copied, moved or changed. */
export function edited(krs: string, seed: string): string {
  const below = randomFrom(`edit ${seed}`);
  const of = <T>(items: readonly T[]): T => items[below(items.length)]!;
  let lines = krs.split("\n");
  const indentOf = (line: string) => line.length - line.trimStart().length;
  /** The line at `at`, and the rest of the block it opens. */
  const blockAt = (at: number): number => {
    const line = lines[at]!;
    if (!line.trimEnd().endsWith("{")) return 1;
    const end = lines.findIndex(
      (l, i) => i > at && l.trim() === "}" && indentOf(l) === indentOf(line),
    );
    return end < 0 ? 1 : end - at + 1;
  };
  const pick = (test: (line: string) => boolean): number | undefined => {
    const own = lines.flatMap((line, i) => (test(line) ? [i] : []));
    return own.length > 0 ? of(own) : undefined;
  };
  const isItem = (line: string) => line.trim() !== "" && line.trim() !== "}";
  const isInner = (line: string) => isItem(line) && indentOf(line) > 0;
  const edits: (() => void)[] = [
    // Taken out: mostly something small, now and then a whole system.
    () => {
      const at = pick(below(6) === 0 ? isItem : isInner);
      if (at !== undefined) lines.splice(at, blockAt(at));
    },
    // Moved below another line of the same depth, which may be in another parent.
    () => {
      const at = pick(isInner);
      if (at === undefined) return;
      const depth = indentOf(lines[at]!);
      const block = lines.splice(at, blockAt(at));
      const to = pick((line) => isItem(line) && indentOf(line) === depth);
      const place = to === undefined ? at : to + blockAt(to);
      lines.splice(place, 0, ...block);
    },
    () => {
      const at = pick((line) => /^\s*label "/.test(line));
      if (at !== undefined) lines[at] = lines[at]!.replace(/"[^"]*"/, `"${of(LABELS)}"`);
    },
    // A tag or an annotation more or less.
    () => {
      const at = pick((line) => /^\s*(service|domain|usecase|database|team) .*\{$/.test(line));
      if (at === undefined) return;
      const line = lines[at]!;
      lines[at] = / (\[|@)/.test(line)
        ? line.replace(/ (\[[^\]]*\]|@\w+)/, "")
        : line.replace(/ \{$/, `${of([" [external]", " @deprecated", " @draft"])} {`);
    },
    // An edge that says or means something else.
    () => {
      const at = pick((line) => /-> /.test(line) && !line.trimEnd().endsWith("{"));
      if (at === undefined) return;
      const line = lines[at]!;
      lines[at] = of([
        () => (line.includes("-->") ? line.replace("-->", "->") : line.replace("->", "-->")),
        () =>
          /"/.test(line) ? line.replace(/ "[^"]*"/, "") : line.replace(/(-> \S+)/, '$1 "New"'),
        () => line.replace(/(\S+) (-?->) (\S+)/, "$3 $2 $1"),
        () => `${line}\n${line}`,
      ])();
      lines = lines.join("\n").split("\n");
    },
    // Another id, in one place or in all.
    () => {
      const at = pick((line) =>
        /^\s*(service|domain|team|organization|system|boundary|oci|job) /.test(line),
      );
      const [, id] = /^\s*\w+ "?([\w.]+)"?/.exec(at === undefined ? "" : lines[at]!) ?? [];
      if (at === undefined || id === undefined || !/^\w+$/.test(id)) return;
      const to = of([`${id}x`, "S0", "Core", "D1"]);
      const word = new RegExp(`\\b${id}\\b`, "g");
      if (below(2) === 0) lines[at] = lines[at]!.replace(word, to);
      else lines = lines.map((line) => line.replace(word, to));
    },
    // Who owns or holds what.
    () => {
      const at = pick((line) => /^\s*(owns|contains|realizes) /.test(line));
      const to = pick((line) => /^\s*(team|boundary|oci|job) .*\{$/.test(line));
      if (at === undefined || to === undefined) return;
      const [line] = lines.splice(at, 1);
      const keyword = /^\s*team/.test(lines[to] ?? "") ? "owns" : "contains";
      if (/^\s*(team|boundary) .*\{$/.test(lines[to] ?? "")) {
        lines.splice(to + 1, 0, line!.replace(/\w+/, keyword));
      }
    },
  ];
  for (let i = 1 + below(8); i > 0; i--) of(edits)();
  return lines.join("\n");
}

interface Side {
  krsFile: KrsFile;
  styleSheets: readonly StyleSheet[];
}

type Kind = "system" | "deploy" | "org" | "all";

/** Compares the two in some views, with settings by chance. */
export async function drawDiffs(
  before: Side,
  after: Side,
  seed: string,
  kinds: readonly Kind[],
): Promise<void> {
  const below = randomFrom(`diff ${seed}`);
  const of = <T>(items: readonly T[]): T => items[below(items.length)]!;
  const sides: Record<string, object> = { before, after };
  const resolve = (side: string) => ({ ...sides[side], diagnostics: [] });
  const fs = { resolved: { resolve } } as never;
  const common = {
    ...{ fs, beforeEntryPath: "before", afterEntryPath: "after" },
    displayMode: of(["shape", "icon", undefined] as const),
    theme: of(["light", "dark", undefined] as const),
    emptyStateLabels: of([
      undefined,
      { systemNoDiagram: "Nothing & nobody", orgPlaceholder: "No <org>", orgNoTeams: "No teams" },
    ]),
    annotationBadgeLabels: of([undefined, { deprecated: "Alt" }]),
  };
  const files = [before.krsFile, after.krsFile];
  type Item = { id: string; kind?: string; children?: readonly unknown[] };
  const paths: string[][] = [];
  const walk = (node: Item, parent: string[]): void => {
    const path = [...parent, node.id];
    paths.push(path);
    for (const child of node.children ?? []) walk(child as Item, path);
  };
  for (const file of files) {
    for (const root of [...file.systems, ...file.services, ...file.domains]) walk(root, []);
  }
  const teams = files.flatMap(({ organizations }) =>
    organizations.flatMap(({ id, teams: own }) => own.flatMap((t) => [[id, t.id], [t.id], [id]])),
  );
  const cards = paths.filter((path) => path.length === 2).map((path) => path[1]!);
  const some = (ids: readonly string[]) => new Set(ids.filter(() => below(3) === 0));
  const groups = [
    ...["Org.Core", "Core", "B1", "B2", "Web", "Org.Web", "x"],
    ...teams.map((path) => path.join(".")),
  ];
  for (const kind of kinds) {
    if (kind === "system") {
      const groupBy = of(["team", "boundary", undefined] as const);
      const deep = paths.filter((path) => path.length > 1);
      await compileSystemDiff({
        ...common,
        groupBy,
        // The root has the most rules of its own.
        viewPath:
          below(2) === 0 || paths.length === 0 ? undefined : of(deep.length > 0 ? deep : paths),
        selectedFacets: of([undefined, ["pii"], ["pii", "pci"]]),
        collapsedGroups: groupBy && below(3) === 0 ? some(groups) : undefined,
        collapsedCategories: of([
          undefined,
          undefined,
          new Set(["infra"] as const),
          new Set(["external", "infra"] as const),
        ]),
        expandedContainers: below(3) === 0 ? some(cards) : undefined,
        interactive: below(2) === 0,
        nodeControls: below(2) === 0,
      });
    } else if (kind === "deploy") {
      const blocks = files.flatMap(({ deploys }) => deploys.map(({ id }) => id));
      const selectedDeployId = of([undefined, ...blocks]);
      await compileDeployDiff({ ...common, selectedDeployId, nodeControls: below(2) === 0 });
    } else if (kind === "org") {
      await compileOrgDiff({ ...common, viewPath: of([undefined, ...teams]) });
    } else {
      await buildAllViewsSvgDiffProject(common);
    }
  }
}
