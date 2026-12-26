# @karasu-tools/nest

karasu-nest: the hosted gallery. A submitter reverse-engineers their own
repository **in their own environment**, submits the resulting `.krs`, and this
service stores it and serves it by id. The reader's browser draws it: `/g/<id>`
is the app's preview built as a standalone viewer (#2997, #2998).

**It does not read anyone's repository.** That was the pivot
[ADR-2578](../../docs/adr/2578-nest-retires-server-side-reverse.md) recorded:
the two problems server-side reverse was chosen to solve — private repositories
cannot be opened, and repositories rarely have a committed `.krs` — both stop
existing when the submitter brings the model, and the means cost $3.15 a run
plus a stack of data-processor obligations.

This is **a separate Cloudflare Worker from the Pages app**, and that separation
is the point (ADR-2578 decision 5). This deploy holds the store and the session;
neither may move into the static app deploy. The app's existing surfaces (inline
`#s=` share, `/render`, `/s`, the repo-backed permalink) are untouched and are
not routed through here.

## What it is not

`karasu.kompiro.dev/<owner>/<repo>` is **not** this service. That surface
resolves a `.krs` already committed to the repo and nothing else; on a miss it
shows a signpost. The gallery is a third face beside it, with its own id space,
so one address never resolves to two different things.

## Routes

| Route                                    |                                                                              |
| ---------------------------------------- | ---------------------------------------------------------------------------- |
| `GET /healthz`                           | Liveness, plus which bindings this deploy has (as booleans)                  |
| `GET /auth/login` → `GET /auth/callback` | Submitter sign-in                                                            |
| `POST /auth/logout`                      | Revoke this session                                                          |
| `POST /api/submissions`                  | Submit a `.krs` (JSON, authenticated)                                        |
| `GET /g/<id>`                            | A submission, in the viewer. `?format=svg` / `?format=krs` for the raw forms |
| `GET /g/<id>/og.png`                     | A public submission's OGP image (system view, 1200×630), from the edge cache |
| `GET /assets/*`                          | The viewer's bundle, straight from the static assets (never the Worker)      |
| `GET /console`                           | Manage your own submissions                                                  |

## Layout

| Module          | Responsibility                                                                |
| --------------- | ----------------------------------------------------------------------------- |
| `src/index.ts`  | Package barrel                                                                |
| `src/worker.ts` | Workers entry. A default handler and nothing else                             |
| `src/app.ts`    | Route table and the single failure boundary                                   |
| `src/router.ts` | Literal and `:param` path matching, 404 vs 405                                |
| `src/http.ts`   | Response helpers. Everything defaults to `no-store`                           |
| `src/env.ts`    | Bindings, plus the guard that refuses rather than degrades                    |
| `src/auth/`     | The OAuth round trip and the session cookie                                   |
| `src/store/`    | Accounts, sessions, submissions — keyed account-first                         |
| `src/gallery/`  | Validation, `?format=svg` rendering, the HTML, the viewer page, the OGP image |
| `src/redact/`   | The structure-only scan, on ingress                                           |
| `scripts/`      | Build time only: staging the viewer and the OGP fonts into `viewer-assets/`   |

## Conventions this package holds itself to

- **A missing binding is a refusal, not a degradation.** `requireBinding` throws
  and the boundary in `app.ts` answers 503 naming the binding.
