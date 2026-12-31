import { expect, it } from "vitest";
import { compile } from "../compile/compile.js";
import type { EmptyStateLabels } from "./empty-state-labels.js";

// The controls of a card are named buttons where the viewer answers them (#4495).

const KRS = `system Shop {
  service Web { label "Web $& <\\"beta\\">" description "Sells." link "https://example.com" }
  service Api { description "Answers." }
}
organization Org { team Core { label "Core team" owns Web } }
deploy Prod { oci "web" { realizes Web } }`;

const names = (options: { nodeControls?: boolean; emptyStateLabels?: EmptyStateLabels }) => {
  const { svg } = compile(KRS, { diagramType: "system", ...options });
  return {
    svg,
    buttons: [
      ...svg.matchAll(/data-(\w+)-button="[^>]*role="button" tabindex="0" aria-label="([^"]*)"/g),
    ]
      .map((m) => `${m[1]}: ${m[2]}`)
      .sort(),
  };
};

it("names each control of a card by what it does and to which node", () => {
  const web = "Web $&amp; &lt;&quot;beta&quot;&gt;";
  expect(names({ nodeControls: true }).buttons).toEqual([
    `deploy: Show ${web} in the Deploy view`,
    "info: Details of Api",
    `info: Details of ${web}`,
    `link: Links of ${web}: 1`,
    "team: Show Core team in the Org view",
  ]);
});

it("takes the names from the viewer's language", () => {
  const emptyStateLabels = { controlDetails: "{name} の詳細", controlTeam: "{team} へ" };
  const { buttons } = names({ nodeControls: true, emptyStateLabels });
  expect(buttons).toContain("info: Api の詳細");
  expect(buttons).toContain("team: Core team へ");
});

it("draws the chips of a static SVG as text, not as buttons", () => {
  const { svg } = names({});
  expect(svg).toContain("data-link-button=");
  expect(svg).toContain("data-team-button=");
  expect(svg).not.toMatch(/role="button"|tabindex|aria-label/);
});
