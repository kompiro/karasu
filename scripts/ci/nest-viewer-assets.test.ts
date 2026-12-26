import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import config from "../../packages/nest/cloudflare.config.ts";
import wranglerConfig from "../../packages/nest/wrangler.config.ts";

// Fences how karasu-nest publishes the gallery viewer (#2998, TPL-2993).
//
// The staged `viewer.html` carries the viewer's script, and the nest origin
// holds the session cookie. Served there as a page of its own, without the
// sandbox `/g/<id>` adds, that script would run with the session's authority.
// `cloudflare.config.ts` prevents it by sending every path except `/assets/*` to the
// Worker first, which never serves the template bare. Nothing else would
// notice the day that line is loosened: the unit tests fake the binding, and
// the page still works.
//
// The deploy also has to stage the viewer before `cf deploy` runs, or the assets
// directory does not exist.

const REPO_ROOT = resolve(import.meta.dirname, "../..");
const read = (path: string): string => readFileSync(join(REPO_ROOT, path), "utf8");

describe("karasu-nest viewer assets", () => {
  it("serves only /assets/* statically; everything else reaches the Worker first", () => {
    expect(config.worker?.assets).toEqual({
      runWorkerFirst: ["/*", "!/assets/*"],
      htmlHandling: "none",
      notFoundHandling: "none",
    });
    expect(config.worker?.env?.ASSETS).toEqual({ type: "assets" });
  });

  it("publishes the directory the viewer is staged into", () => {
    expect(wranglerConfig).toMatchObject({ assetsDirectory: "./viewer-assets" });
  });

  it("stages the viewer before the deploy step", () => {
    const workflow = read(".github/workflows/nest-deploy.yml");
    const stage = workflow.indexOf("pnpm --filter @karasu-tools/nest run build:viewer");
    const deploy = workflow.indexOf("exec cf deploy");
    expect(stage).toBeGreaterThan(-1);
    expect(stage).toBeLessThan(deploy);
  });
});
