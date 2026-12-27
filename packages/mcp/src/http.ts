import { createKarasuMcp, type View } from "./server.js";

// Any page may call it: there is no sign-in and nothing to protect.
const HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Expose-Headers": "*",
  "Cache-Control": "no-store",
};

/** The server at `/mcp`, and nothing anywhere else. */
export function createFetch(view: View): (request: Request) => Promise<Response> {
  const handler = createKarasuMcp(view);
  return async (request) => {
    if (new URL(request.url).pathname !== "/mcp") {
      return new Response("The MCP server is at /mcp\n", { status: 404 });
    }
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: HEADERS });
    const response = await handler.fetch(request);
    const headers = new Headers(response.headers);
    for (const [name, value] of Object.entries(HEADERS)) headers.set(name, value);
    return new Response(response.body, { status: response.status, headers });
  };
}
