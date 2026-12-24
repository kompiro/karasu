/* eslint-disable no-console -- CLI entry point; the table is the output */
// Loads the wasm module in every host karasu ships to, from the packaged form
// (#4257, phase 1, TPL-1024). Build the bundles first; WRANGLER names the
// wrangler binary, and the Worker rows are skipped without it.
//
//   WRANGLER=/path/to/wrangler pnpm exec tsx packages/core-wasm/check/hosts.ts <file.vsix>
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { extname, join, resolve } from "node:path";
import { buildWebviewHtml } from "../../vscode/src/webview-html.ts";

const REPO = resolve(import.meta.dirname, "../../..");
const { chromium } = createRequire(join(REPO, "packages/e2e/package.json"))("@playwright/test");
const work = mkdtempSync(join(tmpdir(), "karasu-wasm-hosts-"));
const children: ChildProcess[] = [];
const servers: Server[] = [];
const vsix = process.argv[2];
if (!vsix) throw new Error("usage: hosts.ts <file.vsix>");

type Outcome = { ok: boolean; ms: number; detail: string };
const PROBE = /karasu wasm probe: (\{.*\})/;

/** Runs `command` until it prints the probe line, then stops it. */
function probeOf(command: string, args: string[], env: NodeJS.ProcessEnv = {}): Promise<Outcome> {
  return new Promise((done, fail) => {
    const child = spawn(command, args, {
      env: { ...process.env, KARASU_WASM_PROBE: "1", ...env },
      stdio: ["pipe", "pipe", "pipe"],
    });
    children.push(child);
    let out = "";
    const late = setTimeout(() => {
      child.kill();
      fail(new Error(`no probe line in 30 s: ${out.slice(-300)}`));
    }, 30_000);
    const read = (chunk: Buffer) => {
      out += chunk.toString();
      const line = PROBE.exec(out);
      if (line) {
        clearTimeout(late);
        child.kill();
        done(JSON.parse(line[1]) as Outcome);
      }
    };
    child.stdout?.on("data", read);
    child.stderr?.on("data", read);
    child.on("error", fail);
    child.on("exit", () => {
      clearTimeout(late);
      fail(new Error(`no probe line: ${out.slice(-300)}`));
    });
  });
}

async function until<T>(get: () => Promise<T | undefined>, what: string, tries = 80): Promise<T> {
  for (let i = 0; i < tries; i++) {
    const value = await get().catch(() => undefined);
    if (value !== undefined) return value;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`timed out waiting for ${what}`);
}

const TYPES: Record<string, string> = {
  ".js": "application/javascript",
  ".css": "text/css",
  ".html": "text/html",
};

/** Serves `dir`, and `page` with `headers` at `/`. */
async function serve(
  dir: string,
  page: (origin: string) => string,
  headers: Record<string, string> = {},
): Promise<string> {
  let origin = "";
  const server = createServer((req, res) => {
    const path = new URL(req.url ?? "/", "http://x").pathname;
    if (path === "/")
      return void res.writeHead(200, { "Content-Type": "text/html", ...headers }).end(page(origin));
    const file = join(dir, path);
    if (!existsSync(file)) return void res.writeHead(404).end();
    // A sandboxed page has an opaque origin, so its module script is cross-origin (as nest's assets are served).
    res
      .writeHead(200, {
        "Content-Type": TYPES[extname(file)] ?? "application/octet-stream",
        "Access-Control-Allow-Origin": "*",
      })
      .end(readFileSync(file));
  });
  servers.push(server);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return origin;
}

async function inBrowser(url: string): Promise<Outcome> {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.addInitScript(
      "globalThis.acquireVsCodeApi = () => ({ postMessage() {}, getState() {}, setState() {} })",
    );
    await page.goto(url);
    return await until(() => page.evaluate("globalThis.__karasuWasmProbe"), `the probe in ${url}`);
  } finally {
    await browser.close();
  }
}

// --- the packaged CLI -------------------------------------------------------
execFileSync("pnpm", ["pack", "--config.ignore-scripts=true", "--pack-destination", work], {
  cwd: join(REPO, "packages/cli"),
  stdio: "ignore",
});
const tarball = readdirSync(work).find((f) => f.endsWith(".tgz")) as string;
execFileSync("tar", ["-xzf", join(work, tarball), "-C", work]);
symlinkSync(join(REPO, "packages/cli/node_modules"), join(work, "package/node_modules"));
const cli = join(work, "package/dist/index.js");
writeFileSync(join(work, "index.krs"), "system S { service A {} }\n");

// --- the packaged extension -------------------------------------------------
mkdirSync(join(work, "vsix"));
execFileSync("unzip", ["-q", resolve(vsix), "-d", join(work, "vsix")]);
const extension = join(work, "vsix/extension");
// Only the extension host has a `vscode` module. This stands in for loading the
// bundle; the real host is checked by packages/vscode-e2e on x86 CI.
mkdirSync(join(extension, "node_modules/vscode"), { recursive: true });
writeFileSync(
  join(extension, "node_modules/vscode/index.js"),
  "const f = function () {}; const p = new Proxy(f, { get: (_, k) => (k === Symbol.toPrimitive ? () => 0 : p), apply: () => p, construct: () => p }); module.exports = p;",
);

