// `pnpm --filter @karasu-tools/mcp dev`: the server and a test host on one port.
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { build } from "esbuild";
import { createKarasuMcp } from "../src/index.js";

const PORT = Number(process.env.PORT ?? 8799);
const at = (p: string) => new URL(p, import.meta.url);
const SPEC_CSP =
  "default-src 'none'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; media-src 'self' data:; connect-src 'none'";

const mcp = createKarasuMcp({
  loadViewer: async () => readFileSync(at("../../app/dist/mcp-viewer.html"), "utf8"),
});
const host = await build({
  entryPoints: [at("./dev-host.ts").pathname],
  bundle: true,
  format: "esm",
  write: false,
});
// `KRS`: a .krs file, or a .json with the arguments of `show`.
const sampleFile = process.env.KRS;
const read = () => (sampleFile ? readFileSync(sampleFile, "utf8") : "");
const sample = sampleFile?.endsWith(".json")
  ? read()
  : JSON.stringify({
      krs:
        read() ||
        /```krs\n([\s\S]*?)```/.exec(
          readFileSync(at("../skill/karasu-reverse/SKILL.md"), "utf8"),
        )?.[1],
    });
let view = "";
// `PROXY`: a saved copy of the sandbox page claude.ai nests the view in, to
// check the view under its rules (`srcdoc`, dead after a second load).
const proxy = process.env.PROXY
  ? readFileSync(process.env.PROXY, "utf8").replace(
      /const ALLOWED_ORIGIN_PATTERNS = .*;/,
      'const ALLOWED_ORIGIN_PATTERNS = ["http://127.0.0.1:*"];',
    )
  : "";

const PAGE = `<!doctype html><meta charset="utf-8"><title>dev host</title>
<style>body{font:14px sans-serif;max-width:760px;margin:16px auto}iframe{width:100%;height:200px;border:1px solid #ccc}
[data-mode=fullscreen] iframe{position:fixed;inset:0;width:100vw;height:100vh!important}</style>
<p>assistant: here is the diagram</p><iframe ${proxy ? "data-proxy" : 'sandbox="allow-scripts"'}></iframe><script type="module" src="/host.js"></script>`;

createServer(async (req, res) => {
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const body = Buffer.concat(chunks);
  const path = new URL(req.url ?? "/", "http://x").pathname;
  const send = (type: string, data: string | Uint8Array, extra = {}) =>
    res.writeHead(200, { "content-type": type, ...extra }).end(data);
  if (path === "/mcp") {
    const r = await mcp.fetch(
      new Request(`http://127.0.0.1:${PORT}/mcp`, {
        method: req.method,
        headers: Object.entries(req.headers).map(([k, v]) => [k, String(v)] as [string, string]),
        ...(body.length > 0 && { body }),
      }),
    );
    res.writeHead(r.status, Object.fromEntries(r.headers));
    return void res.end(Buffer.from(await r.arrayBuffer()));
  }
  if (path === "/view" && req.method === "PUT")
    return ((view = body.toString()), send("text/plain", ""));
  if (path === "/view") return send("text/html", view, { "content-security-policy": SPEC_CSP });
  if (path === "/proxy")
    return send("text/html", proxy, {
      "content-security-policy": SPEC_CSP.replaceAll("'self'", "").replace(
        "connect-src",
        "frame-src 'self'; connect-src",
      ),
    });
  if (path === "/host.js") return send("text/javascript", host.outputFiles[0].contents);
  if (path === "/sample.json") return send("application/json", sample);
  return send("text/html", PAGE);
}).listen(PORT, "127.0.0.1", () => process.stdout.write(`http://127.0.0.1:${PORT}/\n`));
