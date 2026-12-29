import { describe, expect, it } from "vitest";
import type { TranslateWarning, TranslateWarningCode } from "@karasu-tools/core";
import { ja } from "./ja.js";
import { renderTranslateWarning } from "./render-translate-warning.js";
import { bindTranslate } from "./translate.js";

// One sample per code, with its text in both locales. The Record makes a new
// code without a sample a compile error.
const SAMPLES: {
  [C in TranslateWarningCode]: {
    params: Extract<TranslateWarning, { code: C }>["params"];
    en: string;
    ja: string;
  };
} = {
  "realizes-unresolved": {
    params: { unitName: "app" },
    en: 'Could not resolve realizes for "app"',
    ja: '"app" の realizes を解決できませんでした',
  },
  "realizes-target-ignored": {
    params: { unitName: "api", target: "}" },
    en: 'Ignored realizes target "}" for "api": it is not a node id',
    ja: '"api" の realizes の対象 "}" はノードの id ではないため無視しました',
  },
  "realizes-target-rewritten": {
    params: { unitName: "api", target: "Foo }", emitted: "Foo" },
    en: 'realizes target "Foo }" for "api" is not a node id; emitted "Foo"',
    ja: '"api" の realizes の対象 "Foo }" はノードの id ではないため、"Foo" として出力しました',
  },
  "usecase-id-renamed": {
    params: { id: "GetX", renamedTo: "GetX2" },
    en: 'Two usecases map to the id "GetX"; renamed one to "GetX2".',
    ja: '2 つの usecase の id がどちらも "GetX" になるため、片方を "GetX2" に変えました',
  },
  "table-id-renamed": {
    params: { id: "OrderItems", renamedTo: "OrderItems2" },
    en: 'Two tables map to the id "OrderItems"; renamed one to "OrderItems2".',
    ja: '2 つのテーブルの id がどちらも "OrderItems" になるため、片方を "OrderItems2" に変えました',
  },
  "workload-id-renamed": {
    params: { namespace: "prod", id: "api", renamedTo: "api2" },
    en: 'Two workloads in the namespace "prod" are named "api"; renamed one to "api2".',
    ja: 'namespace "prod" に "api" という名前の workload が 2 つあるため、片方を "api2" に変えました',
  },
  "binding-id-renamed": {
    params: { id: "AI", renamedTo: "AI2" },
    en: 'Duplicate binding name "AI"; renamed to "AI2".',
    ja: 'binding 名 "AI" が重複しているため、"AI2" に変えました',
  },
  "durable-object-id-renamed": {
    params: { className: "foo_mcp", id: "FooMcp", renamedTo: "FooMcpObject" },
    en: 'Durable Object "foo_mcp" shares the id "FooMcp"; declared as "FooMcpObject".',
    ja: 'Durable Object "foo_mcp" の id "FooMcp" はほかのノードと重なるため、"FooMcpObject" として宣言しました',
  },
  "binding-unsupported": {
    params: { binding: "hyperdrive" },
    en: 'Unsupported wrangler binding "hyperdrive"; skipped (no karasu mapping).',
    ja: 'wrangler の binding "hyperdrive" は karasu に対応する要素がないため、出力しませんでした',
  },
  "system-ignored": {
    params: {},
    en: "--system is only supported with --from openapi, db, or wrangler; ignoring.",
    ja: "--system は --from openapi / db / wrangler でだけ使えるため、無視しました",
  },
  "binding-flags-ignored-for-format": {
    params: {},
    en: "--emit-bindings / --emit-crud-decoration are only supported with --from openapi or --from db; ignoring.",
    ja: "--emit-bindings / --emit-crud-decoration は --from openapi / db でだけ使えるため、無視しました",
  },
  "binding-flags-ignored-for-granularity": {
    params: { granularity: "table" },
    en: "--emit-bindings / --emit-crud-decoration are ignored with --granularity table.",
    ja: "--emit-bindings / --emit-crud-decoration は --granularity table では使えないため、無視しました",
  },
};

describe("renderTranslateWarning", () => {
  it.each(Object.entries(SAMPLES))("renders %s in en and ja", (code, sample) => {
    const warning = { code, params: sample.params } as TranslateWarning;
    expect(renderTranslateWarning(warning, bindTranslate("en"))).toBe(sample.en);
    expect(renderTranslateWarning(warning, bindTranslate("ja"))).toBe(sample.ja);
  });

  it("has no ja phrase without a code that reaches it", () => {
    const keys = Object.keys(ja).filter((key) => key.startsWith("translateWarning."));
    expect(keys).toHaveLength(Object.keys(SAMPLES).length);
  });
});
