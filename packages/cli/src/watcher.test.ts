import { describe, it, expect, vi, beforeEach } from "vitest";
import { EventEmitter } from "node:events";
import type { ServerResponse } from "node:http";

let mockFsWatcher: EventEmitter;

vi.mock("chokidar", () => ({
  watch: vi.fn<() => EventEmitter>(() => mockFsWatcher),
}));

import { FileWatcher } from "./watcher.js";

function makeMockClient(): { on: ReturnType<typeof vi.fn>; write: ReturnType<typeof vi.fn> } {
  return { on: vi.fn<() => void>(), write: vi.fn<() => void>() };
}

describe("FileWatcher", () => {
  let watcher: FileWatcher;
  const referencedFiles = vi.fn<() => Promise<ReadonlySet<string>>>();

  beforeEach(() => {
    referencedFiles.mockReset().mockResolvedValue(new Set(["notes/A.md"]));
    mockFsWatcher = new EventEmitter();
    watcher = new FileWatcher("/test/dir", referencedFiles);
    watcher.start();
  });

  describe("addClient / close", () => {
    it("broadcasts to added client", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/index.krs");

      expect(client.write).toHaveBeenCalledOnce();
    });

    it("removes client when close event fires", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      // Simulate the response socket closing
      const closeCall = client.on.mock.calls.find((args) => args[0] === "close");
      const closeHandler = closeCall?.[1] as (() => void) | undefined;
      closeHandler?.();

      mockFsWatcher.emit("change", "/test/dir/index.krs");

      expect(client.write).not.toHaveBeenCalled();
    });

    it("registers close listener on the client", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      expect(client.on).toHaveBeenCalledWith("close", expect.any(Function));
    });
  });

  describe("change events", () => {
    it("broadcasts SSE payload for changed .krs files", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/system.krs");

      const payload = client.write.mock.calls[0][0] as string;
      expect(payload).toContain("event: change");
      expect(payload).toContain('"file":"system"');
    });

    it("ignores non-.krs files on change", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/notes.txt");

      expect(client.write).not.toHaveBeenCalled();
    });

    it("broadcasts to multiple clients", () => {
      const clientA = makeMockClient();
      const clientB = makeMockClient();
      watcher.addClient(clientA as unknown as ServerResponse);
      watcher.addClient(clientB as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/index.krs");

      expect(clientA.write).toHaveBeenCalledOnce();
      expect(clientB.write).toHaveBeenCalledOnce();
    });
  });

  describe("add events", () => {
    it("broadcasts add event for new .krs files", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("add", "/test/dir/new.krs");

      const payload = client.write.mock.calls[0][0] as string;
      expect(payload).toContain("event: add");
      expect(payload).toContain('"event":"add"');
      expect(payload).toContain('"file":"new"');
    });

    it("ignores non-.krs files on add", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("add", "/test/dir/notes.txt");

      expect(client.write).not.toHaveBeenCalled();
    });
  });

  describe("unlink events", () => {
    it("broadcasts unlink event for deleted .krs files", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("unlink", "/test/dir/old.krs");

      const payload = client.write.mock.calls[0][0] as string;
      expect(payload).toContain("event: unlink");
      expect(payload).toContain('"event":"unlink"');
      expect(payload).toContain('"file":"old"');
    });

    it("ignores non-.krs files on unlink", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("unlink", "/test/dir/notes.txt");

      expect(client.write).not.toHaveBeenCalled();
    });
  });

  // #3258: the preview refetches on any file it reads, style sheets included.
  describe(".krs.style events", () => {
    it.each(["change", "add", "unlink"])(
      "broadcasts %s for a .krs.style with its path",
      (event) => {
        const client = makeMockClient();
        watcher.addClient(client as unknown as ServerResponse);

        mockFsWatcher.emit(event, "/test/dir/styles/theme.krs.style");

        const payload = client.write.mock.calls[0][0] as string;
        expect(payload).toContain(`event: ${event}`);
        const data = JSON.parse(payload.split("data: ")[1] ?? "") as Record<string, unknown>;
        expect(data.path).toBe("styles/theme.krs.style");
        // `file` names a .krs for /api/file/:name; a style sheet has no such name.
        expect(data).not.toHaveProperty("file");
      },
    );
  });

  // #4480: every client gets the name of the file, so only a linked document has events.
  describe(".md events", () => {
    const settle = () => new Promise((r) => setTimeout(r, 0));

    it.each(["change", "add", "unlink"])("broadcasts %s for a linked document", async (event) => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit(event, "/test/dir/README.md");
      mockFsWatcher.emit(event, "/test/dir/notes/A.md");
      await settle();

      expect(client.write).toHaveBeenCalledOnce();
      const payload = client.write.mock.calls[0][0] as string;
      expect(payload).toContain(`event: ${event}`);
      expect(payload).toContain('"path":"notes/A.md"');
      expect(payload).not.toContain('"file"');
    });

    it("reads the models once for a burst, and again after a model changed", async () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/notes/A.md");
      mockFsWatcher.emit("change", "/test/dir/notes/B.md");
      expect(referencedFiles).toHaveBeenCalledTimes(1);

      referencedFiles.mockResolvedValue(new Set(["notes/B.md"]));
      mockFsWatcher.emit("change", "/test/dir/index.krs");
      client.write.mockClear();
      mockFsWatcher.emit("change", "/test/dir/notes/B.md");
      await settle();

      expect(referencedFiles).toHaveBeenCalledTimes(2);
      const written = client.write.mock.calls.map(([text]) => text as string);
      expect(written.filter((text) => text.includes("notes/B.md"))).toHaveLength(1);
    });

    it("knows a linked document by a name composed otherwise (macOS)", async () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);
      referencedFiles.mockResolvedValue(new Set(["\u30ac.md"]));
      mockFsWatcher.emit("change", "/test/dir/\u30ab\u3099.md");
      await settle();
      expect(client.write).toHaveBeenCalledOnce();
    });

    it("says nothing of a document whose link may have gone during the scan", async () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/notes/A.md");
      mockFsWatcher.emit("change", "/test/dir/index.krs");
      await settle();

      const written = client.write.mock.calls.map(([text]) => text as string);
      expect(written).toHaveLength(1);
      expect(written[0]).toContain("index.krs");
    });

    it("goes on after the models could not be read", async () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      referencedFiles.mockRejectedValueOnce(new Error("EACCES"));
      mockFsWatcher.emit("change", "/test/dir/notes/A.md");
      await settle();
      expect(client.write).not.toHaveBeenCalled();

      mockFsWatcher.emit("change", "/test/dir/notes/A.md");
      await settle();
      expect(client.write).toHaveBeenCalledOnce();
    });

    it("does not read the models while nobody listens", () => {
      mockFsWatcher.emit("change", "/test/dir/notes/A.md");
      expect(referencedFiles).not.toHaveBeenCalled();
    });
  });

  // #4501: a picture goes the way of a document, and a changed sheet can name another one.
  describe(".svg events", () => {
    const settle = () => new Promise((r) => setTimeout(r, 0));

    it.each(["change", "add", "unlink"])("broadcasts %s for a named file only", async (event) => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);
      referencedFiles.mockResolvedValue(new Set(["icons/pay.svg"]));

      mockFsWatcher.emit(event, "/test/dir/logo.svg");
      mockFsWatcher.emit(event, "/test/dir/icons/pay.svg");
      await settle();

      expect(client.write).toHaveBeenCalledOnce();
      expect(client.write.mock.calls[0][0]).toContain('"path":"icons/pay.svg"');
    });

    it("reads the sheets again after one changed", async () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/a.svg");
      referencedFiles.mockResolvedValue(new Set(["a.svg"]));
      mockFsWatcher.emit("change", "/test/dir/theme.krs.style");
      client.write.mockClear();
      mockFsWatcher.emit("change", "/test/dir/a.svg");
      await settle();

      expect(referencedFiles).toHaveBeenCalledTimes(2);
      expect(client.write).toHaveBeenCalledOnce();
    });
  });

  describe("path field", () => {
    it("carries the .krs path with its extension next to the extensionless file", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/services/api.krs");

      const payload = client.write.mock.calls[0][0] as string;
      const data = JSON.parse(payload.split("data: ")[1] ?? "") as Record<string, unknown>;
      expect(data).toEqual({ path: "services/api.krs", file: "services/api" });
    });
  });

  describe("pathToName", () => {
    it("strips dir prefix and .krs extension", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "/test/dir/services/api.krs");

      const payload = client.write.mock.calls[0][0] as string;
      expect(payload).toContain('"file":"services/api"');
    });

    it("handles file path without dir prefix", () => {
      const client = makeMockClient();
      watcher.addClient(client as unknown as ServerResponse);

      mockFsWatcher.emit("change", "standalone.krs");

      const payload = client.write.mock.calls[0][0] as string;
      expect(payload).toContain('"file":"standalone"');
    });
  });
});
