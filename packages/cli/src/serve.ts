import { createServer, type IncomingMessage, type ServerResponse, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { constants, existsSync, readFileSync } from "node:fs";
import { open, readFile, readdir, realpath, stat } from "node:fs/promises";
import { dirname, join, resolve, extname, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isSafeRelativePath } from "@karasu-tools/core";
import { DocumentLinks, linkedFiles } from "./serve-documents.js";
import { FileWatcher } from "./watcher.js";
import { handleRender } from "./render-endpoint.js";
import { RENDER_MARKER_HEADER } from "./render-fetch.js";
import {
  DEFAULT_HOST,
  ipv6LoopbackAnswers,
  isAllowedHost,
  isLoopbackAddress,
  listenBanner,
} from "./serve-host.js";

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".json": "application/json",
};

const APP_PACKAGE_NAME = "@karasu-tools/app";

export type AppDistLookup = { dir: string } | { dir: null; inMonorepo: boolean; tried: string[] };

function isKarasuApp(appRoot: string): boolean {
  try {
    const manifest = JSON.parse(readFileSync(join(appRoot, "package.json"), "utf8")) as {
      name?: unknown;
    };
    return manifest.name === APP_PACKAGE_NAME;
  } catch {
    return false;
  }
}

/**
 * Find the preview app build that `serve` hands to the browser (#3017,
 * TPL-1024). `cliDir` is the directory of the running bundle.
 *
 * - The `karasu` npm package ships the app as `app/` beside the bundle
 *   (`dist/app/`, staged by `scripts/stage-app.ts` at pack time).
 * - In the monorepo the bundle sits in `packages/cli/dist/` (or the source in
 *   `packages/cli/src/`), and the app's own build is `packages/app/dist/`.
 *   That candidate is taken only when its `package.json` names the karasu
 *   app, so an unrelated `node_modules/app` beside an installed karasu is
 *   never served.
 */
export function findAppDistDir(cliDir: string): AppDistLookup {
  const packaged = join(cliDir, "app");
  if (existsSync(join(packaged, "index.html"))) return { dir: packaged };
  const appRoot = resolve(cliDir, "../../app");
  const dev = join(appRoot, "dist");
  const inMonorepo = isKarasuApp(appRoot);
  if (inMonorepo && existsSync(join(dev, "index.html"))) return { dir: dev };
  return { dir: null, inMonorepo, tried: inMonorepo ? [packaged, dev] : [packaged] };
}

/** What `serve` says when no app was found: what to run, in the reader's setting. */
export function missingAppMessage(lookup: { inMonorepo: boolean; tried: string[] }): string {
  const looked = `looked in ${lookup.tried.join(", ")}`;
  return lookup.inMonorepo
    ? `The preview app has not been built (${looked}). ` +
        `Run: pnpm --filter ${APP_PACKAGE_NAME} run build\n`
    : `The preview app is missing from this karasu installation (${looked}). ` +
        `Reinstall karasu (npm i -g karasu@latest) or run: npx --yes karasu@latest serve\n`;
}

function isGone(err: unknown): boolean {
  return (err as NodeJS.ErrnoException).code === "ENOENT";
}

/** Whether `path`, with every link resolved, is `root` (a real path) or inside it. */
async function resolvesInside(root: string, path: string): Promise<boolean> {
  const real = await realpath(path);
  return real === root || real.startsWith(root + sep);
}

/**
 * Every regular file under `dir` whose name passes `accept`, as `/`-separated
 * paths relative to `dir`. Nothing outside `dir` comes back through a symlink
 * (TPL-168): `Dirent.isDirectory()` and `isFile()` do not follow links, so a
 * link present at listing time is neither walked into nor listed, and each
 * directory is checked to still resolve inside `dir` before it is read, in
 * case it was swapped for a link after its parent was listed. A directory
 * removed mid-walk is skipped.
 */
async function walkFiles(dir: string, accept: (name: string) => boolean): Promise<string[]> {
  const root = await realpath(dir);
  const paths: string[] = [];
  async function walk(current: string): Promise<void> {
    let entries;
    try {
      if (!(await resolvesInside(root, current))) return;
      entries = await readdir(current, { withFileTypes: true });
    } catch (err) {
      if (current !== root && isGone(err)) return;
      throw err;
    }
    for (const entry of entries) {
      const fullPath = join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(fullPath);
      } else if (entry.isFile() && accept(entry.name)) {
        paths.push(relative(root, fullPath).split(sep).join("/"));
      }
    }
  }
  await walk(root);
  return paths.sort();
}

