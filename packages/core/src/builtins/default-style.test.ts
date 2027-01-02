import { describe, it, expect } from "vitest";
import {
  ANNOTATION_LABEL_KEYS,
  getBuiltinStyleSheet,
  buildBuiltinStyleSource,
  BUILTIN_STYLE_SOURCE,
  BUILTIN_STYLE_SOURCE_LIGHT,
} from "./default-style.js";
import { REFERENCE_DATA } from "./reference-data.js";
import { unquoteString } from "../formatter/quote-string.js";

describe("BUILTIN_STYLE_SOURCE", () => {
  it("is a non-empty string", () => {
    expect(BUILTIN_STYLE_SOURCE.length).toBeGreaterThan(0);
  });
});

describe("getBuiltinStyleSheet", () => {
  it("parses without errors", () => {
    const sheet = getBuiltinStyleSheet();
    expect(sheet.rules.length).toBeGreaterThan(0);
  });

  it("returns cached instance on second call", () => {
    const a = getBuiltinStyleSheet();
    const b = getBuiltinStyleSheet();
    expect(a).toBe(b);
  });

  it("contains user shape rule", () => {
    const sheet = getBuiltinStyleSheet();
    const userRule = sheet.rules.find(
      (r) => r.selector.nodeType === "user" && r.properties["shape"] === "user",
    );
    expect(userRule).toBeDefined();
  });

  it("contains resource[table] cylinder rule", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) =>
        r.selector.nodeType === "resource" &&
        r.selector.tags.includes("table") &&
        r.properties["shape"] === "cylinder",
    );
    expect(rule).toBeDefined();
  });

  it("contains resource[queue] queue rule", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) =>
        r.selector.nodeType === "resource" &&
        r.selector.tags.includes("queue") &&
        r.properties["shape"] === "queue",
    );
    expect(rule).toBeDefined();
  });

  it("contains resource[api] hexagon rule", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) =>
        r.selector.nodeType === "resource" &&
        r.selector.tags.includes("api") &&
        r.properties["shape"] === "hexagon",
    );
    expect(rule).toBeDefined();
  });

  it("contains resource[storage] cloud rule", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) =>
        r.selector.nodeType === "resource" &&
        r.selector.tags.includes("storage") &&
        r.properties["shape"] === "cloud",
    );
    expect(rule).toBeDefined();
  });

  it("contains edge[async] dashed rule", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) =>
        r.selector.nodeType === "edge" &&
        r.selector.tags.includes("async") &&
        r.properties["border-style"] === "dashed",
    );
    expect(rule).toBeDefined();
  });

  it("contains annotation rules", () => {
    const sheet = getBuiltinStyleSheet();
    const deprecated = sheet.rules.find((r) => r.selector.annotations.includes("deprecated"));
    const newAnnotation = sheet.rules.find((r) => r.selector.annotations.includes("new"));
    expect(deprecated).toBeDefined();
    expect(newAnnotation).toBeDefined();
  });

  it("contains all deploy node kind rules", () => {
    const sheet = getBuiltinStyleSheet();
    const kinds = ["oci", "lambda", "jar", "war", "function", "assets", "job", "artifact"];
    const foundKinds = sheet.rules
      .filter((r) => r.selector.nodeType && kinds.includes(r.selector.nodeType))
      .map((r) => r.selector.nodeType!);
    for (const kind of kinds) {
      expect(foundKinds).toContain(kind);
    }
  });

  it("contains correct colors for oci deploy kind", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find((r) => r.selector.nodeType === "oci");
    // Fill and text are the accent hue at low / high lightness (#2421).
    expect(rule?.properties["background-color"]).toBe("#16294D");
    expect(rule?.properties["color"]).toBe("#93C5FD");
    expect(rule?.properties["border-color"]).toBe("#3B82F6");
    expect(rule?.properties["badge-label"]).toBe('"oci"');
  });

  it("contains database node kind rule with cylinder shape", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) => r.selector.nodeType === "database" && r.properties["shape"] === "cylinder",
    );
    expect(rule).toBeDefined();
  });

  it("contains queue node kind rule with queue shape", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) => r.selector.nodeType === "queue" && r.properties["shape"] === "queue",
    );
    expect(rule).toBeDefined();
  });

  it("contains storage node kind rule with cloud shape", () => {
    const sheet = getBuiltinStyleSheet();
    const rule = sheet.rules.find(
      (r) => r.selector.nodeType === "storage" && r.properties["shape"] === "cloud",
    );
    expect(rule).toBeDefined();
  });
});

