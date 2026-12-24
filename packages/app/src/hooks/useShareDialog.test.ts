// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import { useShareDialog } from "./useShareDialog.js";
import { buildShareUrls, type SharePayload } from "../utils/inline-share.js";

vi.mock("../utils/inline-share.js", async (original) => ({
  ...(await original<typeof import("../utils/inline-share.js")>()),
  buildShareUrls: vi.fn<typeof buildShareUrls>(() => ({ fragmentUrl: "f", unfurlUrl: "u" })),
}));

beforeEach(() => {
  const clipboard = { writeText: vi.fn<Clipboard["writeText"]>(async () => {}) };
  vi.stubGlobal("navigator", { ...navigator, clipboard });
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.mocked(buildShareUrls).mockClear();
  history.replaceState(null, "", "#");
});

// #4241: `T` in `x/y` and in `x_y` share the anchor that names the organization,
// so the app writes `#krs-org-T` for the one that form opens.
it.each([
  ["#krs-org-A.T?file=%2Fi.krs", ["A", "T"], { node: "T", organization: "A" }],
  ["#krs-org-T?file=%2Fi.krs", ["x/y", "T"], { node: "T" }],
  [encodeURI("#krs-org-企画"), ["x/y", "企画"], { node: "企画" }],
])("shares a team at %s by the form that opens it", async (hash, viewPath, named) => {
  history.replaceState(null, "", hash);
  const payload = {} as SharePayload;
  const { result } = renderHook(() =>
    useShareDialog({
      activeView: "org",
      viewPath,
      isOrgTreeViewOpen: false,
      isEntityViewOpen: false,
      hasEntityView: false,
      getShareBundle: async () => payload,
    }),
  );
  await act(() => result.current.handleShare());
  expect(vi.mocked(buildShareUrls).mock.calls[0][0].target).toEqual({ view: "org", ...named });
});

it("reads the team and its link together, before the project is bundled", async () => {
  history.replaceState(null, "", "#krs-org-x_y.T");
  const { result } = renderHook(() =>
    useShareDialog({
      activeView: "org",
      viewPath: ["x_y", "T"],
      isOrgTreeViewOpen: false,
      isEntityViewOpen: false,
      hasEntityView: false,
      getShareBundle: async () => {
        // The visitor goes on to the team the older form opens.
        history.replaceState(null, "", "#krs-org-T");
        return {} as SharePayload;
      },
    }),
  );
  await act(() => result.current.handleShare());
  expect(vi.mocked(buildShareUrls).mock.calls[0][0].target).toMatchObject({ organization: "x_y" });
});
