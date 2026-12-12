// @vitest-environment jsdom
import { createRef, type ReactElement } from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, cleanup } from "@testing-library/react";
import { InjectedHtml, type InjectedHtmlProps } from "./InjectedHtml.js";

afterEach(cleanup);

describe("InjectedHtml (#2789)", () => {
  // The test of the fix itself. react-dom 19.2 re-assigned `innerHTML` whenever
  // the `{ __html }` object was a new one; 19.3 compares the string first, so on
  // it the DOM tests below pass with an inline literal too (#3806). This one
  // reads the object React is handed, so it fails without the memo on any
  // version. The probe calls the component inside its own render, which is what
  // makes the returned element readable while the hooks still run.
  it.each([
    ["div", {}],
    ["span", { as: "span" }],
  ] as const)("hands React the same { __html } object until the string changes (%s)", (tag, as) => {
    const handed: { __html: string }[] = [];
    function Probe(props: InjectedHtmlProps) {
      const element = InjectedHtml(props) as ReactElement<{
        dangerouslySetInnerHTML: { __html: string };
      }>;
      expect(element.type).toBe(tag);
      handed.push(element.props.dangerouslySetInnerHTML);
      return element;
    }

    const { rerender } = render(<Probe {...as} html="<b>1</b>" />);
    rerender(<Probe {...as} html="<b>1</b>" className="changed" />);
    rerender(<Probe {...as} html="<b>2</b>" className="changed" />);

    expect(handed.map((o) => o.__html)).toEqual(["<b>1</b>", "<b>1</b>", "<b>2</b>"]);
    expect(handed[1]).toBe(handed[0]);
    expect(handed[2]).not.toBe(handed[1]);
  });

  // What a user sees, whichever way React decides to re-inject. Not a test of
  // the memo: see above.
  it("keeps the injected nodes, and state applied to them, across a same-value re-render", () => {
    const ref = createRef<HTMLDivElement>();
    const { rerender } = render(<InjectedHtml ref={ref} html='<g id="a"></g>' />);
    const before = ref.current!.querySelector("#a")!;
    before.classList.add("karasu-highlighted");

    // A parent re-render with a new props object but the same string.
    rerender(<InjectedHtml ref={ref} html='<g id="a"></g>' className="changed" />);

    const after = ref.current!.querySelector("#a")!;
    expect(after).toBe(before);
    expect(after.classList.contains("karasu-highlighted")).toBe(true);
  });

  it("replaces the injected nodes when the string changes", () => {
    const ref = createRef<HTMLDivElement>();
    const { rerender } = render(<InjectedHtml ref={ref} html='<g id="a"></g>' />);
    const before = ref.current!.querySelector("#a")!;

    rerender(<InjectedHtml ref={ref} html='<g id="a" data-v="2"></g>' />);

    const after = ref.current!.querySelector("#a")!;
    expect(after).not.toBe(before);
    expect(after.getAttribute("data-v")).toBe("2");
  });

  it("renders a span when asked, with the passed attributes", () => {
    const { container } = render(
      <InjectedHtml as="span" className="icon" aria-hidden="true" html="<svg></svg>" />,
    );
    const span = container.querySelector("span.icon")!;
    expect(span.getAttribute("aria-hidden")).toBe("true");
    expect(span.querySelector("svg")).not.toBeNull();
  });
});
