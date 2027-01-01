// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { compile } from "@karasu-tools/core";
import { LocaleProvider } from "../i18n/index.js";
import { useEmptyStateLabels } from "../i18n/use-empty-state-labels.js";
import type { Locale } from "../i18n/locale.js";
import { stripInteractiveChrome } from "../utils/download-svg.js";
import { PreviewPane } from "./PreviewPane.js";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

// The controls a card of the diagram draws are buttons with names, and the keyboard
// presses them as the mouse does (#4495).

const model = (note = "Sells.") => `system Shop {
  service Web { description "${note}" link "https://example.com" domain Cart {} }
  service Api { description "Answers." }
  Web -> Api "asks"
}
organization Org { team Core { label "Core team" owns Web } }
deploy Prod { oci "web" { realizes Web } }`;

const on = {
  deploy: vi.fn<(serviceId: string) => void>(),
  team: vi.fn<(teamId: string, teamPath?: readonly string[]) => void>(),
  expand: vi.fn<(serviceId: string) => void>(),
};

function Pane({ krs = model(), expanded = [] as string[] }) {
  const emptyStateLabels = useEmptyStateLabels();
  const result = compile(krs, {
    interactive: true,
    nodeControls: true,
    expandedContainers: new Set(expanded),
    emptyStateLabels,
  });
  if (result.diagramType !== "system") throw new Error("expected the system view");
  return (
    <PreviewPane
      svg={result.svg}
      diagnostics={[]}
      nodeMetadata={result.nodeMetadata}
      nodeMetadataByPath={result.nodeMetadataByPath}
      systemIds={new Set(Array.from(krs.matchAll(/^system (\w+)/gm), (m) => m[1]!))}
      onDeployButtonClick={on.deploy}
      onTeamButtonClick={on.team}
      onExpandToggle={on.expand}
    />
  );
}

function open(locale: Locale = "en", krs = model()) {
  const tree = (props: Parameters<typeof Pane>[0]) => (
    <LocaleProvider initialLocale={locale}>
      <Pane {...props} />
    </LocaleProvider>
  );
  const view = render(tree({ krs }));
  const button = (name: string) => view.getByRole("button", { name });
  return {
    user: userEvent.setup(),
    ...view,
    button,
    show: (props: Parameters<typeof Pane>[0]) => view.rerender(tree(props)),
    press: (name: string, key = "Enter") => {
      button(name).focus();
      return fireEvent.keyDown(button(name), { key });
    },
    panel: () => view.container.querySelector<HTMLElement>(".node-detail-panel"),
  };
}

it.each([
  [
    "en",
    [
      "Details of Web",
      "Links of Web: 1",
      "Show Core team in the Org view",
      "Show Web in the Deploy view",
    ],
  ],
  [
    "ja",
    [
      "Web の詳細",
      "Web のリンク: 1",
      "Core team を Org ビューで表示",
      "Web を Deploy ビューで表示",
    ],
  ],
] as const)("names them in the reader's language: %s", (locale, names) => {
  const { button } = open(locale);
  for (const name of names) expect(button(name).getAttribute("tabindex")).not.toBeNull();
});

describe("a key on a control", () => {
  it.each(["Enter", " "])(
    "%j on ⓘ opens the details, and Esc gives focus back to it",
    async (key) => {
      const { user, button, press, panel, show } = open();
      expect(press("Details of Web", key)).toBe(false);
      expect(panel()?.textContent).toContain("Sells.");
      expect(document.activeElement).toBe(panel());
      // An edit meanwhile has drawn another ⓘ in its place.
      show({ krs: model("Sells more.") });
      await user.keyboard("{Escape}");
      expect(panel()).toBeNull();
      expect(document.activeElement).toBe(button("Details of Web"));
    },
  );

  it("Esc gives focus back to a card whose system was renamed meanwhile", async () => {
    // The second Web has a key of its own, which holds the name of its system.
    const two = (name: string) => `${model()}
system ${name} { service Web { label "Mart web" description "Sells too." } }`;
    const { user, button, press, show } = open("en", two("Mart"));
    press("Details of Mart web");
    show({ krs: two("Market") });
    await user.keyboard("{Escape}");
    expect(document.activeElement).toBe(button("Details of Mart web"));
  });

  it("does what a click on it does", () => {
    const { press, panel } = open();
    press("Links of Web: 1");
    expect(panel()?.textContent).toContain("https://example.com");
    press("Show Web in the Deploy view");
    expect(on.deploy).toHaveBeenCalledExactlyOnceWith("Web");
    press("Show Core team in the Org view");
    expect(on.team).toHaveBeenCalledExactlyOnceWith("Core", ["Org", "Core"]);
  });

  it("is one press while it is held, and another key is none", () => {
    const { button, press, panel } = open();
    press("Details of Web", "a");
    fireEvent.keyDown(button("Details of Web"), { key: "Enter", repeat: true });
    expect(panel()).toBeNull();
  });

  it("keeps the reader's place on ⊕ when it turns into ⊖", () => {
    const { button, press, show } = open();
    press("Expand Web");
    expect(on.expand).toHaveBeenCalledExactlyOnceWith("Web");
    show({ expanded: ["Web"] });
    expect(document.activeElement).toBe(button("Collapse Web"));
    // Only the redraw that the press asked for: a later one takes no focus.
    (document.activeElement as SVGElement).blur();
    show({ expanded: ["Web"], krs: model("Sells more.") });
    expect(document.activeElement).toBe(document.body);
  });
});

