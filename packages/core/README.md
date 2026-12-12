# @karasu-tools/core

The core engine behind [karasu](https://github.com/kompiro/karasu) — a text-based architecture modeling tool inspired by the C4 model but with its own vocabulary, separating logical, physical, and organizational structure. This package is the pure-TypeScript parser, style resolver, SVG renderer, and `translate` library that the karasu CLI and app are built on.

> **Stability — v0.x (no stability promise).** The `.krs` / `.krs.style` _language_ spec is v2.0 and keeps backward compatibility within v2.x (see [ADR-1314](https://github.com/kompiro/karasu/blob/main/docs/adr/1314-krs-spec-v1-freeze.md) and [ADR-2677](https://github.com/kompiro/karasu/blob/main/docs/adr/2677-language-v2-act.md)), but this **TypeScript API is v0.x**: breaking changes may land in minor releases. Pin a version if you depend on it.

## Install

```sh
npm install @karasu-tools/core
```

## Usage

```ts
import { buildAllViewsSvg, compile } from "@karasu-tools/core";

const source = `
system Shop {
  user Customer [human]
  service Checkout
  Customer -> Checkout "places an order"
}
`;

// Render one view: "system" (the default), "deploy" or "org".
const result = compile(source, { diagramType: "system" });
console.log(result.svg); // the view as an SVG string
console.log(result.diagnostics); // structured, language-neutral diagnostics

// `diagramType` tells the result types apart.
if (result.diagramType === "system") {
  console.log(result.systems); // the resolved system tree
}

// Render every view into one SVG bundle, from the same source.
const bundle = buildAllViewsSvg(source);
console.log(bundle.svg);
```

`compile(source)` parses and resolves a single `.krs` document; `compileProject(...)` resolves a multi-file project through a `FileSystemProvider`. Diagnostics are returned as structured, language-neutral data: a `code` and its `params`, plus a `severity` and, when known, a source range. This package does not turn them into message text.

## Documentation

- [`.krs` syntax reference](https://github.com/kompiro/karasu/blob/main/docs/spec/syntax.md)
- [`.krs.style` syntax reference](https://github.com/kompiro/karasu/blob/main/docs/spec/style.md)
- [Diagnostics & rules reference](https://github.com/kompiro/karasu/blob/main/docs/spec/diagnostics.md)
- [Core concepts](https://github.com/kompiro/karasu/blob/main/docs/concepts.md)

## License

[Apache-2.0](./LICENSE)
