import { createKarasuMcp } from "../packages/mcp/src/index.js";

/**
 * Spike #4285 only: the hosted MCP server on the spike preview, so it can be
 * tried at a public URL without a new Worker. The real one gets its own.
 */
type Assets = { fetch(input: Request | string | URL): Promise<Response> };

let viewer: Promise<string> | undefined;

async function readViewer(assets: Assets, origin: string): Promise<string> {
  const response = await assets.fetch(new URL("/mcp-viewer", origin));
  if (!response.ok) throw new Error(`viewer asset: ${response.status}`);
  return response.text();
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "*",
};

export async function onRequest(context: {
  request: Request;
  env: { ASSETS: Assets };
}): Promise<Response> {
  const { request, env } = context;
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  const { origin } = new URL(request.url);
  const handler = createKarasuMcp({
    loadViewer: () =>
      (viewer ??= readViewer(env.ASSETS, origin).catch((error: unknown) => {
        viewer = undefined;
        throw error;
      })),
  });
  const response = await handler.fetch(request);
  const headers = new Headers(response.headers);
  for (const [name, value] of Object.entries(CORS)) headers.set(name, value);
  headers.set("Cache-Control", "no-store");
  return new Response(response.body, { status: response.status, headers });
}