describe("getBuiltinStyleSheet — light theme (Issue #1479)", () => {
  it("parses the light variant without errors", () => {
    const sheet = getBuiltinStyleSheet("light");
    expect(sheet.rules.length).toBeGreaterThan(0);
  });

  it("defaults to the dark sheet (backward compatible)", () => {
    expect(getBuiltinStyleSheet()).toBe(getBuiltinStyleSheet("dark"));
  });

  it("caches the dark and light variants separately", () => {
    expect(getBuiltinStyleSheet("light")).toBe(getBuiltinStyleSheet("light"));
    expect(getBuiltinStyleSheet("dark")).toBe(getBuiltinStyleSheet("dark"));
    expect(getBuiltinStyleSheet("light")).not.toBe(getBuiltinStyleSheet("dark"));
  });

  it("the light variant uses different node colors than the dark variant", () => {
    expect(BUILTIN_STYLE_SOURCE_LIGHT).not.toBe(BUILTIN_STYLE_SOURCE);
    const dark = getBuiltinStyleSheet("dark");
    const light = getBuiltinStyleSheet("light");
    const darkService = dark.rules.find((r) => r.selector.nodeType === "service");
    const lightService = light.rules.find((r) => r.selector.nodeType === "service");
    expect(darkService?.properties["background-color"]).toBeDefined();
    expect(lightService?.properties["background-color"]).toBeDefined();
    expect(lightService?.properties["background-color"]).not.toBe(
      darkService?.properties["background-color"],
    );
  });

  it("the light annotation badge colors differ from dark (legibility on light cards)", () => {
    const dark = getBuiltinStyleSheet("dark");
    const light = getBuiltinStyleSheet("light");
    const darkDeprecated = dark.rules.find((r) => r.selector.annotations.includes("deprecated"));
    const lightDeprecated = light.rules.find((r) => r.selector.annotations.includes("deprecated"));
    expect(darkDeprecated?.properties["badge-color"]).toBe("#EF4444");
    expect(lightDeprecated?.properties["badge-color"]).toBe("#DC2626");
  });

  it("the light variant keeps the same rule structure (selectors + non-color properties)", () => {
    // The two sheets are parsed from parallel sources kept in lock-step
    // by hand. This guards against silent drift: the only differences
    // allowed between the dark and light sheets are color properties.
    const colorProps = new Set(["background-color", "color", "border-color", "badge-color"]);
    const dark = getBuiltinStyleSheet("dark");
    const light = getBuiltinStyleSheet("light");

    expect(light.rules.length).toBe(dark.rules.length);

    // Selector identity ignoring `loc` — source offsets differ because
    // the two sheets are distinct source strings.
    const selectorKey = (s: (typeof dark.rules)[number]["selector"]) =>
      JSON.stringify({ nodeType: s.nodeType, tags: s.tags, annotations: s.annotations });

    dark.rules.forEach((darkRule, i) => {
      const lightRule = light.rules[i];
      // Same selector, in the same order — a renamed / added / removed
      // selector in one sheet only would surface here.
      expect(selectorKey(lightRule.selector)).toBe(selectorKey(darkRule.selector));
      // Every non-color property must be identical between themes;
      // structural properties (shape, border-width, font-*) drive layout
      // and must not diverge.
      for (const [prop, value] of Object.entries(darkRule.properties)) {
        if (colorProps.has(prop)) continue;
        expect(lightRule.properties[prop]).toBe(value);
      }
      // The light sheet must not introduce non-color properties the dark
      // sheet lacks either.
      for (const prop of Object.keys(lightRule.properties)) {
        if (colorProps.has(prop)) continue;
        expect(darkRule.properties).toHaveProperty(prop);
      }
    });
  });
});

