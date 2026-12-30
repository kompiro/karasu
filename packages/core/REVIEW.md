# Review rules for packages/core

Adds to the root `REVIEW.md`. Only rules a program cannot decide. Rules end with their source TPLs
(`docs/test-perspectives/`).

## Parser

- When a parser diff reads an optional id or string by peeking at the token type, or reads a
  required value, check that it uses `opensEdgeOnLaterLine` (compared against `ctx.previous()`)
  and `readValueAfter` / `reportMissingValue` from `property-readers.ts`, so a missing value never
  swallows the next line's edge source. _(Important)_ (TPL-3752)
- When a parser diff adds a site that reads a reference to another node, check that it uses the
  shared path reader and suffix resolver in `parser/node-path.ts` and stores segments, so every
  reference site accepts the same notation. _(Important)_ (TPL-2088)
- When a diff adds an AST field that keeps a value in a second, structured form, check that the
  formatter emits from the structured field so `karasu fmt` keeps what the author wrote.
  _(Important)_ (TPL-1101)
- When a diff adds code outside the formatter that writes a node id into `.krs` text (translate, a
  diagnostic hint that spells a path), check that each id goes through `quoteId` or
  `quotedIdLiteral`, or is built only from forms the lexer reads as one bare word that is not a
  reserved word, so an id with spaces, punctuation, a leading digit or a keyword's name reads back
  as the same id. _(Important)_ (TPL-1101)
- When a diff makes the parser accept a new form, adds a diagnostic, or changes when one fires,
  check that `docs/spec` (en and ja) documents it in the same PR: the form in a `krs` fence, the
  canonical spelling the formatter emits, the "Fires when" row in `diagnostics.md`, a before/after
  example for a deprecation. (TPL-2133, TPL-2542, TPL-2184, TPL-2175)
- When a diff removes an entry from `canContain`, turns a placement warning into an error, or
  removes a syntax form, check that it ships in a language-major version (ADR-1314) and that
  other constructs accepting the same form changed too. _(Important)_ (TPL-2165, TPL-2133)
- When a diff makes `entity` accept a new property or child, check that it is not a schema
  attribute (column, type, key, index, constraint); DB schema is a non-goal. _(Important)_
  (TPL-1882)
- When a diff adds a builtin tag or annotation, or a `client` keyword, check that the PR or an ADR
  answers the vocabulary gate questions and that the name describes structure, not a framework or
  runtime value. (TPL-2172, TPL-1625)

## Diagnostics

- When a diff adds a diagnostic or changes its severity, check the severity against the register
  in `docs/concepts.md` ("What karasu visualizes vs. what it doesn't prescribe"): error only when
  karasu cannot accept the construct, warning or info otherwise, and every severity consumer
  (error gates, CLI exit code, LSP mapping) treats info as weaker than warning. _(Important)_
  (TPL-1386, TPL-2171, TPL-1385)
- When a diff adds a condition that stops a node, edge, reference or import from being drawn or
  resolved, check that every case the condition matches also produces a diagnostic, not only the
  case the change was written for. A property that names another node needs an
  unresolved-reference diagnostic in the same PR. _(Important)_ (TPL-2075, TPL-907)
- When a diff adds a diagnostic whose message claims how something is or is not drawn, check that
  a test renders the case and asserts the SVG matches the claim. (TPL-2075)

## Model, identity and resolution

- When a diff adds a `Map`/`Set`/`Record` keyed by a node id, an edge `from->to` or another
  partial identity, check whether two elements can share the key (parallel edges of different
  kinds, the same id in two systems or scopes) and that the key then includes the distinguishing
  dimension. Keys are built and split with the shared helpers (`edgeKey`, `nodePathRefId`,
  `parseNodePathRefId`, `isSameEdge`), never a separator `join`/`split` that quoted ids can
  collide with. _(Important)_ (TPL-1352, TPL-1385, TPL-1583, TPL-2920)
- When a diff adds a derived field to the model types, check that it is computed in parser
  post-processing and again on the merged model in `ImportResolver`, not by a function that only
  reads the model. _(Important)_ (TPL-2791)
- When a diff adds or changes a reference-existence check, check that the set of valid ids is
  derived inside the validator from the `KrsFile` it receives, so per-file and merged callers
  agree. _(Important)_ (TPL-2032)
- When a diff turns an at-most-one relation into a many relation, grep the code that walks it for
  `.find(`, an early `break` or a singular return, and check each handles every match.
  _(Important)_ (TPL-2179)
- When a diff runs calls concurrently on one instance (`Promise.all` over a shared resolver or
  other stateful object), read the method and check that it does not reset or accumulate instance
  fields or return an instance field the next call mutates. _(Important)_ (TPL-2879)
