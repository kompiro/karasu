# Deep permalink anchors

> **English**（this file） · [日本語](permalink.ja.md)

A **deep permalink** addresses a _specific structural element or view_ inside a
karasu model, so a reader who follows the link lands drilled/focused on exactly
that element — not on the whole model. This page is the authoritative contract
for the **fragment anchor** that both deep-link surfaces share.

Two surfaces resolve the same anchor:

| Surface                                                          | How it consumes the anchor                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Static rendered SVG** (`buildDrillDownSvg` / all-views export) | Pure CSS `:target` + `:has()`. Opening `<svg-url>#krs-system-Payment` shows that level — no JavaScript. When two nodes share an id, the bundle emits one level for the anchor (the `org` view's anchor also names the organization, so two organizations' teams each have a level, #4241). For an id the node-path index covers (`service` / `domain` / `client`, top-level infra) that level is the node the SPA resolves the anchor to (the `nodePathIndex` winner); any other id keeps the first level in walk order, the level the SPA resolves it to (#4189). The other node's card is drawn without a link, and its uniquely named descendants keep their own levels, opened by their anchor (no card links to them) (#2933).                                                                                                                                                                                                                                                           |
| **nest/app SPA** (`useHistoryNavigation`)                        | Parses the `#krs-…` hash on mount / `popstate` and drills + focuses through the node-path index. An id the index does not cover (a usecase, an infra block inside a system) drills to the level the static bundle shows for it, the first in walk order, so a usecase level survives a reload and opens from a copied URL (#4189). The index writes a top-level (Unassigned) node's path without a system segment (`["Api", "Parked"]`); a path without one resolves under the Unassigned frame first, and only falls back to a system's child when no top-level node walks it, so a top-level node sharing an id with a system's child is still reachable (#3113). Where a top-level node has the id of a `system`, its path would read as the system's, so there the index and the cards write it with the pseudo-system's segment (`["__unassigned__", "Web"]`), and the node's anchor opens the node; a `client`, which has no level of its own there, keeps the path without it (#4357). |

Because both surfaces use the **same grammar**, one anchor is portable (except
the deploy view's, see below) as long as no two ids of its view share it: the
fragment you copy from a rendered SVG resolves in the app, and vice versa, for
an id that `sanitizeId` rewrites (`a/b` to `a_b`) too. When two ids share it (`a_b` and `a/b`), the static SVG
opens the first level written and the app opens the view's top level (see
`<id>` below).

## Anchor grammar

```
#krs-<view>-<id>[:<highlight>]
```

- **`<view>`** — one of `system` · `deploy` · `org` · `matrix` (the app's
  `ActiveView`; mirrored by `ShareTargetView` in `@karasu-tools/core`), plus
  `entity`. The `entity` token addresses a **per-domain entity view**: `<id>` is
  a domain id and `#krs-entity-<domainId>` opens that domain's entity view (its
  entities and their intra-domain relations; a qualified cross-domain target is
  drawn as a muted ghost of the foreign entity, above the domain's frame when it
  references the domain and below when the domain references it (a two-way
  ghost takes the side with more relations, below on a tie), framed per foreign
  domain or, alone on its side, sub-labelled with its owning domain — see
  [syntax.md](./syntax.md)). Entity views are emitted into the static all-views bundle
  (`drill-down-svg.ts`) and live inside the system pane, since they are drilled
  from a domain in the system view. In the SPA the entity view is a **sub-mode
  of the `system` view** (not a distinct `ActiveView`): the app drills into the
  domain (`activeView === "system"`, `viewPath` = the domain) and toggles the
  entity sub-mode on, so `buildHash` emits `#krs-entity-<domainId>` in place of
  `#krs-system-<domainId>` and `parseHash` restores it. The share `target`
  carries it as the boolean `entityView` flag (mirroring `orgTree`).
- **`<id>`** — the **author-given `id`** of the element to drill to, passed
  through `sanitizeId`: the letters, combining marks and digits of every script
  stay, as do `-` and `_`, and every other character becomes `_`. `編集` is
  `#krs-system-編集`, and `order/svc` is `#krs-system-order_svc`. The literal
  `root` denotes the view's top level. Identity is always the `id`, never a
  `label` or any translated/display string.
  - A browser may show or copy a non-ASCII id percent-encoded
    (`#krs-system-%E7%B7%A8%E9%9B%86`). Both forms open the same element.
  - Ids that differ only in the replaced characters (`a/b` and `a.b`) share one
    anchor, which opens one level. The static bundle gives it to the first of
    them in walk order and draws the other's card without a link, and reports
    `drill-anchor-shared` for it ([diagnostics](diagnostics.md)).
  - The SPA finds the id an anchor names among every id the model declares for
    its view (`anchorIdIndex` over `modelAnchorIds` in core): every node of the
    logical and physical tree, usecases included, for `system` and `entity`, and
    every organization, team and member for `org`'s older form (below). It is the
    one id `sanitizeId` turns into the anchor's `<id>`. `#krs-system-order_svc`
    opens `order/svc`. When two ids share the anchor, the SPA opens the view's
    top level instead, as the link cannot say which of them it was made for.
    This holds for an ASCII id too: with both `order_svc` and `order/svc` in the
    model, `#krs-system-order_svc` opens neither.
  - **In the `org` view `<id>` is `<organization>.<team>`** (#4241). Two
    organizations can each have a team of one id, so the anchor names both: with
    a team `T` in `A` and in `B`, they are `#krs-org-A.T` and `#krs-org-B.T`.
    Each id goes through `sanitizeId` on its own, and a sanitized id never holds
    a `.`, so the separator is unambiguous. Every team's link is written this way
    on both surfaces, whether or not another team shares its id (the one
    exception is an anchor two teams share, below). The teams a
    nested team is in are not written: a team id is unique within its
    organization, and moving the team keeps its links.
    - Two teams share an anchor when both ids agree once sanitized (`a/b` and
      `a_b` in one organization, or `T` in `x/y` and in `x_y`). They are treated
      like any two ids that share one, above. In the second case, when the
      older form below still opens one of the two, the SPA writes that form for
      it, in the URL and in a shared link.
    - **`#krs-org-<team>`, the form written before, is still read**, and opens
      what it always has: the team, or the first with members or teams of its
      own when teams share the id. When two different ids of the view
      (organizations, teams and members) share this form, as an organization
      `a/b` and a team `a_b` do, the SPA opens the top level and the static
      bundle the first team of that form with contents. The static bundle keeps
      a group with that `id` around the level's contents. The SPA rewrites the
      URL to the form above when that opens the same team.
      `#krs-org-root` is the view's top level and, in the SPA, `#krs-org-tree` is
      the Tree View, so a team whose id is `root` or `tree` is opened by
      `#krs-org-A.root` or `#krs-org-A.tree`.
- **`:<highlight>`** _(SPA only)_ — an optional `id` to focus-highlight on
  arrival. The static SVG has no highlight channel (CSS `:target` selects one
  element only), so this suffix is dropped there.

The single source of the grammar is `anchorId(viewPrefix, id)`, and
`orgAnchorId(organizationId, teamId)` for a team, in
`@karasu-tools/core` (`packages/core/src/renderer/svg-renderer.ts`). The
element-anchor producers — the static SVG (`drill-down-svg.ts`) and the SPA
hash builder for the drillable system/org views (`buildHash` in `packages/app`)
— route through them, so the two surfaces write the same anchor for an
id (parity-tested).

**Not every fragment is an element anchor.** The SPA also has single-level
whole-view tabs (`#krs-deploy`, `#krs-matrix`) and an org Tree View mode
(`#krs-org-tree`); these carry no `<id>` segment and are intentionally outside
the `anchorId` grammar. A share `target` for one of those views opens the view
itself (no leaf), so `target.node` is only meaningful for `system` / `org`.

**The deploy view's anchor is not portable between the two surfaces.** The
static SVG draws it as one level named `#krs-deploy-root`, and the SPA's tab is
`#krs-deploy`; neither surface opens the deploy view from the other's fragment.

## Carrying an anchor in a share URL

The nest inline-share URL (`#s=<payload>` / `/s?s=<payload>`) carries the deep
target **inside** the encoded `SharePayload` as an optional `target`:

```ts
target?: { view: ShareTargetView; node?: string; organization?: string; highlight?: string; orgTree?: boolean; entityView?: boolean }
```

A single opaque token therefore deep-links identically across the private
fragment URL, the server-visible `/s?s=` unfurl URL, and any shortened form.
`node` is the **leaf** id of the drilled-to element (the full drill path is
reconstructed from the leaf via the app's node-path index, exactly as the
`#krs-<view>-<node>` hash already resolves). In the `org` view `organization` is
the id of the organization the team `node` is in; a payload made before #4241 has
none, nor has one made while the SPA writes the older form for the team, and it
opens what `#krs-org-<node>` does. An absent `target` opens the whole
model at its root. On open, the app normalizes the URL to the canonical
`#krs-…` anchor above before the history hook mounts. An unrecognized or
renamed target degrades to a whole-model / nearest-resolvable open — it never
throws.

## Route forms that carry an anchor

The anchor above is portable across every URL karasu serves it on. Two of those
URLs are addresses of a _model_; the rest are addresses of a _payload_.

| Form                                      | What it addresses                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------- |
| `…/<owner>/<repo>[/<path>][@<ref>]#krs-…` | A `.krs` committed in a GitHub repo, resolved at `<ref>` (default branch when omitted) |
| `…/s?s=<payload>#…` / `…/#s=<payload>`    | An inline snapshot frozen into the URL                                                 |

The repo-backed form takes the GitHub path verbatim, so **swapping the host is
the whole transformation**: `github.com/<owner>/<repo>` →
`karasu.kompiro.dev/<owner>/<repo>`. Nothing is inserted between the host and the
owner. A `/r/` prefix was retired by [ADR-1961](../adr/1961-bare-permalink-route.md)
and now answers 301 to the bare form; do not write new links in that shape.

Two consequences follow from the repo-backed form being a _resolution_, never a
generation ([ADR-2249](../adr/2249-permalink-generation-seam.md)):

- A repo with no `.krs` gets a page saying so, not a diagram and not the app.
  karasu never invents a model for a URL.
- The URL alone determines what is rendered. Nothing about the visitor — their
  identity, their history, a request they typed — may change the result, or the
  link stops meaning one thing to everybody.

> Related TPLs: [TPL-1961](../test-perspectives/TPL-1961-catch-all-route-inverts-default.md) — the bare form is a root catch-all, so every path the SPA and the sibling Functions own has to stay declinable; [TPL-2249](../test-perspectives/TPL-2249-resolution-stays-deterministic.md) — resolution must not acquire generation or personalization.

## Stability caveat

An anchor pins an element by `id`. **Renaming the element's `id` breaks the
anchor** (a stale `#krs-…` falls back to the view root). This is inherent to
addressing by stable identity; ADR → karasu permalinks are validated against
renames by `pnpm adr:check-permalinks` (the `@kompiro/adr-tools` `krs` kind),
which fails CI when a `permalink:` anchor no longer resolves (#1830).
A team's anchor also names its organization, so renaming the organization's `id`
breaks it too.
Do not work around it by anchoring on `label` — labels are display/i18n strings
and are explicitly not identity.

**An anchor made when every non-ASCII character became `_` is stale too**
([#4138](https://github.com/kompiro/karasu/issues/4138)). `#krs-system-__` stood
for any two-character Japanese id. Unless exactly one id of the model has the
anchor form `__`, it opens the view's top level like a renamed `id`; copy the
link again to get one that names the element. Anchors of ASCII ids are as they always were.

> Related TPLs: [TPL-1827](../test-perspectives/TPL-1827-deep-link-anchor-cross-surface-parity.md) — the static-SVG and SPA-hash anchors must stay one id-based grammar; a divergence makes a permalink resolve on one surface but not the other; [TPL-2920](../test-perspectives/TPL-2920-duplicate-element-id-on-one-canvas-names-its-landing.md) — where two nodes share an id, each consumer of the bare id names its landing, and the static bundle's is the SPA's; [TPL-3113](../test-perspectives/TPL-3113-written-path-resolves-to-its-node.md) — a path written for a node (the index entry, a card's `data-node-path`) resolves back to that node, so a top-level node reached by its system-less path is the one drawn.
