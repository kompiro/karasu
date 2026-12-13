// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { useRef, useState } from "react";
import { InjectedHtml } from "../components/InjectedHtml.js";
import { usePaneTransform } from "./usePaneTransform.js";

afterEach(cleanup);

/** A drawing whose root names its size, as the renderer's does. */
const svgOf = (width: number, height: number) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}"></svg>`;
const TALL = svgOf(320, 6000);
const SMALL = svgOf(320, 200);

interface PaneProps {
  svg: string;
  diagramKey?: string;
  fitRequest?: number;
}

/** The DOM the hook works on, without the rest of `PreviewPane`. */
function Pane({ svg, diagramKey = "a", fitRequest = 0 }: PaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const clipRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<HTMLDivElement>(null);
  const { transform, startDrag, drag, endDrag } = usePaneTransform({
    containerRef,
    clipRef,
    layerRef,
    svg,
    diagramKey,
    fitRequest,
  });
  const [clicks, setClicks] = useState(0);
  return (
    <div
      ref={containerRef}
      data-clicks={clicks}
      data-testid="pane"
      data-transform={JSON.stringify(transform)}
      onMouseDown={startDrag}
      onMouseMove={drag}
      onMouseUp={(e) => {
        if (endDrag(e)) setClicks((n) => n + 1);
      }}
    >
      <div ref={clipRef} data-testid="clip">
        <InjectedHtml ref={layerRef} html={svg} />
      </div>
    </div>
  );
}

function mount(props: PaneProps) {
  const view = render(<Pane {...props} />);
  const pane = view.getByTestId("pane");
  // jsdom lays nothing out, so the frame's size is set by hand.
  const resize = (width: number, height: number) => {
    const clip = view.getByTestId("clip");
    Object.defineProperty(clip, "clientWidth", { value: width, configurable: true });
    Object.defineProperty(clip, "clientHeight", { value: height, configurable: true });
  };
  resize(640, 600);
  return {
    pane,
    resize,
    redraw: (next: PaneProps) => view.rerender(<Pane {...next} />),
    transform: () => JSON.parse(pane.dataset.transform!) as { scale: number; x: number; y: number },
    wheel: (steps: number, at = { clientX: 0, clientY: 0 }) => {
      for (let i = 0; i < Math.abs(steps); i++) {
        const deltaY = steps > 0 ? -100 : 100;
        act(() => {
          pane.dispatchEvent(new WheelEvent("wheel", { deltaY, cancelable: true, ...at }));
        });
      }
    },
  };
}

const FITTED = { scale: 1, x: 0, y: 0 };

describe("usePaneTransform (#3883)", () => {
  it("lets a shrunk diagram be zoomed to five times its natural size", () => {
    const { wheel, transform } = mount({ svg: TALL });
    wheel(60);
    // The pane shows it at 0.1 of its natural size, so 5x natural is scale 50.
    expect(transform().scale).toBeCloseTo(50);
  });

  it("keeps the drawn size when the same diagram is redrawn at another size", () => {
    const { wheel, transform, redraw } = mount({ svg: TALL });
    wheel(22);
    const before = transform().scale;
    redraw({ svg: SMALL });
    expect(transform().scale).toBeCloseTo(before * 0.1);
  });

  it("leaves the pane's own resize out of the redraw's ratio", () => {
    const { wheel, transform, redraw, resize } = mount({ svg: TALL });
    wheel(22);
    const before = transform().scale;
    // Half the height: the diagram is shrunk twice as far, and drawn half as large.
    resize(640, 300);
    redraw({ svg: svgOf(320, 3000) });
    // 0.05 before and 0.1 after, both in the pane as it is now.
    expect(transform().scale).toBeCloseTo(before * 0.5);
  });

  it("stays fitted through a redraw, and starts fitted for another diagram", () => {
    const { wheel, transform, redraw } = mount({ svg: TALL });
    redraw({ svg: SMALL });
    expect(transform()).toEqual(FITTED);
    wheel(3);
    redraw({ svg: TALL, diagramKey: "b" });
    expect(transform()).toEqual(FITTED);
  });

  it("goes back to fitted on each fit request, and only then", () => {
    const { wheel, transform, redraw } = mount({ svg: TALL, fitRequest: 4 });
    wheel(3);
    redraw({ svg: TALL, fitRequest: 4 });
    expect(transform().scale).toBeGreaterThan(1);
    redraw({ svg: TALL, fitRequest: 5 });
    expect(transform()).toEqual(FITTED);
    wheel(3);
    redraw({ svg: TALL, fitRequest: 6 });
    expect(transform()).toEqual(FITTED);
  });

  it("stays fitted when the pointer moves a little during a click", () => {
    const { pane, transform, redraw } = mount({ svg: TALL });
    fireEvent.mouseDown(pane, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(pane, { clientX: 101, clientY: 100 });
    fireEvent.mouseMove(pane, { clientX: 103, clientY: 97 });
    fireEvent.mouseUp(pane, { clientX: 103, clientY: 97 });
    expect(transform()).toEqual(FITTED);
    redraw({ svg: SMALL });
    expect(transform()).toEqual(FITTED);
  });

  it("pans by the whole offset from the press once it is more than a click", () => {
    const { pane, transform } = mount({ svg: TALL });
    fireEvent.mouseDown(pane, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(pane, { clientX: 102, clientY: 100 });
    fireEvent.mouseMove(pane, { clientX: 105, clientY: 101 });
    expect(transform()).toEqual({ scale: 1, x: 5, y: 1 });
    // Back near the press: still the same pan, not a click.
    fireEvent.mouseMove(pane, { clientX: 101, clientY: 100 });
    expect(transform()).toEqual({ scale: 1, x: 1, y: 0 });
    fireEvent.mouseUp(pane, { clientX: 101, clientY: 100 });
    expect(pane.dataset.clicks).toBe("0");
    fireEvent.mouseDown(pane, { button: 0, clientX: 101, clientY: 100 });
    fireEvent.mouseUp(pane, { clientX: 102, clientY: 100 });
    expect(pane.dataset.clicks).toBe("1");
  });

  it("continues a drag from where a zoom or a fit in the middle of it left the diagram", () => {
    const { pane, wheel, transform, redraw } = mount({ svg: TALL });
    fireEvent.mouseDown(pane, { button: 0, clientX: 100, clientY: 100 });
    fireEvent.mouseMove(pane, { clientX: 130, clientY: 100 });
    expect(transform()).toEqual({ scale: 1, x: 30, y: 0 });

    wheel(5, { clientX: 130, clientY: 100 });
    const zoomed = transform();
    fireEvent.mouseMove(pane, { clientX: 131, clientY: 102 });
    expect(transform().x).toBeCloseTo(zoomed.x + 1);
    expect(transform().y).toBeCloseTo(zoomed.y + 2);

    redraw({ svg: TALL, fitRequest: 1 });
    fireEvent.mouseMove(pane, { clientX: 134, clientY: 102 });
    expect(transform()).toEqual({ scale: 1, x: 3, y: 0 });
  });
});
