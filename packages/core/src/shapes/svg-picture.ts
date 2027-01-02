/**
 * An author's SVG as a picture (#4501). Its markup is never put into the diagram: it is
 * carried whole in a data URI, which a browser draws as an image, without scripts,
 * requests or styles that reach outside it. Nothing here looks for dangerous elements,
 * and nothing has to.
 */

/** Largest SVG drawn, in UTF-8 bytes. The output and a shared link carry it whole. */
export const MAX_PICTURE_BYTES = 64 * 1024;

export type PictureProblem = "not-svg" | "too-large" | "other-data";
export type PictureResult = { dataUri: string } | { problem: PictureProblem };

const SVG_NAMESPACE = "http://www.w3.org/2000/svg";

/** The data URI that draws `svg`, or why it cannot be one. The same text on every host. */
export function pictureOfSvg(svg: string): PictureResult {
  if (svg.length > MAX_PICTURE_BYTES || new TextEncoder().encode(svg).length > MAX_PICTURE_BYTES) {
    return { problem: "too-large" };
  }
  if (!hasSvgRoot(svg)) return { problem: "not-svg" };
  try {
    return { dataUri: `data:image/svg+xml,${encodeURIComponent(svg)}` };
  } catch {
    // Half of a surrogate pair, which has no UTF-8.
    return { problem: "not-svg" };
  }
}

/** {@link pictureOfSvg} for a data URI an author wrote: decoded, checked and encoded again. */
export function pictureOfDataUri(uri: string): PictureResult {
  const comma = uri.indexOf(",");
  const [type, ...parameters] = uri
    .slice("data:".length, comma)
    .split(";")
    .map((part) => part.trim().toLowerCase());
  if (comma === -1 || type !== "image/svg+xml") return { problem: "other-data" };
  const payload = uri.slice(comma + 1);
  // A byte takes three characters at most.
  if (payload.length > MAX_PICTURE_BYTES * 3) return { problem: "too-large" };
  try {
    // A `%` that encodes nothing stands for itself, as in a browser.
    const text = decodeURIComponent(payload.replace(/%(?![0-9a-f]{2})/gi, "%25"));
    return pictureOfSvg(parameters.at(-1) === "base64" ? decodeBase64(text) : text);
  } catch {
    return { problem: "not-svg" };
  }
}

function decodeBase64(text: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(text), (c) => c.charCodeAt(0)));
}

/** Whether the first element of `xml` is an `svg` of the SVG namespace. */
function hasSvgRoot(xml: string): boolean {
  const text = xml.replace(/^\uFEFF/, "").trimStart();
  let rest = text;
  for (;;) {
    const end = prologPartEnd(rest);
    if (end === 0) break;
    if (end === -1) return false;
    rest = rest.slice(end).trimStart();
  }
  const root =
    /^<(?:([\p{L}_][\p{L}\p{N}_.-]*):)?svg((?:\s+[^\s=<>/"']+\s*=\s*(?:"[^"<]*"|'[^'<]*'))*)\s*\/?>/u.exec(
      rest,
    );
  if (!root) return false;
  const declaration = root[1] === undefined ? "xmlns" : `xmlns:${root[1]}`;
  // The space before a name keeps this linear: without it, a long name that no `=` follows
  // is read again from each of its characters.
  for (const [, name, double, single] of root[2].matchAll(
    /\s([^\s=/"']+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g,
  )) {
    if (name !== declaration) continue;
    const value = double ?? single;
    const entity = /^&([^\s;&]+);$/.exec(value)?.[1];
    const prolog = text.slice(0, text.length - rest.length);
    const named = entity === undefined ? value : entityOf(prolog, entity);
    return named !== undefined && withoutCharacterReferences(named) === SVG_NAMESPACE;
  }
  return false;
}

/** `text` with `&#103;` and `&#x67;` read as the character they stand for. */
function withoutCharacterReferences(text: string): string {
  return text.replace(/&#(?:x([0-9a-fA-F]+)|([0-9]+));/g, (reference, hex, decimal) => {
    const code = hex === undefined ? Number(decimal) : Number.parseInt(hex, 16);
    return code <= 0x10ffff ? String.fromCodePoint(code) : reference;
  });
}

/** The text a doctype gives `name`, as Adobe Illustrator writes the namespaces. */
function entityOf(prolog: string, name: string): string | undefined {
  // A comment is matched too, so that no declaration is found in it; one without an end
  // is matched whole, which keeps this linear.
  for (const [, declared, double, single] of prolog.matchAll(
    /<!--(?:[^-]|-(?!->))*|<!ENTITY\s+([^\s"'<>]+)\s+(?:"([^"]*)"|'([^']*)')/g,
  )) {
    if (declared === name) return double ?? single;
  }
  return undefined;
}

/** Where a declaration, comment or doctype at the start of `xml` ends: 0 without one, -1 when unclosed. */
function prologPartEnd(xml: string): number {
  const closed = (close: string, from: number) => {
    const at = xml.indexOf(close, from);
    return at === -1 ? -1 : at + close.length;
  };
  if (xml.startsWith("<?")) return closed("?>", 2);
  if (xml.startsWith("<!--")) return closed("-->", 4);
  if (!xml.startsWith("<!DOCTYPE")) return 0;
  let depth = 0;
  for (let i = 0; i < xml.length; i++) {
    const c = xml[i];
    const aside = ["<!--", "<?"].find((open) => c === "<" && xml.startsWith(open, i));
    if (aside) {
      const end = aside === "<?" ? closed("?>", i + 2) : closed("-->", i + 4);
      if (end === -1) return -1;
      i = end - 1;
    } else if (c === '"' || c === "'") {
      i = xml.indexOf(c, i + 1);
      if (i === -1) return -1;
    } else if (c === "[") depth++;
    else if (c === "]") depth--;
    else if (c === ">" && depth <= 0) return i + 1;
  }
  return -1;
}
