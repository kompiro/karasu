// A minimal MCP host for the browser check: it reads the `ui://` resource from
// the real server and shows it under the spec's default CSP.
import { AppBridge, PostMessageTransport } from "@modelcontextprotocol/ext-apps/app-bridge";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const params = new URLSearchParams(location.search);
const args = (await (await fetch("/sample.json")).json()) as { krs: string; parts?: string[] };
const client = new Client({ name: "dev-host", version: "0" });
await client.connect(new StreamableHTTPClientTransport(new URL("/mcp", location.href)));
const { tools } = await client.listTools();
const show = tools.find((tool) => tool.name === "show")!;
const uri = String(show._meta!["ui/resourceUri"]);
const { contents } = await client.readResource({ uri });
const html = (contents[0] as { text: string }).text;
await fetch("/view", { method: "PUT", body: html });

const frame = document.querySelector("iframe")!;
const proxied = "proxy" in frame.dataset;
const bridge = new AppBridge(
  client,
  { name: "dev-host", version: "0" },
  { openLinks: {}, downloadFile: {} },
  {
    hostContext: {
      theme: params.get("theme") === "dark" ? "dark" : "light",
      locale: "ja-JP",
      displayMode: "inline",
      availableDisplayModes: ["inline", "fullscreen"],
    },
  },
);
bridge.onsizechange = ({ height }) => {
  if (height) frame.style.height = `${height}px`;
};
bridge.onrequestdisplaymode = async ({ mode }) => {
  document.body.dataset.mode = mode;
  bridge.setHostContext({
    theme: "light",
    displayMode: mode,
    availableDisplayModes: ["inline", "fullscreen"],
  });
  return { mode };
};
bridge.ondownloadfile = async ({ contents: [file] }) => {
  if (file.type === "resource" && "text" in file.resource) {
    document.body.dataset.saved = String(file.resource.text.length);
  }
  return {};
};
bridge.oninitialized = async () => {
  await bridge.sendToolInput({ arguments: args });
  const result = await client.callTool({ name: "show", arguments: args });
  await bridge.sendToolResult(result as Parameters<typeof bridge.sendToolResult>[0]);
  document.body.dataset.done = "true";
};
if (proxied) {
  addEventListener("message", ({ source, data }) => {
    if (source !== frame.contentWindow) return;
    if (data?.method !== "ui/notifications/sandbox-proxy-ready") return;
    frame.contentWindow!.postMessage(
      {
        jsonrpc: "2.0",
        method: "ui/notifications/sandbox-resource-ready",
        params: { html, hostKey: data.params.hostKey },
      },
      "*",
    );
  });
}
await bridge.connect(new PostMessageTransport(frame.contentWindow!, frame.contentWindow!));
frame.src = proxied ? "/proxy" : "/view";
