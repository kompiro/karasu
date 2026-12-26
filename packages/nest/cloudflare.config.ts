// karasu-nest: a Worker deployed independently of the Pages app.
//
// ADR-2578 decision 5, carried forward from ADR-1990. The root `wrangler.toml`
// describes the Pages project (`pages_build_output_dir = "packages/app/dist"`)
// and must stay untouched by this service: sharing a deploy would put this
// Worker's session state and KV namespace in the same blast radius as the
// static app, and would make the two impossible to roll back separately.
//
// The gallery needs that separation more than generation did, not less. The
// console is the first surface here that holds a session, and a session cannot
// live in a static deploy at all.
//
// Deployed by `.github/workflows/nest-deploy.yml` with `cf`, run from this
// directory so the root config is not picked up. `cf` calls Wrangler to bundle;
// the settings that belong to the bundler are in `wrangler.config.ts` (#4351).
//
// `cf` is a devDependency of this package, not a global command: run the ones
// named below as `pnpm --filter @karasu-tools/nest exec cf ...`.

import { bindings, defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "karasu-nest",
    entrypoint: "src/worker.ts",
    compatibilityDate: "2025-01-01",

    // The service answers on one host only: the product domain (ADR-3020).
    //
    // The origin is not just an address here. `NEST_PUBLIC_ORIGIN` below is the
    // OAuth `redirect_uri` and the `Origin` every state-changing request must
    // carry, and the session cookie is `__Host-` scoped to it. On any other host
    // sign-in fails every time (the `state` cookie lands on one host, the callback
    // on the other) and every POST fails the `Origin` check. So the workers.dev
    // host is turned off rather than left up as a copy that cannot work.
    //
    // Declared here rather than in the dashboard for the same reason as `env`:
    // the deploy should say where the service lives. Every deploy reconciles the
    // custom domain attachment against this entry (Cloudflare provisions its DNS
    // record and certificate), so the deploy token needs Workers Routes: Edit on
    // the `kompiro.dev` zone as well as its account permissions (README).
    workersDev: false,
    domains: ["karasu-nest.kompiro.dev"],

    // The gallery viewer (#2998): `packages/app`'s preview built on its own
    // (`build:viewer`, #2997) and staged here by `pnpm run build:viewer`
    // (`scripts/stage-viewer.ts`). `.github/workflows/nest-deploy.yml` stages it
    // before deploying; a local `cf dev` needs the same step first.
    //
    // Only `/assets/*` is served straight from the static assets. Every other
    // path, `/viewer.html` included, reaches the Worker first. The template holds
    // the viewer's script, and this origin holds the session cookie, so it must
    // never be served here as a page of its own; the Worker reads it through
    // `ASSETS` and serves it only under the `/g/<id>` sandbox (TPL-2993,
    // `src/gallery/viewer-assets.ts`). `htmlHandling` and `notFoundHandling`
    // are off so no other path can resolve to it either.
    //
    // Static-asset requests do not run the Worker, so the bundle adds no CPU.
    //
    // The directory itself is `assetsDirectory` in `wrangler.config.ts`.
    assets: {
      runWorkerFirst: ["/*", "!/assets/*"],
      htmlHandling: "none",
      notFoundHandling: "none",
    },

    // This service needs a paid Workers plan, and the reason is CPU rather than
    // anything about scale.
    //
    // The free plan allows 10ms of CPU per invocation. #2590 removed the work the
    // previous justification was measured against (unpacking a tarball, redacting
    // ~400KB, parsing three model replies), so the number was re-measured against
    // what is left: compiling one submitted `.krs` and rendering it.
    //
    //   33KB document   ->  13ms CPU   (already past the free plan)
    //   89KB document   ->  41ms CPU
    //   220KB document  ->  78ms CPU   (just inside MAX_SUBMISSION_BYTES)
    //
    // Rendering therefore still needs the paid plan, and a document does not have
    // to be unusual to need it.
    //
    // Those three looked linear in size, and that turned out not to hold (#2969).
    // The cost follows the number of domains and drill-down views, which the
    // default gallery page bundles into one SVG, more than the byte count:
    //
    //   355KB reverse of Dify (21 domains) -> ~600ms per render, 740ms cold,
    //                                         8.4MB of SVG for the all-views page
    //                                         (a single system/deploy/org view:
    //                                         20-36ms)
    //
    // Since #2998 the page itself is drawn in the reader's browser; the Worker
    // renders only for `?format=svg`, which still bundles every view. Whether the
    // limit (or the paid plan) can come down is measured after that lands, not
    // assumed: ingest still parses the whole submission (#2993).
    //
    // 1 second left under 2x headroom over that, on the machine it was measured
    // on. 5 seconds leaves ~8x -- room for slower hardware and for a model up to
    // the 1MiB MAX_SUBMISSION_BYTES -- while still stopping a runaway rather than
    // billing for it. Raise it with a measurement, not a guess.
    limits: { cpuMs: 5_000 },

    // Keep the logs, rather than requiring someone to be watching.
    //
    // This is what made a failure diagnosable at all. Without it the record of why
    // something failed exists only while a
    // `cf observability tail --worker karasu-nest` happens to be open.
    observability: { enabled: true },

    env: {
      ASSETS: bindings.assets(),

      ENVIRONMENT: bindings.text("production"),

      // The origin this deploy answers on: the custom domain in `domains` above.
      // Submitter sign-in (#2586) needs it for two things:
      // GitHub's `redirect_uri`, and the `Origin` every state-changing request is
      // checked against.
      //
      // Deliberately NOT derived from the incoming request. Both uses stop meaning
      // anything if an attacker-supplied `Host` header can decide them.
      //
      // Recorded here rather than in the dashboard: `cf deploy` replaces the
      // Worker's plain-text vars with the ones in this file, so a dashboard value
      // would be dropped by the next deploy. It is not a secret.
      //
      // Exactly the origin, with no path and no trailing slash. It is compared to the
      // browser's `Origin` header as a string, and GitHub requires the OAuth App's
      // callback URL to equal `<origin>/auth/callback`.
      NEST_PUBLIC_ORIGIN: bindings.text("https://karasu-nest.kompiro.dev"),

      // GitHub numeric user ids allowed to sign in (#2969). Only the operator
      // (kompiro, 42963) until the legal review in #2691 is done: signing in is what
      // writes someone's GitHub id and login, and what lets them show a submission to
      // third parties.
      //
      // Kept here rather than in the dashboard on purpose. Adding an id is the act of
      // opening the gallery to that person, so it should arrive as a reviewed change
      // with #2691's state in view, not as a setting nobody can see. The ids are
      // public on GitHub; this is not a secret. Numeric ids, not logins: a login can
      // be renamed and claimed by someone else.
      NEST_SIGN_IN_ALLOWLIST: bindings.text("42963"),

      // Accounts, sessions and submissions share one namespace, separated by key
      // prefix (`acct/`, `sess/`, `sub/`) rather than by binding, because deleting an
      // account has to see all three.
      //
      // The same namespace previously held the generated-`.krs` cache under `krs/`,
      // `idx/`, `runs/`, `metrics/`, `reads/`, `quota/` and `busy/`. Those keys all
      // carried a TTL and age out on their own; a deploy that wants them gone sooner
      // can list and delete by prefix (`cf kv keys list --namespace-id <id> --prefix krs/`).
      //
      // `id` is filled in per account by `cf kv namespaces create`.
      // It is a namespace identifier, not a credential.
      NEST_STORE: bindings.kv({ id: "6c08ed60d4754649bf396e1063e331a3" }),

      // Secrets are NOT declared here. They are set on the deployed Worker, so
      // they never enter the repository, and a deploy keeps the ones already set:
      //
      //   cf workers secrets update GITHUB_OAUTH_CLIENT_ID --worker karasu-nest      # 2586 (submitter sign-in)
      //   cf workers secrets update GITHUB_OAUTH_CLIENT_SECRET --worker karasu-nest  # 2586
      //
      // `GET /healthz` reports which of these the running deploy actually has, as
      // booleans, so a deploy missing one is diagnosable without reading them back.
    },
  },
});
