import { beforeEach, describe, expect, it } from "vitest";
import { TrackedDocuments } from "./tracked-documents.js";

describe("TrackedDocuments (#4481)", () => {
  let tracked: TrackedDocuments;
  beforeEach(() => {
    tracked = new TrackedDocuments("linux");
    tracked.track("/p/notes/A.md");
    tracked.track("/p/alias/B.md", "/p/notes/B.md");
  });

  it.each([
    ["the document", "/p/notes/A.md", ["/p/notes/A.md"]],
    ["the file a symlink leads to", "/p/notes/B.md", ["/p/alias/B.md"]],
    ["the path the viewer asked with", "/p/alias/B.md", ["/p/alias/B.md"]],
    ["a folder above them", "/p/notes", ["/p/notes/A.md", "/p/alias/B.md"]],
    ["a file nobody asked about", "/p/notes/C.md", []],
    ["a folder whose name only starts the same", "/p/note", []],
    ["another case, where that is another file", "/p/notes/a.md", []],
  ])("finds what a change of %s affects", (_name, changed, affected) => {
    expect(tracked.affectedBy(changed)).toEqual(affected);
  });

  it("takes another case for the same file where the file system does", () => {
    tracked = new TrackedDocuments("darwin");
    tracked.track("/p/notes/api.md");
    expect(tracked.affectedBy("/p/notes/Api.md")).toEqual(["/p/notes/api.md"]);
  });

  it("takes another Unicode normalization for the same file on macOS", () => {
    tracked = new TrackedDocuments("darwin");
    tracked.track("/p/notes/caf\u00e9.md");
    expect(tracked.affectedBy("/p/notes/cafe\u0301.md")).toEqual(["/p/notes/caf\u00e9.md"]);
  });

  it("forgets them for another entry", () => {
    tracked.clear();
    expect(tracked.affectedBy("/p/notes")).toEqual([]);
  });
});
