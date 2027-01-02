import { resolve } from "node:path";
import { buildAllViewsSvgProject, Parser } from "@karasu-tools/core";
import type { Diagnostic } from "@karasu-tools/core";
import { NodeFileSystemProvider } from "./node-fs.js";

/** The project on disk with the text of one file replaced. */
class WithFile extends NodeFileSystemProvider {
  constructor(
    private readonly path: string,
    private readonly text: string,
  ) {
    super();
  }
  override async readFile(path: string): Promise<string> {
    return resolve(path) === this.path ? this.text : super.readFile(path);
  }
  override async exists(path: string): Promise<boolean> {
    return resolve(path) === this.path || super.exists(path);
  }
}

/**
 * The errors `karasu check` would report on `path` holding `after`, that it does
 * not report on it holding `before`. Two texts that are each right can be wrong
 * together, and an error the file already had is not this edit's.
 */
export async function newErrors(
  path: string,
  before: string,
  after: string,
): Promise<Diagnostic[]> {
  const found = await errorsOf(path, after);
  if (found.length === 0) return [];
  const had = new Map<string, number>();
  for (const { key } of await errorsOf(path, before)) had.set(key, (had.get(key) ?? 0) + 1);
  return found.flatMap(({ key, error }) => {
    const left = had.get(key) ?? 0;
    had.set(key, left - 1);
    return left > 0 ? [] : [error];
  });
}

async function errorsOf(path: string, text: string): Promise<{ key: string; error: Diagnostic }[]> {
  const fs = new WithFile(path, text);
  const { diagnostics } = await buildAllViewsSvgProject(path, fs);
  const declarations = new Map<string, Declaration[]>();
  const found = [];
  for (const error of diagnostics) {
    if (error.severity !== "error") continue;
    const file = resolve(error.loc?.file ?? path);
    let known = declarations.get(file);
    if (!known) {
      known = (await fs.exists(file)) ? declarationsOf(await fs.readFile(file)) : [];
      declarations.set(file, known);
    }
    // Not the line: it moves with every edit above it. The parameters often name
    // only an id, which several places can share, so the declaration counts too.
    const place = error.loc ? enclosing(known, error.loc.start.offset) : [];
    found.push({ key: JSON.stringify([error.code, error.params, file, place]), error });
  }
  return found;
}

interface Declaration {
  id: string;
  loc: { start: { offset: number }; end: { offset: number } };
  children?: readonly Declaration[];
  nodes?: readonly Declaration[];
  teams?: readonly Declaration[];
  boundaries?: readonly Declaration[];
}

function declarationsOf(source: string): Declaration[] {
  const file = Parser.parse(source).value;
  return Object.values(file)
    .filter((v): v is Declaration[] => Array.isArray(v))
    .flat()
    .filter((d) => typeof d.id === "string");
}

/** The ids from the top-level declaration down to the innermost one around `offset`. */
function enclosing(declarations: readonly Declaration[], offset: number): string[] {
  const around = declarations.find(
    (d) => d.loc.start.offset <= offset && offset <= d.loc.end.offset,
  );
  if (!around) return [];
  const { children = [], nodes = [], teams = [], boundaries = [] } = around;
  return [around.id, ...enclosing([...children, ...nodes, ...teams, ...boundaries], offset)];
}