const webview = async () => {
  const origin = await serve(join(extension, "out/webview"), (at) =>
    buildWebviewHtml({
      cspSource: at,
      nonce: "bm9uY2U=",
      scriptUri: `${at}/viewer.js`,
      styleUri: `${at}/viewer.css`,
      init: { locale: "en", theme: "dark" } as never,
    }),
  );
  return inBrowser(origin);
};

async function wrangler(args: string[], port: number, path: string, cwd: string): Promise<Outcome> {
  const child = spawn(
    process.env.WRANGLER as string,
    [...args, "--port", String(port), "--inspector-port", String(port + 100), "--ip", "127.0.0.1"],
    {
      cwd,
      stdio: "pipe",
      env: { ...process.env, CI: "1", WRANGLER_SEND_METRICS: "false" },
      detached: true,
    },
  );
  children.push(child);
  let log = "";
  child.stdout?.on("data", (c) => (log += c));
  child.stderr?.on("data", (c) => (log += c));
  // `until` then times out and reports the log.
  child.on("error", (e) => (log += String(e)));
  return until(async () => {
    const res = await fetch(`http://127.0.0.1:${port}${path}`);
    return res.ok ? ((await res.json()) as Outcome) : undefined;
  }, "wrangler").catch((e) => {
    throw new Error(`${e.message}: ${log.slice(-600)}`);
  });
}

const viewerDir = join(REPO, "packages/app/dist-viewer");
const nestCsp = /const VIEWER_CSP = "([^"]+)"/.exec(
  readFileSync(join(REPO, "packages/nest/src/routes/gallery.ts"), "utf8"),
)?.[1] as string;

const hosts: [string, () => Promise<Outcome>][] = [
  ["Node: CLI from the tarball", () => probeOf("node", [cli, "render", join(work, "index.krs")])],
  [
    "Node: LSP server from the .vsix",
    () => probeOf("node", [join(extension, "out/server.js"), "--stdio"]),
  ],
  [
    "Node: extension bundle from the .vsix (stub vscode)",
    () => probeOf("node", ["-e", "require(process.argv[1])", join(extension, "out/extension.js")]),
  ],
  [
    "Browser: `karasu serve` from the tarball",
    async () => {
      const port = 41873;
      const server = spawn("node", [cli, "serve", work, "--port", String(port)], {
        stdio: "ignore",
      });
      server.on("error", (e) => console.error(e));
      children.push(server);
      await until(
        async () => (await fetch(`http://127.0.0.1:${port}/`)).ok || undefined,
        "karasu serve",
      );
      return inBrowser(`http://127.0.0.1:${port}/`);
    },
  ],
  [
    "Browser: the app build",
    async () =>
      inBrowser(
        await serve(join(REPO, "packages/app/dist"), () =>
          readFileSync(join(REPO, "packages/app/dist/index.html"), "utf8"),
        ),
      ),
  ],
  [
    "Browser: gallery viewer under nest's CSP",
    async () =>
      inBrowser(
        await serve(viewerDir, () => readFileSync(join(viewerDir, "viewer.html"), "utf8"), {
          "Content-Security-Policy": nestCsp,
        }),
      ),
  ],
  ["Browser: VS Code webview under its CSP", webview],
];
if (process.env.WRANGLER) {
  hosts.push(
    [
      "Workers: nest (wrangler dev)",
      () =>
        wrangler(
          ["dev", "../core-wasm/check/nest-worker.ts"],
          41874,
          "/__wasm-probe",
          join(REPO, "packages/nest"),
        ),
    ],
    [
      "Workers: Pages Functions (wrangler pages dev)",
      () => wrangler(["pages", "dev", "packages/app/dist"], 41875, "/wasm-probe", REPO),
    ],
  );
}

let failed = true;
try {
  const results = await Promise.all(
    hosts.map(async ([name, run]) => {
      try {
        return { name, ...(await run()) };
      } catch (error) {
        return { name, ok: false, ms: 0, detail: `check failed: ${(error as Error).message}` };
      }
    }),
  );
  for (const r of results)
    console.log(
      `${r.ok ? "ok  " : "FAIL"} ${r.name.padEnd(54)} ${r.ms.toFixed(0).padStart(4)} ms  ${r.detail}`,
    );
  failed = results.some((r) => !r.ok);
} finally {
  for (const child of children) {
    if (child.pid === undefined || child.exitCode !== null) continue;
    try {
      process.kill(child.spawnargs[0] === process.env.WRANGLER ? -child.pid : child.pid);
    } catch {
      /* already gone */
    }
  }
  for (const server of servers) server.close();
  rmSync(work, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
