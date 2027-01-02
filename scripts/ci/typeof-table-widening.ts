// What `typeof-table-widening.test.ts` checks, kept apart so the test holds
// only the policy and its probes (TPL-3589).
//
// A type read off a value with `typeof` is the value's declared type. When the
// declaration fixes that type (an annotation `const T: X[] = …`, a cast
// `… as X[]`, or `let` / `var`, which widen literals), `typeof T` is the
// declared type and says nothing about what the table holds. A contract built
// on it (`Equal<(typeof T)[number]["kind"], Kind>`) then holds for any table,
// which is how #3589 let a missing fixture through.
//
// So the rule is about the reader, not a list of tables: every `typeof` in
// TypeScript source is resolved to the declaration it names (in the same
// file, through relative imports and tsconfig `paths` aliases, through the
// workspace packages' entry files and their re-exports), and that
// declaration must not fix its type.
// `unique symbol` and ambient `declare` declarations can only be written with
// an annotation, so they pass.

import { existsSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { type Node, ROOT, lineOf, moduleTarget, parseFile, walk } from "./source-ast.js";

/** Where a workspace package's own entry lives, by package name. */
const WORKSPACE_ENTRIES: Record<string, string> = {
  "@karasu-tools/core": "packages/core/src/index.ts",
  "@karasu-tools/i18n": "packages/i18n/src/index.ts",
};

/** A `typeof` whose declaration fixes its type. */
export interface WidenedRead {
  /** `file:line` of the `typeof`. */
  at: string;
  /** The name read, as written. */
  name: string;
  /** `file:line` of the declaration, and why its type is fixed. */
  declaration: string;
  reason: string;
}

/**
 * The failure line for one read: where, why the contract is empty, and the
 * two ways out.
 */
export function describeWidened(w: WidenedRead): string {
  return (
    `${w.at}: typeof ${w.name} reads ${w.declaration}, where ${w.reason}, so the contract ` +
    "it builds is the fixed type, not what the table lists. Either name the element type " +
    "the contract needs instead of reading it off the table, or keep the table's literals " +
    "and check them with `satisfies` (`const T = [...] as const satisfies readonly Row[]`)" +
    (w.reason.includes("widens") ? ", declared with `const`." : ".")
  );
}

export type Verdict =
  | { kind: "literal" }
  | { kind: "fixed"; at: string; reason: string }
  | { kind: "module"; file: string }
  | { kind: "outside" };

interface Binding {
  node: Node;
  /** The VariableDeclaration around a VariableDeclarator, for its `kind`. */
  declaration?: Node;
  role: "variable" | "import" | "other";
  source?: string;
  imported?: string;
  /** The node whose extent the name is visible in (block, function, Program). */
  scope: Node;
}

const FUNCTION_TYPES = new Set([
  "FunctionDeclaration",
  "FunctionExpression",
  "ArrowFunctionExpression",
  "ObjectMethod",
  "ClassMethod",
  "ClassPrivateMethod",
  "TSDeclareFunction",
  "TSDeclareMethod",
]);
/** Nodes a `let`, `const`, `class` or function declaration is scoped to. */
const BLOCK_TYPES = new Set([
  "Program",
  "BlockStatement",
  "StaticBlock",
  "SwitchStatement",
  "ForStatement",
  "ForInStatement",
  "ForOfStatement",
  "TSModuleBlock",
  ...FUNCTION_TYPES,
]);
/** Nodes a `var` is scoped to. */
const VAR_TYPES = new Set(["Program", "StaticBlock", "TSModuleBlock", ...FUNCTION_TYPES]);

const bindingsCache = new Map<string, Map<string, Binding[]>>();

/** Every name a file declares, in any scope, with its declaring node. */
function bindingsOf(file: string): Map<string, Binding[]> {
  const cached = bindingsCache.get(file);
  if (cached) return cached;
  const out = new Map<string, Binding[]>();
  const program = parseFile(file).program;
  const parents = new Map<Node, Node | null>();
  walk(program, (n, parent) => parents.set(n, parent));
  /** The nearest node above `from` (itself included) of one of `types`. */
  const enclosing = (from: Node | null | undefined, types: Set<string>): Node => {
    let current = from ?? null;
    while (current && !types.has(current.type)) current = parents.get(current) ?? null;
    return current ?? program;
  };
  const add = (name: string, binding: Binding) => {
    const list = out.get(name) ?? [];
    list.push(binding);
    out.set(name, list);
  };
  /**
   * The names a pattern declares, and only those: a default value
   * (`x = T.length`), a computed key or a type annotation inside it is read,
   * not declared. A pattern of a kind this does not know throws.
   */
  const addPattern = (pattern: Node, role: Binding["role"], scope: Node): void => {
    switch (pattern.type) {
      case "Identifier":
        add(pattern.name as string, { node: pattern, role, scope });
        return;
      case "ObjectPattern":
        for (const property of pattern.properties as Node[]) {
          addPattern(
            (property.type === "RestElement" ? property : property.value) as Node,
            role,
            scope,
          );
        }
        return;
      case "ArrayPattern":
        for (const element of pattern.elements as (Node | null)[]) {
          if (element) addPattern(element, role, scope);
        }
        return;
      case "RestElement":
        addPattern(pattern.argument as Node, role, scope);
        return;
      case "AssignmentPattern":
        addPattern(pattern.left as Node, role, scope);
        return;
      // `constructor(private x: T)` declares the parameter `x`, as well as a field.
      case "TSParameterProperty":
        addPattern(pattern.parameter as Node, role, scope);
        return;
      default:
        throw new Error(
          `${file}:${lineOf(pattern)}: a binding pattern of type ${pattern.type}, which this scan does not know`,
        );
    }
  };
  walk(program, (n, parent) => {
    switch (n.type) {
      case "VariableDeclarator": {
        const id = n.id as Node;
        const scope =
          parent?.kind === "var"
            ? enclosing(parents.get(parent), VAR_TYPES)
            : enclosing(parents.get(parent as Node), BLOCK_TYPES);
        if (id.type === "Identifier") {
          add(id.name as string, {
            node: n,
            declaration: parent ?? undefined,
            role: "variable",
            scope,
          });
        } else {
          // A destructured binding takes its type from the value it reads.
          addPattern(id, "other", scope);
        }
        break;
      }
      case "ImportSpecifier":
      case "ImportDefaultSpecifier":
      case "ImportNamespaceSpecifier": {
        const imported =
          n.type === "ImportSpecifier"
            ? (((n.imported as Node).name ?? (n.imported as Node).value) as string)
            : n.type === "ImportDefaultSpecifier"
              ? "default"
              : "*";
        add((n.local as Node).name as string, {
          node: n,
          role: "import",
          source: ((parent as Node).source as Node).value as string,
          imported,
          scope: program,
        });
        break;
      }
      case "FunctionDeclaration":
      case "TSDeclareFunction":
      case "ClassDeclaration":
      case "TSEnumDeclaration":
      case "TSModuleDeclaration":
        if (n.id && (n.id as Node).type === "Identifier") {
          add((n.id as Node).name as string, {
            node: n,
            role: "other",
            scope: enclosing(parent, BLOCK_TYPES),
          });
        }
        break;
      case "FunctionExpression":
      case "ArrowFunctionExpression":
      case "ObjectMethod":
      case "ClassMethod":
      case "ClassPrivateMethod":
      case "TSDeclareMethod":
        for (const param of n.params as Node[]) addPattern(param, "other", n);
        if (n.type === "FunctionExpression" && n.id) {
          add((n.id as Node).name as string, { node: n, role: "other", scope: n });
        }
        break;
      case "CatchClause":
        if (n.param) addPattern(n.param as Node, "other", n);
        break;
      default:
        break;
    }
    if (n.type === "FunctionDeclaration" || n.type === "TSDeclareFunction") {
      for (const param of n.params as Node[]) addPattern(param, "other", n);
    }
  });
  bindingsCache.set(file, out);
  return out;
}

const isTypeScript = (file: string) => /\.[cm]?tsx?$/.test(file) && !file.endsWith(".d.ts");

const isFile = (path: string) => {
  const absolute = resolve(ROOT, path);
  return existsSync(absolute) && statSync(absolute).isFile();
};

/**
 * The repo file a specifier names from `file`, or "outside" for a dependency
 * or a file that is not a script.
 * A tsconfig `paths` alias is followed like a relative path; a specifier that
 * is neither a path nor an installed package throws (`moduleTarget`).
 */
function resolveModule(file: string, specifier: string): string | "outside" {
  if (specifier in WORKSPACE_ENTRIES) return WORKSPACE_ENTRIES[specifier];
  if (specifier.startsWith("@karasu-tools/") || specifier.startsWith("karasu")) {
    throw new Error(
      `${file}: a typeof reads a binding from ${specifier}, a workspace package this scan ` +
        "has no entry for. Add it to WORKSPACE_ENTRIES in scripts/ci/typeof-table-widening.ts.",
    );
  }
  const target = moduleTarget(file, specifier);
  if (target.kind === "package") return "outside";
  const candidates = target.bases.flatMap((base) => {
    const stem = base.replace(/\.(js|jsx|mjs|cjs|ts|tsx|mts|cts)$/, "");
    return [
      base,
      `${stem}.ts`,
      `${stem}.tsx`,
      `${stem}.mts`,
      `${stem}.cts`,
      `${stem}.d.ts`,
      join(base, "index.ts"),
      join(base, "index.tsx"),
    ];
  });
  for (const candidate of candidates) {
    if (/\.[cm]?[jt]sx?$/.test(candidate) && existsSync(resolve(ROOT, candidate))) return candidate;
  }
  // A file that is not a script (JSON, a CSS module, an image) has no
  // declaration that could annotate a table: its type is the bundler's or
  // TypeScript's own reading of the file.
  if (target.bases.some((base) => isFile(base) && !/\.[cm]?[jt]sx?$/.test(base))) return "outside";
  throw new Error(
    `${file}: cannot find the file ${specifier} names (tried ${candidates.join(", ")}).`,
  );
}

/** The declaration a module exports as `name`. */
function resolveExport(file: string, name: string, seen: Set<string>): Verdict {
  const key = `${file}#${name}`;
  if (seen.has(key)) return { kind: "literal" };
  seen.add(key);
  if (file.endsWith(".d.ts") || !/\.[cm]?tsx?$/.test(file)) return { kind: "outside" };
  const program = parseFile(file).program;
  const starSources: string[] = [];
  for (const statement of program.body as Node[]) {
    if (statement.type === "ExportNamedDeclaration") {
      const declaration = statement.declaration as Node | null;
      if (declaration) {
        const names: string[] = [];
        if (declaration.type === "VariableDeclaration") {
          for (const d of declaration.declarations as Node[]) {
            if ((d.id as Node).type === "Identifier") names.push((d.id as Node).name as string);
          }
        } else if (declaration.id) {
          names.push((declaration.id as Node).name as string);
        }
        if (names.includes(name)) return resolveLocal(file, name, seen);
        continue;
      }
      for (const specifier of statement.specifiers as Node[]) {
        const exported = specifier.exported as Node;
        const exportedName = (exported.name ?? exported.value) as string;
        if (exportedName !== name) continue;
        if (specifier.type === "ExportNamespaceSpecifier") {
          const target = resolveModule(file, (statement.source as Node).value as string);
          return target === "outside" ? { kind: "outside" } : { kind: "module", file: target };
        }
        const local = specifier.local as Node;
        const localName = (local.name ?? local.value) as string;
        if (statement.source) {
          const target = resolveModule(file, (statement.source as Node).value as string);
          return target === "outside"
            ? { kind: "outside" }
            : resolveExport(target, localName, seen);
        }
        return resolveLocal(file, localName, seen);
      }
    } else if (statement.type === "ExportDefaultDeclaration" && name === "default") {
      const declaration = statement.declaration as Node;
      if (declaration.type === "Identifier")
        return resolveLocal(file, declaration.name as string, seen);
      return initVerdict(file, declaration, seen);
    } else if (statement.type === "ExportAllDeclaration" && !statement.exported) {
      starSources.push((statement.source as Node).value as string);
    }
  }
  for (const source of starSources) {
    const target = resolveModule(file, source);
    if (target === "outside") continue;
    if (exportsName(target, name, new Set())) return resolveExport(target, name, seen);
  }
  throw new Error(`${file} does not export ${name}, which a typeof elsewhere reads.`);
}

/** Whether a module exports `name` at all (to pick among `export *` sources). */
function exportsName(file: string, name: string, seen: Set<string>): boolean {
  if (seen.has(file)) return false;
  seen.add(file);
  if (file.endsWith(".d.ts") || !/\.[cm]?tsx?$/.test(file)) return false;
  for (const statement of parseFile(file).program.body as Node[]) {
    if (statement.type === "ExportNamedDeclaration") {
      const declaration = statement.declaration as Node | null;
      if (declaration?.type === "VariableDeclaration") {
        for (const d of declaration.declarations as Node[]) {
          if ((d.id as Node).name === name) return true;
        }
      } else if (declaration && (declaration.id as Node | undefined)?.name === name) {
        return true;
      }
      for (const specifier of (statement.specifiers as Node[]) ?? []) {
        const exported = specifier.exported as Node;
        if ((exported.name ?? exported.value) === name) return true;
      }
    } else if (statement.type === "ExportAllDeclaration" && !statement.exported) {
      const target = resolveModule(file, (statement.source as Node).value as string);
      if (target !== "outside" && exportsName(target, name, seen)) return true;
    }
  }
  return false;
}

/** Strip what does not change the type a value is declared with. */
function unwrapInit(node: Node): Node {
  let current = node;
  for (;;) {
    if (current.type === "ParenthesizedExpression") current = current.expression as Node;
    else if (current.type === "TSSatisfiesExpression") current = current.expression as Node;
    else if (current.type === "TSNonNullExpression") current = current.expression as Node;
    else return current;
  }
}

const isConstAssertion = (type: Node) =>
  type.type === "TSTypeReference" &&
  (type.typeName as Node).type === "Identifier" &&
  (type.typeName as Node).name === "const";

/** What a declaration's initializer does to the type `typeof` reads. */
function initVerdict(file: string, init: Node, seen: Set<string>): Verdict {
  const inner = unwrapInit(init);
  if (inner.type === "TSAsExpression" && !isConstAssertion(inner.typeAnnotation as Node)) {
    return {
      kind: "fixed",
      at: `${file}:${lineOf(inner)}`,
      reason: "a cast (`as`) fixes its type",
    };
  }
  if (inner.type === "TSTypeAssertion") {
    return {
      kind: "fixed",
      at: `${file}:${lineOf(inner)}`,
      reason: "a cast (`<T>`) fixes its type",
    };
  }
  if (inner.type === "TSAsExpression") return initVerdict(file, inner.expression as Node, seen);
  // `const B = A` has A's type, so an alias of a fixed table is fixed too.
  if (inner.type === "Identifier") {
    return resolveLocal(file, inner.name as string, seen, inner.start as number);
  }
  return { kind: "literal" };
}

/**
 * What `name`, read at offset `at` in `file`, resolves to: the binding of the
 * innermost scope around `at` (module scope when `at` is undefined, as for an
 * export). A name declared twice in one scope (overloads, a namespace merged
 * with a function) holds the stricter answer. A local resolution already in
 * progress (`const a = b; const b = a;`) is not followed again.
 */
function resolveLocal(file: string, name: string, seen: Set<string>, at?: number): Verdict {
  const all = bindingsOf(file).get(name) ?? [];
  const visible = all.filter((b) =>
    at === undefined
      ? b.scope.type === "Program"
      : (b.scope.start as number) <= at && at < (b.scope.end as number),
  );
  // Not declared here: a global (`typeof window`), whose declaration is ambient.
  if (visible.length === 0) return { kind: "outside" };
  const innermost = Math.max(...visible.map((b) => b.scope.start as number));
  const verdicts = visible
    .filter((b) => (b.scope.start as number) === innermost)
    .map((b) => {
      const key = `local:${file}#${name}@${b.node.start as number}`;
      if (seen.has(key)) return { kind: "literal" } as Verdict;
      seen.add(key);
      try {
        return bindingVerdict(file, b, seen);
      } finally {
        seen.delete(key);
      }
    });
  return verdicts.find((v) => v.kind === "fixed") ?? verdicts[0];
}

function bindingVerdict(file: string, binding: Binding, seen: Set<string>): Verdict {
  const { node } = binding;
  if (binding.role === "import") {
    const target = resolveModule(file, binding.source as string);
    if (target === "outside") return { kind: "outside" };
    if (binding.imported === "*") return { kind: "module", file: target };
    return resolveExport(target, binding.imported as string, seen);
  }
  if (binding.role === "other") return { kind: "literal" };
  const declaration = binding.declaration as Node;
  if (declaration.declare) return { kind: "outside" };
  const id = node.id as Node;
  const annotation = id.typeAnnotation as Node | undefined;
  if (annotation) {
    const type = annotation.typeAnnotation as Node;
    if (type.type === "TSTypeOperator" && type.operator === "unique") return { kind: "literal" };
    return {
      kind: "fixed",
      at: `${file}:${lineOf(node)}`,
      reason: "a type annotation fixes its type",
    };
  }
  if (declaration.kind !== "const" && declaration.kind !== "using") {
    return {
      kind: "fixed",
      at: `${file}:${lineOf(node)}`,
      reason: `\`${declaration.kind as string}\` widens its literals`,
    };
  }
  return node.init ? initVerdict(file, node.init as Node, seen) : { kind: "literal" };
}

/** The leftmost name of `a.b.c`, and the rest. */
function splitQualified(node: Node): { root: Node; path: string[] } {
  const path: string[] = [];
  let current = node;
  while (current.type === "TSQualifiedName") {
    path.unshift((current.right as Node).name as string);
    current = current.left as Node;
  }
  return { root: current, path };
}

/** Follow `ns.X` into the module `ns` names. */
function followPath(verdict: Verdict, path: string[], seen: Set<string>): Verdict {
  let current = verdict;
  for (const part of path) {
    if (current.kind !== "module") return current;
    current = resolveExport(current.file, part, seen);
  }
  return current;
}

const unwrapType = (node: Node): Node =>
  node.type === "TSParenthesizedType" ? unwrapType(node.typeAnnotation as Node) : node;

/** vitest's type assertions: their type arguments are compared, not transformed. */
const VITEST_TYPE_ASSERTIONS = new Set(["expectTypeOf", "assertType"]);

/**
 * Whether `name`, as a type read in `file`, is a type-level assertion helper:
 * a type alias whose body is a conditional type (`Equal<A, B>`, `IsUnion<T>`),
 * declared in the file or imported from a repo file. A utility type of the
 * language (`Partial`, `Pick`, `ReturnType`, `Record`) is not: its argument
 * is reshaped, not compared, so a type read through it is not a contract.
 */
const typeAliasCache = new Map<string, Map<string, boolean>>();

/** Each type alias a file declares, and whether its body is a conditional type. */
function typeAliasesOf(file: string): Map<string, boolean> {
  const cached = typeAliasCache.get(file);
  if (cached) return cached;
  const out = new Map<string, boolean>();
  walk(parseFile(file).program, (n) => {
    if (n.type === "TSTypeAliasDeclaration" && !out.has((n.id as Node).name as string)) {
      out.set(
        (n.id as Node).name as string,
        unwrapType(n.typeAnnotation as Node).type === "TSConditionalType",
      );
    }
  });
  typeAliasCache.set(file, out);
  return out;
}

/** The repo file a specifier names, or undefined when the scan cannot follow it. */
function followModule(file: string, specifier: string): string | undefined {
  try {
    const target = resolveModule(file, specifier);
    return target === "outside" ? undefined : target;
  } catch (error) {
    if ((error as Error).name === "TsconfigError") throw error;
    return undefined;
  }
}

/**
 * Whether `name`, as a type read in `file` or exported by it, is an assertion
 * helper: an alias declared there, an import of one, or a re-export of one
 * (`export type { Same } from`, `export { Same as Eq } from`, `export * from`).
 * Looking for a helper must not fail on a module the scan has no entry for
 * (`Payload<…>` from an app subpath): such a type is just not a helper. Only
 * a `typeof` that needs the module fails loud, in `resolveExport`.
 */
function isAssertionHelper(file: string, name: string, seen = new Set<string>()): boolean {
  const key = `${file}#${name}`;
  if (seen.has(key) || !/\.[cm]?tsx?$/.test(file)) return false;
  seen.add(key);
  const found = typeAliasesOf(file).get(name);
  if (found !== undefined) return found;
  const binding = bindingsOf(file)
    .get(name)
    ?.find((b) => b.role === "import");
  if (binding) {
    if (binding.imported === "*") return false;
    const target = followModule(file, binding.source as string);
    return target !== undefined && isAssertionHelper(target, binding.imported as string, seen);
  }
  const stars: string[] = [];
  for (const statement of parseFile(file).program.body as Node[]) {
    if (statement.type === "ExportAllDeclaration" && !statement.exported) {
      stars.push((statement.source as Node).value as string);
      continue;
    }
    if (statement.type !== "ExportNamedDeclaration" || statement.declaration) continue;
    for (const specifier of (statement.specifiers as Node[]) ?? []) {
      const exported = specifier.exported as Node;
      if ((exported.name ?? exported.value) !== name) continue;
      if (specifier.type !== "ExportSpecifier") return false;
      const local = specifier.local as Node;
      const localName = (local.name ?? local.value) as string;
      if (!statement.source) return localName !== name && isAssertionHelper(file, localName, seen);
      const target = followModule(file, (statement.source as Node).value as string);
      return target !== undefined && isAssertionHelper(target, localName, seen);
    }
  }
  return stars.some((source) => {
    const target = followModule(file, source);
    return target !== undefined && isAssertionHelper(target, name, seen);
  });
}

/**
 * Whether a call's type arguments are a vitest type assertion's, by binding:
 * `expectTypeOf` / `assertType` imported from vitest under any name, read off
 * a namespace import of vitest, or used as vitest's global (no binding in the
 * file), and any matcher chained off one
 * (`expectTypeOf<A>().not.toEqualTypeOf<B>()`).
 */
function isVitestAssertion(file: string, call: Node): boolean {
  const vitestImports = (name: string) =>
    (bindingsOf(file).get(name) ?? []).filter((b) => b.role === "import" && b.source === "vitest");
  const isAssertionName = (name: string) => {
    const bindings = bindingsOf(file).get(name);
    if (bindings === undefined) return VITEST_TYPE_ASSERTIONS.has(name);
    return vitestImports(name).some((b) => VITEST_TYPE_ASSERTIONS.has(b.imported as string));
  };
  let node = call.callee as Node;
  for (;;) {
    if (node.type === "Identifier") return isAssertionName(node.name as string);
    if (node.type === "MemberExpression" || node.type === "OptionalMemberExpression") {
      const object = node.object as Node;
      if (object.type === "Identifier") {
        const property = node.computed ? undefined : ((node.property as Node).name as string);
        const namespace = vitestImports(object.name as string).some((b) => b.imported === "*");
        return (
          (namespace && property !== undefined && VITEST_TYPE_ASSERTIONS.has(property)) ||
          isAssertionName(object.name as string)
        );
      }
      node = object;
    } else if (node.type === "CallExpression" || node.type === "OptionalCallExpression") {
      node = node.callee as Node;
    } else {
      return false;
    }
  }
}

/**
 * The `typeof` reads that a contract can be built on: a part of a value's type
 * (`(typeof T)[number]`, `keyof typeof T`), a type argument of a type-level
 * assertion helper (`Equal<typeof T, …>`, see `isAssertionHelper`) or of
 * vitest's `expectTypeOf` / `assertType` and their matchers, and the same
 * through an alias `type Rows = typeof T` that is then read one of those ways.
 */
function extractingQueries(file: string, program: Node): Set<Node> {
  const direct = new Set<Node>();
  const aliasQuery = new Map<string, Node>();
  const usedAliases = new Set<string>();
  const mark = (type: Node | undefined) => {
    if (!type) return;
    const inner = unwrapType(type);
    if (inner.type === "TSTypeQuery") direct.add(inner);
    else if (inner.type === "TSTypeReference" && (inner.typeName as Node).type === "Identifier") {
      usedAliases.add((inner.typeName as Node).name as string);
    }
  };
  walk(program, (n, parent) => {
    if (n.type === "TSIndexedAccessType") mark(n.objectType as Node);
    else if (n.type === "TSTypeOperator" && n.operator === "keyof") mark(n.typeAnnotation as Node);
    else if (n.type === "TSTypeParameterInstantiation" && parent) {
      const helper =
        parent.type === "TSTypeReference" &&
        (parent.typeName as Node).type === "Identifier" &&
        isAssertionHelper(file, (parent.typeName as Node).name as string);
      const vitest =
        (parent.type === "CallExpression" || parent.type === "OptionalCallExpression") &&
        isVitestAssertion(file, parent);
      if (helper || vitest) for (const param of n.params as Node[]) mark(param);
    } else if (n.type === "TSTypeAliasDeclaration") {
      const inner = unwrapType(n.typeAnnotation as Node);
      if (inner.type === "TSTypeQuery") aliasQuery.set((n.id as Node).name as string, inner);
    }
  });
  for (const alias of usedAliases) {
    const query = aliasQuery.get(alias);
    if (query) direct.add(query);
  }
  return direct;
}

/** Every `typeof` in `files` whose declaration fixes its type. */
export function widenedReads(files: string[]): {
  reads: number;
  extracting: { at: string; name: string; verdict: Verdict["kind"] }[];
  widened: WidenedRead[];
} {
  const widened: WidenedRead[] = [];
  const extractingReads: { at: string; name: string; verdict: Verdict["kind"] }[] = [];
  let reads = 0;
  for (const file of files) {
    if (!isTypeScript(file)) continue;
    const program = parseFile(file).program;
    const extracting = extractingQueries(file, program);
    walk(program, (n) => {
      if (n.type !== "TSTypeQuery") return;
      reads++;
      if (!extracting.has(n)) return;
      const expr = n.exprName as Node;
      let verdict: Verdict;
      let name: string;
      const seen = new Set<string>();
      if (expr.type === "TSImportType") {
        const specifier = (expr.source as Node).value as string;
        const target = resolveModule(file, specifier);
        const qualifier = expr.qualifier as Node | null;
        const { root, path } = qualifier
          ? splitQualified(qualifier)
          : { root: null, path: [] as string[] };
        const names = root ? [(root as Node).name as string, ...path] : [];
        name = `import(${specifier})${names.map((p) => `.${p}`).join("")}`;
        verdict = followPath(
          target === "outside" ? { kind: "outside" } : { kind: "module", file: target },
          names,
          seen,
        );
      } else if (expr.type === "Identifier" || expr.type === "TSQualifiedName") {
        const { root, path } = splitQualified(expr);
        if (root.type !== "Identifier") {
          throw new Error(
            `${file}:${lineOf(n)}: a typeof reads ${root.type}, which this scan does not know`,
          );
        }
        name = [root.name as string, ...path].join(".");
        const rootVerdict = resolveLocal(file, root.name as string, seen, root.start as number);
        // `typeof value.member` reads a member of a value's type, not a table:
        // only a module namespace (`typeof core.TABLE`) is followed.
        if (path.length > 0 && rootVerdict.kind !== "module") return;
        verdict = followPath(rootVerdict, path, seen);
      } else if (expr.type === "ThisExpression") {
        return;
      } else {
        throw new Error(
          `${file}:${lineOf(n)}: a typeof reads ${expr.type}, which this scan does not know`,
        );
      }
      extractingReads.push({ at: `${file}:${lineOf(n)}`, name, verdict: verdict.kind });
      if (verdict.kind === "fixed") {
        widened.push({
          at: `${file}:${lineOf(n)}`,
          name,
          declaration: verdict.at,
          reason: verdict.reason,
        });
      }
    });
  }
  return { reads, extracting: extractingReads, widened };
}
