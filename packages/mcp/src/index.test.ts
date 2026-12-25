import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { beforeAll, describe, expect, it } from "vitest";
import { createKarasuMcp, VIEW_URI } from "./index.js";
import { SKILL_MD } from "./skill.gen.js";

const examples = [...SKILL_MD.matchAll(/```krs\n([\s\S]*?)```/g)].map((m) => m[1]);
const example = examples[0] ?? "";
const handler = createKarasuMcp({ loadViewer: async () => "<!doctype html><title>v</title>" });
const post = (body: unknown) =>
  handler.fetch(
    new Request("https://mcp.test/mcp", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
        "mcp-protocol-version": "2025-06-18",
      },
      body: JSON.stringify(body),
    }),
  );

const client = new Client({ name: "test", version: "0" });
beforeAll(async () => {
  await client.connect(
    new StreamableHTTPClientTransport(new URL("https://mcp.test/mcp"), {
      fetch: (url, init) => handler.fetch(new Request(url, init)),
    }),
  );
});
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const first = (result.content as { text: string }[])[0];
  return { isError: result.isError === true, text: first.text };
};

describe("karasu MCP server", () => {
  it("lists the tools, and only show has a view", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "check",
      "coverage",
      "fmt",
      "guide",
      "show",
      "subtree",
      "translate",
    ]);
    const withView = tools.filter((t) => t._meta?.ui !== undefined);
    expect(withView.map((t) => t.name)).toEqual(["show"]);
  });

  it("the examples in the skill have no finding at all", async () => {
    expect(examples).toHaveLength(2);
    // The second one is a domain on its own, so it goes where step 5 puts it.
    const whole = `system S {\n  service A {\n${examples[1]}\n  }\n}`;
    expect((await call("check", { krs: example })).text).toMatch(/^No findings/);
    expect((await call("check", { krs: whole })).text).toMatch(/^No findings/);
  });

  it("check reports errors with positions", async () => {
    const { text } = await call("check", { krs: "system A {\n  service B <-> C\n}" });
    expect(text).toMatch(/^[1-9]\d* error/);
    expect(text).toMatch(/at 2:\d+/);
  });

  it("show returns an outline and a link; it refuses a broken model", async () => {
    const shown = await call("show", { krs: example });
    expect(shown.isError).toBe(false);
    expect(shown.text).toContain("service API: Lending, Catalog, Fines");
    expect(shown.text).toContain("https://karasu.kompiro.dev/#s=");
    expect((await call("show", { krs: "system {" })).isError).toBe(true);
  });

  it("serves the view with the MCP App type", async () => {
    const { contents } = await client.readResource({ uri: VIEW_URI });
    expect(contents[0].mimeType).toBe("text/html;profile=mcp-app");
  });

  it("answers a client that only knows the older protocol", async () => {
    const response = await post({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    expect(response.status).toBe(200);
    expect(await response.text()).toContain('"show"');
  });

  it("serves the skill through the Skills extension", async () => {
    const meta = {
      "io.modelcontextprotocol/protocolVersion": "2026-07-28",
      "io.modelcontextprotocol/clientInfo": { name: "test", version: "0" },
      "io.modelcontextprotocol/clientCapabilities": {},
    };
    const response = await handler.fetch(
      new Request("https://mcp.test/mcp", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
          "mcp-protocol-version": "2026-07-28",
          "mcp-method": "skills/list",
        },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "skills/list",
          params: { _meta: meta },
        }),
      }),
    );
    const body = await response.text();
    expect(body).toContain("skill://karasu-reverse/SKILL.md");
    expect(body).toContain("sha256:");
  });

  it("the guide tool returns the skill without its frontmatter", async () => {
    expect((await call("guide")).text).toMatch(/^# Turn a repository/);
  });

  it("fmt formats, says when nothing changes, and refuses a broken model", async () => {
    const { text } = await call("fmt", { krs: "system A {\nservice B {}\n}" });
    expect(text).toContain("\n  service B");
    expect((await call("fmt", { krs: text })).text).toMatch(/^Already formatted/);
    expect((await call("fmt", { krs: "system {" })).isError).toBe(true);
  });

  it("coverage lists every domain", async () => {
    const report = JSON.parse((await call("coverage", { krs: example })).text);
    expect(report.domains.map((d: { label: string }) => d.label).sort()).toEqual([
      "Catalog",
      "Fines",
      "Lending",
    ]);
    expect((await call("coverage", { krs: "system {" })).isError).toBe(true);
  });

  it("subtree returns a valid part, wrapped when it cannot stand alone", async () => {
    const domain = (await call("subtree", { krs: example, id: "Fines" })).text;
    expect(domain).toMatch(/^domain Fines/);
    expect(domain).not.toContain("Lending");
    const user = (await call("subtree", { krs: example, id: "Member" })).text;
    expect(user).toMatch(/^system Library/);
    expect(user).not.toContain("service Api");
    expect((await call("check", { krs: user })).text).toMatch(/^0 error|^No findings/);
    expect((await call("subtree", { krs: example, id: "Nope" })).isError).toBe(true);
  });

  it("translate drafts .krs without the environment values", async () => {
    const content =
      "services:\n  api:\n    image: acme/api:1\n    environment:\n      DB_PASSWORD: hunter2\n";
    const { text, isError } = await call("translate", { from: "compose", content });
    expect(isError).toBe(false);
    expect(text).toContain("api");
    expect(text).not.toContain("hunter2");
    expect((await call("translate", { from: "openapi", content: "{" })).isError).toBe(true);
  });
});
