/**
 * What the argument of a `url()` names (#4501). Decided by its text alone, so that every
 * surface, the language server included, gives one answer: no file is looked for, and the
 * registered icons are not asked.
 */
export type UrlArgument =
  /** `data:…`, a picture written into the sheet. */
  | { kind: "data" }
  /** An address with a scheme, or `//host/…`. It is never fetched. */
  | { kind: "remote" }
  /** An SVG file of the project, as a path relative to the sheet. */
  | { kind: "file"; path: string }
  /** An SVG file named from the root of a disk, which no other machine has there. */
  | { kind: "absolute-file" }
  /** A registered icon. */
  | { kind: "name"; name: string };

export function classifyUrlArgument(argument: string): UrlArgument {
  if (/^data:/i.test(argument)) return { kind: "data" };
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(argument)) return { kind: "remote" };
  if (!/\.svg$/i.test(argument)) return { kind: "name", name: argument };
  return argument.startsWith("/") ? { kind: "absolute-file" } : { kind: "file", path: argument };
}
