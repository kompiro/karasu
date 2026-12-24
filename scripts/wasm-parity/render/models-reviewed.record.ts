import { afterEach, expect, it } from "vitest";
import cases from "./reviewed-cases.json" with { type: "json" };
import { drawReviewed, type ReviewedCase } from "./reviewed-cases.ts";
import { REVIEWED } from "./units.ts";

afterEach(() => REVIEWED.delete("now"));

it.each((cases as ReviewedCase[]).map((reviewed, i) => ({ reviewed, i })))(
  "draws reviewed case $i",
  async ({ reviewed }) => {
    REVIEWED.add("now");
    await expect(drawReviewed(reviewed)).resolves.toBeUndefined();
  },
);
