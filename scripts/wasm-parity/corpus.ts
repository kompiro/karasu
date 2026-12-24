// The inputs both sides are run on (#4257, 「検査の入力」 of the design doc).
import { createHash, createHmac } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { generateLargeModel } from "../../packages/core/src/renderer/fixtures/large-model.ts";
import { buildManifest, mergeInputs } from "../render-equivalence/inputs.ts";
import type { Input, Kind, Requirement, Unit } from "./units.ts";

type Draft = Omit<Input, "hidden">;

/** Deterministic, so a mismatch can be run again. */
export type Random = (below: number) => number;

export function randomFrom(seed: string): Random {
  let state = createHash("sha256").update(seed).digest().readUInt32LE(0);
  return (below) => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % below;
  };
}

/** What a mutation puts into a source: characters and pieces the lexers treat specially. */
const INSERTS = [
  "😀",
  "👩‍💻",
  "決済",
  "が",
  "e\u0301",
  "क्‍ष",
  "\r\n",
  "\r",
  "\t",
  "\u00a0",
  "\u3000",
  "\ufeff",
  "\u2028",
  "\0",
  "{",
  "}",
  "(",
  ")",
  "[",
  "]",
  '"',
  "'",
  "\\",
  "\\n",
  '"""',
  "#",
  "//",
  "/*",
  "*/",
  ".",
  ",",
  ":",
  ";",
  "->",
  "-->",
  "<-",
  "<->",
  "-",
  "@",
  "@deprecated",
  "!",
  "=",
  "*",
  ">",
  "$",
  "`",
  "0",
  "-0px",
  "-0",
  "1e400",
  "99999999999999999999999",
  "0.1",
  "007",
  ".5",
  "50%",
  "true",
  "system",
  "service",
  "import",
  "from",
  "as",
  "label",
  "description",
  "link",
  "tags",
  "team",
  "deploy",
  "realizes",
  "domain",
  "usecase",
  "entity",
  "database",
  "user",
  "legend",
  "organization",
  "client",
  'link "javascript:alert(1)"',
  'link "https://example.com/決済"',
  "color: #fff;",
  "@import",
  ":not(",
];

/** One to three edits, each at a code-point boundary. */
function mutate(source: string, random: (below: number) => number): string {
  let chars = Array.from(source);
  for (let edits = 1 + random(3); edits > 0; edits--) {
    const at = random(chars.length + 1);
    const length = 1 + random(random(4) === 0 ? 40 : 4);
    switch (random(6)) {
      case 0:
        chars.splice(at, length);
        break;
      case 1: {
        const cut = chars.splice(at, length);
        chars.splice(random(chars.length + 1), 0, ...cut);
        break;
      }
      case 2:
        chars = chars.slice(0, at);
        break;
      case 3:
        chars.splice(at, 0, ...chars.slice(at, at + length));
        break;
      case 4:
        if (random(8) === 0) chars = Array.from(chars.join("").replace(/\r?\n/g, "\r\n"));
        else chars.splice(at, length, ...Array.from(INSERTS[random(INSERTS.length)] ?? ""));
        break;
      default:
        chars.splice(at, 0, ...Array.from(INSERTS[random(INSERTS.length)] ?? ""));
    }
  }
  return chars.join("");
}

function nested(depth: number): { krs: string[]; style: string[] } {
  const wrap = (open: string, inner: string, close: string) =>
    open.repeat(depth) + inner + close.repeat(depth);
  const domains = Array.from({ length: depth }, (_, i) => `domain D${i} {`).join("\n");
  return {
    krs: [
      `system S { service A { ${domains}\n${"}".repeat(depth)} } }`,
      `system S { service A { ${domains}`,
      wrap("system S { ", "", "}"),
      wrap("organization O { team T { ", "", "} }"),
      wrap("{", "", "}"),
      wrap("[", "", "]"),
      wrap("(", "", ")"),
      wrap("/*", " x ", "*/"),
    ],
    style: [
      wrap("service { ", "color: red;", "}"),
      wrap("{", "", "}"),
      `service { color: ${wrap("var(", "--x", ")")}; }`,
      `service${wrap(":not(", "x", ")")} { color: red; }`,
      `@import ${wrap("(", "", ")")};`,
    ],
  };
}

export interface CorpusSources {
  /** Checkout whose examples, acceptance records and style sheets are read. */
  root: string;
  /** Where the examples and records are copied. */
  work: string;
  /** Directory of the `*.jsonl` files record.setup.ts wrote. */
  recorded: string;
}

