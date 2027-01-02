/**
 * Puts the skill together (#4569): `pnpm --filter @karasu-tools/sandbox-skill build`.
 * It writes `dist/karasu-reverse-sandbox/` and its ZIP, from this commit and the
 * viewer that `packages/app`'s `build:standalone-view` has just built.
 */
import {
  copyFileSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { PROJECT_SLOT, RAW_CHARACTERS, unicodeEscape } from "@karasu-tools/app/embedded-project";
import { build, type BuildOptions } from "esbuild";
import { zipSync } from "fflate";
import { formatPackage, packagesOfModules } from "../../../scripts/ci/bundled-packages.ts";
import {
  collectNotices,
  type DependencyNotice,
  renderNotices,
} from "../../../scripts/ci/generate-third-party-notices.ts";
import { stageReference } from "../../cli/scripts/stage-reference.ts";
import { SKILL_FILE } from "./gen-skill.ts";

const PACKAGE = resolve(import.meta.dirname, "..");
const REPO = resolve(PACKAGE, "../..");
const CLI = join(REPO, "packages/cli");
const APP = join(REPO, "packages/app");

export const SKILL_NAME = "karasu-reverse-sandbox";
const DIST = join(PACKAGE, "dist");

/** Code for Node.js in one file, with the dependencies inside. Returns what went in. */
async function bundle(options: BuildOptions): Promise<string[]> {
  const { metafile } = await build({
    absWorkingDir: PACKAGE,
    bundle: true,
    platform: "node",
    format: "esm",
    target: "node22.12",
    // The workspace packages from their source, as the CLI's own build has them.
    alias: {
      "@karasu-tools/core": join(REPO, "packages/core/src/index.ts"),
      "@karasu-tools/i18n": join(REPO, "packages/i18n/src/index.ts"),
    },
    minify: true,
    // commander and yaml are CommonJS, and `require` Node's own modules.
    banner: {
      js: 'import{createRequire as __createRequire}from"node:module";const require=__createRequire(import.meta.url);',
    },
    legalComments: "none",
    metafile: true,
    logLevel: "warning",
    ...options,
  });
  return Object.values(metafile!.outputs).flatMap(({ inputs }) => Object.keys(inputs));
}

/** The notices of everything in the skill: the CLI, the viewer and the two scripts. */
function notices(): DependencyNotice[] {
  const all = [CLI, APP, PACKAGE].flatMap(collectNotices);
  const byId = new Map(all.map((notice) => [formatPackage(notice), notice]));
  return [...byId.values()].sort(
    (a, b) => a.name.localeCompare(b.name) || a.version.localeCompare(b.version),
  );
}

/** The built page; throws when Claude would refuse it, or when it has no place for a model. */
function viewer(): string {
  const page = readFileSync(join(APP, "dist-standalone/view.html"), "utf8");
  const raw = page.match(RAW_CHARACTERS);
  if (raw) throw new Error(`the viewer has a raw ${unicodeEscape(raw[0])}`);
  if (page.split(PROJECT_SLOT).length !== 2) throw new Error(`the viewer has no ${PROJECT_SLOT}`);
  return page;
}

export async function buildSkill(outDir: string = join(DIST, SKILL_NAME)): Promise<string> {
  const { version } = JSON.parse(readFileSync(join(CLI, "package.json"), "utf8")) as {
    version: string;
  };
  rmSync(outDir, { recursive: true, force: true });
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(outDir, path)), { recursive: true });
    writeFileSync(join(outDir, path), text);
  };

  // The committed guide has a mark and not the version: the release that raises
  // the version would otherwise have to generate it again.
  const guide = readFileSync(SKILL_FILE, "utf8").replaceAll("{{KARASU_VERSION}}", version);
  if (!guide.includes(version) || guide.includes("{{"))
    throw new Error("SKILL.md has a stray mark");
  write("SKILL.md", guide);
  write("assets/view.html", viewer());

  const modules = [
    ...(await bundle({
      entryPoints: [join(CLI, "src/index.ts")],
      outfile: join(outDir, "vendor/karasu/dist/index.js"),
    })),
    ...(await bundle({
      entryPoints: { handover: "src/handover-main.ts", setup: "src/setup-main.ts" },
      outdir: join(outDir, "scripts"),
      outExtension: { ".js": ".mjs" },
    })),
  ];
  // The CLI reads its version from `../package.json`, and is an ES module by it.
  write(
    "vendor/karasu/package.json",
    `${JSON.stringify({ name: "karasu", version, license: "Apache-2.0", type: "module" }, null, 2)}\n`,
  );
  stageReference(REPO, join(outDir, "vendor/karasu/dist/reference"));

  const listed = notices();
  const named = new Set(listed.map(formatPackage));
  const unnamed = packagesOfModules(modules, PACKAGE)
    .map(formatPackage)
    .filter((id) => !named.has(id));
  if (unnamed.length > 0) throw new Error(`no notice for ${unnamed.join(", ")}`);
  write("THIRD_PARTY_NOTICES.md", renderNotices(SKILL_NAME, listed));
  copyFileSync(join(REPO, "LICENSE"), join(outDir, "LICENSE"));
  return outDir;
}

/** The ZIP that a user adds to Claude: the skill's folder at its top. */
export function zipSkill(skillDir: string, file: string): void {
  const paths = readdirSync(skillDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort();
  const files = paths.map((path) => [
    `${SKILL_NAME}${path.slice(skillDir.length)}`,
    new Uint8Array(readFileSync(path)),
  ]);
  writeFileSync(file, zipSync(Object.fromEntries(files), { level: 9 }));
}

// Only run when invoked directly (not when imported by tests).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const zip = join(DIST, `${SKILL_NAME}.zip`);
  zipSkill(await buildSkill(), zip);
  process.stdout.write(`Wrote ${zip} (${statSync(zip).size} bytes)\n`);
}
