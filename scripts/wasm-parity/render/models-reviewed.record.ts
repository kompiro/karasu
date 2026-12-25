import { afterEach, expect, it } from "vitest";
import cases from "./reviewed-cases.json" with { type: "json" };
import { drawReviewed, type ReviewedCase } from "./reviewed-cases.ts";
import * as views from "./reviewed-views.ts";
import { REVIEWED } from "./reviewed-now.ts";

afterEach(() => REVIEWED.clear());

it.each((cases as ReviewedCase[]).map((reviewed, i) => ({ reviewed, i })))(
  "draws reviewed case $i",
  async ({ reviewed }) => {
    REVIEWED.add(reviewed.name ?? "now");
    await expect(drawReviewed(reviewed)).resolves.toBeUndefined();
  },
);

it.each(Object.entries(views))("calls the other views: %s", (_, draw) => {
  REVIEWED.add("now");
  expect(draw).not.toThrow();
});
