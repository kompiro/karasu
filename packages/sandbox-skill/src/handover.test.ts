import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  truncateSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { PROJECT_SLOT } from "@karasu-tools/app/embedded-project";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ALLOWED_EXTENSIONS, parseZipForImport } from "@karasu-tools/app/import-project-zip";
import { CollectError, collectProject, KEPT } from "./collect.ts";
import { handover, projectName, projectZip } from "./handover.ts";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "karasu-handover-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function project(files: Record<string, string>): string {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  return join(dir, "index.krs");
}

const collected = async (entry: string) => [...(await collectProject(entry)).files.keys()];

/** The reasons the project at `entry` is refused for. */
async function problems(entry: string): Promise<readonly string[]> {
  const error = await collectProject(entry).catch((caught: unknown) => caught);
  expect(error).toBeInstanceOf(CollectError);
  return (error as CollectError).problems;
}

const PICTURE =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><path d="M0 0h8"/></svg>';

/** A model with each kind of file it can use, beside files it does not. */
const WHOLE = {
  "index.krs": [
    '@import "./look/main.krs.style"',
    'import { Payment } from "./parts/payment.krs"',
    'import "./more/"',
    'system Shop { service Api { link "./notes/Api.md" "Note" } Api -> Payment "charges" }',
  ].join("\n"),
  "look/main.krs.style": '#Api { shape: url("./api.svg"); }',
  "look/api.svg": PICTURE,
  "parts/payment.krs": 'service Payment { link "../notes/a b.md" link "https://example.com/" }',
  "more/store.krs": "database Db {}",
  "notes/Api.md": "# Api",
  "notes/a b.md": "# Payment",
  "notes/secret.md": "nobody links to this",
  "look/unused.svg": PICTURE,
  "unused.krs": "system Other {}",
  "repo/index.krs": "system Repo {}",
  "log.txt": "",
};
const USED = [
  "index.krs",
  "look/api.svg",
  "look/main.krs.style",
  "more/store.krs",
  "notes/Api.md",
  "notes/a b.md",
  "parts/payment.krs",
];

describe("the files of a handover (#4569)", () => {
  it("are those the model uses, and no other file of the folder", async () => {
    expect(await collected(project(WHOLE))).toEqual(USED);
  });

  // TPL-1503: a model that lost a part looks like a whole one.
  it("names every file that is not there", async () => {
    const entry = project({
      "index.krs":
        '@import "./a.krs.style"\nimport "./b.krs"\nimport "./c/"\nsystem S { link "./d.md" }',
    });
    expect(await problems(entry)).toEqual([
      "a.krs.style does not exist",
      "b.krs does not exist",
      "c does not exist",
      "d.md does not exist",
    ]);
  });

  it("names a picture that is not there", async () => {
    const entry = project({
      "index.krs": '@import "./a.krs.style"\nsystem S {}',
      "a.krs.style": 'system { shape: url("./x.svg"); }',
    });
    expect(await problems(entry)).toEqual(["x.svg does not exist"]);
  });

  it("names a picture at an absolute path, which would be drawn as a box", async () => {
    const entry = project({
      "index.krs": '@import "./a.krs.style"\nsystem S {}',
      "a.krs.style": 'system { shape: url("/tmp/x.svg"); }',
    });
    expect(await problems(entry)).toEqual(["/tmp/x.svg is outside the folder of index.krs"]);
  });

  it.skipIf(process.getuid?.() === 0)(
    "names a file and a folder that it may not read",
    async () => {
      const entry = project({
        "index.krs": 'import "./parts/"\nsystem S { link "./a.md" }',
        "a.md": "",
        "parts/b.krs": "",
      });
      chmodSync(join(dir, "a.md"), 0o000);
      chmodSync(join(dir, "parts"), 0o000);
      const found = await problems(entry);
      chmodSync(join(dir, "parts"), 0o700);
      expect(found).toEqual(["a.md cannot be read (EACCES)", "parts cannot be read (EACCES)"]);
    },
  );

  it("takes the kinds of files that the app keeps", () => {
    expect(ALLOWED_EXTENSIONS.filter((extension) => !KEPT.test(`a${extension}`))).toEqual([]);
    expect(KEPT.source.match(/\\\./g)).toHaveLength(ALLOWED_EXTENSIONS.length + 1); // .krs.style has two
  });

  it("names every file outside the folder, also when it is there", async () => {
    writeFileSync(join(dir, "outside.md"), "secret");
    const root = dir;
    dir = join(dir, "model");
    const entry = project({
      "index.krs": 'system S { link "../outside.md" link "./../model/../outside.md" }',
    });
    expect(await problems(entry)).toEqual(["../outside.md is outside the folder of index.krs"]);
    dir = root;
  });

  it("refuses a symbolic link, wherever it leads", async () => {
    const entry = project({
      "index.krs": 'import "./parts/"\nsystem S { link "./link.md" link "./linked/b.md" }',
      "real.md": "inside",
      "folder/b.md": "inside",
      "parts/a.krs": "service A {}",
    });
    symlinkSync("real.md", join(dir, "link.md"));
    symlinkSync("folder", join(dir, "linked"));
    symlinkSync("/etc/hostname", join(dir, "parts/host.krs"));
    expect(await problems(entry)).toEqual([
      "link.md is a symbolic link",
      "linked/b.md is behind the link linked",
      "parts/host.krs is a symbolic link",
    ]);
  });

  it("refuses an entry that is a symbolic link, is missing or has another name", async () => {
    project({ "real.krs": "system S {}" });
    expect(await problems(join(dir, "index.krs"))).toEqual(["index.krs does not exist"]);
    symlinkSync("real.krs", join(dir, "index.krs"));
    expect(await problems(join(dir, "index.krs"))).toEqual(["index.krs is a symbolic link"]);
    expect(await problems(join(dir, "real.krs"))).toEqual([
      `${join(dir, "real.krs")} is not named index.krs`,
    ]);
  });

  it("counts the model's errors", async () => {
    expect((await collectProject(project({ "index.krs": "system S {}" }))).errors).toBe(0);
    expect((await collectProject(project({ "index.krs": "system {" }))).errors).toBeGreaterThan(0);
  });
});

