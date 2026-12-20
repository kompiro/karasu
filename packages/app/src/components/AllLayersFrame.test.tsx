// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { LocaleProvider } from "../i18n/index.js";
import { AllLayersFrame } from "./AllLayersFrame.js";

afterEach(cleanup);

describe("AllLayersFrame", () => {
  it.each([
    ["en", "Full diagram view"],
    ["ja", "全レイヤーの図"],
  ] as const)("names the frame in the selected locale (%s) (#3834)", (locale, title) => {
    const { getByTitle } = render(
      <LocaleProvider initialLocale={locale}>
        <AllLayersFrame svg="<svg></svg>" />
      </LocaleProvider>,
    );
    expect(getByTitle(title).tagName).toBe("IFRAME");
  });
});
