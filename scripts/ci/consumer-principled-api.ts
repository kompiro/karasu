// What `consumer-principled-api.test.ts` checks, kept apart so the test holds
// only the policy and its probes (TPL-239).
//
// Two readers, each for what it alone can tell:
//
// - oxlint's `no-restricted-imports` (a parser, with a config of its own) reads
//   the import and export declarations: an import of a convenience twin from
//   core under any alias, on any line of a multi-line import, as a type, or
//   re-exported. Run with `--report-unused-disable-directives`, it also tells
//   which opt-out comments no longer silence anything.
// - @babel/parser reads what that rule cannot: a namespace import of core or
//   `export *` from it (the rule cannot see which names are then used), a
//   runtime `import()` / `require()` of core, core reached through a tsconfig
//   `paths` alias (the rule reads only the specifier as written), the shape
//   of each opt-out comment, and commander's `parse()` (#507).

import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import {
  type Node,
  ROOT,
  lineOf,
  aliasTargets,
  literalString,
  moduleTarget,
  parseFile,
  walk,
} from "./source-ast.js";

export const CORE = "@karasu-tools/core";

/**
 * Core's entry by path, as a script that cannot resolve the package name
 * reaches it (docs-site's `scripts/lib/core.ts`): a `../` path to core's
 * directory, its `src` directory or `src/index`, read the same as `CORE`.
 */
const CORE_ENTRY_PATH = /^(?:\.\.\/)+(?:[^/]+\/)*core(?:\/src)?(?:\/index(?:\.[cm]?[jt]s)?)?\/?$/;
/** A path into core's source past its entry: refused outright. */
const CORE_SOURCE_PATH = /(^|\/)core\/src\//;

/** What a specifier reaches of core, and whether a tsconfig alias led there. */
interface CoreReach {
  /** Core's entry, a path past it into core's source, or a subpath of the package. */
  to: "entry" | "source" | "subpath";
  alias: boolean;
}

/**
 * What a specifier written in `file` reaches of core, decided here once for
 * every form that loads it (discovery, static imports and re-exports,
 * `import()`, `require`, `import =`): core's entry (its package name, or a
 * `../` path to core's directory, its `src` or `src/index`), a path further
 * into core's source, or a subpath of the package. A path is read after
 * resolving it, relative or through the tsconfig `paths` of the file, so an
 * alias to core is core. Undefined when the specifier is not core.
 */
function coreReach(file: string, specifier: string | undefined): CoreReach | undefined {
  if (specifier === undefined) return undefined;
  if (specifier === CORE) return { to: "entry", alias: false };
  if (specifier.startsWith(`${CORE}/`)) return { to: "subpath", alias: false };
  const bare = specifier.replace(/\?.*$/, "");
  const from = dirname(resolve(ROOT, file));
  const aliased = aliasTargets(file, bare);
  const targets = bare.startsWith(".") ? [resolve(from, bare)] : (aliased ?? []);
  for (const target of targets) {
    const path = relative(from, target);
    if (CORE_ENTRY_PATH.test(path)) return { to: "entry", alias: aliased !== undefined };
    if (CORE_SOURCE_PATH.test(path)) return { to: "source", alias: aliased !== undefined };
  }
  return undefined;
}

/**
 * The refusal of core reached through a tsconfig alias. oxlint, which reads
 * a static import's names and its opt-outs, sees only the specifier as
 * written, so through an alias neither the twin check nor an opt-out works.
 */
const aliasProblem = (where: string, specifier: string) =>
  `${where}: ${specifier} reaches core through a tsconfig \`paths\` alias. Load core as ${CORE} (or a \`../\` path to its entry): the twin check, oxlint's no-restricted-imports, reads the specifier as written, so it cannot see a twin, or honour an opt-out, through an alias.`;
const OXLINT = join(ROOT, "node_modules/.bin/oxlint");

/** Core's convenience APIs: each function export with an `…Project` twin. */
export function convenienceTwins(exports: Record<string, unknown>): string[] {
  const names = new Set(Object.keys(exports));
  return [...names]
    .filter((name) => names.has(`${name}Project`) && typeof exports[name] === "function")
    .sort();
}

/** A workspace package that depends on core but is not scanned, and why. */
export interface NotAConsumer {
  dir: string;
  reason: string;
}