/**
 * Read a walked file, or null when it is gone or no longer a plain file
 * inside `root`. Between the walk and this read the file may have been
 * swapped for a symlink (`O_NOFOLLOW` refuses to open it, `ELOOP`), or a
 * directory on its path may have (checked with `realpath` first). Node has no
 * `openat`, so a swap between that check and the open stays possible; it
 * needs write access to the served directory and exact timing. Windows has no
 * `O_NOFOLLOW`, so there the parent-directory check is all there is.
 */
async function readFileInside(root: string, path: string): Promise<string | null> {
  const full = join(root, path);
  try {
    if (!(await resolvesInside(root, dirname(full)))) return null;
    const handle = await open(full, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      return await handle.readFile("utf-8");
    } finally {
      await handle.close();
    }
  } catch (err) {
    // Gone since the walk: an editor's atomic save (temp file, then rename)
    // or a delete. Leave it out rather than fail the snapshot; its own watch
    // event brings the next one.
    if (isGone(err) || (err as NodeJS.ErrnoException).code === "ELOOP") return null;
    throw err;
  }
}

/**
 * How many project files `/api/project` holds open at once. Reading them all
 * together can run out of file descriptors (macOS allows 256 per process by
 * default) once a directory holds a few hundred `.krs` files.
 */
const PROJECT_READ_CONCURRENCY = 32;

/** `items.map(fn)`, with at most `limit` calls of `fn` in flight. Keeps the order. */
async function mapWithLimit<T, R>(
  items: readonly T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array<R>(items.length);
  let next = 0;
  async function worker(): Promise<void> {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i] as T);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

export async function collectKrsFiles(dir: string): Promise<string[]> {
  const paths = await walkFiles(dir, (name) => name.endsWith(".krs"));
  return paths.map((path) => path.replace(/\.krs$/, ""));
}

export interface ProjectFile {
  /** `/`-separated, relative to the served directory, extension included. */
  path: string;
  content: string;
}

const isModelFile = (name: string): boolean => name.endsWith(".krs") || name.endsWith(".krs.style");

/** The files at `paths`, less those that `read` finds gone. */
async function readProjectFiles(
  root: string,
  paths: readonly string[],
  read = readFileInside,
): Promise<ProjectFile[]> {
  const files = await mapWithLimit(
    paths,
    PROJECT_READ_CONCURRENCY,
    async (path): Promise<ProjectFile | null> => {
      const content = await read(root, path);
      return content === null ? null : { path, content };
    },
  );
  return files.filter((f): f is ProjectFile => f !== null);
}

/**
 * The whole served directory as the preview needs it: every `.krs` and
 * `.krs.style`, at its real relative path, so that whole-file, named, directory
 * and style imports all find their targets (#3258), and the `.md` files that one of
 * the models links to (#4480). The app writes these into its in-memory fs and
 * compiles the entry from there. Paths come from the walk, never from the request
 * or from a `link`: a link only picks among the files the walk found.
 */
export async function collectProjectFiles(
  dir: string,
  documentLinks = new DocumentLinks(),
): Promise<ProjectFile[]> {
  const paths = await walkFiles(dir, (name) => isModelFile(name) || name.endsWith(".md"));
  const root = await realpath(dir);
  const models = await readProjectFiles(root, paths.filter(isModelFile));
  const documents = linkedFiles(
    documentLinks.of(models),
    paths.filter((path) => path.endsWith(".md")),
  );
  const read = await readProjectFiles(
    root,
    [...documents.keys()],
    // The diagram can do without a document it has no permission to read.
    (at, link) => readFileInside(at, documents.get(link) as string).catch(() => null),
  );
  return [...models, ...read];
}

/** The documents that the models under `dir` link to now, there or not. */
async function linkedDocumentsUnder(
  dir: string,
  documentLinks: DocumentLinks,
): Promise<Set<string>> {
  const paths = await walkFiles(dir, (name) => name.endsWith(".krs"));
  return documentLinks.of(await readProjectFiles(await realpath(dir), paths));
}