export function buildCorpus({ root, work, recorded }: CorpusSources): Draft[] {
  const inputs = new Map<string, Draft>();
  const add = (unit: Unit, kind: Kind, args: Input["args"], requirement: Requirement = "equal") => {
    const key = JSON.stringify([unit, args]);
    if (inputs.has(key)) return;
    inputs.set(key, {
      unit,
      kind,
      args,
      requirement: !/\p{Surrogate}/u.test(args[0]) ? requirement : "no-error",
    });
  };
  const krs = (
    kind: Kind,
    source: string,
    rest: (string | null)[] = [],
    requirement?: Requirement,
  ) => {
    add("krs-lexer", kind, [source], requirement);
    add("krs-parser", kind, [source, ...rest], requirement);
  };
  const style = (
    kind: Kind,
    source: string,
    rest: (string | null)[] = [],
    requirement?: Requirement,
  ) => {
    add("style-lexer", kind, [source], requirement);
    add("style-parser", kind, [source, ...rest], requirement);
  };

  const manifest = buildManifest(work, mergeInputs(root, root, work));
  const models = manifest.krs.map(({ source }) => source);
  const sheets = manifest.styles.map(({ source }) => source);
  manifest.krs.forEach(({ name, source }) => krs("model", source, [name]));
  manifest.styles.forEach(({ name, source }) => style("model", source, [name, name]));
  krs("model", generateLargeModel(), ["index.krs"]);

  // Numbers whose reading differs between languages: sign of zero, rounding, overflow.
  for (const number of [
    "-0",
    "-0.0",
    "0",
    "007",
    ".5",
    "5.",
    "-.5",
    "0.1",
    "1e3",
    "1e400",
    "-1e400",
    "1e-400",
  ]) {
    for (const property of [
      "opacity",
      "border-width",
      "font-size",
      "border-radius",
      "column",
      "row",
    ]) {
      for (const suffix of ["", "px", "%"]) {
        style("model", `service { ${property}: ${number}${suffix}; }`);
      }
    }
    krs("model", `system S { service A { ${number} label "${number}" } }`);
  }
  for (const digits of [
    "9007199254740993",
    "0.1000000000000000055511151231257827",
    "123456789012345678901234567890",
    "4.35",
    "2.2250738585072011e-308",
  ]) {
    style("model", `service { opacity: ${digits}; border-width: -${digits}px; }`);
  }

  const words = new Set<string>();
  // Sorted as a whole: which file a line is in differs from one recording to the next.
  const lines = readdirSync(recorded).flatMap((file) =>
    readFileSync(join(recorded, file), "utf8").split("\n"),
  );
  for (const line of [...new Set(lines)].sort()) {
    if (line !== "") {
      const { unit, args } = JSON.parse(line) as Pick<Input, "unit" | "args">;
      add(unit, "recorded", args);
      (unit.startsWith("krs") ? models : sheets).push(args[0]);
      if (words.size < 5000)
        for (const word of args[0].match(/[^\s"{}]{1,30}/g) ?? []) words.add(word);
    }
  }
  for (const word of words) add("char-classes", "recorded", [word]);

  for (const [name, pool, emit, count] of [
    ["krs", models, krs, 20_000],
    ["style", sheets, style, 10_000],
  ] as const) {
    // Sorted and deduplicated: the files the recording is split into differ per run.
    const bases = [...new Set(pool)].filter((s) => s.length <= 4000).sort();
    const random = randomFrom(`${name} mutations`);
    for (let i = 0; i < count; i++) {
      const base = bases[random(bases.length)];
      if (base !== undefined)
        emit("mutated", mutate(base, random), [name === "krs" ? "index.krs" : "a.krs.style"]);
    }
  }

  for (const depth of [2, 10, 100, 500, 1000]) {
    nested(depth).krs.forEach((source) => krs("nested", source));
    nested(depth).style.forEach((source) => style("nested", source));
  }
  for (const depth of [20_000]) {
    nested(depth).krs.forEach((source) => krs("limits", source, [], "survive"));
    nested(depth).style.forEach((source) => style("limits", source, [], "survive"));
  }
  for (const source of ["\ud83d", "system \udc00 {}", 'system S { label "a\ud83d" }']) {
    krs("limits", source);
    style("limits", source);
  }

  // Every code point but the surrogates, alone and inside a word and a string.
  for (let block = 0; block < 0x110000; block += 256) {
    if (block >= 0xd800 && block < 0xe000) continue;
    const chars = Array.from({ length: 256 }, (_, i) => String.fromCodePoint(block + i));
    add("char-classes", "code-points", [chars.join("")]);
    // In a word, alone, in a string, and before and after each joiner. Block 0
    // holds quotes and comment signs, which would swallow the characters after them.
    // Past U+1FFFF there are only ideographs, tags and unassigned characters:
    // `char-classes` reads them all, and here they appear in a word only.
    const contexts = chars.map((ch) =>
      block < 0x20000
        ? `a${ch}b ${ch} "${ch}" ${ch}\u200d${ch} ${ch}\u200c\u0627 \u0915\u200d${ch} ${ch}\u200d1\n`
        : `a${ch}b `,
    );
    for (const source of block === 0 ? contexts : [contexts.join("")]) {
      add("krs-lexer", "code-points", [source]);
      add("style-lexer", "code-points", [source]);
    }
    if (block === 0) {
      for (const ch of chars) {
        krs("code-points", `system A${ch}B { service ${ch} { label "${ch}" } }`);
        style("code-points", `.a${ch}b { color: ${ch}; } ${ch} { label: "${ch}"; }`);
      }
    }
  }
  return [...inputs.values()];
}

/**
 * Hides a tenth of the inputs. The source alone decides, so one hidden for the
 * parser is hidden for the lexer and under every file name. The key lives outside the
 * worktree, so whoever ports a unit sees how many hidden inputs differ and not
 * which. Code points and limits are not hidden: they are enumerable.
 */
export function hide(inputs: readonly Draft[], key: string): Input[] {
  return inputs.map((input) => {
    const digest = createHmac("sha256", key).update(input.args[0]).digest();
    const hideable = input.kind !== "code-points" && input.kind !== "limits";
    return { ...input, hidden: hideable && digest.readUInt32LE(0) % 10 === 0 };
  });
}