describe("one Tab stop for the diagram (#4523)", () => {
  const stops = (root: HTMLElement) =>
    [...root.querySelectorAll('.preview-zoom-layer [tabindex="0"]')].map((el) =>
      el.getAttribute("aria-label"),
    );
  const at = () => document.activeElement?.getAttribute("aria-label");

  it("goes past it with one Tab, and comes back to the control left", async () => {
    const { user, container, button } = open();
    expect(stops(container)).toEqual(["Links of Web: 1"]);
    await user.tab();
    expect(at()).toBe("Links of Web: 1");
    button("Details of Api").focus();
    expect(stops(container)).toEqual(["Details of Api"]);
    await user.tab();
    expect(document.activeElement).toBe(document.body);
    await user.tab({ shift: true });
    expect(at()).toBe("Details of Api");
  });

  it("goes with the arrow keys along a card, its ⊕ included, and between the cards", async () => {
    const { user, button } = open();
    button("Links of Web: 1").focus();
    for (const [key, name] of [
      ["ArrowLeft", "Links of Web: 1"],
      ["ArrowRight", "Show Core team in the Org view"],
      ["ArrowRight", "Details of Web"],
      ["ArrowRight", "Show Web in the Deploy view"],
      ["ArrowRight", "Expand Web"],
      ["ArrowRight", "Expand Web"],
      ["ArrowDown", "Details of Api"],
      ["ArrowDown", "Details of Api"],
      ["ArrowUp", "Links of Web: 1"],
      ["End", "Details of Api"],
      ["Home", "Links of Web: 1"],
    ]) {
      await user.keyboard(`{${key}}`);
      expect(at()).toBe(name);
    }
  });

  it("puts the ⊖ of an expanded service just before the cards in its frame", async () => {
    const krs = `system Shop {
  service A { description "First." }
  service B { domain X { description "One." } }
  service C { description "Last." }
}`;
    const { user, button, show } = open("en", krs);
    show({ krs, expanded: ["B"] });
    button("Collapse B").focus();
    await user.keyboard("{ArrowDown}");
    expect(at()).toBe("Details of X");
    await user.keyboard("{ArrowUp}");
    expect(at()).toBe("Collapse B");
  });

  it("leaves an arrow key with a modifier alone", () => {
    const { button } = open();
    button("Links of Web: 1").focus();
    expect(fireEvent.keyDown(button("Links of Web: 1"), { key: "ArrowRight", altKey: true })).toBe(
      true,
    );
    expect(at()).toBe("Links of Web: 1");
  });

  it("keeps it on the ⊖ of the second of two systems through an edit", () => {
    const krs = (note: string) => `system Shop {
  service Web { description "${note}" }
  service Pay [external] {}
  Web -> Pay
}
system Mart {
  service Mob {}
  service Ship [external] {}
  Mob -> Ship
}`;
    const { container, show } = open("en", krs("Sells."));
    const both = () => [
      ...container.querySelectorAll<SVGElement>('[data-collapse-category="external"]'),
    ];
    expect(both()).toHaveLength(2);
    both()[1]!.focus();
    show({ krs: krs("Sells more.") });
    expect(both().map((el) => el.getAttribute("tabindex"))).toEqual(["-1", "0"]);
  });

  it("keeps the stop through an edit, and takes the first when its card is gone", () => {
    const { container, button, show } = open();
    button("Details of Api").focus();
    (document.activeElement as SVGElement).blur();
    show({ krs: model("Sells more.") });
    expect(stops(container)).toEqual(["Details of Api"]);
    expect(document.activeElement).toBe(document.body);
    show({ krs: `system Shop { service Web { description "Alone." } }` });
    expect(stops(container)).toEqual(["Details of Web"]);
  });
});

describe("the button in focus is panned into sight (#4523)", () => {
  const rect = (x: number, size: number) => new DOMRect(x, x, size, size);
  const place = vi.spyOn(Element.prototype, "getBoundingClientRect");
  afterEach(() => place.mockReset());
  /** Every control is at `x` in a pane of 500 x 500, while it is on the page. */
  const controlsAt = (x: number) =>
    place.mockImplementation(function (this: Element) {
      if (!this.isConnected) return rect(0, 0);
      return this.getAttribute("role") === "button" ? rect(x, 10) : rect(100, 500);
    });
  const moved = (root: HTMLElement) =>
    root.querySelector<HTMLElement>(".preview-zoom-layer")!.style.transform;

  it("when it is outside, and not when it is inside", () => {
    const { container, button } = open();
    controlsAt(300);
    act(() => button("Details of Web").focus());
    expect(moved(container)).toContain("translate(0px)");
    controlsAt(700);
    act(() => button("Details of Api").focus());
    expect(moved(container)).toContain("translate(-134px, -134px)");
  });

  it("not when a redraw in the same moment has taken it away", () => {
    const { container, button, show } = open();
    controlsAt(300);
    act(() => {
      button("Details of Web").focus();
      show({ krs: model("Sells more.") });
    });
    expect(moved(container)).toContain("translate(0px)");
  });

  it("not when the reader comes back from another window", () => {
    const { container, button } = open();
    controlsAt(300);
    const control = button("Details of Web");
    act(() => control.focus());
    controlsAt(700);
    // The window takes focus from it, and the page still holds it as the active element.
    fireEvent.blur(control);
    fireEvent.focus(control);
    expect(moved(container)).toContain("translate(0px)");
    // Gone to another control and back is not that.
    controlsAt(300);
    act(() => button("Details of Api").focus());
    controlsAt(700);
    act(() => control.focus());
    expect(moved(container)).toContain("translate(-134px, -134px)");
  });
});

