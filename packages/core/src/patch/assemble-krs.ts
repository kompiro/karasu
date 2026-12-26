import { Lexer } from "../lexer/lexer.js";
import { Parser } from "../parser/parser.js";
import type { KrsNode } from "../types/ast.js";
import { TokenType, type Token } from "../types/tokens.js";
import { declarationEnd } from "./declaration-end.js";

/**
 * Puts each part (one or more top-level `domain` blocks) in the place of the
 * domain with the same id in `krs`. An agent that writes a long model one
 * domain at a time sends an outline and the parts; the MCP server and its
 * diagram both put them together with this (#4331).
 *
 * Only domains are matched, so a service of the same id stays as it is.
 *
 * @throws rather than lose text: when `krs` or a part leaves a block or a list
 * open, so that where a node ends is a guess; when a part has no top-level domain, holds
 * anything else beside its domains, repeats a domain of another part, or names
 * one that `krs` does not declare exactly once.
 */
export function assembleKrs(krs: string, parts: readonly string[] = []): string {
  let model = krs;
  const placed = new Set<string>();
  if (parts.length > 0) refuseUnclosed("krs", krs);
  parts.forEach((part, i) => {
    refuseUnclosed(`parts[${i}]`, part);
    const { domains } = Parser.parse(part).value;
    if (domains.length === 0) {
      throw new Error(`parts[${i}] has no top-level domain block`);
    }
    const stray = textBeside(part, domains);
    if (stray !== null) {
      throw new Error(
        `parts[${i}] holds more than domain blocks, at "${stray}". Put edges, imports and other nodes in krs.`,
      );
    }
    for (const domain of domains) {
      if (placed.has(domain.id)) {
        throw new Error(`parts[${i}]: domain ${domain.id} is in parts twice. Send it once.`);
      }
      placed.add(domain.id);
      const places = domainsNamed(model, domain.id);
      if (places.length === 0) {
        throw new Error(
          `parts[${i}]: domain ${domain.id} is not in krs. Declare it there first, inside its service.`,
        );
      }
      if (places.length > 1) {
        throw new Error(
          `parts[${i}]: krs declares domain ${domain.id} ${places.length} times, so the part has no one place. Write it out in krs instead.`,
        );
      }
      const { loc } = places[0];
      const block = part.slice(domain.loc.start.offset, declarationEnd(part, domain.loc));
      const after = model.slice(declarationEnd(model, loc));
      // A block ends in `}`; a domain without one would run into the next word.
      const gap = /[}\s]$/.test(block) || /^(\s|$)/.test(after) ? "" : " ";
      model = model.slice(0, loc.start.offset) + block + gap + after;
    }
  });
  return model;
}

/**
 * Throws where the brackets of `source` do not pair up. Not left to the
 * parser's diagnostics: it says nothing of a `(` still open at the end.
 */
function refuseUnclosed(name: string, source: string): void {
  // In here, not at the top of the module, where a bundle that never assembles
  // (the Pages Functions, through core's barrel) would keep them.
  const closes: Partial<Record<TokenType, TokenType>> = {
    [TokenType.LeftBrace]: TokenType.RightBrace,
    [TokenType.LeftBracket]: TokenType.RightBracket,
    [TokenType.LeftParen]: TokenType.RightParen,
  };
  const closing = new Set(Object.values(closes));
  const open: Token[] = [];
  const refuse = (token: Token) => {
    throw new Error(`${name}: "${token.value}" at line ${token.loc.line} has no partner.`);
  };
  for (const token of new Lexer(source).tokenize()) {
    if (closes[token.type]) open.push(token);
    else if (closing.has(token.type)) {
      const last = open.pop();
      if (!last || closes[last.type] !== token.type) refuse(last ?? token);
    }
  }
  if (open.length > 0) refuse(open[open.length - 1]);
}

/** The start of what `part` holds outside `domains`, comments aside, or null. */
function textBeside(part: string, domains: readonly KrsNode[]): string | null {
  let rest = part;
  for (const { loc } of domains) {
    const [start, end] = [loc.start.offset, declarationEnd(part, loc)];
    rest = rest.slice(0, start) + " ".repeat(end - start) + rest.slice(end);
  }
  const token = new Lexer(rest).tokenize().find((t) => t.type !== TokenType.EOF);
  return token ? rest.slice(token.loc.offset).split("\n", 1)[0].trim().slice(0, 60) : null;
}

function domainsNamed(krs: string, id: string): KrsNode[] {
  const { systems, services, domains } = Parser.parse(krs).value;
  const found: KrsNode[] = [];
  const walk = (nodes: readonly KrsNode[]) => {
    for (const node of nodes) {
      if (node.kind === "domain" && node.id === id) found.push(node);
      walk(node.children);
    }
  };
  walk([...systems, ...services, ...domains]);
  return found;
}