/**
 * The folders whose source is a consumer of core: every workspace package
 * whose `package.json` names core in `dependencies`, `devDependencies` or
 * `peerDependencies` (the CLI bundles core from `devDependencies`), and
 * `functions/` when it imports core or a consumer package. Core itself and
 * the packages in `exempt` are left out.
 */
export function consumerRoots(exempt: NotAConsumer[]): string[] {
  // The workspace is `packages/*` and nothing else; a new glob would hide a
  // package from this derivation, so it fails instead.
  const workspace = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
  const globs = /^packages:\n((?:\s+-\s+.*\n)+)/m.exec(workspace)?.[1];
  const listed = (globs ?? "")
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s+-\s+/, "")
        .replace(/["']/g, "")
        .trim(),
    )
    .filter((line) => line !== "");
  if (listed.join(",") !== "packages/*") {
    throw new Error(
      `pnpm-workspace.yaml lists ${JSON.stringify(listed)}; consumerRoots reads packages/* only. Teach it the new globs.`,
    );
  }
  const roots: string[] = [];
  const exemptDirs = new Set(exempt.map((e) => e.dir));
  for (const entry of readdirSync(join(ROOT, "packages"), { withFileTypes: true })) {
    const manifest = join(ROOT, "packages", entry.name, "package.json");
    if (!entry.isDirectory() || !existsSync(manifest)) continue;
    const pkg = JSON.parse(readFileSync(manifest, "utf8")) as Record<string, unknown>;
    if (pkg.name === CORE) continue;
    const depends = ["dependencies", "devDependencies", "peerDependencies"].some(
      (field) => CORE in ((pkg[field] as Record<string, string> | undefined) ?? {}),
    );
    const dir = `packages/${entry.name}`;
    if (depends && !exemptDirs.has(dir)) roots.push(dir);
  }
  return roots.sort();
}

/**
 * Every module a file names by a literal specifier, in any form that loads
 * or re-exports it: `import`, `import type`, `export … from`, `export * from`,
 * `import()`, `require()` and `import("…")` types.
 */
function moduleSpecifiers(file: string): string[] {
  const found: string[] = [];
  walk(parseFile(file).program, (n) => {
    let source: unknown;
    if (
      n.type === "ImportDeclaration" ||
      n.type === "ExportNamedDeclaration" ||
      n.type === "ExportAllDeclaration" ||
      n.type === "ImportExpression" ||
      n.type === "TSImportType"
    ) {
      source = n.source;
    } else if (
      n.type === "CallExpression" &&
      (n.callee as Node).type === "Identifier" &&
      (n.callee as Node).name === "require"
    ) {
      source = (n.arguments as Node[])[0];
    }
    const specifier = literalString(source);
    if (specifier !== undefined) found.push(specifier);
  });
  return found;
}

/**
 * Whether `functions/` reaches core: by core's name or a path to its entry, by
 * a consumer package's name, or by a path into a consumer package, relative
 * or through a tsconfig `paths` alias. `roots` are the consumers' directories,
 * relative to the repo root. A specifier that is neither a path nor an
 * installed package throws (`moduleTarget`), so an alias cannot hide a load.
 */
export function reachesCore(files: string[], roots: string[]): boolean {
  const names = new Set(
    roots.flatMap((root) => {
      const manifest = resolve(ROOT, root, "package.json");
      if (!existsSync(manifest)) return [];
      return [(JSON.parse(readFileSync(manifest, "utf8")) as { name?: string }).name ?? ""];
    }),
  );
  return files.some((file) =>
    moduleSpecifiers(file).some((specifier) => {
      if (coreReach(file, specifier) !== undefined) return true;
      const target = moduleTarget(file, specifier);
      if (target.kind === "package") return names.has(target.name);
      return target.bases.some((base) => {
        const path = relative(ROOT, resolve(ROOT, base));
        return roots.some((root) => path === root || path.startsWith(`${root}/`));
      });
    }),
  );
}

const DIRECTIVE =
  /^\s*(?:eslint|oxlint)-(disable|disable-line|disable-next-line|enable)(?=\s|$)(.*)$/s;

