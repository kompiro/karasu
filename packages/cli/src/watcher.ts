import { watch } from "chokidar";
import type { ServerResponse } from "node:http";
import { relative, sep } from "node:path";
import { filesNamed, isReferencedKind } from "./serve-documents.js";

type SseClient = ServerResponse;

type WatchEvent = "change" | "add" | "unlink";

/**
 * What a watch event says. `path` is the changed file relative to the served
 * directory, extension included, so a `.krs.style` change has a name too
 * (#3258). `file` is the same path without `.krs`, the form `/api/file/:name`
 * takes; it is only there for `.krs` files, as it always was.
 */
interface WatchPayload {
  path: string;
  file?: string;
  event?: WatchEvent;
}

/** The files a preview reads: models, and the style sheets they `@import`. */
function isWatched(filePath: string): boolean {
  return filePath.endsWith(".krs") || filePath.endsWith(".krs.style");
}

export class FileWatcher {
  private clients: Set<SseClient> = new Set();

  /** The running scan of the models and sheets. Events share it, unless one changed since. */
  private scan: Promise<ReadonlySet<string>> | null = null;

  /** How many times a model or a sheet changed: what a scan read before the last one is out of date. */
  private modelChanges = 0;

  /** `referencedFiles` reads which files the models and sheets name now, relative to `dir`. */
  constructor(
    private dir: string,
    private referencedFiles: () => Promise<ReadonlySet<string>>,
  ) {}

  start(): void {
    const watcher = watch(this.dir, {
      ignoreInitial: true,
      persistent: true,
    });

    for (const event of ["change", "add", "unlink"] as const) {
      watcher.on(event, (filePath: string) => {
        if (isWatched(filePath)) {
          this.scan = null;
          this.modelChanges++;
          this.broadcast(event, this.payload(filePath, event));
        } else if (isReferencedKind(filePath)) {
          void this.referencedEvent(filePath, event);
        }
      });
    }
  }

  /**
   * Tells the clients of a document or an SVG file only when a model or a sheet names it:
   * its name goes to all of them (#4480, #4501). When one of those changes first, its own
   * event has them read everything.
   */
  private async referencedEvent(filePath: string, event: WatchEvent): Promise<void> {
    if (this.clients.size === 0) return;
    const asOf = this.modelChanges;
    const scan = (this.scan ??= this.referencedFiles());
    // Models that cannot be read name nothing the preview could show.
    const named = await scan.catch(() => null);
    if (asOf !== this.modelChanges) return;
    if (this.scan === scan) this.scan = null;
    const payload = this.payload(filePath, event);
    if (named && filesNamed(named, [payload.path]).size > 0) this.broadcast(event, payload);
  }

  addClient(client: SseClient): void {
    this.clients.add(client);
    client.on("close", () => {
      this.clients.delete(client);
    });
  }

  private broadcast(eventName: WatchEvent, data: WatchPayload): void {
    const payload = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const client of this.clients) {
      client.write(payload);
    }
  }

  private payload(filePath: string, event: WatchEvent): WatchPayload {
    const path = this.relativePath(filePath);
    const data: WatchPayload = { path };
    if (path.endsWith(".krs")) data.file = path.replace(/\.krs$/, "");
    // `change` has always gone out without an `event` field.
    if (event !== "change") data.event = event;
    return data;
  }

  private relativePath(filePath: string): string {
    const rel = filePath.startsWith(this.dir) ? relative(this.dir, filePath) : filePath;
    return rel.split(sep).join("/");
  }
}
