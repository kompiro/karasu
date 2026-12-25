import { createMcpHandler, McpServer } from "@modelcontextprotocol/server";
import { memorySkillFiles, SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { z } from "zod";
import { VIEW_VERSION } from "./view-version.js";
import { checkModel, countErrors, formatFindings, MAX_KRS_BYTES, outlineModel } from "./model.js";
import {
  closedDomains,
  coverModel,
  formatModel,
  modelGaps,
  sliceModel,
  type ToolText,
  translateConfig,
} from "./model-tools.js";
import { assemble } from "./parts.js";
import { shareLink } from "./share-link.js";
import { SKILL_MD } from "./skill.gen.js";

export const VIEW_URI = `ui://karasu/diagram-v${VIEW_VERSION}.html`;
/** What a host that listed the tools before the versions still asks for. */
const UNVERSIONED_VIEW_URI = "ui://karasu/diagram.html";
const APP_MIME = "text/html;profile=mcp-app";

export interface KarasuMcpOptions {
  /** The viewer as one HTML document. Read per request: it is a static asset. */
  loadViewer: () => Promise<string>;
}

const krsInput = z.object({
  krs: z
    .string()
    .max(MAX_KRS_BYTES)
    .describe("The whole .krs model as text. Never source code from the repository."),
});

const modelInput = krsInput.extend({
  parts: z
    .array(z.string().max(MAX_KRS_BYTES))
    .max(100)
    .optional()
    .describe(
      "Detailed `domain X { … }` blocks. Each one takes the place of the domain with the same id " +
        "in krs, so krs can stay the short outline and no block is written twice in one call.",
    ),
});

const READ_ONLY = { readOnlyHint: true, openWorldHint: false };

const text = (value: string, isError = false) => ({
  content: [{ type: "text" as const, text: value }],
  ...(isError && { isError: true }),
});

/** Runs `use` on the assembled model, or says which part does not fit. */
async function withModel(
  { krs, parts }: z.infer<typeof modelInput>,
  use: (model: string) => Promise<ReturnType<typeof text>>,
) {
  let model: string;
  try {
    model = assemble(krs, parts);
  } catch (error) {
    return text(error instanceof Error ? error.message : String(error), true);
  }
  if (model.length > MAX_KRS_BYTES) return text("The model is larger than 1 MiB.", true);
  return use(model);
}

const reply = (result: ToolText) => text(result.text, result.isError);

/**
 * The hosted karasu MCP server (spike #4285). Stateless: it keeps no session,
 * stores nothing and must not log a tool's arguments.
 */
export function createKarasuMcp({ loadViewer }: KarasuMcpOptions) {
  const skills = SkillsExtension.load(memorySkillFiles({ "karasu-reverse/SKILL.md": SKILL_MD }));

  return createMcpHandler(async () => {
    const server = new McpServer(
      { name: "karasu", version: "0.0.0-spike" },
      {
        extensions: [await skills],
        instructions:
          "Draws a software architecture as a karasu diagram. To turn a repository into one, " +
          "load the karasu-reverse skill, or call the guide tool if you cannot load skills, " +
          "before writing any .krs.",
      },
    );

    // The same text as the skill, for hosts that do not load skills over MCP.
    server.registerTool(
      "guide",
      {
        title: "How to write a karasu model",
        description:
          "Returns how to read a repository and write its karasu model (.krs), with the syntax. " +
          "Call this before writing .krs, unless the karasu-reverse skill is already loaded.",
        annotations: READ_ONLY,
      },
      async () => text(SKILL_MD.replace(/^---\n[\s\S]*?\n---\n+/, "")),
    );

    server.registerTool(
      "check",
      {
        title: "Check a karasu model",
        description:
          "Validates a .krs model and returns its errors and warnings with positions, then what a " +
          "detailed model still lacks. To check one detailed domain, pass the outline as krs and " +
          "that domain in parts.",
        inputSchema: modelInput,
        annotations: READ_ONLY,
      },
      async (input) =>
        withModel(input, async (model) => {
          const gaps = await modelGaps(model);
          return text(
            [
              formatFindings(await checkModel(model), model),
              ...(gaps.length > 0 ? ["Gaps:", ...gaps.map((gap) => `- ${gap}`)] : []),
            ].join("\n"),
          );
        }),
    );

    server.registerTool(
      "show",
      {
        title: "Show a karasu diagram",
        description:
          "Draws a .krs model as an interactive diagram in the conversation. " +
          "Call check first: a model with errors is refused.",
        inputSchema: modelInput,
        annotations: READ_ONLY,
        _meta: { ui: { resourceUri: VIEW_URI }, "ui/resourceUri": VIEW_URI },
      },
      async (input) =>
        withModel(input, async (krs) => {
          const findings = await checkModel(krs);
          if (countErrors(findings) > 0) {
            return text(`Not drawn. Fix the errors first.\n${formatFindings(findings, krs)}`, true);
          }
          const link = shareLink(krs);
          const closed = await closedDomains(krs);
          return text(
            [
              "Drawn for the user, if this host shows MCP Apps.",
              await outlineModel(krs),
              ...(closed ? [closed] : []),
              link === undefined
                ? "If the user sees no diagram, give them the .krs to open at https://karasu.kompiro.dev/ ."
                : `If the user sees no diagram, give them this link exactly as it is: ${link}`,
            ].join("\n\n"),
          );
        }),
    );

    server.registerTool(
      "fmt",
      {
        title: "Format a karasu model",
        description:
          "Returns a .krs model in the standard format. Only needed before the user saves the file.",
        inputSchema: krsInput,
        annotations: READ_ONLY,
      },
      async ({ krs }) => reply(formatModel(krs)),
    );

    server.registerTool(
      "coverage",
      {
        title: "Measure how detailed a karasu model is",
        description:
          "Returns, as JSON, how many usecases, entities and edges each domain has, and which are thin. " +
          "Only useful once the model goes below domains: before that, every domain is thin.",
        inputSchema: modelInput,
        annotations: READ_ONLY,
      },
      async (input) => withModel(input, async (krs) => reply(await coverModel(krs))),
    );

    server.registerTool(
      "subtree",
      {
        title: "Extract one part of a karasu model",
        description:
          "Returns one node of a .krs model, with everything inside it, as a .krs of its own.",
        inputSchema: modelInput.extend({ id: z.string().describe("The id of the node.") }),
        annotations: READ_ONLY,
      },
      async ({ id, ...input }) => withModel(input, async (krs) => reply(await sliceModel(krs, id))),
    );

    server.registerTool(
      "translate",
      {
        title: "Turn a config file into .krs",
        description:
          "Turns one compose, k8s, OpenAPI, SQL DDL or wrangler.toml file into a .krs draft to copy from. " +
          "Only for files of a public repository: the content is sent to the karasu server. " +
          "Replace any password, token or key in it first.",
        inputSchema: z.object({
          from: z.enum(["compose", "k8s", "openapi", "db", "wrangler"]),
          content: z.string().max(MAX_KRS_BYTES).describe("The whole file as text."),
          name: z.string().optional().describe("The file name without its extension."),
          service: z.string().optional().describe("openapi: the service id to use."),
          database: z.string().optional().describe("db: the database id to use."),
          system: z.string().optional().describe("openapi, db, wrangler: the system id to use."),
        }),
        annotations: READ_ONLY,
      },
      async ({ content, name, ...options }) =>
        reply(await translateConfig(content, { ...options, inputName: name })),
    );

    for (const [name, uri] of [
      ["karasu diagram", VIEW_URI],
      ["karasu diagram (unversioned)", UNVERSIONED_VIEW_URI],
    ]) {
      server.registerResource(
        name,
        uri,
        { mimeType: APP_MIME, description: "The karasu viewer" },
        async () => ({
          contents: [
            {
              uri,
              mimeType: APP_MIME,
              text: await loadViewer(),
              // No `csp`: the viewer asks the network for nothing.
              _meta: { ui: { prefersBorder: true } },
            },
          ],
        }),
      );
    }

    return server;
  });
}
