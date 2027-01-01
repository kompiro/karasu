import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer as createNetServer } from "node:net";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as http from "node:http";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { resolveDefaultFile, serve } from "./serve.js";

/**
 * AT-0032: karasu serve — end-to-end with the real file watcher.
 *
 * The existing serve.test.ts mocks chokidar, which makes it impossible
 * to exercise the live-reload SSE path. This file leaves the watcher
 * intact so we can drive the full TC-04 (real-time update) scenario
 * and the TC-05 fallback that the unit tests do not cover.
 */

function get(port: number, path: string): Promise<{ status: number; body: string }> {
  return new Promise((resolvePromise, reject) => {
    const req = http.request({ host: "localhost", port, path }, (res) => {
      let body = "";
      res.on("data", (chunk: Buffer) => {
        body += chunk.toString();
      });
      res.on("end", () => resolvePromise({ status: res.statusCode ?? 0, body }));
    });
    req.on("error", reject);
    req.end();
  });
}

describe("AT-0032 karasu serve — integration (real watcher)", () => {
  let tmpDir: string;
  let server: Server;
  let port: number;

  beforeEach(async () => {
    tmpDir = mkdtempSync(join(tmpdir(), "karasu-serve-e2e-"));
    writeFileSync(join(tmpDir, "index.krs"), "system Original {}");
    server = serve(tmpDir, 0);
    await new Promise<void>((r) => server.once("listening", r));
    port = (server.address() as AddressInfo).port;
  });

  afterEach(async () => {
    await new Promise<void>((r) => server.close(() => r()));
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("serves the seeded index.krs through /api/file/index (TC-02)", async () => {
    const { status, body } = await get(port, "/api/file/index");
    expect(status).toBe(200);
    expect(body).toBe("system Original {}");
  });

  it("emits an SSE event when a watched file is rewritten (TC-04)", async () => {
    const events = await new Promise<string>((resolvePromise, reject) => {
      const timer = setTimeout(() => {
        req.destroy();
        reject(new Error("Did not receive a change event within 5s"));
      }, 5000);

      let buffer = "";
      const req = http.request({ host: "localhost", port, path: "/api/watch" }, (res) => {
        res.on("data", (chunk: Buffer) => {
          buffer += chunk.toString();
          // The initial keep-alive comment is `: connected`. After that we
          // expect a real `data:` line once the watcher fires.
          if (/^data:/m.test(buffer)) {
            clearTimeout(timer);
            req.destroy();
            resolvePromise(buffer);
          }
        });
        res.on("error", () => {
          // ECONNRESET on destroy is expected.
        });
      });
      req.on("error", (err) => {
        if ((err as NodeJS.ErrnoException).code !== "ECONNRESET") reject(err);
      });
      req.end();

      // Give the SSE pipe a moment to subscribe before we mutate the file.
      setTimeout(() => {
        writeFileSync(join(tmpDir, "index.krs"), "system Updated {}");
      }, 300);
    });

    expect(events).toMatch(/^data:/m);
  });

  // #3258: the preview refetches the whole directory on any event, so an
  // imported file or a style sheet changing must both reach the stream, and
  // the refetch must see the new text.
  it.each([
    ["an imported .krs", "reader.krs", "system Reader {}", "system ReaderUpdated {}"],
    ["a .krs.style", "theme.krs.style", "service { color: red }", "service { color: blue }"],
  ])(
    "emits an SSE event for %s and /api/project returns its new text",
    async (_label, file, before, after) => {
      writeFileSync(join(tmpDir, file), before);
      const event = await waitForEvent(port, () => writeFileSync(join(tmpDir, file), after));
      expect(JSON.parse(event)).toMatchObject({ path: file });

      const { status, body } = await get(port, "/api/project");
      expect(status).toBe(200);
      const files = (JSON.parse(body) as { files: { path: string; content: string }[] }).files;
      expect(files.find((f) => f.path === file)?.content).toBe(after);
    },
  );

  it("emits an SSE event for a linked .md, and none for another (#4480)", async () => {
    writeFileSync(join(tmpDir, "index.krs"), 'system A { link "./note.md" }');
    writeFileSync(join(tmpDir, "note.md"), "before");
    writeFileSync(join(tmpDir, "private.md"), "before");
    const event = await waitForEvent(port, () => {
      writeFileSync(join(tmpDir, "private.md"), "after");
      setTimeout(() => writeFileSync(join(tmpDir, "note.md"), "after"), 300);
    });
    expect(JSON.parse(event)).toEqual({ path: "note.md" });

    const { body } = await get(port, "/api/project");
    expect(body).toContain('{"path":"note.md","content":"after"}');
    expect(body).not.toContain("private");
  });

  it("emits an SSE event for an .svg that a sheet names, and none for another (#4501)", async () => {
    writeFileSync(join(tmpDir, "theme.krs.style"), '#A { shape: url("./icon.svg"); }');
    writeFileSync(join(tmpDir, "icon.svg"), "before");
    writeFileSync(join(tmpDir, "private.svg"), "before");
    const event = await waitForEvent(port, () => {
      writeFileSync(join(tmpDir, "private.svg"), "after");
      setTimeout(() => writeFileSync(join(tmpDir, "icon.svg"), "after"), 300);
    });
    expect(JSON.parse(event)).toEqual({ path: "icon.svg" });

    const { body } = await get(port, "/api/project");
    expect(body).toContain('{"path":"icon.svg","content":"after"}');
    expect(body).not.toContain("private");
  });
});

/**
 * Subscribe to /api/watch, run `mutate`, and resolve with the first `change`
 * event's JSON payload. Waiting for `change` skips the seed write's `add`.
 */
function waitForEvent(port: number, mutate: () => void): Promise<string> {
  return new Promise<string>((resolvePromise, reject) => {
    const timer = setTimeout(() => {
      req.destroy();
      reject(new Error("Did not receive an event within 5s"));
    }, 5000);

    let buffer = "";
    const req = http.request({ host: "localhost", port, path: "/api/watch" }, (res) => {
      res.on("data", (chunk: Buffer) => {
        buffer += chunk.toString();
        const match = /^event: change\ndata: (.*)$/m.exec(buffer);
        if (match?.[1] !== undefined) {
          clearTimeout(timer);
          req.destroy();
          resolvePromise(match[1]);
        }
      });
      res.on("error", () => {
        // ECONNRESET on destroy is expected.
      });
    });
    req.on("error", (err) => {
      if ((err as NodeJS.ErrnoException).code !== "ECONNRESET") reject(err);
    });
    req.end();
    setTimeout(mutate, 300);
  });
}

describe("AT-0032 karasu serve — default file fallback (TC-05)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), "karasu-serve-default-"));
  });

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true });
  });

  it("returns the lone .krs file name when index.krs is absent", async () => {
    writeFileSync(join(tmpDir, "system.krs"), "system Solo {}");
    expect(await resolveDefaultFile(tmpDir)).toBe("system");
  });

  it("returns null when multiple .krs files exist with no index.krs", async () => {
    writeFileSync(join(tmpDir, "a.krs"), "");
    writeFileSync(join(tmpDir, "b.krs"), "");
    expect(await resolveDefaultFile(tmpDir)).toBeNull();
  });
});

