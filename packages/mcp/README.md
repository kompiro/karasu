# @karasu-tools/mcp

The hosted MCP server at `https://karasu-mcp.kompiro.dev/mcp` (#4331). The
user's agent reads a repository with its own tools and writes a karasu model;
this server gives it the guide, checks the model, and draws the diagram in the
conversation as an MCP App.

It is a Cloudflare Worker of its own, apart from the Pages app and karasu-nest,
so either side is rolled back alone. There is no sign-in. It stores nothing, and
it never logs what a tool was given: when a tool throws, it logs the tool's name
and the kind of error.

## Layout

| Path                            | Responsibility                                                               |
| ------------------------------- | ---------------------------------------------------------------------------- |
| `src/worker.ts`                 | The Workers entry, and the only module that imports the built diagram        |
| `src/http.ts`                   | `/mcp`, CORS, and 404 for the rest                                           |
| `src/server.ts`                 | The tools, the skill and the diagram's `ui://` resource                      |
| `src/{model,model-tools}.ts`    | What the tools do, with `@karasu-tools/core`                                 |
| `src/gaps.ts`                   | What a valid model still lacks, for `check`                                  |
| `skill/karasu-reverse/frame.md` | What only this server's guide says: its tools, and how to check and show     |
| `skill/fragments/*.md`          | What the guide shares with the skill in `packages/sandbox-skill`             |
| `skill/karasu-reverse/SKILL.md` | The guide, built from the two above by `gen:skill`, as is `src/skill.gen.ts` |
| `scripts/stage-view.ts`         | Puts the diagram from `packages/app` and its hash into `view/`               |

## The diagram

The diagram is `packages/app`'s viewer in one HTML page (`build:mcp-view`).
`build:view` builds it and stages it here. Its address carries a hash of the
page, so a host that keeps an old copy asks again after a change. An address
from an earlier deploy gets today's page.

## Run it locally

```sh
pnpm --filter @karasu-tools/core --filter @karasu-tools/i18n run build
pnpm --filter @karasu-tools/mcp run build:view
cd packages/mcp && pnpm dlx wrangler dev
```

## Deploy

`.github/workflows/mcp-deploy.yml` deploys on every push to `main` that changes
this package or a workspace package it depends on. Run it by hand with `dry_run`
to build without deploying.

It needs the repository secret `CLOUDFLARE_MCP_API_TOKEN`: a Cloudflare API token
with **Workers Scripts: Edit** on the account and **Workers Routes: Edit** on the
`kompiro.dev` zone, for the custom domain in `wrangler.toml`. The Worker needs
the paid Workers plan, because `check` and `show` take more CPU than the free
one allows.

After the first deploy, add the address above as a custom connector in Claude.
