/* eslint-disable no-console -- the README's usage sample, checked by readme-usage.test.ts */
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