- When a diff adds a list-valued field to `SystemNode` or `OrganizationBlock` that is not one value
  to choose (as tags, annotations, facets and links are not), check that a reopen across files
  unions it in `PropertyReconciler` (`unionLists` / `unionLinks`) instead of keeping only the merge
  target's, and that the order follows the distance from the entry, with the earlier import
  breaking ties only at equal distance. _(Important)_ (TPL-2168)
- When a diff adds or changes a path by which an import brings a `system` or `deploy` block into a
  merged model that already holds one with the same id, check that the held block's values still
  go through `PropertyReconciler` as a whole-file import does, instead of staying as they were: a
  `deploy`'s `label` through `reconcileLabel`, and a `system`'s `label` / `description` through
  `reconcileLabel` / `reconcileDescription` and its lists through `unionLists`. _(Important)_ (TPL-2168)
- When a diff adds or changes code that walks edges or references to decide something (a cycle,
  reachability, whether a reference resolves), check that a test gives it cycles that share a node
  (`A -> B`, `B -> C`, `C -> A`, `A -> C`) in every order of the lines and expects the same result,
  and that an answer read while a cycle is still open is not kept as final. _(Important)_
  (TPL-4389)

## Written and generated `.krs`

- When a diff changes how `applyKrs` puts input into a file, or adds another way to merge `.krs`
  input into an existing file, check that every item of the input either reaches the result or is
  reported as refused, that what only the file has stays as it was outside the range the change
  decides to replace (`applyKrs` replaces a non-empty `service` as a whole), and that a test applies
  the same input twice and gets the same text. _(Important)_ (TPL-4406)
- When a diff changes the ids `translate` writes, or wraps or joins generated `.krs`, check that
  the ids of each block go through `reserveIds` or `reserveId` with one shared `used` set, including
  the ones karasu made with a suffix, that a test parses the output with and without `--system`
  without an error, and that a renamed input name is reported in a warning. _(Important)_ (TPL-4432)

## Renderer and layout

- When a diff makes a router emit a new route shape, makes a pass skip edges by kind, or adds a
  gate keyed on waypoint count or an edge-category list, grep the later passes and check that the
  new shape still reaches every pass that should apply. _(Important)_ (TPL-1954, TPL-2823)
- When a diff lets two corridors that only touch share a lane, or changes a later pass that orders
  their endpoints, check that the later pass orders them by the direction each continues.
  _(Important)_ (TPL-3088)
- When a diff feeds a measured layout result back into placement or reserves room from a measured
  demand, check that candidates depend only on the model and constants, the current default is
  tried first and replaced only on strict improvement, reservations are keyed by element ids, and
  the PR reports per-view before/after counts on the examples. _(Important)_
  (TPL-2593, TPL-3036, TPL-2611)
- When a diff changes how channels, lanes or gutters inside a frame are bounded, or splits a fixed
  space by the number of claimants, check that every pass measuring the resource gets the same
  limits (the frame's inner edges), that the frame grows when lanes do not fit, and that a share
  cannot shrink below a usable size. _(Important)_ (TPL-3132, TPL-2598)
- When a diff decides that two route parts share a channel or lane, check that it compares the
  structure (channel band, lane index), not coordinates computed by different formulas.
  (TPL-3134)
- When a diff makes a layout or render stage rebuild a set from the model (`sys.edges`,
  `node.children`) instead of reading what view extraction assembled (`ViewSlice`), or looks up
  resolved per-node style, check that it is intentional and that the lookup tries both the stored
  id and the layout id. _(Important)_ (TPL-2756, TPL-1666)
- When a diff adds a row, chip or badge to a node-text render path, check that `measureNode`
  reserves exactly the rows each path draws. _(Important)_ (TPL-2803)
- When a diff merges SVG elements to shrink output, check that only contiguous runs within one
  layer merge, so paint order holds. _(Important)_ (TPL-2956)
- When a diff draws or widens an edge decoration, check that it follows every dim/highlight path
  (hover, node focus, facet overlay, diff mode) and cannot hide crossing hops at its maximum size.
  _(Important)_ (TPL-3090, TPL-2631)
- When a diff pairs revisions in compare mode, check that pairs match by id (with system), never by
  position, and that one-sided elements diff against an empty counterpart. _(Important)_
  (TPL-3126)
- When a diff adds an early exit to a cost or scoring function, check every caller's comparison on
  the return value so the truncated value cannot look like a winner. _(Important)_ (TPL-2048)
- When a diff lets a new drawing surface read resolved style or makes a kind fill-less, check that
  it reads author-declared values only and that swatches fall back to the border colour.
  _(Important)_ (TPL-2269, TPL-2421)
