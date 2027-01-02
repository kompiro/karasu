import { promises as fs } from "node:fs";
import * as os from "node:os";
import * as nodePath from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { documentsIn, documentStatusOf, shapesIn } from "./host-files.js";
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
    documentStatusOf((await files.judgeProjectFile(at(path), documentsIn(at(root)))).decision);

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
    const judging = files.judgeProjectFile(at("ws/notes/new.md"), documentsIn(at("ws")));
    expect(files.affectedBy(at("ws/notes/new.md"))).toEqual([at("ws/notes/new.md")]);
    await judging;
  });

  it("knows a file by its name in a workspace that was opened through a symlink", async () => {
    const asked = at("opened/alias/B.md");
    const inEditor = at("opened/notes/B.md");
    const { names } = await files.judgeProjectFile(asked, documentsIn(at("opened")));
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

  it("reads an editor's model behind a symlink that leads to nothing, and no other file", async () => {
    await fs.symlink("notes/new.krs", at("ws/model.krs"));
    await fs.symlink("notes/.env", at("ws/secret.krs"));
    open.add(at("ws/notes/new.krs")).add(at("ws/notes/.env"));
    const judge = (path: string) => files.judgeSource(at(path), [at("ws")]);
    expect((await judge("ws/model.krs")).decision.kind).toBe("read");
    const secret = await judge("ws/secret.krs");
    expect(secret.decision.kind).toBe("notFound");
    expect(secret.names).not.toContain(at("ws/notes/.env"));
  });

  it("does not follow a missing model that a symlink puts outside the project", async () => {
    await fs.mkdir(at("other"));
    await fs.writeFile(at("other/private.md"), "");
    await fs.writeFile(at("other/api.krs"), "");
    await fs.symlink(at("other"), at("ws/out"));
    const judge = (path: string) => files.judgeSource(at(path), [at("ws")]);
    expect((await judge("ws/out/private.md/x.krs")).decision.kind).toBe("notFound");
    expect(files.affectedBy(at("other/private.md"))).toEqual([]);

    // One that was read is still followed while it is gone.
    await judge("ws/out/api.krs");
    await fs.rm(at("other/api.krs"));
    await judge("ws/out/api.krs");
    expect(files.affectedBy(at("other/api.krs"))).toContain(at("ws/out/api.krs"));
  });

  it("follows an SVG file in any of the roots, by each of its names (#4501)", async () => {
    await fs.mkdir(at("shared"));
    await fs.writeFile(at("shared/pay.svg"), "<svg/>");
    await fs.symlink(at("shared"), at("ws/icons"));
    const { decision } = await files.judgeProjectFile(
      at("ws/icons/pay.svg"),
      shapesIn([at("ws"), at("shared")]),
    );
    expect(decision.kind).toBe("read");
    expect(files.affectedBy(at("shared/pay.svg"))).toEqual([at("ws/icons/pay.svg")]);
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

  it("takes no name from before a symlink was changed", async () => {
    await fs.writeFile(at("secret.md"), "");
    await fs.symlink(at("secret.md"), at("ws/link.md"));
    let followed = 0;
    const real = (path: string) => fs.realpath(path);
    files = new PreviewFiles({
      realpath: async (path) => {
        const target = await real(path);
        // After the names are found, and before the file is judged.
        if (path === at("ws/link.md") && followed++ === 0) {
          await fs.rm(path);
          await fs.symlink("notes/A.md", path);
        }
        return target;
      },
      readlink: (path) => fs.readlink(path),
      isFile: async () => true,
      hasBuffer: () => false,
    });
    const { decision, names } = await files.judgeProjectFile(
      at("ws/link.md"),
      documentsIn(at("ws")),
    );
    expect(decision.kind).toBe("read");
    expect(names).toEqual([at("ws/link.md"), at("ws/notes/A.md")]);
  });

  it("takes no name of a symlink that became a file", async () => {
    await fs.writeFile(at("secret.md"), "");
    await fs.symlink(at("secret.md"), at("ws/link.md"));
    let asked = 0;
    files = new PreviewFiles({
      realpath: async (path) => {
        const target = await fs.realpath(path);
        if (path === at("ws/link.md") && asked++ === 0) {
          await fs.rm(path);
          await fs.writeFile(path, "# Mine");
        }
        return target;
      },
      readlink: (path) => fs.readlink(path),
      isFile: async () => true,
      hasBuffer: () => false,
    });
    const { names } = await files.judgeProjectFile(at("ws/link.md"), documentsIn(at("ws")));
    expect(new Set(names)).toEqual(new Set([at("ws/link.md")]));
  });

  it("keeps what the later of two requests found", async () => {
    await fs.symlink("notes/A.md", at("ws/link.md"));
    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    let judged = 0;
    files = new PreviewFiles({
      realpath: (path) => fs.realpath(path),
      readlink: (path) => fs.readlink(path),
      isFile: async () => (judged++ === 0 ? held.then(() => true) : true),
      hasBuffer: () => false,
    });
    const first = files.judgeProjectFile(at("ws/link.md"), documentsIn(at("ws")));
    await expect.poll(() => judged).toBe(1);
    await fs.rm(at("ws/link.md"));
    await fs.symlink("notes/B.md", at("ws/link.md"));
    await files.judgeProjectFile(at("ws/link.md"), documentsIn(at("ws")));
    release();
    await first;
    expect(files.affectedBy(at("ws/notes/B.md"))).toEqual([at("ws/link.md")]);
    expect(files.affectedBy(at("ws/notes/A.md"))).toEqual([]);
  });

  it("forgets them for another entry, and what is judged at the time", async () => {
    await statusOf("ws/notes/A.md");
    const judging = [
      files.judgeProjectFile(at("ws/notes/B.md"), documentsIn(at("ws"))),
      files.judgeSource(at("ws/notes/api.krs"), [at("ws")]),
    ];
    files.clear();
    await Promise.all(judging);
    expect(files.affectedBy(at("ws/notes"))).toEqual([]);
  });
});
