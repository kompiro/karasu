import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentStatusOf } from "./host-files.js";
import { PreviewFiles } from "./preview-files.js";

describe("PreviewFiles (#4481)", () => {
  let base: string;
  let open: Set<string>;
  const at = (path: string) => nodePath.join(base, path);

  const filesOn = (platform: NodeJS.Platform) =>
    new PreviewFiles({
      realpath: (path) => fs.realpath(path),
      readlink: (path) => fs.readlink(path),
      isFile: async (path) => (await fs.stat(path)).isFile(),
      hasBuffer: (path) => open.has(path),
      platform,
    });

  let files: PreviewFiles;
  const statusOf = async (path: string, root = "ws") =>
    documentStatusOf((await files.judgeDocument(at(path), at(root))).decision);

  beforeEach(async () => {
    base = await fs.realpath(await fs.mkdtemp(nodePath.join(os.tmpdir(), "preview-files-")));
    open = new Set();
    files = filesOn("linux");
    await fs.mkdir(at("ws/notes"), { recursive: true });
    await fs.writeFile(at("ws/notes/A.md"), "# A");
    await fs.writeFile(at("ws/notes/B.md"), "# B");
    await fs.writeFile(at("ws/notes/api.krs"), "system S {}");
    await fs.symlink("notes", at("ws/alias"));
    await fs.symlink(at("ws"), at("opened"));
  });
  afterEach(() => fs.rm(base, { recursive: true, force: true }));

  it.each([
    ["the document", "ws/notes/A.md", ["ws/notes/A.md"]],
    ["the file a symlink leads to", "ws/notes/B.md", ["ws/alias/B.md"]],
    ["the path the viewer asked with", "ws/alias/B.md", ["ws/alias/B.md"]],
    ["a folder above them", "ws/notes", ["ws/notes/A.md", "ws/alias/B.md"]],
    ["a file nobody asked about", "ws/notes/C.md", []],
    ["a folder whose name only starts the same", "ws/note", []],
    ["another case, where that is another file", "ws/notes/a.md", []],
  ])("finds what a change of %s affects", async (_name, changed, affected) => {
    await statusOf("ws/notes/A.md");
    await statusOf("ws/alias/B.md");
    expect(files.affectedBy(at(changed))).toEqual(affected.map(at));
  });

  it("follows a document through a symlink while it is gone, and before it is there", async () => {
    expect(await statusOf("ws/alias/B.md")).toBe("found");
    await fs.rm(at("ws/notes/B.md"));
    expect(await statusOf("ws/alias/B.md")).toBe("missing");
    expect(files.affectedBy(at("ws/notes/B.md"))).toEqual([at("ws/alias/B.md")]);

    await fs.symlink("notes/new.md", at("ws/later.md"));
    expect(await statusOf("ws/later.md")).toBe("missing");
    expect(files.affectedBy(at("ws/notes/new.md"))).toEqual([at("ws/later.md")]);
  });

  it("counts a change that comes while the file is judged", async () => {
    const judging = files.judgeDocument(at("ws/notes/new.md"), at("ws"));
    expect(files.affectedBy(at("ws/notes/new.md"))).toEqual([at("ws/notes/new.md")]);
    await judging;
  });

  it("knows a file by its name in a workspace that was opened through a symlink", async () => {
    const asked = at("opened/alias/B.md");
    const inEditor = at("opened/notes/B.md");
    const { names } = await files.judgeDocument(asked, at("opened"));
    expect(names).toContain(inEditor);
    expect(files.affectedBy(inEditor)).toEqual([asked]);

    await fs.rm(at("ws/notes/B.md"));
    open.add(inEditor);
    expect(await statusOf("opened/alias/B.md", "opened")).toBe("found");
  });

  it("does not follow what lies outside the project", async () => {
    await fs.mkdir(at("other"));
    await fs.writeFile(at("other/x.md"), "");
    await fs.symlink(at("other"), at("ws/out"));
    expect(await statusOf("other/x.md")).toBe("outside");
    expect(await statusOf("ws/out/x.md")).toBe("outside");
    expect(files.affectedBy(at("other/x.md"))).toEqual([]);
  });

  it("finds the imports that a changed file or folder is behind", async () => {
    await files.judgeSource(at("ws/alias/api.krs"), [at("ws")]);
    expect(files.affectedBy(at("ws/notes/api.krs"))).toEqual([
      at("ws/notes/api.krs"),
      at("ws/alias/api.krs"),
    ]);
    expect(files.affectedBy(at("ws/notes"))).toEqual([at("ws/alias/api.krs")]);

    files.clear();
    await files.follow(at("ws/parts"), [at("ws")]);
    expect(files.affectedBy(at("ws/parts"))).toEqual([at("ws/parts")]);
  });

  it("reports a model file nobody asked about", () => {
    expect(files.affectedBy(at("ws/new.krs"))).toEqual([at("ws/new.krs")]);
  });

  it.each([
    ["another case", "Api.md", "api.md"],
    ["another Unicode normalization", "caf\u00e9.md", "cafe\u0301.md"],
  ])("takes %s for the same file on macOS", async (_name, asked, changed) => {
    files = filesOn("darwin");
    await statusOf(`ws/${asked}`);
    expect(files.affectedBy(at(`ws/${changed}`))).toEqual([at(`ws/${asked}`)]);
  });

  it("forgets them for another entry", async () => {
    await statusOf("ws/notes/A.md");
    files.clear();
    expect(files.affectedBy(at("ws/notes"))).toEqual([]);
  });
});