interface Directive {
  /** The comment's last line, where oxlint reports it as unused. */
  line: number;
  kind: string;
  rules: string[];
  reason: string;
  /**
   * The offsets the directive silences its rules over, as oxlint builds them
   * (oxc `crates/oxc_linter/src/disable_directives.rs`): a next-line disable
   * from the comment to the end of the next line; a line disable from the
   * start of its line to the comment; a block disable from the comment to the
   * first later `enable` that closes it, or to the end of the file. An
   * `enable` with no rule closes only a disable with no rule, and one with
   * rules closes the disable of each rule it names, by the same spelling.
   */
  from: number;
  to: number;
}

function directivesOf(comments: Node[], text: string): Directive[] {
  const parsed = comments.flatMap((comment) => {
    const match = DIRECTIVE.exec(comment.value as string);
    if (!match) return [];
    const [rules, ...reason] = match[2].split(/\s--\s/);
    return [
      {
        comment,
        kind: match[1],
        rules: rules.split(/[\s,]+/).filter((r) => r !== ""),
        reason: reason.join(" -- ").trim(),
      },
    ];
  });
  const out: Directive[] = [];
  parsed.forEach(({ comment, kind, rules, reason }, index) => {
    if (kind === "enable") return;
    const start = comment.start as number;
    const end = comment.end as number;
    let from = end;
    let to: number;
    if (kind === "disable-next-line") {
      const afterLine = text.indexOf("\n", end);
      const nextLineEnd = afterLine === -1 ? -1 : text.indexOf("\n", afterLine + 1);
      to = afterLine === -1 ? text.length : nextLineEnd === -1 ? text.length : nextLineEnd;
    } else if (kind === "disable-line") {
      from = text.lastIndexOf("\n", start - 1) + 1;
      to = start;
    } else {
      const closes = (e: (typeof parsed)[number]) =>
        e.kind === "enable" &&
        (rules.length === 0
          ? e.rules.length === 0
          : e.rules.some((r) => rules.includes(r) && /(^|\/)no-restricted-imports$/.test(r)));
      const enable = parsed.slice(index + 1).find(closes);
      to = enable === undefined ? text.length : (enable.comment.start as number);
    }
    out.push({
      line: (comment.loc as unknown as { end: { line: number } }).end.line,
      kind,
      rules,
      reason,
      from,
      to,
    });
  });
  return out;
}

const silencesImports = (d: Directive) =>
  d.rules.length === 0 || d.rules.some((r) => /(^|\/)no-restricted-imports$/.test(r));

/** The leftmost name of an expression, `this.x` for a field. */
function rootName(node: Node): string | undefined {
  let current = node;
  for (;;) {
    switch (current.type) {
      case "Identifier":
        return current.name as string;
      case "MemberExpression":
      case "OptionalMemberExpression":
        if ((current.object as Node).type === "ThisExpression" && !current.computed) {
          return `this.${(current.property as Node).name as string}`;
        }
        current = current.object as Node;
        break;
      case "CallExpression":
      case "OptionalCallExpression":
      case "NewExpression":
        current = current.callee as Node;
        break;
      case "TSNonNullExpression":
      case "TSAsExpression":
      case "TSSatisfiesExpression":
      case "ParenthesizedExpression":
      case "AwaitExpression":
        current = (current.expression ?? current.argument) as Node;
        break;
      default:
        return undefined;
    }
  }
}

/** The name a type annotation refers to (`Command`, `commander.Command`). */
function typeRoot(annotation: unknown): string | undefined {
  const type = (annotation as Node | undefined)?.typeAnnotation as Node | undefined;
  if (type?.type !== "TSTypeReference") return undefined;
  let name = type.typeName as Node;
  while (name.type === "TSQualifiedName") name = name.left as Node;
  return name.type === "Identifier" ? (name.name as string) : undefined;
}

/**
 * The names in a file that hold a commander `Command`: what it imports from
 * commander, a binding or field typed with one of those, a binding, field or
 * assignment whose value starts from one, and a function that returns one.
 * Grown until nothing new joins.
 */
