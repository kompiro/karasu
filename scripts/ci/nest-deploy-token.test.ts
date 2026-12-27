import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Fences the credential split decided in #2969: karasu-nest deploys with its
// own Cloudflare token, and nothing else uses it. ADR-2578 gave the service a
// separate deploy so its sessions and submitters' data stay out of the Pages
// app's blast radius; a shared token would undo that without any workflow
// looking different.
//
// The MCP server (#4331) has a token of its own as well, so that it can be
// revoked without stopping another deploy.

const WORKFLOW_DIR = join(resolve(import.meta.dirname, "../.."), ".github/workflows");
const WORKERS = [
  { name: "nest", workflow: "nest-deploy.yml", token: "secrets.CLOUDFLARE_NEST_API_TOKEN" },
  { name: "mcp", workflow: "mcp-deploy.yml", token: "secrets.CLOUDFLARE_MCP_API_TOKEN" },
];
const SHARED_TOKEN = "secrets.CLOUDFLARE_API_TOKEN";

const workflows = readdirSync(WORKFLOW_DIR).filter((file) => /\.ya?ml$/.test(file));
const read = (file: string): string => readFileSync(join(WORKFLOW_DIR, file), "utf8");

describe.each(WORKERS)("karasu-$name deploy credentials", ({ workflow, token }) => {
  it("deploys with its own token, not the shared one", () => {
    const source = read(workflow);
    expect(source).toContain(token);
    expect(source).not.toContain(SHARED_TOKEN);
  });

  it("uses that token nowhere else", () => {
    const others = workflows.filter((file) => file !== workflow && read(file).includes(token));
    expect(others).toEqual([]);
  });
});
