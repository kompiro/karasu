import { unquoteString } from "../formatter/quote-string.js";
import { classifyUrlArgument } from "../style/url-argument.js";
import type { ResolvedNodeStyle } from "../types/style.js";
import { hasShape } from "./shape-registry.js";
import { pictureOfDataUri } from "./svg-picture.js";

const KEPT_PICTURES = 32;
/**
 * The last data URIs read, by declaration. An entry depends on its key alone, so it is the
 * same for every project; it only saves reading one icon again for each of its cards.
 */
const pictures = new Map<string, ResolvedNodeStyle["shape"]>();

/**
 * What a `shape: url("…")` draws. The one place a picture enters a resolved style, and it
 * is checked here however the declaration came, so no entry point can pass one by.
 * A file is not there to read any more: one that could be read is a data URI by now.
 */
export function shapeOfUrl(declared: string): ResolvedNodeStyle["shape"] {
  if (/^url\("data:/i.test(declared)) {
    const kept = pictures.get(declared);
    if (kept) return kept;
    const picture = pictureOfDataUri(urlArgumentOf(declared));
    const shape =
      "dataUri" in picture
        ? { url: "box", picture: { id: pictureId(picture.dataUri), dataUri: picture.dataUri } }
        : "box";
    if (pictures.size >= KEPT_PICTURES) pictures.clear();
    pictures.set(declared, shape);
    return shape;
  }
  const argument = urlArgumentOf(declared);
  return namesIcon(argument) ? { url: argument } : "box";
}

/**
 * The id of a picture is made from what it looks like alone, as that of an arrowhead is
 * (`arrowMarkerId`): the levels of a bundle are one document, where the first definition
 * of an id counts.
 */
function pictureId(dataUri: string): string {
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < dataUri.length; i++) {
    const c = dataUri.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193);
    b = Math.imul(b ^ c, 0x5bd1e995) + 1;
  }
  const hex = (n: number) => (n >>> 0).toString(16).padStart(8, "0");
  return `krs-picture-${hex(a)}${hex(b)}`;
}

/** Whether `argument` can only be the name of an icon, registered or not. */
function namesIcon(argument: string): boolean {
  const { kind } = classifyUrlArgument(argument);
  // `brand:logo` reads as an address, but a host may have registered an icon of that name.
  return kind === "name" || (kind === "remote" && hasShape(argument));
}

/** The argument of a `url()` as the parser writes it back, always in double quotes. */
function urlArgumentOf(declared: string): string {
  return unquoteString(declared.slice("url(".length, -1));
}
