import { assembleKrs } from "@karasu-tools/core";
import { createMcpHandler, McpServer, ResourceTemplate } from "@modelcontextprotocol/server";
import { memorySkillFiles, SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { z } from "zod";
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
import { shareLink } from "./share-link.js";
import { SKILL_MD } from "./skill.gen.js";

const APP_MIME = "text/html;profile=mcp-app";

/** The built diagram: one HTML page, and a hash that changes with it. */
export interface View {
  html: string;
  hash: string;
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
    model = assembleKrs(krs, parts);
  } catch (error) {
    // Its refusals are plain `Error`s that say what to change.
    if (!(error instanceof Error) || error.name !== "Error") throw error;
    return text(error.message, true);
  }
  if (model.length > MAX_KRS_BYTES) return text("The model is larger than 1 MiB.", true);
  return use(model);
}

const reply = (result: ToolText) => text(result.text, result.isError);

/**
 * Logs that a tool threw, and nothing of the error's message: it may hold a
 * piece of the model. Without this the SDK would send the message to the caller
 * and leave no trace here.
 */
function guarded<Args extends unknown[]>(
  tool: string,
  run: (...args: Args) => Promise<ReturnType<typeof text>>,
) {
  return async (...args: Args) => {
    try {
      return await run(...args);
    } catch (error) {
      const kind = error instanceof Error ? error.name : typeof error;
      // eslint-disable-next-line no-console -- Workers Logs reads the console
      console.error(JSON.stringify({ tool, error: kind }));
      return text(`${tool} failed inside the karasu server. The model may be fine.`, true);
    }
  };
}

/**
 * The hosted karasu MCP server (#4331). Stateless: it keeps no session, stores
 * nothing, and must not log a tool's arguments.
 */
export function createKarasuMcp({ html, hash }: View) {
  const viewUri = `ui://karasu/diagram-${hash}.html`;
  const skills = SkillsExtension.load(memorySkillFiles({ "karasu-reverse/SKILL.md": SKILL_MD }));

  return createMcpHandler(async () => {
    const server = new McpServer(
      { name: "karasu", version: "0.0.0" },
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
      guarded("guide", async () => text(SKILL_MD.replace(/^---\n[\s\S]*?\n---\n+/, ""))),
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
      guarded("check", async (input) =>
        withModel(input, async (model) => {
          const gaps = await modelGaps(model);
          return text(
            [
              formatFindings(await checkModel(model), model),
              ...(gaps.length > 0 ? ["Gaps:", ...gaps.map((gap) => `- ${gap}`)] : []),
            ].join("\n"),
          );
        }),
      ),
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
        _meta: { ui: { resourceUri: viewUri }, "ui/resourceUri": viewUri },
      },
      guarded("show", async (input) =>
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
      ),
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
      guarded("fmt", async ({ krs }) => reply(formatModel(krs))),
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
      guarded("coverage", async (input) =>
        withModel(input, async (krs) => reply(await coverModel(krs))),
      ),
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
      guarded("subtree", async ({ id, ...input }) =>
        withModel(input, async (krs) => reply(await sliceModel(krs, id))),
      ),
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
      guarded("translate", async ({ content, name, ...options }) =>
        reply(await translateConfig(content, { ...options, inputName: name })),
      ),
    );

    const view = (uri: string) => ({
      contents: [
        {
          uri,
          mimeType: APP_MIME,
          text: html,
          // No `csp`: the view asks the network for nothing.
          _meta: {
            ui: { prefersBorder: true, availableDisplayModes: ["inline", "fullscreen"] },
          },
        },
      ],
    });
    const meta = { mimeType: APP_MIME, description: "The karasu viewer" };
    server.registerResource("karasu diagram", viewUri, meta, async () => view(viewUri));
    // A conversation from before a deploy asks for the page of its day. It gets
    // today's, rather than no diagram.
    server.registerResource(
      "karasu diagram (earlier)",
      new ResourceTemplate("ui://karasu/{page}", { list: undefined }),
      meta,
      async (uri) => view(uri.href),
    );

    return server;
  });
}
