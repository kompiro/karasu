import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createFetch } from "./http.js";
import { SKILL_MD } from "./skill.gen.js";

const examples = [...SKILL_MD.matchAll(/```krs\n([\s\S]*?)```/g)].map((m) => m[1]);
const example = examples[0] ?? "";
const VIEW = { html: "<!doctype html><title>v</title>", hash: "0123456789ab" };
const serve = createFetch(VIEW);
const post = (body: unknown) =>
  serve(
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
      fetch: (url, init) => serve(new Request(url, init)),
    }),
  );
});
const call = async (name: string, args: Record<string, unknown> = {}) => {
  const result = await client.callTool({ name, arguments: args });
  const first = (result.content as { text: string }[])[0];
  return { isError: result.isError === true, text: first.text };
};

describe("karasu MCP server", () => {
  afterEach(() => vi.restoreAllMocks());

  // TPL-2084: a renamed tool would leave the guide sending agents to nothing.
  it("the guide names these tools, and each exists", async () => {
    const named = ["check", "show", "subtree", "translate"];
    const names = (await client.listTools()).tools.map((t) => t.name);
    for (const name of named) expect(SKILL_MD).toContain(`\`${name}\``);
    expect(names).toEqual(expect.arrayContaining(named));
    const called = [...SKILL_MD.matchAll(/[Cc]all `([a-z]+)`|`([a-z]+)` tool/g)];
    const said = called.map((m) => m[1] ?? m[2]);
    expect(said.filter((name) => !named.includes(name))).toEqual([]);
  });

  it("a tool that throws logs its name and the kind of error, and nothing of the model", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    // Deeper than the call stack.
    const depth = 20_000;
    const krs = `system SecretSystem { ${"service A { ".repeat(depth)}${"} ".repeat(depth)}}`;
    for (const name of ["check", "show", "fmt", "coverage", "subtree"]) {
      const { text, isError } = await call(name, { krs, id: "A" });
      expect(isError).toBe(true);
      expect(text).toBe(
        `${name} failed inside the karasu server. The input may be fine, or have a shape karasu does not expect.`,
      );
      expect(logged.mock.calls.splice(0)).toEqual([[`{"tool":"${name}","error":"RangeError"}`]]);
    }
    const content = "services: [1, null]";
    expect((await call("translate", { from: "compose", content })).isError).toBe(true);
    expect(logged.mock.calls).toEqual([['{"tool":"translate","error":"TypeError"}']]);
  });

  it("counts the parts into the length of the model", async () => {
    const parts = Array.from({ length: 3 }, () => " ".repeat(400_000));
    const { text, isError } = await call("check", { krs: example, parts });
    expect(isError).toBe(true);
    expect(text).toContain("too long");
  });

  it("logs nothing when a tool refuses its input", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    await call("check", { krs: "system {" });
    await call("show", { krs: "system {" });
    await call("check", { krs: example, parts: ["service Z {}"] });
    await call("translate", { from: "openapi", content: "{" });
    expect(logged).not.toHaveBeenCalled();
  });

  it("logs nothing of a file whose YAML only draws a warning", async () => {
    // In Node the library warns through `process`, in a Worker through the console.
    const { process } = globalThis as unknown as { process: { emitWarning: () => void } };
    const outputs = [
      vi.spyOn(process, "emitWarning").mockImplementation(() => {}),
      vi.spyOn(console, "warn").mockImplementation(() => {}),
    ];
    const content =
      "services:\n  web:\n    image: nginx\n    environment:\n      KEY: !vault hunter2\n";
    const { text, isError } = await call("translate", { from: "compose", content });
    expect(isError).toBeFalsy();
    expect(text).toContain("nginx");
    for (const output of outputs) expect(output).not.toHaveBeenCalled();
  });

  it("answers at /mcp only, to any origin", async () => {
    expect((await serve(new Request("https://mcp.test/"))).status).toBe(404);
    const preflight = await serve(new Request("https://mcp.test/mcp", { method: "OPTIONS" }));
    expect(preflight.status).toBe(204);
    expect(preflight.headers.get("access-control-allow-origin")).toBe("*");
    const answered = await post({ jsonrpc: "2.0", id: 1, method: "tools/list", params: {} });
    expect(answered.headers.get("access-control-allow-origin")).toBe("*");
  });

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

  it("the outline in the skill has no finding at all", async () => {
    expect((await call("check", { krs: example })).text).toMatch(/^No findings/);
  });

  it("the detailed domain in the skill fits its outline, and check names what is left", async () => {
    const [outline, stores, lending] = examples;
    // Step 4 completes the outline: its stores and clients replace the bare ones.
    const krs = outline
      .replace(/  client WebApp[\s\S]*?\n  }\n/, /  client WebApp[\s\S]*?\n  }\n/.exec(stores)![0])
      .replace(/  database LibraryDb[\s\S]*?\n  }\n/, "")
      .replace(/  queue Reminders[\s\S]*?\n  }\n/, `${/  database[\s\S]*\n  }\n/.exec(stores)![0]}`)
      .replaceAll("--> Reminders", "--> Jobs");
    const { text } = await call("check", { krs, parts: [lending] });
    expect(text).toMatch(/^0 error/);
    expect(text).toContain("not detailed yet: Catalog, Fines");
    expect(text).toContain("LibraryDb: a usecase touches copies");
    const catalog =
      "domain Catalog {\n  usecase Find { resource LibraryDb.copies { operations read } }\n  entity Copy { table LibraryDb.copies }\n}";
    const both = await call("check", { krs, parts: [lending, catalog] });
    // Reading a table another domain owns is a fact, reported as info.
    expect(both.text).toMatch(/^0 error\(s\), 1 other finding.*\ninfo\[/);
    expect(both.text).not.toContain("a usecase touches");
    const slice = await call("subtree", { krs, parts: [lending], id: "Lending" });
    expect(slice.text).toContain("usecase BorrowCopy");
    const shown = await call("show", { krs, parts: [lending, catalog] });
    expect(shown.isError).toBe(false);
    expect(shown.text).toContain(
      "cannot open these domains, because they have no usecases yet: Fines",
    );
  });

  it("accepts the service and client pair the guide asks for, without a warning", async () => {
    const krs = `system S {
  client Browser [web] { resource localStorage Draft "draft" }
  service App { delivers Browser domain D { usecase U { resource Browser.Draft { operations read } } entity E {} } }
}`;
    expect((await call("check", { krs })).text).toBe("No findings. The model is valid.");
  });

  it("names the missing domain edge behind a cross-domain entity relation", async () => {
    const krs =
      "system S { service A { domain X { usecase U {} entity E { E -> Y.F } } domain Y { usecase V {} entity F {} } } }";
    const { text } = await call("check", { krs });
    expect(text).toContain("domain X: its entities refer to Y, but it has no domain edge there");
    expect(text).toContain("service A: no edge between its 2 domains");
  });

  it("refuses a part that is no domain or that the outline lacks", async () => {
    for (const part of ["service Z {}", "domain Nope {}"]) {
      const { isError, text } = await call("check", { krs: example, parts: [part] });
      expect(isError).toBe(true);
      expect(text).toContain("parts[0]");
    }
  });

  it("check reports errors with positions", async () => {
    const { text } = await call("check", { krs: "system A {\n  service B <-> C\n}" });
    expect(text).toMatch(/^[1-9]\d* error/);
    expect(text).toMatch(/at 2:\d+/);
    // TPL-3654: every finding carries its ID.
    const findings = text.split("\n").filter((line) => / at \d+:\d+: /.test(line));
    expect(findings.length).toBeGreaterThan(0);
    for (const line of findings) expect(line).toMatch(/^(error|warning|info)\[[^\]\s]+\] /);
  });

  it("show returns an outline and a link; it refuses a broken model", async () => {
    const shown = await call("show", { krs: example });
    expect(shown.isError).toBe(false);
    expect(shown.text).toContain("service API: Lending, Catalog, Fines");
    expect(shown.text).toContain("https://karasu.kompiro.dev/#s=");
    expect(shown.text).toContain("This is only the outline");
    expect((await call("show", { krs: "system {" })).isError).toBe(true);
  });

  it("show names the view by its hash, and an address of an earlier deploy gets today's", async () => {
    const { tools } = await client.listTools();
    const uri = `ui://karasu/diagram-${VIEW.hash}.html`;
    expect(tools.find((t) => t.name === "show")?._meta).toMatchObject({ ui: { resourceUri: uri } });
    for (const asked of [
      uri,
      "ui://karasu/diagram-ffffffffffff.html",
      "ui://karasu/diagram.html",
    ]) {
      const { contents } = await client.readResource({ uri: asked });
      expect(contents).toMatchObject([
        { uri: asked, mimeType: "text/html;profile=mcp-app", text: VIEW.html },
      ]);
    }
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
    const response = await serve(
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

  it("fmt puts the parts in place before it formats", async () => {
    const parts = ["domain Fines { usecase Pay {} }"];
    expect((await call("fmt", { krs: example, parts })).text).toContain("usecase Pay");
  });

  it("show refuses an empty model, and not one without a system", async () => {
    expect(await call("show", { krs: "\n" })).toMatchObject({ isError: true });
    const krs = 'deploy D { oci x { image "a" } }';
    expect(await call("show", { krs })).toMatchObject({ isError: false });
  });

  it("check gives the hint that says where a misplaced edge belongs", async () => {
    const krs = "system S { service A { domain X {} domain Y {} } X -> Y }";
    expect((await call("check", { krs })).text).toMatch(/edge-endpoint-not-at-scope[^]*\n {4}- .+/);
  });

  it.each(["Y", "S.A.Y", '"S.A.Y"'])(
    "knows a domain edge however it is written: %s",
    async (to) => {
      const service = (edge: string) =>
        `service A { domain X { ${edge} usecase U {} entity E { E -> "Y.F" } } domain Y { usecase V {} entity F {} } }`;
      const models = [(edge: string) => `system S { ${service(edge)} }`];
      // A service outside any system has a path of its own.
      if (to === "Y") models.push(service);
      for (const model of models) {
        const { text } = await call("check", { krs: model(`X -> ${to}`) });
        expect(text).not.toContain("no domain edge");
        expect(text).not.toContain("no edge between");
        const without = (await call("check", { krs: model("") })).text;
        expect(without).toContain("domain X: its entities refer to Y,");
        expect(without).toContain("service A: no edge between its 2 domains");
      }
    },
  );

  it("names a domain the way an edge can be written, outside any system too", async () => {
    const model = (edge: string) =>
      `service A { domain X { ${edge} usecase U {} entity E { E -> Z.G } } } service B { domain Z { usecase V {} entity G {} } }`;
    expect((await call("check", { krs: model("") })).text).toContain("its entities refer to Z,");
    expect((await call("check", { krs: model("X -> Z") })).text).not.toContain("no domain edge");
  });

  it("does not count an edge from a domain to itself as one between domains", async () => {
    const krs =
      "system S { service A { domain X { X -> X usecase U {} } domain Y { usecase V {} } } }";
    expect((await call("check", { krs })).text).toContain("no edge between its 2 domains");
  });

  it("does not take a domain of the same id in another service for this one", async () => {
    const krs =
      "system S { service A { domain X { X -> S.B.Y usecase U {} entity E { E -> S.B.X.H } } domain Y { entity F {} } } service B { domain X { entity H {} } domain Y { entity G {} } } }";
    const { text } = await call("check", { krs });
    expect(text).toContain("domain X: its entities refer to S.B.X,");
    expect(text).toContain("service A: no edge between its 2 domains");
  });

  it("takes a quoted domain id with a dot in it as one id", async () => {
    const model = (edge: string) =>
      `system S { service A { domain X { ${edge} usecase U {} entity E { E -> "a.b".F } } domain "a.b" { usecase V {} entity F {} } } }`;
    const { text } = await call("check", { krs: model('X -> "a.b"') });
    expect(text).not.toContain("no domain edge");
    expect(text).not.toContain("no edge between");
    expect((await call("check", { krs: model("") })).text).toContain("its entities refer to a.b,");
  });

  it("translate says in words what the draft lacks", async () => {
    const content = "services:\n  api:\n    image: acme/api:1\n";
    const { text } = await call("translate", { from: "compose", system: "S", content });
    expect(text).toMatch(/\nWarning: \w.+/);
    expect(text).not.toContain("[object");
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