function commanderNames(program: Node): Set<string> {
  const bound = new Set<string>();
  walk(program, (n) => {
    if (n.type === "ImportDeclaration" && (n.source as Node).value === "commander") {
      for (const s of n.specifiers as Node[]) bound.add((s.local as Node).name as string);
    }
  });
  if (bound.size === 0) return bound;
  const isBound = (expr: unknown) => {
    const root = expr ? rootName(expr as Node) : undefined;
    return root !== undefined && bound.has(root);
  };
  const typed = (node: Node) => {
    const root = typeRoot(node.typeAnnotation);
    return root !== undefined && bound.has(root);
  };
  for (let size = -1; size !== bound.size;) {
    size = bound.size;
    walk(program, (n) => {
      if (n.type === "Identifier" && typed(n)) bound.add(n.name as string);
      if (n.type === "VariableDeclarator" && (n.id as Node).type === "Identifier") {
        const init = n.init as Node | null;
        const isFunction =
          init?.type === "ArrowFunctionExpression" || init?.type === "FunctionExpression";
        if (isFunction ? returnsBound(init, isBound, bound) : isBound(init)) {
          bound.add((n.id as Node).name as string);
        }
      }
      if (n.type === "AssignmentExpression" && isBound(n.right)) {
        const left = n.left as Node;
        if (left.type === "Identifier") bound.add(left.name as string);
        const root = rootName(left);
        if (left.type !== "Identifier" && root?.startsWith("this.")) bound.add(root);
      }
      if ((n.type === "ClassProperty" || n.type === "ClassAccessorProperty") && !n.computed) {
        if (isBound(n.value) || typed(n)) bound.add(`this.${(n.key as Node).name as string}`);
      }
      // A method that returns a Command is read as `this.m()`.
      if (n.type === "ClassMethod" && !n.computed && returnsBound(n, isBound, bound)) {
        bound.add(`this.${(n.key as Node).name as string}`);
      }
      if (n.type === "FunctionDeclaration" && n.id && returnsBound(n, isBound, bound)) {
        bound.add((n.id as Node).name as string);
      }
    });
  }
  return bound;
}

function returnsBound(fn: Node, isBound: (e: unknown) => boolean, bound: Set<string>): boolean {
  const returnType = typeRoot(fn.returnType);
  if (returnType !== undefined && bound.has(returnType)) return true;
  const body = fn.body as Node;
  if (body.type !== "BlockStatement") return isBound(body);
  let found = false;
  walk(body, (n) => {
    if (n.type === "ReturnStatement" && isBound(n.argument)) found = true;
  });
  return found;
}

/** The names an object pattern takes, or undefined when one is computed or a rest. */
function patternNames(pattern: Node): string[] | undefined {
  const names: string[] = [];
  for (const property of pattern.properties as Node[]) {
    if (property.type !== "ObjectProperty" || property.computed) {
      const key = literalString(property.key);
      if (property.type === "ObjectProperty" && key !== undefined) {
        names.push(key);
        continue;
      }
      return undefined;
    }
    const key = property.key as Node;
    names.push((key.name ?? key.value) as string);
  }
  return names;
}

/**
 * A runtime load of core, judged by the names it is read for: destructured
 * (`const { compileProject } = await import(core)`), read as a member
 * (`(await import(core)).compileProject`), or destructured in `.then`. A twin
 * among them is refused; a load whose names cannot be read is refused too.
 */
function lazyCoreProblems(
  load: Node,
  parents: Map<Node, Node | null>,
  convenience: string[],
  where: string,
): string[] {
  let expr = load;
  let parent = parents.get(expr) ?? null;
  // `require()` hands over the module itself; `import()` only once awaited.
  // A cast, `!`, `satisfies` or parentheses around the load change neither.
  let awaited = load.type === "CallExpression";
  while (
    parent &&
    (parent.type === "AwaitExpression" ||
      parent.type === "ParenthesizedExpression" ||
      parent.type === "TSAsExpression" ||
      parent.type === "TSSatisfiesExpression" ||
      parent.type === "TSTypeAssertion" ||
      parent.type === "TSNonNullExpression")
  ) {
    if (parent.type === "AwaitExpression") awaited = true;
    expr = parent;
    parent = parents.get(expr) ?? null;
  }
  // A load whose value nobody reads (`void import(core)`, a bare statement)
  // uses no name.
  if (
    parent?.type === "ExpressionStatement" ||
    (parent?.type === "UnaryExpression" && parent.operator === "void")
  ) {
    return [];
  }
  let names: string[] | undefined;
  if (parent?.type === "VariableDeclarator" && parent.init === expr) {
    const id = parent.id as Node;
    if (id.type === "ObjectPattern") names = patternNames(id);
  } else if (
    (parent?.type === "MemberExpression" || parent?.type === "OptionalMemberExpression") &&
    parent.object === expr
  ) {
    const property = parent.computed
      ? literalString(parent.property)
      : ((parent.property as Node).name as string | undefined);
    if (!awaited && property === "then") {
      const call = parents.get(parent);
      const callback = (call?.arguments as Node[] | undefined)?.[0];
      const param = (callback?.params as Node[] | undefined)?.[0];
      if (param?.type === "ObjectPattern") names = patternNames(param);
    } else if (awaited && property !== undefined) {
      names = [property];
    }
  }
  if (names === undefined) {
    return [
      `${where}: a runtime load of core whose names this cannot read. Destructure them (\`const { compileProject } = await import("${CORE}")\`) so the twin check can see them.`,
    ];
  }
  return names
    .filter((name) => convenience.includes(name))
    .map(
      (name) =>
        `${where}: a runtime load of core for '${name}', a convenience twin. Use its \`…Project\` twin, or import it statically under a reasoned opt-out.`,
    );
}