/** Names what the listener hands to anyone who reaches it, when that is not this machine alone. */
function warnIfReadableFromOutside(address: string, listening: string | null, dir: string): void {
  if (isLoopbackAddress(address)) return;
  process.stderr.write(
    `\nWarning: listening on ${listening ?? address}, not loopback. ` +
      `Anyone who can reach this address can read the .krs and .krs.style files in ${dir}, ` +
      `and the .md files there that a link in a .krs file names.\n`,
  );
}

/**
 * The real path of `<name>.krs` under `dir`, or null when it is missing, not
 * a regular file, or resolves outside `dir`. A symlink is followed only as far
 * as it stays inside (TPL-168, #3283): `notes.krs -> ~/.ssh/id_rsa` and a
 * linked directory that leads out both come back null.
 */
export async function resolveKrsFile(dir: string, name: string): Promise<string | null> {
  // Shared trust-boundary segment check (TPL-168): rejects absolute
  // paths, backslashes and ".." segments before any path is assembled.
  if (!isSafeRelativePath(name)) {
    return null;
  }
  // Normalise dir so a trailing sep never causes startsWith to fail. Kept as
  // OS-level defense in depth on top of the segment check above.
  const safeDir = resolve(dir);
  const filePath = join(safeDir, `${name}.krs`);
  if (!filePath.startsWith(safeDir + sep)) {
    return null;
  }
  try {
    const root = await realpath(safeDir);
    const real = await realpath(filePath);
    if (!real.startsWith(root + sep)) return null;
    return (await stat(real)).isFile() ? real : null;
  } catch {
    return null;
  }
}

export async function resolveDefaultFile(dir: string): Promise<string | null> {
  // /api/file/index が返せるときだけ index を選ぶ（外を指す symlink は選ばない、#3283）
  if ((await resolveKrsFile(dir, "index")) !== null) return "index";
  // index.krs が存在しない場合は .krs が1つだけなら自動選択
  const files = await collectKrsFiles(dir);
  return files.length === 1 ? (files[0] ?? null) : null;
}

export async function serveStaticFile(filePath: string, res: ServerResponse): Promise<boolean> {
  try {
    const content = await readFile(filePath);
    const ext = extname(filePath);
    const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
    res.writeHead(200, { "Content-Type": contentType });
    res.end(content);
    return true;
  } catch {
    return false;
  }
}

export interface ServeOptions {
  /** Address to listen on (default `DEFAULT_HOST`). */
  host?: string;
  /** Extra `Host` names `/api/*` answers to, normalized by `normalizeAllowedHost`. */
  allowedHosts?: readonly string[];
  /** The preview app build; looked up beside the bundle when omitted. */
  appDistDir?: string;
}

/**
 * Start the preview server. Returns at once; a failed listen (`EADDRINUSE`,
 * `EADDRNOTAVAIL`, ...) comes out as the returned server's `error` event,
 * and the CLI turns it into exit 1.
 */