describe("the name of a handover (#4569)", () => {
  it.each([
    ["acme/my shop", "my-shop"],
    ["https://github.com/acme/shop.git", "shop"],
    ["acme/.github", "github"],
    ["図書館", "図書館"],
  ])("%s is %s", (repository, name) => {
    expect(projectName(repository)).toBe(name);
  });

  it.each(["..", "/", "a/.."])("%s has none", (repository) => {
    expect(() => projectName(repository)).toThrow(/has no name/);
  });
});

describe("the ZIP of a handover (#4569)", () => {
  // The import is the app's own (TPL-2291).
  it("gives the app every file back, at the same path", async () => {
    const { files } = await collectProject(project(WHOLE));
    const imported = parseZipForImport(projectZip("shop", files));
    expect(imported.detectedName).toBe("shop");
    const expected = USED.map((path) => ({ path, content: WHOLE[path as keyof typeof WHOLE] }));
    expect(imported.files.sort((a, b) => (a.path < b.path ? -1 : 1))).toEqual(expected);
  });

  it("is not written, nor is the page, when a file is missing", async () => {
    const entry = project({
      "index.krs": 'system S { link "./gone.md" }',
      "view.html": PROJECT_SLOT,
    });
    const outDir = join(dir, "out");
    const options = { entry, repository: "shop", outDir, viewer: join(dir, "view.html") };
    await expect(handover(options)).rejects.toThrow(/gone\.md does not exist/);
    expect(() => readdirSync(outDir)).toThrow(/ENOENT/);
    writeFileSync(join(dir, "gone.md"), "");
    await handover(options);
    expect(readdirSync(outDir).sort()).toEqual(["architecture.html", "shop-karasu.zip"]);
  });

  it("is not written, nor is the page, when the app would not import it", async () => {
    const entry = project({
      "index.krs": 'system S { link "./large.md" }',
      "large.md": "",
      "view.html": PROJECT_SLOT,
    });
    truncateSync(join(dir, "large.md"), 51 * 1024 * 1024);
    const outDir = join(dir, "out");
    const options = { entry, repository: "shop", outDir, viewer: join(dir, "view.html") };
    await expect(handover(options)).rejects.toThrow(/large\.md" exceeds the per-file size limit/);
    expect(() => readdirSync(outDir)).toThrow(/ENOENT/);
  });
});