describe("getBuiltinStyleSheet — annotation badge labels (#1508)", () => {
  const annotationRule = (sheet: ReturnType<typeof getBuiltinStyleSheet>, name: string) =>
    sheet.rules.find((r) => r.selector.annotations.includes(name));

  it("default labels match the reference-data en labels (single source, TPL-1415)", () => {
    for (const theme of ["dark", "light"] as const) {
      const sheet = getBuiltinStyleSheet(theme);
      for (const a of REFERENCE_DATA.annotations) {
        const rule = annotationRule(sheet, a.name);
        expect(rule?.properties["badge-label"]).toBe(`"${a.defaultBadge.label.en}"`);
        expect(rule?.properties["badge-icon"]).toBe(`"${a.defaultBadge.icon}"`);
      }
    }
  });

  // Both palettes live in reference-data now, so the sheet and the Reference
  // panel's swatch resolve the same value for a theme (#2482). A light rule
  // that fell back to the dark value would show up here.
  it.each(["dark", "light"] as const)(
    "%s badge colors come from reference-data defaultBadge.color",
    (theme) => {
      const sheet = getBuiltinStyleSheet(theme);
      for (const a of REFERENCE_DATA.annotations) {
        expect(annotationRule(sheet, a.name)?.properties["badge-color"]).toBe(
          a.defaultBadge.color[theme],
        );
      }
    },
  );

  it("gives light its own badge color for every annotation", () => {
    for (const a of REFERENCE_DATA.annotations) {
      expect(a.defaultBadge.color.light, `@${a.name} light badge color`).not.toBe(
        a.defaultBadge.color.dark,
      );
    }
  });

  it("injected labels replace the defaults for every builtin annotation", () => {
    const sheet = getBuiltinStyleSheet("dark", {
      deprecated: "非推奨",
      new: "新規",
      experimental: "実験的",
      draft: "下書き",
      migrationTarget: "移行先",
    });
    expect(annotationRule(sheet, "deprecated")?.properties["badge-label"]).toBe('"非推奨"');
    expect(annotationRule(sheet, "new")?.properties["badge-label"]).toBe('"新規"');
    expect(annotationRule(sheet, "experimental")?.properties["badge-label"]).toBe('"実験的"');
    expect(annotationRule(sheet, "draft")?.properties["badge-label"]).toBe('"下書き"');
    expect(annotationRule(sheet, "migration_target")?.properties["badge-label"]).toBe('"移行先"');
  });

  it("gives every builtin annotation an injectable label key", () => {
    // The cache key is derived from this mapping, so an annotation missing
    // from it would silently share a cache entry with a different label set.
    const injected = REFERENCE_DATA.annotations.map((a) => {
      const sheet = getBuiltinStyleSheet("dark", {
        [ANNOTATION_LABEL_KEYS[a.name]]: `X-${a.name}`,
      });
      return [a.name, annotationRule(sheet, a.name)?.properties["badge-label"]];
    });
    expect(injected).toEqual(REFERENCE_DATA.annotations.map((a) => [a.name, `"X-${a.name}"`]));
  });

  it("partially injected labels fall back to en for the omitted keys", () => {
    const sheet = getBuiltinStyleSheet("dark", { deprecated: "非推奨" });
    expect(annotationRule(sheet, "deprecated")?.properties["badge-label"]).toBe('"非推奨"');
    expect(annotationRule(sheet, "experimental")?.properties["badge-label"]).toBe('"Experimental"');
  });

  it("caches per (theme, label set) without cross-contamination", () => {
    const labels = { deprecated: "非推奨" };
    const jaDark = getBuiltinStyleSheet("dark", labels);
    const jaDark2 = getBuiltinStyleSheet("dark", { deprecated: "非推奨" });
    const enDark = getBuiltinStyleSheet("dark");
    const jaLight = getBuiltinStyleSheet("light", labels);
    expect(jaDark).toBe(jaDark2);
    expect(jaDark).not.toBe(enDark);
    expect(jaDark).not.toBe(jaLight);
    // The default sheet is untouched by injected-label requests.
    expect(annotationRule(enDark, "deprecated")?.properties["badge-label"]).toBe('"Deprecated"');
  });

  it("label sets that would collide under naive key joining stay distinct", () => {
    // {deprecated: "a\0b"} vs {deprecated: "a", new: "b"} — a join()-based
    // cache key with a separator could conflate these for an external caller.
    const a = getBuiltinStyleSheet("dark", { deprecated: "a\0b" });
    const b = getBuiltinStyleSheet("dark", { deprecated: "a", new: "b" });
    expect(a).not.toBe(b);
    expect(annotationRule(b, "new")?.properties["badge-label"]).toBe('"b"');
  });

  it("escapes quotes and backslashes in injected labels", () => {
    const sheet = getBuiltinStyleSheet("dark", { deprecated: 'say "no" \\ stop' });
    // The declaration keeps the value in its escaped form (#3523), and the
    // resolver reads it back as the label that was injected.
    const text = annotationRule(sheet, "deprecated")?.properties["badge-label"] ?? "";
    expect(text).toBe('"say \\"no\\" \\\\ stop"');
    expect(unquoteString(text)).toBe('say "no" \\ stop');
  });

  it("buildBuiltinStyleSource leaves no placeholder behind", () => {
    for (const theme of ["dark", "light"] as const) {
      expect(buildBuiltinStyleSource(theme)).not.toContain("__ANNOTATION_RULES__");
    }
  });
});