export function serve(dir: string, port: number, options: ServeOptions = {}): Server {
  const { host = DEFAULT_HOST, allowedHosts = [] } = options;
  let { appDistDir } = options;
  const absDir = resolve(dir);
  let missingApp: string | null = null;
  if (appDistDir === undefined) {
    const lookup = findAppDistDir(fileURLToPath(new URL(".", import.meta.url)));
    if (lookup.dir === null) missingApp = missingAppMessage(lookup);
    else appDistDir = lookup.dir;
  }
  const appDir = appDistDir ?? null;
  const documentLinks = new DocumentLinks();
  const watcher = new FileWatcher(absDir, () => linkedDocumentsUnder(absDir, documentLinks));

  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    // karasu の /render が送った request。経路（hairpin NAT・転送）によらず自分を読ませないため、
    // routing の前に path によらず拒否する（#3426）
    if (req.headers[RENDER_MARKER_HEADER] !== undefined) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end("Requests sent by karasu's /render are not served.\n");
      return;
    }

    const url = new URL(req.url ?? "/", `http://localhost:${port}`);
    const pathname = url.pathname;

    // DNS rebinding: a page whose domain now points at this machine is
    // same-origin to the browser, but still sends its own domain as Host.
    // Read the header itself, not url.hostname (the base or the request
    // target decides that one), and decide by the pathname the router uses.
    if (pathname.startsWith("/api/") && !isAllowedHost(req.headers.host, allowedHosts)) {
      res.writeHead(403, { "Content-Type": "text/plain; charset=utf-8" });
      res.end(
        "This Host is not served. Open the preview through localhost or an IP address, " +
          "or start karasu serve with --allowed-host <name>.\n",
      );
      return;
    }

    // SVG rendering endpoint (mermaid.ink pattern)
    if (pathname === "/render") {
      await handleRender(req, res, url.searchParams);
      return;
    }

    // SSE — ファイル変更通知。/api/* は同一オリジンの app だけが呼ぶので CORS ヘッダは付けない（#3283）
    if (pathname === "/api/watch") {
      res.writeHead(200, {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      });
      res.write(": connected\n\n");
      watcher.addClient(res);
      return;
    }

    // .krs ファイル一覧
    if (pathname === "/api/files") {
      try {
        const files = await collectKrsFiles(absDir);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ files }));
      } catch {
        res.writeHead(500);
        res.end(JSON.stringify({ error: "Failed to list files" }));
      }
      return;
    }

    // 配信ディレクトリの .krs / .krs.style すべて（import の解決用、#3258）と、link された .md（#4480）
    if (pathname === "/api/project") {
      try {
        const files = await collectProjectFiles(absDir, documentLinks);
        res.writeHead(200, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ files }));
      } catch {
        res.writeHead(500);
        res.end(JSON.stringify({ error: "Failed to read project" }));
      }
      return;
    }

    // .krs ファイル内容
    if (pathname.startsWith("/api/file/")) {
      const name = pathname.slice("/api/file/".length);
      if (!name) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: "File name required" }));
        return;
      }
      const filePath = await resolveKrsFile(absDir, name);
      if (!filePath) {
        res.writeHead(404);
        res.end(JSON.stringify({ error: "File not found" }));
        return;
      }
      try {
        // Read the resolved path without following links again, so a swap
        // after the check above is refused rather than read.
        const root = await realpath(absDir);
        const content = await readFileInside(root, relative(root, filePath));
        if (content === null) {
          res.writeHead(404);
          res.end(JSON.stringify({ error: "File not found" }));
          return;
        }
        res.writeHead(200, { "Content-Type": "text/plain; charset=utf-8" });
        res.end(content);
      } catch {
        res.writeHead(500);
        res.end(JSON.stringify({ error: "Failed to read file" }));
      }
      return;
    }

    // デフォルトファイル解決エンドポイント
    if (pathname === "/api/default") {
      const name = await resolveDefaultFile(absDir);
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ file: name }));
      return;
    }

    if (appDir !== null) {
      // 静的アセット（app dist）
      if (pathname !== "/" && pathname !== "") {
        const assetPath = join(appDir, pathname);
        const served = await serveStaticFile(assetPath, res);
        if (served) return;
      }

      // SPA fallback — index.html
      const indexPath = join(appDir, "index.html");
      const served = await serveStaticFile(indexPath, res);
      if (served) return;
    }
    res.writeHead(503, { "Content-Type": "text/plain; charset=utf-8" });
    res.end(missingApp ?? `The preview app is not at ${appDir}.\n`);
  });

  server.listen(port, host, () => {
    // Only once listening, so a failed listen leaves no watcher running.
    watcher.start();
    const address = server.address() as AddressInfo;
    const banner = listenBanner(address);
    process.stdout.write(`karasu serve\n`);
    process.stdout.write(`  Directory : ${absDir}\n`);
    process.stdout.write(`  Preview   : ${banner.preview}\n`);
    if (banner.listening !== null) process.stdout.write(`  Listening : ${banner.listening}\n`);
    process.stdout.write(
      `\nWatching for changes of .krs and .krs.style files, and the .md files they link to...\n`,
    );
    if (missingApp !== null) process.stderr.write(`\nWarning: ${missingApp}`);
    warnIfReadableFromOutside(address.address, banner.listening, absDir);
    if (banner.probeIpv6) void warnIfIpv6Shadowed(address.port);
  });
  return server;
}

/**
 * Listening on IPv4 succeeds even when another process holds `[::1]:<port>`,
 * and `http://localhost:<port>` may then open that process, since clients
 * try `::1` first.
 */
async function warnIfIpv6Shadowed(port: number): Promise<void> {
  if (!(await ipv6LoopbackAnswers(port))) return;
  process.stderr.write(
    `\nWarning: another process is listening on [::1]:${port}, so http://localhost:${port} ` +
      `may open it instead of karasu serve. Use http://127.0.0.1:${port}, or pick another port with --port.\n`,
  );
}