/**
 * What the syntax tree tells about a file: a namespace import or `export *`
 * of core, a runtime load of core, commander's `parse()`, and opt-out
 * comments that are not a reasoned next-line disable on a one-name import of
 * a twin. Returns the opt-out lines too, to judge oxlint's unused reports:
 * those on a core import, and the `no-restricted-imports` ones on another
 * module's import, which only the repo's own lint can say are still used.
 */
function readTree(
  file: string,
  convenience: string[],
): { problems: string[]; optOutLines: Set<number>; otherOptOutLines: Set<number> } {
  const problems: string[] = [];
  const optOutLines = new Set<number>();
  const otherOptOutLines = new Set<number>();
  const { program, comments } = parseFile(file);
  const at = (n: Node) => `${file}:${lineOf(n)}`;
  // Every declaration, also two on one line: a line can hold more than one.
  const coreDeclarations: Node[] = [];
  const parents = new Map<Node, Node | null>();
  walk(program, (n, parent) => parents.set(n, parent));
  walk(program, (n) => {
    const declaration =
      n.type === "ImportDeclaration" ||
      n.type === "ExportNamedDeclaration" ||
      n.type === "ExportAllDeclaration";
    const reach = declaration ? coreReach(file, literalString(n.source)) : undefined;
    if (reach?.alias) problems.push(aliasProblem(at(n), literalString(n.source) as string));
    const fromCore = reach?.to === "entry" && !reach.alias;
    if (fromCore) coreDeclarations.push(n);
    if (fromCore && n.type === "ExportAllDeclaration") {
      problems.push(
        `${at(n)}: \`export *\` from core is refused at a consumer boundary: the twin check cannot see which names it passes on.`,
      );
    }
    if (fromCore) {
      for (const s of (n.specifiers as Node[] | undefined) ?? []) {
        if (s.type === "ImportNamespaceSpecifier" || s.type === "ExportNamespaceSpecifier") {
          problems.push(
            `${at(n)}: a namespace import of core is refused at a consumer boundary: the twin check cannot see which names it uses. Import the names.`,
          );
        }
      }
    }
    const isRequire =
      n.type === "CallExpression" &&
      (n.callee as Node).type === "Identifier" &&
      (n.callee as Node).name === "require";
    if (n.type === "ImportExpression" || isRequire) {
      const argument = n.type === "ImportExpression" ? n.source : (n.arguments as Node[])[0];
      // A computed specifier (a locale file, a code-split chunk, a file URL)
      // names no module this can read; it is let through (a stated limit).
      const specifier = literalString(argument);
      const loaded = coreReach(file, specifier);
      if (loaded?.alias) {
        problems.push(aliasProblem(at(n), specifier as string));
      } else if (loaded?.to === "entry") {
        problems.push(...lazyCoreProblems(n, parents, convenience, at(n)));
      } else if (loaded?.to === "source") {
        problems.push(`${at(n)}: a runtime load of ${specifier}, a path into core's source`);
      }
    }
    if (n.type === "TSImportEqualsDeclaration") {
      const reference = n.moduleReference as Node;
      const specifier =
        reference.type === "TSExternalModuleReference"
          ? literalString(reference.expression)
          : undefined;
      const required = coreReach(file, specifier);
      if (required?.alias) problems.push(aliasProblem(at(n), specifier as string));
      else if (required?.to === "entry" || required?.to === "source") {
        problems.push(`${at(n)}: import = require() of ${CORE}`);
      }
    }
  });

  const commander = commanderNames(program);
  if (commander.size > 0) {
    walk(program, (n) => {
      if (n.type !== "CallExpression" && n.type !== "OptionalCallExpression") return;
      const callee = n.callee as Node;
      if (callee.type !== "MemberExpression" && callee.type !== "OptionalMemberExpression") return;
      const property = callee.computed
        ? literalString(callee.property)
        : ((callee.property as Node).name as string);
      if (property !== "parse") return;
      const root = rootName(callee.object as Node);
      if (root !== undefined && commander.has(root)) {
        problems.push(`${at(n)}: commander's parse(), not parseAsync()`);
      }
    });
  }

  // Only an opt-out that can silence this check on a core import is judged
  // here: a `no-restricted-imports` disable above another import serves the
  // repo's own rules for that package (the app's and e2e's), and is theirs.
  const coreImports = coreDeclarations.map((n) => ({
    start: lineOf(n),
    from: n.start as number,
    to: n.end as number,
    node: n,
  }));
  // Every import or re-export from any module, to tell an opt-out left above
  // a deleted import from one that serves the repo's rule for another module.
  const anyImports: [number, number][] = [];
  walk(program, (n) => {
    const isImport =
      n.type === "ImportDeclaration" ||
      n.type === "ExportAllDeclaration" ||
      (n.type === "ExportNamedDeclaration" && n.source);
    if (isImport) anyImports.push([n.start as number, n.end as number]);
  });
  const overlaps = (d: Directive, [from, to]: [number, number]) => from < d.to && d.from < to;
  for (const d of directivesOf(comments, readFileSync(file, "utf8"))) {
    if (!silencesImports(d)) continue;
    const covered = coreImports.filter((r) => overlaps(d, [r.from, r.to]));
    const where = `${file}:${d.line}`;
    if (covered.length === 0) {
      // A block disable that covers no core import (closed by an enable
      // before the next one, or with none after it) is not this check's. A
      // `no-restricted-imports` line disable on a line that imports nothing
      // silences nothing in any config: its import was deleted.
      if (d.kind === "disable" || d.rules.length === 0) continue;
      if (!anyImports.some((range) => overlaps(d, range))) {
        problems.push(
          `${where}: this no-restricted-imports opt-out sits on no import; the import it served is gone, so remove it.`,
        );
      } else {
        otherOptOutLines.add(d.line);
      }
      continue;
    }
    optOutLines.add(d.line);
    if (d.rules.length === 0) {
      problems.push(
        `${where}: name the rule (\`oxlint-disable-next-line no-restricted-imports -- <reason>\`): a disable with no rule silences every rule of the repo's lint on that line.`,
      );
      continue;
    }
    if (d.reason === "") {
      problems.push(
        `${where}: a disable comment that can silence no-restricted-imports on a core import gives no reason after " -- "`,
      );
      continue;
    }
    if (d.kind !== "disable-next-line" || covered.some((r) => r.start !== d.line + 1)) {
      problems.push(
        `${where}: opt out with \`oxlint-disable-next-line no-restricted-imports -- <reason>\` on the line above the import, not \`${d.kind}\` inside or around it, so each twin carries its own reason.`,
      );
      continue;
    }
    if (covered.length > 1) {
      problems.push(
        `${where}: this opt-out covers ${covered.length} imports from core on the next line, and silences them all under one reason. Put each twin on a line of its own, under its own opt-out.`,
      );
      continue;
    }
    const names = ((covered[0].node.specifiers as Node[] | undefined) ?? []).map((spec) => {
      const imported = (spec.imported ?? spec.local) as Node;
      return (imported.name ?? imported.value) as string;
    });
    if (names.length !== 1 || !convenience.includes(names[0])) {
      problems.push(
        `${where}: an opt-out must sit above an import of exactly one convenience twin from core, so a twin added to that import later needs its own reason.`,
      );
    }
  }
  return { problems, optOutLines, otherOptOutLines };
}