// TPL-2172 (the `appliesTo` half-inert failure mode): a builtin tag that lists
// several kinds in `appliesTo` must carry its default-rendering effect on
// *every* one of them. Listing a kind and then writing the selector for only
// some produces exactly the state TPL-1503 forbids — the tag is accepted (no
// `tag-not-applicable`, since the kind is in range) and does nothing, which
// the author cannot tell apart from a typo. `tag-not-applicable` (#2225)
// fences the outside of `appliesTo`; this fences the inside.
describe("getBuiltinStyleSheet — every appliesTo kind carries the tag's effect (#2172)", () => {
  // Tags whose `defaultEffect` is documented as no default-sheet effect: the
  // two `user` actor tags, the seven `client` form-factor tags (read by Icon
  // Mode directly, not through the sheet), and `[sync]`, which *is* the
  // default edge rendering. Adding a name here is a deliberate statement that
  // the tag has no sheet effect on any kind.
  const NO_SHEET_EFFECT = new Set([
    "human",
    "ai",
    "sync",
    "mobile",
    "web",
    "desktop",
    "cli",
    "device",
    "extension",
    "embed",
  ]);

  it.each(["dark", "light"] as const)("%s theme", (theme) => {
    const sheet = getBuiltinStyleSheet(theme);
    const missing: string[] = [];
    for (const tag of REFERENCE_DATA.tags) {
      if (NO_SHEET_EFFECT.has(tag.name)) continue;
      for (const kind of tag.appliesTo) {
        // A kind-less selector (`[external] { … }`) covers every kind.
        const covered = sheet.rules.some(
          (r) =>
            r.selector.tags.includes(tag.name) &&
            (!r.selector.nodeType || r.selector.nodeType === kind),
        );
        if (!covered) missing.push(`${kind}[${tag.name}]`);
      }
    }
    expect(missing).toEqual([]);
  });
});

// The store-role axis (#2172): no tag = system of record, and each role tag
// names a way of not being one. The badges must be distinguishable from each
// other, so a reader can tell an index from a cache at a glance.
describe("getBuiltinStyleSheet — store role badges (#2172)", () => {
  it.each(["dark", "light"] as const)("%s theme gives each role a distinct badge", (theme) => {
    const sheet = getBuiltinStyleSheet(theme);
    const badgeOf = (nodeType: string, tag: string) =>
      sheet.rules.find((r) => r.selector.nodeType === nodeType && r.selector.tags.includes(tag))
        ?.properties;

    // Style string values keep their quotes through the parser.
    expect(badgeOf("database", "index")?.["badge-label"]).toBe('"index"');
    for (const kind of ["database", "storage"]) {
      expect(badgeOf(kind, "cache")?.["badge-label"]).toBe('"cache"');
      expect(badgeOf(kind, "analytics")?.["badge-label"]).toBe('"analytics"');
    }

    const colors = ["index", "cache", "analytics"].map(
      (tag) => badgeOf("database", tag)?.["badge-color"],
    );
    expect(new Set(colors).size).toBe(3);
  });
});