it("says nothing of arrow keys for a diagram without controls", () => {
  const { container, rerender } = open();
  const layer = () => container.querySelector(".preview-zoom-layer")!;
  expect(layer().getAttribute("aria-label")).toContain("Arrow keys");
  rerender(
    <LocaleProvider initialLocale="en">
      <PreviewPane svg={compile(model()).svg} diagnostics={[]} nodeMetadata={new Map()} />
    </LocaleProvider>,
  );
  expect(layer().hasAttribute("role")).toBe(false);
  expect(layer().hasAttribute("aria-label")).toBe(false);
});

describe("the reader's place through the redraw of a ⊕", () => {
  const second = `${model()}
system Mart { service Web { label "Mart web" domain Stock {} } }`;

  it("comes back to the pressed one of two services with the same id", () => {
    const { button, press, show } = open("en", second);
    press("Expand Mart web");
    show({ krs: second, expanded: ["Web"] });
    expect(document.activeElement).toBe(button("Collapse Mart web"));
  });

  it("stays on the control the reader has gone on to before the redraw", () => {
    const { button, press, show } = open();
    press("Expand Web");
    button("Details of Api").focus();
    show({ expanded: ["Web"] });
    expect(document.activeElement).toBe(button("Details of Api"));
  });

  it("stays on that control when the redraw gives another card its card's id", () => {
    const krs = `system Shop {
  service A { domain X { label "AX" description "One." } }
  service B { domain X { label "BX" description "Two." } }
}`;
    const { button, press, show } = open("en", krs);
    show({ krs, expanded: ["B"] });
    press("Expand A");
    button("Details of BX").focus();
    show({ krs, expanded: ["B", "A"] });
    expect(document.activeElement).toBe(button("Details of BX"));
  });

  it("goes back to the pressed one when the redraw has taken that control away", () => {
    const { button, press, show } = open();
    press("Expand Web");
    button("Details of Web").focus();
    show({ expanded: ["Web"] });
    expect(document.activeElement).toBe(button("Collapse Web"));
  });
});

it("a press that replaces the pane leaves focus on the tab of the view, not on the page", () => {
  const pane = (key: string) => (
    <LocaleProvider initialLocale="en">
      <div className="diagram-tab-bar" role="tablist">
        <button role="tab" aria-selected="true">
          Org
        </button>
      </div>
      <Pane key={key} />
    </LocaleProvider>
  );
  const { getByRole, rerender } = render(pane("diagram"));
  const chip = getByRole("button", { name: "Show Core team in the Org view" });
  (chip as unknown as SVGElement).focus();
  fireEvent.keyDown(chip, { key: "Enter" });
  rerender(pane("org-tree"));
  expect(document.activeElement).toBe(getByRole("tab"));
});

it("a click on ⓘ takes no focus into the panel", async () => {
  const { user, button, panel } = open();
  await user.click(button("Details of Web"));
  expect(panel()).not.toBeNull();
  expect(panel()!.contains(document.activeElement)).toBe(false);
});

it("the focus canvas covers them, and its copies of the cards hold no button in a button", async () => {
  const { user, container } = open();
  fireEvent.mouseOver(container.querySelector('.preview-container svg [data-node-id="Web"] rect')!);
  await user.click(container.querySelector(".node-focus-pill")!);
  expect(container.querySelector(".preview-zoom-clip")!.hasAttribute("inert")).toBe(true);
  expect(container.querySelector(".focus-canvas__card")).not.toBeNull();
  expect(
    container.querySelector(".focus-canvas__card :is([role], [tabindex], [aria-label])"),
  ).toBeNull();
  await user.keyboard("{Escape}");
  expect(container.querySelector(".preview-zoom-clip")!.hasAttribute("inert")).toBe(false);
});

it("an exported file keeps the chips as text, and no button", () => {
  const { container } = open();
  const out = stripInteractiveChrome(
    new XMLSerializer().serializeToString(container.querySelector(".preview-zoom-layer > svg")!),
  );
  expect(out).toContain("data-link-button=");
  expect(out).toContain("data-team-button=");
  expect(out).not.toMatch(/role="button"|tabindex=|aria-label=/);
});
