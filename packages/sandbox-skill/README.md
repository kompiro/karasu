# @karasu-tools/sandbox-skill

Builds `karasu-reverse-sandbox`, a skill that turns a repository into a karasu
diagram inside the agent's own sandbox (#4525). Nothing goes to a karasu server:
the skill carries the CLI and the viewer, and hands the user an HTML page to open
and a ZIP of the model to keep. The hosted twin is `packages/mcp`.

The package is private. Its product is a ZIP that a user adds to Claude, and no
release publishes it yet (#4570).

## What is in the ZIP

| Path                           | From                                                            |
| ------------------------------ | --------------------------------------------------------------- |
| `SKILL.md`                     | `skill/SKILL.md`, with the version of the CLI put in            |
| `vendor/karasu/`               | `packages/cli` in one file, and the texts of `karasu reference` |
| `scripts/{setup,handover}.mjs` | `src/setup-main.ts` and `src/handover-main.ts`                  |
| `assets/view.html`             | The viewer of `packages/app`, built by `build:standalone-view`  |
| `THIRD_PARTY_NOTICES.md`       | The licenses of everything bundled above                        |

## Change the guide

`skill/SKILL.md` is generated. Edit `skill/frame.md`, or a fragment in
`packages/mcp/skill/fragments/` when the hosted guide should say the same, and
run `gen:skill` in both packages:

```sh
pnpm --filter @karasu-tools/mcp --filter @karasu-tools/sandbox-skill run gen:skill
```

## Build and test

```sh
pnpm --filter @karasu-tools/sandbox-skill run build      # dist/karasu-reverse-sandbox.zip
pnpm --filter @karasu-tools/sandbox-skill run test       # the sources
pnpm --filter @karasu-tools/sandbox-skill run test:pack  # the unpacked ZIP, with no network
```

`.github/workflows/sandbox-skill.yml` runs all three, also on a PR that changes
only Markdown.
