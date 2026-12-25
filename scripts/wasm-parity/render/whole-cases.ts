// Models written for the rules of `compile()` and the bundles that no other input
// reaches (#4257), found with `pnpm wasm-parity:mutants`.
import { compile } from "../../../packages/core/src/compile/compile.ts";
import type { CompileOptions } from "../../../packages/core/src/compile/compile-types.ts";

/** Outside every system, each with a facet and a boundary of its own. */
const LOOSE = ["service S", "client C", "domain D", "database Db", "queue Q", "storage St"];
const FACETS = ["zz", "mm", "aa", "yy", "bb", "xx"];
const loose = LOOSE.map((node, i) => {
  const inner = [
    ...["service Inner {}", "", "usecase Inner {}", "table Inner {}", "queue Inner {}"],
    "bucket Inner {}",
  ][i];
  return `${node} {\n  facets ${FACETS[i]}\n  ${inner}\n}`;
}).join("\n");

const FOLDED = `facet a { label "A" }
facet b { label "B" }
facet c {}
system Sys {
  service One { facets c }
  service Two { facets a, c }
  service Three {}
  service Four { facets b }
  service Plain {}
  database Db { facets b }
  queue Q { facets a }
  service Ext [external] { facets a }
  Four -> One
  Plain -> Two { facets undeclared_z }
  Plain -> Three { facets undeclared_a, undeclared_z }
  boundary Near { label "Near one" contains One contains Two contains Three }
}
organization Org {
  team T { owns One owns Two owns Three }
  team U { owns Plain }
}
boundary Far { label "First" contains One contains Two contains Three }
boundary Far { label "Second" contains Plain }
boundary Bare { contains Four }
legend "Classes" {
  ref .lost "Lost"
  ref service "Service"
}`;

const CASES: { krs: string; options: CompileOptions }[] = [
  ...[undefined, "team", "boundary"].flatMap((groupBy) =>
    [["a"], ["c", "b", "a"], ["b", "undeclared_a"], ["nowhere"]].flatMap((selectedFacets) =>
      [[], ["Far", "Org.T", "T"], ["Bare", "Far", "Org.U", "Org.T"]].map((collapsed) => ({
        krs: FOLDED,
        options: {
          groupBy: groupBy as CompileOptions["groupBy"],
          selectedFacets,
          collapsedGroups: new Set(collapsed),
          collapsedCategories: new Set(["infra", "external"] as const),
        },
      })),
    ),
  ),
  { krs: loose, options: { selectedFacets: FACETS } },
  { krs: loose, options: { selectedFacets: ["aa", "zz"], groupBy: "boundary" } },
  ...["S", "D"].map((id) => ({
    krs: `${id === "S" ? "service S" : "domain D"} {
  ${id === "S" ? "domain" : "usecase"} A {}
  ${id === "S" ? "domain" : "usecase"} B {}
  boundary In { label "Inside" contains A }
  boundary In2 { contains B }
}`,
    options: { viewPath: [id], groupBy: "boundary" as const },
  })),
];

export function drawWholeCases(): void {
  for (const { krs, options } of CASES) compile(krs, options);
}