interface OxlintReport {
  diagnostics: {
    message: string;
    help?: string;
    code?: string;
    filename: string;
    labels?: { span: { line: number } }[];
  }[];
  number_of_files: number;
}

/**
 * Every way `files` (paths relative to `cwd`) reach a convenience twin of
 * core, or opt out of the check without a reason that still applies.
 */
/** Run oxlint with one config over files, with unused directives reported. */
function runOxlint(cwd: string, configPath: string, files: string[]): OxlintReport {
  const run = spawnSync(
    OXLINT,
    ["-c", configPath, "-f", "json", "--no-ignore", "--report-unused-disable-directives", ...files],
    { cwd, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  if (run.error) throw run.error;
  let report: OxlintReport;
  try {
    report = JSON.parse(run.stdout) as OxlintReport;
  } catch {
    throw new Error(
      `oxlint exited ${run.status} without a JSON report:\nstdout:\n${run.stdout}\nstderr:\n${run.stderr}`,
    );
  }
  // Every file was read: a run that skipped files would also report nothing.
  if (report.number_of_files !== files.length) {
    throw new Error(`oxlint read ${report.number_of_files} of ${files.length} files`);
  }
  return report;
}

export function principledApiProblems(
  cwd: string,
  files: string[],
  convenience: string[],
  /** The repo's own lint config, which may restrict other modules' imports. */
  repoConfig = join(ROOT, ".oxlintrc.json"),
): string[] {
  const message =
    "A consumer of karasu uses the principled twin (`…Project`), which resolves imports (TPL-239). If this site really reads one text, put the name on an import of its own under `// oxlint-disable-next-line no-restricted-imports -- <reason>`.";
  const config = {
    plugins: [],
    categories: Object.fromEntries(
      ["correctness", "suspicious", "pedantic", "perf", "style", "restriction", "nursery"].map(
        (c) => [c, "off"],
      ),
    ),
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [{ name: CORE, importNames: convenience, message }],
          patterns: [
            { regex: CORE_ENTRY_PATH.source, importNames: convenience, message },
            {
              group: [
                "**/core/src/**",
                "!**/core/src/",
                "!**/core/src/index",
                "!**/core/src/index.ts",
                "!**/core/src/index.js",
              ],
              message: `Import core through ${CORE} (or its entry file), so the TPL-239 check can read which API it uses.`,
            },
          ],
        },
      ],
    },
  };
  const work = mkdtempSync(join(tmpdir(), "karasu-principled-api-"));
  try {
    const configPath = join(work, "oxlintrc.json");
    writeFileSync(configPath, JSON.stringify(config));
    const report = runOxlint(cwd, configPath, files);
    const problems: string[] = [];
    const trees = new Map(files.map((f) => [f, readTree(resolve(cwd, f), convenience)]));
    for (const d of report.diagnostics) {
      const line = d.labels?.[0]?.span.line ?? 0;
      const tree = trees.get(d.filename);
      if (d.message.startsWith("Unused ")) {
        // Only an opt-out of this rule is judged here: the config enables no
        // other rule, so any other directive reads as unused in this run.
        if (tree?.optOutLines.has(line)) {
          problems.push(
            `${d.filename}:${line}: this opt-out silences nothing; the site no longer imports a twin, so remove it.`,
          );
        }
        continue;
      }
      // A namespace import is reported by readTree with its own message.
      if (d.message.startsWith("* import is invalid")) continue;
      problems.push(`${d.filename}:${line}: ${d.message} ${d.help ?? ""}`.trim());
    }
    for (const [file, tree] of trees) {
      problems.push(...tree.problems.map((p) => p.replace(resolve(cwd, file), file)));
    }
    // An opt-out of no-restricted-imports above another module's import may
    // serve the repo's own rule for that module: it is stale only when the
    // repo's lint, too, says it silences nothing (its core import was deleted
    // and another import moved up under it).
    const others = files.filter((f) => (trees.get(f)?.otherOptOutLines.size ?? 0) > 0);
    if (others.length > 0) {
      for (const d of runOxlint(cwd, repoConfig, others).diagnostics) {
        const line = d.labels?.[0]?.span.line ?? 0;
        if (d.message.startsWith("Unused ") && trees.get(d.filename)?.otherOptOutLines.has(line)) {
          problems.push(
            `${d.filename}:${line}: this no-restricted-imports opt-out silences nothing, here or in the repo's lint; the import it served is gone, so remove it.`,
          );
        }
      }
    }
    return problems;
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
}