describe("AT-0032 karasu serve — startup banner (TC-01)", () => {
  it("writes the karasu serve banner with the resolved directory and preview URL", async () => {
    const writes: string[] = [];
    const spy = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
      writes.push(String(chunk));
      return true;
    });
    const tmpDir = mkdtempSync(join(tmpdir(), "karasu-serve-banner-"));
    const server = serve(tmpDir, 0);
    try {
      await new Promise<void>((r) => server.once("listening", r));
      // Allow the listen callback (and its writes) to flush.
      await new Promise<void>((r) => setTimeout(r, 10));
      const out = writes.join("");
      expect(out).toContain("karasu serve");
      expect(out).toContain("Directory");
      expect(out).toContain("Preview");
      expect(out).toContain("http://localhost:");
    } finally {
      spy.mockRestore();
      await new Promise<void>((r) => server.close(() => r()));
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});

/**
 * The real `serve()` behind the real CLI action (#3418): a failed listen has
 * to reach the listener `serve-command.ts` attaches, and end in exit 1 with
 * a message. Vitest fails the run on an uncaught error, so an `error` event
 * that slipped past the listener would not pass as green.
 */
describe("karasu serve — listen failure (#3418)", () => {
  it("exits 1 with a message when the port is taken", async () => {
    const { program } = await import("./index.js");
    const taken = createNetServer();
    await new Promise<void>((r) => taken.listen(0, "127.0.0.1", r));
    const tmpDir = mkdtempSync(join(tmpdir(), "karasu-serve-taken-"));
    const stderr: string[] = [];
    vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
      stderr.push(String(chunk));
      return true;
    });
    const exit = vi.spyOn(process, "exit").mockImplementation((() => undefined) as never);
    try {
      const port = (taken.address() as AddressInfo).port;
      await program.parseAsync(["node", "karasu", "serve", tmpDir, "-p", String(port)]);
      await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
      expect(stderr.join("")).toContain(`karasu serve: cannot listen on 127.0.0.1:${port}`);
      expect(stderr.join("")).toContain("EADDRINUSE");
    } finally {
      vi.restoreAllMocks();
      await new Promise<void>((r) => taken.close(() => r()));
      rmSync(tmpDir, { recursive: true, force: true });
    }
  });
});
