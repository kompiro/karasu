import { assembleKrs, type TranslateFormat } from "@karasu-tools/core";
import {
  createMcpHandler,
  McpServer,
  ResourceTemplate,
  type ToolCallback,
} from "@modelcontextprotocol/server";
import { memorySkillFiles, SkillsExtension } from "@modelcontextprotocol/server/ext/skills";
import { z } from "zod";
import { checkModel, countErrors, formatFindings, MAX_KRS_LENGTH, outlineModel } from "./model.js";
import {
  closedDomains,
  coverModel,
  formatModel,
  isRefusal,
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

const modelInput = z.object({
  krs: z
    .string()
    .max(MAX_KRS_LENGTH)
    .describe("The whole .krs model as text. Never source code from the repository."),
  parts: z
    .array(z.string().max(MAX_KRS_LENGTH))
    .max(100)
    .optional()
    .describe(
      "Detailed `domain X { … }` blocks. Each one takes the place of the domain with the same id " +
        "in krs, so krs can stay the short outline and no block is written twice in one call.",
    ),
});

/** An object, so that a format core gains is a type error here. */
const TRANSLATES = {
  compose: true,
  k8s: true,
  openapi: true,
  db: true,
  wrangler: true,
} satisfies Record<TranslateFormat, true>;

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
  const sent = [krs, ...(parts ?? [])].reduce((sum, piece) => sum + piece.length, 0);
  if (sent > MAX_KRS_LENGTH) {
    return text(`The model is too long: ${sent} characters of ${MAX_KRS_LENGTH}.`, true);
  }
  let model: string;
  try {
    model = assembleKrs(krs, parts);
  } catch (error) {
    if (!isRefusal(error)) throw error;
    return text(error.message, true);
  }
  return use(model);
}

const reply = (result: ToolText) => text(result.text, result.isError);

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

    /**
     * The only way in for a tool. When one throws, this logs that it did, and
     * nothing of the error's message: it may hold a piece of the model. The SDK
     * would send the message to the caller and leave no trace here.
     */
    function tool<Input extends z.ZodObject>(
      name: string,
      config: {
        title: string;
        description: string;
        inputSchema: Input;
        _meta?: Record<string, unknown>;
      },
      run: (input: z.infer<Input>) => Promise<ReturnType<typeof text>>,
    ) {
      const guarded = async (input: z.infer<Input>) => {
        try {
          return await run(input);
        } catch (error) {
          const kind = error instanceof Error ? error.name : typeof error;
          // eslint-disable-next-line no-console -- Workers Logs reads the console
          console.error(JSON.stringify({ tool: name, error: kind }));
          return text(
            `${name} failed inside the karasu server. The input may be fine, or have a shape karasu does not expect.`,
            true,
          );
        }
      };
      server.registerTool(
        name,
        { ...config, annotations: READ_ONLY },
        guarded as ToolCallback<Input>,
      );
    }

    // The same text as the skill, for hosts that do not load skills over MCP.
    tool(
      "guide",
      {
        title: "How to write a karasu model",
        description:
          "Returns how to read a repository and write its karasu model (.krs), with the syntax. " +
          "Call this before writing .krs, unless the karasu-reverse skill is already loaded.",
        inputSchema: z.object({}),
      },
      async () => text(SKILL_MD.replace(/^---\n[\s\S]*?\n---\n+/, "")),
    );

    tool(
      "check",
      {
        title: "Check a karasu model",
        description:
          "Validates a .krs model and returns its errors and warnings with positions, then what a " +
          "detailed model still lacks. To check one detailed domain, pass the outline as krs and " +
          "that domain in parts.",
        inputSchema: modelInput,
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

    tool(
      "show",
      {
        title: "Show a karasu diagram",
        description:
          "Draws a .krs model as an interactive diagram in the conversation. " +
          "Call check first: a model with errors is refused.",
        inputSchema: modelInput,
        _meta: { ui: { resourceUri: viewUri }, "ui/resourceUri": viewUri },
      },
      async (input) =>
        withModel(input, async (krs) => {
          if (krs.trim() === "") return text("Not drawn. The model is empty.", true);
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

    tool(
      "fmt",
      {
        title: "Format a karasu model",
        description:
          "Returns a .krs model in the standard format, with the parts in place. Only needed before the user saves the file.",
        inputSchema: modelInput,
      },
      async (input) => withModel(input, async (krs) => reply(formatModel(krs, input.krs))),
    );

    tool(
      "coverage",
      {
        title: "Measure how detailed a karasu model is",
        description:
          "Returns, as JSON, how many usecases, entities and edges each domain has, and which are thin. " +
          "Only useful once the model goes below domains: before that, every domain is thin.",
        inputSchema: modelInput,
      },
      async (input) => withModel(input, async (krs) => reply(await coverModel(krs))),
    );

    tool(
      "subtree",
      {
        title: "Extract one part of a karasu model",
        description:
          "Returns one node of a .krs model, with everything inside it, as a .krs of its own.",
        inputSchema: modelInput.extend({ id: z.string().describe("The id of the node.") }),
      },
      async ({ id, ...input }) => withModel(input, async (krs) => reply(await sliceModel(krs, id))),
    );

    tool(
      "translate",
      {
        title: "Turn a config file into .krs",
        description:
          "Turns one compose, k8s, OpenAPI, SQL DDL or wrangler.toml file into a .krs draft to copy from. " +
          "Only for files of a public repository: the content is sent to the karasu server. " +
          "Replace any password, token or key in it first.",
        inputSchema: z.object({
          from: z.enum(Object.keys(TRANSLATES) as [TranslateFormat]),
          content: z.string().max(MAX_KRS_LENGTH).describe("The whole file as text."),
          name: z.string().optional().describe("The file name without its extension."),
          service: z.string().optional().describe("openapi: the service id to use."),
          database: z.string().optional().describe("db: the database id to use."),
          system: z.string().optional().describe("openapi, db, wrangler: the system id to use."),
        }),
      },
      async ({ content, name, ...options }) =>
        reply(await translateConfig(content, { ...options, inputName: name })),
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