- **No runtime dependencies beyond `@karasu-tools/core`, and resvg for PNG.**
  The router exists instead of a framework, and the console is
  server-rendered HTML with plain forms rather than a bundled front end.
  `@karasu-tools/app` is a build-time dependency only: its viewer build is
  deployed as static assets, never bundled into the Worker. The one exception
  is `@resvg/resvg-wasm`, for the OGP image (#2995): PNG is made only inside a
  Worker, as in the app's `/render`, so core, the CLI and the app stay
  SVG-only (ADR-105, ADR-1805). It is loaded in `src/gallery/og-rasterize.ts`
  alone; vitest cannot load its `.wasm`, so `vitest.config.ts` aliases that
  import to `src/testing/resvg-wasm-stub.ts`.
- **No script with the session's authority.** The console is same-origin with
  the session cookie, so any script served there would run with that session's
  authority; it has none. The one page with script, `/g/<id>`, is served under
  `Content-Security-Policy: sandbox` without `allow-same-origin`, so its script
  runs in an opaque origin, and `/viewer.html` is never served as a page of its
  own (TPL-2993, `src/gallery/viewer-assets.ts`).
- **The purge is a promise with a machine check.** Every KV prefix is
  account-first so deleting an account is one sweep, and
  `gallery-purge-coverage.test.ts` fails the build if a prefix escapes it
  (TPL-2226).
- **The OGP image is cached, not stored.** `GET /g/<id>/og.png` draws on a
  cache miss and keeps the PNG in the Cache API for a day, so there is no KV
  prefix for the purge to know about. It reads the submission before every
  cache lookup, which is what stops a cached image of a deleted or unlisted
  submission from being served once that change reaches KV, and it never reads
  the session: the image is the same for everyone (TPL-2995,
  `src/gallery/og-image.ts`).

## Submitter sign-in

The gallery authenticates the **submitter**, not their authority over any
repository. A submission is not repository-bound, so there is nothing to prove
control of; what a login buys is a handle that can be held responsible and
suspended. Anonymous submission was rejected for the absence of exactly that.

No scopes are requested. `GET /user` returns the numeric id and the login for a
token with no scope at all, and those two fields are the whole account record.

To wire it up on a deploy:

1. Register a GitHub **OAuth App**.
2. Set its callback to `<origin>/auth/callback`.
3. Set the client id and secret, from anywhere in the repository:

   ```
   pnpm --filter @karasu-tools/nest exec cf workers secrets update GITHUB_OAUTH_CLIENT_ID --worker karasu-nest
   pnpm --filter @karasu-tools/nest exec cf workers secrets update GITHUB_OAUTH_CLIENT_SECRET --worker karasu-nest
   ```

   If the next deploy then stops, see "Deploy" below.

4. Set `NEST_PUBLIC_ORIGIN` in `cloudflare.config.ts` to the origin this deploy answers on. It is not
   derived from the request: it decides the `redirect_uri` and the `Origin`
   every state-changing request is checked against, and both stop meaning
   anything if a `Host` header can pick them.
5. `NEST_SIGN_IN_ALLOWLIST` in `cloudflare.config.ts` lists the GitHub numeric user
   ids that may sign in. Anyone else is refused before an account record is
   written. It holds only the operator until the legal review in
   [#2691](https://github.com/kompiro/karasu/issues/2691) is done; widening it
   is opening the gallery (#2969). Find an id with `gh api users/<login> --jq .id`.

## Development

```
pnpm --filter @karasu-tools/nest test
pnpm --filter @karasu-tools/nest typecheck
```

To run the Worker locally, stage the viewer first; the assets directory in
`wrangler.config.ts` does not exist until then (the deploy workflow runs the same step).
`build:viewer` also stages the four fonts the OGP image needs into
`viewer-assets/og-fonts/`:

```
pnpm --filter @karasu-tools/core run build
pnpm --filter @karasu-tools/nest run build:viewer
pnpm --filter @karasu-tools/nest exec cf dev
```

## Deploy

`cloudflare.config.ts` lives in this directory and is deployed by
`.github/workflows/nest-deploy.yml`, which runs `cf deploy` in this package so
the repo-root Pages config is not picked up. `cf` calls Wrangler to bundle the
Worker, with the settings in `wrangler.config.ts`; both are pinned by the
lockfile (#4351).
It runs on every push to `main` that touches this package, a workspace
package it depends on (today `packages/core`, plus `packages/app` and
`packages/i18n` for the gallery viewer), `pnpm-workspace.yaml` (where
security `overrides:` land), or the workflow itself (ADR-3000); `workflow_dispatch` stays for manual and `dry_run` deploys. When you
add a `workspace:` dependency here, add its `packages/<dir>/**` to the
workflow's `on.push.paths` in the same PR:
`scripts/ci/nest-deploy-trigger.test.ts` fails until you do.

In CI, `cf deploy` stops without uploading in three cases:

- The dashboard changed something this config would undo. Bring the change into
  `cloudflare.config.ts`.
- The Worker was last changed through the script API. This stops every deploy
  until one runs with `force`, even when the config already matches.
- Traffic is split between versions. `force` sends all of it to the new one.

`force` is an input of a manual run of the workflow; know what it overwrites
first. Setting a secret goes through the API too, and may cause the second stop.
A deploy keeps the secrets already set, so `force` is safe when that was the
only change since the last deploy; the stop does not list dashboard edits made
before it.

Deploying `main` does not open the gallery. Sign-in is limited to the operator
by `NEST_SIGN_IN_ALLOWLIST` (ADR-2969), and widening that list waits on the
ToS and privacy policy review
([#2691](https://github.com/kompiro/karasu/issues/2691)).

The workflow authenticates with the repository secret
`CLOUDFLARE_NEST_API_TOKEN`, a Cloudflare API token used by this deploy only
(#2969). It needs Workers Scripts: Edit and Workers KV Storage: Edit on the
account, and Workers Routes: Edit on the `kompiro.dev` zone: `cloudflare.config.ts`
declares the custom domain `karasu-nest.kompiro.dev` (ADR-3020), and every
deploy reconciles it. `CLOUDFLARE_ACCOUNT_ID` is shared with the Pages deploys. Keep it
separate from `CLOUDFLARE_API_TOKEN` so the service that holds sessions and
submitters' data does not share a credential with the static app
(`scripts/ci/nest-deploy-token.test.ts`).
