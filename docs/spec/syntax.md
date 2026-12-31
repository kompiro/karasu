# .krs Syntax Reference

> **English** (this file) · [日本語](syntax.ja.md)

> Language version: **`.krs language v2.0`**, the first major after the v1.0 freeze ([ADR-1314](../adr/1314-krs-spec-v1-freeze.md)). It closes the tag and annotation vocabularies, promotes `facet` and `boundary` to core, and rejects two forms that v1.x only warned about ([#2677](https://github.com/kompiro/karasu/issues/2677)). The language version is independent from every package's npm version ([ADR-2124](../adr/2124-version-vocabulary.md)); `karasu --version` reports the one a build implements.

## File structure

```krs
@import "default.krs.style"
@import "theme/dark.krs.style"   // multiple allowed; later ones take precedence

// Domains not yet assigned to a service (top-level)
domain Payment { label "Payment" }

system ECPlatform {
  label "EC Platform"
  // service, user, and edge declarations
}
```

## Lexical structure

Outside strings and comments, the lexer reads each character as one of these
([#2707](https://github.com/kompiro/karasu/issues/2707), [#2848](https://github.com/kompiro/karasu/issues/2848), [#3093](https://github.com/kompiro/karasu/issues/3093)):

| Class                   | Characters                                                                                                                                                                                                                                                                                                  | How it is read                                                                                                                                                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Whitespace              | Space, tab, CR, LF, every other character with the Unicode `White_Space` property (U+3000 ideographic space, U+00A0 no-break space, U+2028 / U+2029, ...), and U+FEFF (byte order mark)                                                                                                                     | Separates tokens. Only LF starts a new line, so line numbers match the ones LSP and the editor count                                                                                                                                                                                        |
| Word                    | Starts with a letter (`\p{L}`) or `_`; continues with letters, digits (`\p{N}`), combining marks (`\p{M}`) and `_`. ZWNJ / ZWJ (U+200C / U+200D) continue it only between two letters or marks where the one before belongs to a script the joiner changes the drawing of (Arabic-family and Indic scripts) | One bare name or keyword. Characters outside the BMP are ordinary letters (`𠮷野家`), and a combining mark stays in the word it modifies (a decomposed `café`). A joiner anywhere else (after a Latin letter, at the end of a name) would be invisible, so it is refused like the row below |
| Digit-led word          | Starts with a digit (`2026`, `2Foo`)                                                                                                                                                                                                                                                                        | A token no name position accepts: a node id or edge endpoint is an error, an annotation parameter value is warned as unreadable. In a tag or a later kebab-case fragment (`[team-1]`) it is kept as written                                                                                 |
| Other non-ASCII         | Emoji, symbols such as `→` or `©`, a zero-width space, a combining mark that does not continue a word, a joiner outside the context above, an unpaired surrogate                                                                                                                                            | Read together with the word characters after it (`😀A`) as one token that no name position accepts, handled like a digit-led word. In a tag, an annotation name or a later kebab-case fragment (`[team-😀]`) it is kept as written                                                          |
| Other ASCII punctuation | `!`, `$`, `=`, `;`, ...                                                                                                                                                                                                                                                                                     | Skipped. Older files rely on this for `=` and `;` (`label = "x"`)                                                                                                                                                                                                                           |

Names are recorded as written. There is no Unicode normalization, so the
composed and decomposed spellings of `café` are two different ids, and an edge
that uses the other spelling reports an unresolved endpoint. To use any other
character in a name, quote it: `karasu fmt` keeps the quotes on exactly the
names that need them.

```krs
system Shop {
  service 注文 {}
  service "Checkout 🛒" {}

  注文 -> "Checkout 🛒"
}
```

```krs invalid
system Shop {
  service 🛒Checkout {}
}
```

> Related TPLs: [TPL-2707](../test-perspectives/TPL-2707-lexer-must-not-drop-what-the-parser-must-refuse.md) — the lexer must not drop what the parser must refuse; `lexer-discard.test.ts` checks every non-ASCII code point against this table and pins the dropped ASCII set exactly.

## Statements and line breaks

One statement may be written over several lines. An edge may break before its
arrow, its target, its tags, its `#<id>` or its property block, a declaration
before its id, a property with a quoted value before that value, and a
[path](#node-reference-path-notation) before a dot or a segment.

```krs
system Shop {
  service
    Web {
      label
        "Web front"
    }
  service Api {
    domain Order {
      usecase PlaceOrder {
        resource OrderDB.Orders {
          operations replace:delete,
            create
        }
      }
    }
  }
  database OrderDB { table Orders {} }

  Web
    ->
    Api "calls"
    [async]
    #checkout
    { description "Sends the cart" }
  Web --> Shop
    .Api
  Web -> Shop.
    Api "polls"
}
```

These do not continue on a later line:

- **A comma-separated list.** The first element sits on the keyword's line. Each
  separator, and each element after one, sits on the line where the previous
  element ended. The CRUD words after an `operations` verb (`list:read, update`)
  belong to one element and may continue on a later line
  (see [§ Comma-separated value lists](#comma-separated-value-lists)).
- **The label of an edge or of a `link`.** It sits on the line where the edge's
  target, or the link's URL, ends. A string that comes right after the target or
  the URL, on a later line, is the source of the next edge when `->` or `-->`
  follows it on its own line, and otherwise a `label-on-later-line` error.
- **The target of an `entity`'s `table`.** The first id of the path sits on the
  keyword's line.
- **The name after a quoted storage id of a `client`.** On a later line, it leaves
  the quoted string to be read as the name
  (see [§ Referencing a client storage from a usecase](#referencing-a-client-storage-from-a-usecase-experimental)).

```krs invalid
system Shop {
  service Web {
    link "https://example.com/web"
      "Runbook"   // label-on-later-line
  }
  service Api {}

  Web -> Api
    "calls"       // label-on-later-line
}
```

An id or a string that opens an edge on its own line (`Web -> Api`) begins the
next statement, also where the statement before it still lacks a value.

> Related TPLs: [TPL-3752](../test-perspectives/TPL-3752-optional-trailing-token-stops-at-next-statement.md) — a reader does not take the token that begins the next statement; `label-on-later-line.test.ts` pins the label's line and the breaks an edge allows.

---

## Overview of concepts

karasu explicitly separates **logical structure** and **physical structure**.

### Logical structure (what / why)

<!-- gen:reference:node-kinds-logical — DO NOT EDIT. Generated from packages/core/src/builtins/reference-data.ts; run `pnpm gen:reference`. -->

| Keyword    | Meaning                                                                                                                          | May contain                                                           |
| ---------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| `system`   | Container showing the relationships between owned/external services and clients                                                  | `service`, `user`, `client`, `domain`, `database`, `queue`, `storage` |
| `user`     | A user of the system (human or AI agent)                                                                                         | —                                                                     |
| `client`   | User-delegated software the project itself ships (mobile / web / desktop / cli / device / extension / embed)                     | —                                                                     |
| `service`  | An independent unit of business capability                                                                                       | `domain`                                                              |
| `domain`   | A business-concern boundary (top-level, inside a system, or inside a service)                                                    | `usecase`, `entity`                                                   |
| `usecase`  | A business task or operation within a domain                                                                                     | `resource`                                                            |
| `resource` | A target that a usecase reads or writes (table, external API, file, etc.)                                                        | —                                                                     |
| `entity`   | A conceptual data entity owned by a domain — a name and its relations, no attributes. Maps to an infra sub-resource with `table` | —                                                                     |

<!-- /gen:reference:node-kinds-logical -->

> Related TPLs: [TPL-2158](../test-perspectives/TPL-2158-catalog-fenced-against-parser-not-generated-doc.md) — this table is generated from `REFERENCE_DATA`, so it cannot be used as the independent source a sync test compares that catalog against; the kind and property columns are fenced against the parser instead.

The recognized `client` form-factor tags are listed below.

#### `client` form-factor tags (recognized)

Tags are tool-owned from `.krs language v2.0`: a tag outside the builtin table parses but has no effect, and a selector on it matches nothing ([tags-annotations.md](./tags-annotations.md#non-builtin-tag-names-have-no-effect)). For `client` specifically, **seven names are recognized** as form-factor classifications. Icon Mode renders each with a kind-specific icon; layout hints are a future addition. Another builtin tag (such as `[external]`) keeps its own meaning on a client; it just does not trigger the form-factor treatment. Membership or labels of your own belong in a `facet`.

<!-- gen:reference:client-form-factor-tags — DO NOT EDIT. Generated from packages/core/src/builtins/reference-data.ts; run `pnpm gen:reference`. -->

| Tag           | Form factor                                                                                             |
| ------------- | ------------------------------------------------------------------------------------------------------- |
| `[mobile]`    | iOS / Android native app                                                                                |
| `[web]`       | SPA running on the vendor's own origin                                                                  |
| `[desktop]`   | Desktop app (Electron, native)                                                                          |
| `[cli]`       | Command-line tool / SDK shipped to users                                                                |
| `[device]`    | IoT / dedicated terminal / KIOSK                                                                        |
| `[extension]` | Plugin / extension hosted by another application (browser extension, IDE extension, design-tool plugin) |
| `[embed]`     | Widget / SDK embedded into third-party web content (Stripe Checkout, Intercom, etc.)                    |

<!-- /gen:reference:client-form-factor-tags -->

Recommended: pick at most one form-factor tag per client. Multiple tags go in **one** bracket group, comma-separated (`[mobile, desktop]`); repeating the group (`[mobile] [desktop]`) is a parse error. Combining unrelated form factors is parseable but conveys no additional architectural meaning. A client carrying several form-factor tags is drawn by the first one written, the same in Icon Mode and the Outline. Rules in your own stylesheet are not affected and resolve by the usual cascade.

`client` is reserved for software the project itself ships. Third-party browsers / IDEs / AI agents that consume the system are modeled as `user` (typically `[human]` or `[ai]`), not `client`.

#### `handles` property — what a client/service exposes to its callers

Both `client` and `service` may declare a `handles` property listing **domains exposed to callers**, each named by a node reference path (see [§ Node reference path notation](#node-reference-path-notation)) — a bare id or a qualifying suffix like `handles Backend.Order`. It is a _validated cross-reference_: the reference must be reachable through a one-hop expose rule, otherwise an `unresolved-handles` warning is emitted, anchored on the reference that failed. A multi-match is broadcast rather than ambiguity here, so `handles` has no `*-target-ambiguous` code (see the notation section).

```krs
system Shop {
  service Backend {
    domain Order {}      // self-owned — handles entry not required
  }
  service Bff {
    handles Order        // re-export: Order is owned by Backend, reached via the edge below
  }
  client WebApp [web] {
    handles Order        // surfaces Order to the end user via the BFF
  }

  WebApp -> Bff
  Bff -> Backend
}
```

Forms accepted:

```krs
client A [web] { handles Order }
client B [web] { handles Order, Catalog, Inventory }
client C [web] {
  handles Order
  handles Catalog
}
```

See [§ Comma-separated value lists](#comma-separated-value-lists) for the list grammar every such property shares: one line per list, with a dangling comma reported on the comma.

**Expose rule** (used by the validator):

> A node `N` _exposes_ the domain a reference `D` resolves to iff:
>
> 1. `N` has a child `domain` whose full path the reference suffixes (self-owned), **or**
> 2. `N` declares a `handles` reference naming the same domain, and at least one outgoing communication edge target also exposes it.
>
> The rule is evaluated against the **resolved node**, not the reference text (#2088): `handles Backend.Order` and a re-exporter's bare `handles Order` chain through the same domain.

`delivers` and other declarative properties do not count as edges. The rule expands one hop at a time, so each link in a `client → BFF → backend` chain must be declared explicitly — there is no implicit auto-passthrough.

### Infra layer (shared data stores) — rendered on the system view

Some data stores are shared by several services rather than owned by a single `usecase`. Declare them at the **top level of a `.krs` file** (or directly inside a `system` block) using one of the three infra-block keywords below; each may nest leaf sub-resources. These nodes render on the **system view**, in the dependency tier next to `[external]` services — services _depend on_ shared infra, never the other way round. They were promoted to first-class nodes in [ADR-316](../adr/316-database-as-first-class-node.md).

<!-- gen:reference:node-kinds-infra — DO NOT EDIT. Generated from packages/core/src/builtins/reference-data.ts; run `pnpm gen:reference`. -->

| Keyword      | Layer                                              | Intended use                                                                                                                             | May contain  |
| ------------ | -------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| `database`   | infra block, top-level or directly inside a system | A database shared by services (RDBMS, document store, …)                                                                                 | `table`      |
| `queue`      | infra block, top-level or directly inside a system | A message queue / topic shared by services                                                                                               | `queue-item` |
| `storage`    | infra block, top-level or directly inside a system | An object store / blob storage shared by services (S3, GCS, …)                                                                           | `bucket`     |
| `table`      | leaf, inside a `database` block                    | A table / collection in the database                                                                                                     | —            |
| `queue-item` | leaf, inside a `queue` block                       | A message / event type carried by the queue. Written with the `queue` keyword inside a `queue` block (parsed internally as `queue-item`) | —            |
| `bucket`     | leaf, inside a `storage` block                     | A bucket / container in the object store                                                                                                 | —            |

<!-- /gen:reference:node-kinds-infra -->

- Only `label`, `description`, and `link` properties apply to infra nodes and their sub-resources; all are optional, and omission emits a warning, not an error. The `operations` CRUD property is **not** valid here — it is only meaningful on `resource` declarations inside a `usecase` (see below).
- `database` / `queue` / `storage` are valid only at the top level or as a direct child of `system`. Nesting one inside a `service`, `domain`, or `usecase` is rejected with `infra-not-in-context`.
- `table` / `queue-item` / `bucket` are leaf nodes: they accept properties and edges but no nested declarations.
- A `usecase` ties one of its `resource`s to a shared sub-resource with dot-notation — `resource <InfraId>.<SubResourceId>` (e.g. `resource OrderDB.OrderTable`). The resolver aggregates these references to derive the `service → database` (and `service → queue` / `service → storage`) edges shown on the system view, and may synthesize `[read]` / `[write]` tags on the usecase→resource edges — see [docs/spec/tags-annotations.md](./tags-annotations.md#system-assigned-tags).
- The same dot-notation reaches a storage a `client` declares with an id, `resource <ClientId>.<Id>` (experimental, see [Referencing a client storage from a usecase](#referencing-a-client-storage-from-a-usecase-experimental)). It is promoted and gets `[read]` / `[write]` like an infra reference, but derives no `service → client` edge.
- `[external]` may be applied to `database` / `queue` / `storage` for a store that lives outside the system boundary (a managed third-party DB, an external event bus, …).
- `[index]` may be applied to a `database` to mark it as a **derived search / secondary index** — a store derived as an index to search the system of record quickly — and adds an `index` badge. It denotes a **role, not a technology**: a vector DB / ElasticSearch that is itself the system of record stays a plain `database` (no `[index]`). The concrete engine stays in the physical layer (`store { type "ElasticSearch 8"; realizes SearchIndex }`). See [tags-annotations.md](./tags-annotations.md).
- Writing `resource OrderTable` _without_ a matching `database` block is allowed, so you can discover resources bottom-up while sketching a `usecase`, then group them into a `database` block and switch to the dot-notation reference. For as long as the id resolves to **nothing at all** (no dot-notation ref, and no unique `entity` of the same name), it warns `unassigned-resource` and **is drawn, but only inside its own usecase's drill-down view**: it is _not_ promoted to a sibling node in the domain view, because promotion is what resolving the reference buys. Declaring a matching `entity` promotes it and clears the warning with no edit to the usecase, `database` block or not (see [`entity` declaration](#entity-declaration--conceptual-domain-entities)). Sketching bottom-up does give visual feedback, then, just one level deeper until the id resolves.
- The infra-block **keyword** `table` (a `database` leaf, declaring the shared node) and the shape **tag** `[table]` (a usecase `resource`'s draw-shape) are related, not the same. A usecase references an infra leaf with a `resource` via the dot-notation above, and karasu **infers the shape tag from the referenced infra sub-resource kind** — `table` → `[table]`/cylinder, `queue-item` → `[queue]`, `bucket` → `[storage]` — so the reference is drawn in the same shape as the store it points to. The keyword declares the node's _kind_; the `[...]` tag is a suffix that sets only a `resource`'s _shape_ (and may also be written by hand). The same word in two positions never collides. See [tags-annotations.md](./tags-annotations.md) for the full guidance.

```krs
system ECPlatform {
  service ECommerce {}        // domains / usecases omitted for brevity

  database OrderDB {
    label "Order DB"
    table OrderTable   { label "Orders" }
    table ProductTable { label "Products" }
  }
  queue OrderEvents {
    queue OrderPlaced  { label "Order placed" }   // declared with `queue`, parsed as a queue-item
  }
  storage MediaStorage {
    bucket ProductImages { label "Product images" }
  }
  database ProductSearch [index] {        // derived search index, not the SoT
    label "Product Search"
    table Products { label "Indexed products" }
  }
}
```

> Related TPLs: [TPL-1415](../test-perspectives/TPL-1415-shared-vocabulary-dual-representation.md) — the infra-sub-kind → shape-tag inference (`INFRA_SUB_KIND_TO_TAG`) and the shape-tag table are two representations of one vocabulary that must stay in sync. [TPL-2200](../test-perspectives/TPL-2200-render-claim-names-its-view-level.md) — a claim that something "is rendered" names the view level it is rendered at, and both sides (the level it is promoted to, the level it stays in) are fenced; the unassigned-`resource` bullet above said only "rendered as an orphan node" and drifted for months (#2200).

#### Store-scoped ER view (entity relations projected onto a `database` canvas)

Drilling into a `database` shows its `table` leaves. That canvas also draws the
**relations between those tables**, derived at render time from the `entity`
layer: an entity relation whose **both** endpoints carry a `table <ThisDb>.<leaf>`
mapping into the same store is drawn as a leaf-to-leaf edge on that store's
canvas. Nothing is written to the `.krs` for this. The projected edge keeps the
relation's label and its `->` / `-->` kind, and carries the system-assigned
`[projected]` tag, which colours it (see
[tags-annotations.md](./tags-annotations.md#system-assigned-tags)); line style
stays owned by `[sync]` / `[async]`.

**The recorded side.** A `table` leaf may declare edges of its own
(`table orders { orders -> customers }`), or the `database` block may declare the
same edge directly, and `translate --from db` writes one
edge **per distinct source-target pair** it finds, inside the emitted
`database` block: a declared `REFERENCES` / `FOREIGN KEY` becomes an untagged
edge, a Soft FK (a `<stem>_id` / `<stem>_code` column naming another table)
becomes `orders -> products [inferred]`, and under the default aggregate
granularity a folded child's foreign keys roll up to its root with no
self-edge. Several foreign keys to the same target are one edge at either
granularity (two `customer_id` columns on `orders` do not draw two arrows to
`customers`), and the pair is untagged as soon as **one** contributing foreign
key is declared. This is what makes the view useful with **no `entity` layer at
all**: a schema dump gets an ER view straight out of `translate`. A foreign key
whose target is not in the dump is not recorded.

The marks on the canvas are therefore three states on one axis, _who confirmed
the relation_, never _which tool wrote the line_:

| Mark          | Meaning                               | Where it comes from                                            |
| ------------- | ------------------------------------- | -------------------------------------------------------------- |
| untagged      | confirmed                             | written by hand, or emitted from a declared foreign key        |
| `[inferred]`  | guessed from a column-name convention | `translate --from db` (Soft FK); delete the tag once confirmed |
| `[projected]` | asserted by the entity layer          | assigned at render time, never in `.krs`                       |

**Union rule.** When the record and the projection produce the same ordered
pair, the canvas draws **one** edge, the recorded one, and it takes only what it
lacks: the relation's label transfers when the record has none (a written label
wins), while the record's `->` / `-->` kind always stands, so a `-->` relation
over a `->` record stays solid. When they disagree on direction (recorded
`A -> B`, projected `B -> A`) only the recorded side is drawn and the label does
not move, since `"belongs to"` read backwards would be false. A recorded edge
whose target is a leaf of **another** `database` is not drawn on either canvas;
it gets the ordinary `edge-endpoint-not-at-scope` warning, since a `table`'s
peers are its own store's leaves.

**The diff is reported, not only drawn.** `karasu coverage` compares the two
sets per `database` and reports four lists of ordered `{from, to}` leaf pairs
(the same shape as `unmappedButReferenced`, in the physical section and in
`--format json`): `recordedWithoutProjection` (the store states a relation the
logical model lacks: mechanically repairable), `projectionWithoutRecorded`
(application-level integrity: a fact, not a defect), `directionMismatch` and
`kindMismatch` (the two disagreements the canvas resolves toward the recorded
side, kept visible only here). The axis is recorded-vs-projected, not FK-vs-app-level: the
first list holds every recorded relation the entity layer lacks, `[inferred]`
Soft-FK edges included, and the report does not compare against the DDL.

Endpoint resolution is the entity view's: the relation must start at the entity
that declares it, a bare target is intra-domain only, and a qualified
`DomainId.EntityId` target resolves within the owning system. A relation the
entity view drops is not projected either.

**This view is lossy and is not a complete ER diagram of the store.** It shows
exactly the relations that travel through a `table` mapping on both ends:

- a relation touching an entity with **no** `table` mapping does not appear
  (tableless entities are a legitimate state, so this is not a defect; `coverage`
  reports them as `tablelessEntities`);
- a relation whose endpoints map into **two different** stores appears on
  neither canvas (it is already visible as a `service → database` edge on the
  system view);
- a polymorphic reference (one column, several possible target tables) is
  whatever the entity layer chose to write.

```krs
system Shop {
  service OrderService {
    domain Ordering {
      entity Order {
        table OrderDB.orders
        Order -> LineItem "has"                    // projected: orders -> line_items
        Order --> Customers.Customer "placed by"   // projected, dashed: orders --> customers
        Order -> AuditEntry "audited by"           // not projected: AuditEntry is tableless
      }
      entity LineItem  { table OrderDB.line_items }
      entity AuditEntry {}
    }
  }
  service CustomerService {
    domain Customers {
      entity Customer { table OrderDB.customers }
    }
  }
  database OrderDB {
    table orders {}
    table line_items {}
    table customers {}
  }
}
```

> Related TPLs: [TPL-2585](../test-perspectives/TPL-2585-partial-mapping-view-states-its-denominator.md) — a derived view that travels through an optional mapping counts what did not project (`coverage`) and states in the spec that it is not a complete diagram. [TPL-510](../test-perspectives/TPL-510-derivation-tag-semantics.md) — `[projected]` is colour only; the `[sync]` / `[async]` line style of the source relation is preserved. [TPL-1936](../test-perspectives/TPL-1936-cross-domain-entity-reference-qualified.md) — the projection resolves endpoints with the entity view's rules, so a bare cross-domain id is not projected and a qualified one is. [TPL-1944](../test-perspectives/TPL-1944-inferred-tag-only-soft-fk.md) — a recorded table edge is `[inferred]` only when every contributing FK is a Soft FK; one declared FK leaves it untagged.

### Organizational structure (who owns what) — rendered as a separate diagram

An independent axis from logical/physical, describing the **ownership** of services and domains.
`organization` is the root, with nested `team` declarations. Each team lists the nodes it owns via `owns` and may contain `member` entries.

| Keyword        | Meaning                                                | May contain              |
| -------------- | ------------------------------------------------------ | ------------------------ |
| `organization` | Root of an organization. Multiple declarations allowed | `team`                   |
| `team`         | A team with responsibility. May be nested              | `team`, `member`, `owns` |
| `member`       | An individual belonging to a team                      | —                        |

A related grouping overlay — **`boundary`** — lets an author
declare semantic clusters _within_ the system view, drawn as a second "Group by"
axis alongside team ownership. See [§ Grouping the system view (`boundary`)](#grouping-the-system-view-boundary).

### Physical structure (how) — rendered as a separate diagram

Deployment units are declared inside a `deploy` block using a kind keyword.
All properties are optional. When omitted, a warning is emitted rather than an error.

<!-- gen:reference:deploy-unit-kinds — DO NOT EDIT. Generated from packages/core/src/builtins/reference-data.ts; run `pnpm gen:reference`. -->

| Keyword    | Description                                                                              | Properties                        |
| ---------- | ---------------------------------------------------------------------------------------- | --------------------------------- |
| `war`      | WAR / EAR (Servlet / EJB container)                                                      | `runtime`, `realizes`             |
| `jar`      | Executable JAR (e.g. Spring Boot)                                                        | `runtime`, `realizes`             |
| `oci`      | Container image                                                                          | `image`, `runtime`, `realizes`    |
| `lambda`   | AWS Lambda                                                                               | `runtime`, `realizes`             |
| `function` | Azure Functions / Google Cloud Functions                                                 | `runtime`, `realizes`             |
| `assets`   | Static files / SPA (served via CDN)                                                      | `runtime`, `realizes`             |
| `job`      | Batch job. Without schedule: one-shot; with schedule: recurring                          | `runtime`, `schedule`, `realizes` |
| `artifact` | Any kind not covered above                                                               | `type`, `runtime`, `realizes`     |
| `store`    | Managed data store realizing a logical infra node (Aurora PostgreSQL, Amazon SQS, S3, …) | `type`, `realizes`                |

<!-- /gen:reference:deploy-unit-kinds -->

---

## Node declaration

```
<kind> <id> [<tags>] @<annotation> [{ <properties> <child-nodes> }]
```

`id` is required. Tags, annotations, and the body block are optional.

---

## Property block

Properties are written inside the body block `{ }`. Properties come before child nodes and edges.

| Property      | Syntax                                                                       | Applicable kinds | Description                                                                                                                                                                                                                                                                                                                                |
| ------------- | ---------------------------------------------------------------------------- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `label`       | `label "<display-name>"`                                                     | All              | Display name on the diagram. Defaults to the id when omitted                                                                                                                                                                                                                                                                               |
| `description` | `description "<text>"`                                                       | All              | Description text (use `"""..."""` for multi-line)                                                                                                                                                                                                                                                                                          |
| `role`        | `role "<role-name>"`                                                         | user             | Actor archetype, or a short one-line description of what this user does. **Not** an authz primitive (no `requires role = ...` predicate, no RBAC permission bundle) — see [ADR-832](../adr/832-no-runtime-authz-modeling.md) and [ADR-1281](../adr/1281-user-role-keyword-clarification.md)                                                |
| `delivers`    | `delivers <ClientId>[, <ClientId>...]`                                       | service          | Client(s) this service ships (BFF / SSR pattern). The renderer draws each entry as a distinct dashed edge from the service to the referenced `client`                                                                                                                                                                                      |
| `link`        | `link "<URL>" "<label>"`                                                     | All              | Link to related documentation (multiple allowed). Label is optional, and sits on the line where the URL ends. A string right after the URL on a later line is the source of the next edge when an arrow follows it on that line, and otherwise a `label-on-later-line` error ([§ Statements and line breaks](#statements-and-line-breaks)) |
| `resource`    | `resource <storageKind> [<Id>] "<name>"`                                     | client           | Operation-tied local storage on the client. Multiple allowed. The optional id is what a usecase's `resource <ClientId>.<Id>` resolves to (experimental). See client resource kinds below                                                                                                                                                   |
| `capability`  | `capability <name>` or `capability <name> { label "..." description "..." }` | client           | Device / browser capability the client requests (camera, geolocation, notification, etc.). Multiple allowed. See client capabilities below                                                                                                                                                                                                 |

All properties are optional. `link` may appear multiple times within the same node.
Using a property on a kind that does not support it produces an error.

A `link` URL should be an absolute `http:` / `https:` / `mailto:` URL. Any other
scheme (e.g. `javascript:`) or a relative path emits a
`link-url-scheme-not-allowed` warning. The link is kept in the model (so
formatting does not delete it from your source), but preview panels — which
render link URLs as clickable `<a href>` — only show `http:` / `https:` /
`mailto:` links, since a `javascript:` href would execute in the app origin.

> Related TPLs: TPL-168 — `外部から来る input は trust boundary を越える前に validate / canonicalize する`

### String values and escapes

A quoted string value (`"..."`) recognises exactly three escape sequences:

| Sequence | Produces               |
| -------- | ---------------------- |
| `\"`     | a literal double quote |
| `\\`     | a literal backslash    |
| `\n`     | a newline              |

Any other `\<char>` yields the bare character — `\t` is a literal `t`, not a
tab. Characters needing no escape (including a carriage return) may appear
verbatim; a string literal is not restricted to a single line.

```krs
service Search {
  label "say \"hi\""
  description "first line\nsecond line"
}
```

A **triple-quoted** string (`"""..."""`) is **raw**: no escape processing
happens inside it, and it ends at the first `"""`. It exists so Markdown can be
written verbatim (see [ADR-9008](../adr/9008-ast-restructure-discriminated-union.md)),
with the indentation of the closing `"""` stripped from every line. A value that
must itself contain `"""` therefore has no triple-quoted form and must use the
single-line form with `\n` escapes — which is what `karasu fmt` emits for such
a value.

`karasu fmt` and `karasu translate` both escape on emit, so any value the lexer
accepts survives a round trip unchanged.

> Related TPLs: [TPL-1101](../test-perspectives/TPL-1101-round-trip-guarantee.md) — `コードを変換する機能では parse(format(x)) ≡ parse(x) の round-trip を保証する`

### user node example

```
user <id> [<human|ai>] {
  label "<display-name>"
  role "<role-name>"
  link "<URL>" "<label>"
}
```

- The tag `[human]` / `[ai]` distinguishes human users from AI agents.
- `role` describes the actor archetype or what this user does within the system (a short one-line label or sentence). It is **not** an authz primitive: it does not represent a RBAC permission bundle, and karasu does not introduce a `requires role = ...` predicate or similar authz construct (see [ADR-832](../adr/832-no-runtime-authz-modeling.md) and [ADR-1281](../adr/1281-user-role-keyword-clarification.md)). To document who may execute a usecase, use the usecase's `description` and a `link` to an external policy document.
- Properties and the body block `{ }` are optional.

### service / domain node example

```
service <id> {
  label "<display-name>"
  link "<URL>" "<label>"
  link "<URL>" "<label>"

  domain <domainId> {
    label "<domain-name>"
    ...
  }
}
```

### client node example

```
client <id> [<form-factor-tag>] {
  label "<display-name>"
  description "<text>"
  resource <storageKind> "<name>"
  resource <storageKind> <Id> "<name>"
}
```

#### `client` `resource` storage kinds

`resource <storageKind> [<Id>] "<name>"` declares operation-tied local storage on a client (a `localStorage` key, an IndexedDB database, an OPFS file, etc.). Multiple `resource` lines are allowed and render inline on the client card.

The `<storageKind>` must be one of the six reserved values below. Any other kind is rejected with `client-resource-invalid-kind` so that authentication credentials, cookies, and device capabilities (which need stronger modeling) do not silently slip into the storage list.

| Storage kind     | Typical surface                                                               |
| ---------------- | ----------------------------------------------------------------------------- |
| `localStorage`   | Browser localStorage key                                                      |
| `sessionStorage` | Browser sessionStorage key                                                    |
| `indexedDB`      | IndexedDB database                                                            |
| `opfs`           | Origin Private File System file/directory                                     |
| `file`           | Local filesystem file (desktop / CLI / device clients)                        |
| `keychain`       | OS keychain / Keystore entry (excluding raw credentials — modeled separately) |

> Cookie / session / credential storage is intentionally out of scope here and is tracked under the security parent issue (#834). Device capabilities (camera, geolocation, etc.) are tracked under #837.

```krs
client WebApp [web] {
  label "Customer SPA"
  resource localStorage "preferences"
  resource indexedDB "outbox"
}
```

**Rendering**: the SVG card shows a single `×N` count chip (package vector glyph, `data-meta-glyph="package"`) count badge instead of one row per resource (so card height stays bounded as the list grows). The full list — kind and name in declaration order — is surfaced in the `NodeDetailPanel` "Storage resources" section. See [AT-0069](../acceptance/0069-client-resource-badge-and-detail-panel.md).

#### Referencing a client storage from a usecase (experimental)

> **Experimental** (#3794): listed in the roadmap's watch table of experimental notation and promoted through the [ADR-1820](../adr/1820-notation-promotion-gate.md) gate. The language version stays `2.0`.

A storage line may carry an **id** between the storage kind and the name. A usecase then references that storage with the same dot-notation it uses for an infra leaf, `resource <ClientId>.<Id>`:

```krs
system Studio {
  client WebApp [web] {
    resource opfs Projects "/meta/projects.json"
    resource localStorage "karasu-theme"
  }
  service App {
    delivers WebApp
    domain Workspace {
      usecase SaveProject {
        resource WebApp.Projects { operations create, update }
      }
    }
  }
}
```

- The id is optional. A storage without one keeps its old meaning and cannot be referenced. The name stays required. An id no bare word can hold is written quoted (`resource localStorage "api-key" "…"`); a quoted id counts only when the name follows on the same line.
- The name is read with the shared value reader: a name written on a later line is still the name, unless that line starts an edge (`"WebApp" -> Api`), which reports the missing name instead (ADR-3752). A keyword in the id position (`table`, `storage`, …) is `expected-identifier`.
- Resolution is model-wide, like an infra leaf: the client may sit in another system, at the top level, or in an imported file. `<Parent>` names an infra block or a client; one resolver decides which.
- When an infra block and a client (in different scopes) share the parent id, the reference names the **infra block**, as it did before clients were targets (a leaf the block lacks is still `unresolved-resource-ref`). If that client declares a storage with an id, `resource-target-ambiguous` names the clash; its storages are then not referenceable. Here `Media.Uploads` names the bucket, and the client, which declares no storage id, raises no clash diagnostic:

  ```krs
  client Media [web] {
    resource localStorage "volume"
  }
  system Studio {
    storage Media {
      bucket Uploads
    }
    service App {
      domain Library {
        usecase Upload {
          resource Media.Uploads { operations create }
        }
      }
    }
  }
  ```

- Same-id client nodes (KRS018 / KRS030) are not merged. If more than one declares the child id, the reference does not resolve (`resource-target-ambiguous`). Two storages of one client with the same id give `client-resource-duplicate-id`; the first wins.
- A missing child is `unresolved-resource-ref` with `missing: "leaf"` and `parentKind: "client"`. An entity's `table WebApp.Projects` never resolves to a client storage.
- No `service → client` edge is derived from such a reference (a delivering service is drawn by `delivers`). The promoted resource is labelled `<name> (<storageKind>)` (`/meta/projects.json (opfs)`), the CRUD matrix gets a column per identified storage, and `karasu coverage` reports them per client under `clientStores`.
- Whether the usecase's service delivers or handles the client is not checked: a pure SPA has no delivering service.

> **Related TPLs**:
>
> - [TPL-1720](../test-perspectives/TPL-1720-validation-target-set-enumerates-all-kinds.md) — the targets of `<Parent>.<Child>` are one enumerated set read by every consumer
> - [TPL-2088](../test-perspectives/TPL-2088-id-reference-notation-uniform-across-sites.md) — the reference sites share the notation and resolution rule
> - [TPL-1625](../test-perspectives/TPL-1625-client-vocabulary-structure-not-implementation.md) — the id names a storage slot on the access path, not its schema
> - [TPL-3752](../test-perspectives/TPL-3752-optional-trailing-token-stops-at-next-statement.md) — the name reader stops at an edge on a later line

#### `client` `capability`

`capability <name>` declares a device or browser capability the client requests (camera, geolocation, notification, bluetooth, …). Capabilities are conceptually distinct from `resource`: a resource is storage the client reads/writes, a capability is a feature the OS / browser must grant permission for. The recommended capability set is documented in [docs/spec/tags-annotations.md](./tags-annotations.md#client-capabilities).

Two forms are supported:

```krs
client OrderClient [mobile] {
  // Short form — flat 1 line for capabilities that need no annotation
  capability notification

  // Block form — when "why this capability" matters for review / threat
  // modeling, attach a label and / or description
  capability camera {
    label "QR scanning"
    description "Used to scan QR codes attached to inspection items"
  }
  capability geolocation {
    description "Continuous tracking during delivery"
  }
}
```

Capability identifier set is **open**: any kebab-case identifier is accepted. Names outside the recommended set parse without warning so that domain-specific capabilities (industry devices, internal-only features) can be expressed. The validator emits `client-capability-duplicate` when the same capability name is declared more than once on the same client.

**Rendering**: the SVG card shows a single `×N` count chip (lock vector glyph, `data-meta-glyph="capability"`) count badge mirroring the `resource` badge so the card height stays bounded. The full list (with label / description) surfaces in the `NodeDetailPanel`. See [AT-1002](../acceptance/1002-client-capability.md).

---

## Writing logical diagrams

### system block

```krs
system ECPlatform {
  label "EC Platform"

  user Customer [human] {
    description "A general user who purchases products"
  }
  user Admin [human] {
    description "An operator who manages the system"
  }

  service ECommerce {
    label "EC Site"
    description "Product management and order processing"
  }
  service Payment [external] {
    label "Payment Service"
    description "Credit card payment processing"
  }
  service Inventory [external] {
    label "Inventory"
    description "Inventory data management"
  }

  Customer  ->  ECommerce "Place an order"
  ECommerce ->  Payment   "Process payment"
  ECommerce --> Inventory "Sync inventory"
}
```

#### Top-level placement

`user` declarations and edges are only valid **inside** a `system` block — a
`user` actor and a relationship both belong to a system's boundary. Writing
either at the top level of a file is a parse error (`top-level-declaration`);
the parser reports it and skips the offending construct. (By contrast,
`domain` and the infra blocks `database` / `queue` / `storage` _may_ sit at the
top level — see their sections.) This rule is catalogued in the
[diagnostics & rules reference](diagnostics.md).

The asymmetry with top-level infra is deliberate: shared infra is a single
**thing** referenced by many systems (one top-level identity), whereas a `user`
models an **actor's relationship** with a particular system — its `role` is
defined _within that system_. So the same person interacting with two systems
is two `user` nodes, linked only by a shared id (by convention). A cross-system
shared actor / persona is intentionally left as a possible post-v1.0 extension,
out of scope here (see [#1639](https://github.com/kompiro/karasu/issues/1639)).

> Related TPLs: [TPL-2171](../test-perspectives/TPL-2171-spec-promised-diagnostics-implemented.md) — a spec-promised placement rule must have a dedicated diagnostic code, not fall through to a generic parse error.

#### Nesting placement

The **May contain** column of the [Logical structure](#logical-structure-what--why)
table is the single definition of which children a kind may hold. Only the
listed nestings have semantics: `docs/concepts.md` fixes the hierarchy as
`service → domain → usecase → resource`, so a `usecase` written directly inside
a `service` or a `client` has nothing to mean.

Every other nesting is **rejected**: it is an [error](./diagnostics.md#registers-and-severities),
and the misplaced node is dropped from the model together with its subtree. The
block is still read to its closing brace, so what follows it parses normally,
and a reference to the dropped node is reported as an unresolved reference (§S6)
rather than as a second error. Language v1.x reported the general case as a
`node-not-in-context` warning and kept the node; `.krs language v2.0` makes it
an error ([#2924](https://github.com/kompiro/karasu/issues/2924)). To migrate,
move the node under a kind that may contain it (a `usecase` goes in a `domain`).

| Rejected nesting                                                                                              | Diagnostic                  | Why it carries no meaning                                                        |
| ------------------------------------------------------------------------------------------------------------- | --------------------------- | -------------------------------------------------------------------------------- |
| a logical node under a kind whose **May contain** does not list it (e.g. a `usecase` directly in a `service`) | `node-not-in-context`       | the hierarchy gives it no role there                                             |
| an infra block outside `system`                                                                               | `infra-not-in-context`      | the block has no system to belong to                                             |
| an `entity` outside a `domain`                                                                                | `entity-not-in-domain`      | an entity is owned by exactly one domain                                         |
| a `boundary` inside a kind that draws no canvas                                                               | `boundary-not-in-context`   | there are no peers to frame                                                      |
| any node inside an `entity`                                                                                   | `unexpected-token-in-block` | an entity carries a name, its relations and a `table` mapping — never attributes |

A `domain` may be written at the top level, directly inside a `system`, or
inside a `service`. The first two both express a domain that is not (yet)
assigned to a service, and both raise the `unassigned-domain` warning: the
author picks the spelling, not the meaning
([#2184](https://github.com/kompiro/karasu/issues/2184)).

Rendering is where the two forms legitimately differ. The `(Unassigned)`
pseudo-system ([ADR-681](../adr/681-top-level-service-rendering.md)) wraps only
the top-level form, because it exists to give a container to nodes that have
none — a system-nested domain already renders inside its system. Diagnosing "not
assigned to a service" and framing "has nowhere to be drawn" are separate
concerns, so only the first is symmetric across the two placements.

> Related TPLs: [TPL-2165](../test-perspectives/TPL-2165-containment-rule-has-single-definition.md) — the containment rule has exactly one definition (`canContain`), and the parser is what enforces it. [TPL-2184](../test-perspectives/TPL-2184-equivalent-placements-share-one-diagnostic.md) — placements that express the same modelling state carry the same diagnostic, whichever spelling the author picked.

### service block

The internals of a service are decomposed into domains.
If the same domain spans multiple services, the tool emits a warning (a design-problem signal).

```krs
service ECommerce {
  label "EC Site"
  domain Order {
    label "Orders"
    usecase PlaceOrder {
      label "Accept an order"
      resource OrderTable {
        label "Order table"
      }
      resource InventoryAPI [external] {
        label "Inventory API"
      }
    }
    usecase CancelOrder {
      label "Cancel an order"
    }
    usecase QueryOrder {
      label "Query order status"
    }
  }
  domain Purchasing {
    label "Purchasing"
    usecase OrderFromSupplier {
      label "Place an order with a supplier"
    }
    usecase CheckPurchaseStatus {
      label "Check purchase status"
    }
  }
}
```

#### `delivers` (service → client)

A `service` may declare which `client` node(s) it ships, modeling the BFF / SSR
pattern (Next.js, Rails+React, Laravel+Vue, etc.). The server-side and the
browser-side bundle are different OAuth2 client types and are modeled as
separate nodes joined by `delivers`:

```krs
service NextServer {
  label "Next.js BFF"
  delivers WebApp           // single client
}

service Gateway {
  delivers WebApp, AdminUI  // comma-separated list
}

client WebApp [web] {}
client AdminUI [desktop] {}
```

See [§ Comma-separated value lists](#comma-separated-value-lists) for the list grammar every such property shares: one line per list, with a dangling comma reported on the comma.

Each `delivers` entry synthesizes a dashed edge from the service to the
referenced client on the system view. The target id must resolve to a peer
`client` node; if it does not, the resolver emits a `delivers-target-not-client`
warning. `delivers` is a declarative property — it is not a new edge kind, and
regular API calls between client and service are still written with `->`.

#### `operations` property — CRUD verbs a usecase performs on a resource

Inside a `usecase`, a `resource` may declare `operations` to record which CRUD-style verbs the usecase performs on that resource. This makes the usecase × resource matrix explicit (write vs. read-only) for domain analysis, coupling detection, and translate-adapter round-tripping.

```krs fragment
usecase PlaceOrder {
  resource OrderTable {
    label "Order table"
    operations create, read
  }
  resource InventoryAPI [external] {
    operations read
  }
}
```

Forms accepted:

```
operations create                 // single verb
operations create, read           // comma-separated list
operations create
operations read, update           // multiple lines accumulate
```

See [§ Comma-separated value lists](#comma-separated-value-lists) for the list grammar every such property shares: one line per list, with a dangling comma reported on the comma.

The `operations` property is only valid for `resource` declarations inside a `usecase`. It is not meaningful on infra-side declarations (`table` / `queue-item` / `bucket` — see the "Infra layer (shared data stores)" section above).

| Operation | Meaning                                                    |
| --------- | ---------------------------------------------------------- |
| `create`  | The usecase produces new items in the resource (write)     |
| `read`    | The usecase consumes the resource non-destructively        |
| `update`  | The usecase mutates existing items in the resource (write) |
| `delete`  | The usecase removes items from the resource (write)        |

Verbs outside this set still parse and are preserved on the AST so translate adapters (`translate openapi` / `translate db`) can round-trip non-CRUD operations such as `list`, `search`, or `execute`. The parser emits an `unknown-resource-operation` warning pointing at the offending verb. Duplicate verbs raise a `duplicate-resource-operation` warning and are deduplicated on the AST.

**Omission semantics**: when `operations` is omitted, behavior matches today — the dependency is opaque and no warning is emitted. This preserves the "not-yet-decided" tolerance documented under §Property requirement and omission rules.

##### Verb-decoration syntax (1:N CRUD mapping)

Custom verbs that carry domain meaning can be annotated with their CRUD intent using the `<verb>:<crud>[,<crud>...]` decoration. This lets authors keep their natural vocabulary while still feeding the CRUD matrix view and write-dominates classifier.

```
operations list:read, search:read           // 1:1 mapping
operations enqueue:create, dequeue:delete   // queue idioms
operations replace:create,delete            // physical delete-insert (1:N)
operations create, list:read                // mix decorated + bare
```

Behavior:

- The right-hand side accepts only recognised CRUD verbs (`create` / `read` / `update` / `delete`). Any other identifier raises `invalid-crud-decoration` (error).
- An empty right-hand side (`list:`) raises `empty-crud-decoration` (error).
- A duplicated CRUD verb on the right (`replace:create,create`) raises `duplicate-crud-decoration-target` (warning) and is deduplicated.
- A decorated verb does **not** raise `unknown-resource-operation`, even if the verb itself is outside the recognised set — the decoration is the author's CRUD declaration.
- The CRUD matrix view ([ADR-1062](../adr/1062-crud-matrix-view.md)) reads `decoratedAs` first when computing cell letters, ΣC/R/U/D totals, and the write-dominates flag. A decorated verb never produces a `?` suffix.

Disambiguation rule for 1:N + multiple verbs on one line: once the parser sees `verb:`, the comma-separated identifiers that follow are CRUD-RHS continuations until the next `<id>:` boundary. So `search:read,create, list:read` parses as `search:[read,create]` then `list:[read]`. To express a bare verb after a decorated one, place the bare verb earlier in the list (`create, list:read`).

**Usage guidance — when to use 1:N**: reserve `verb:create,delete` for genuine physical delete-insert idioms (`REPLACE INTO`, soft-delete + new row, Kafka tombstone + new key). For logical in-place rewrites of the same entity, use `update` instead. Tools do not enforce this distinction — it is a documentation convention.

#### Authorization notes — write them as `description` + `link`

[ADR-832](../adr/832-no-runtime-authz-modeling.md) decided that karasu does **not** model usecase-level authorization (role / license / plan / scope predicates) in its vocabulary. The structural language describes _what exists_ and _how it relates_; _who may call a usecase at runtime_ is left to the canonical policy doc or IAM tool (OPA, Cedar, Casbin, internal RBAC docs, etc.).

To keep that prose from drifting into ad-hoc vocabulary across teams, write authz notes on a `usecase` using this pattern:

```krs fragment
usecase RefundOrder {
  label "Refund an order"
  description "Access: admins and billing operators only. See policy link for the exact rule."
  link "https://policy.example.com/refund-order" "Authorization policy"
}
```

**Convention**:

- Start the relevant sentence in `description` with `Access:` (English) or `アクセス:` (Japanese) so a reader scanning the diagram can recognise the constraint at a glance. Keep it to one short sentence — the description is a _hint_, not the rule.
- Add a `link` whose label contains `Authorization policy` (or `Policy`) and whose URL points at the canonical policy doc / IAM rule. **The link is authoritative.** When the prose and the link disagree, the link wins; readers should treat the description as out-of-date.
- Do not invent attributes (`role: admin`, `requires: billing.write`, etc.) inside `description`. If a constraint cannot be summarised in one sentence, that is a signal the constraint belongs in the policy doc, not in the model.

Tools do not enforce or render this convention — there is no `Access:` badge, no policy-link decoration, no validator. It is a _prose contract_ between authors so the same constraint is recognisable across files and teams. If you need a machine-checkable gate, that need is explicitly out of scope (see ADR-832).

### Top-level domain declaration

A `domain` can be declared at the top level of a file, not only inside a `service`.
Domains that do not belong to any service are treated as "unassigned" and displayed on the system view.
The compiler emits a warning for unassigned domains.

```krs
// Domains whose service assignment has not been decided yet
domain Payment { label "Payment" }
domain Inventory { label "Inventory" }

system ECPlatform {
  service ECommerce {
    // Domain assignment to be decided later
  }
}
```

Use cases:

- Listing domain concepts early in the design phase.
- Temporarily "parking" domains during a service reorganization.

### `entity` declaration — conceptual domain entities

An `entity` is a conceptual data entity **owned by a `domain`** (declared as a
`domain` child). It captures what onboarding readers want from a domain: which
entities exist, how they relate, and who owns them (implied by the parent
domain). It is deliberately **not** a schema: an entity carries a name,
relations, and an optional physical mapping — **never attributes** (columns,
types, indexes). This "no attributes" line is what keeps entities on the
slowly-changing structural side of the DB-schema non-goal (see
[`docs/concepts.md`](../concepts.md) → Non-goals). Physical schema stays out of
scope; the conceptual entity–relationship layer comes in.

```krs
service OrderService {
  domain Ordering {
    entity Order {
      label "Order"
      table OrderDB.orders               // optional physical mapping (dot notation)
      Order -> LineItem "line item"       // intra-domain relation (bare id)
      Order -> Customers.Customer "placed by" // cross-domain relation (qualified DomainId.EntityId)
    }
    entity LineItem {}
    entity Payment {}
  }
}
```

**Physical mapping — `table <InfraId>.<subId>`.** An entity may map to one infra
sub-resource with dot notation (`table OrderDB.orders`). The mapping is optional
— an entity with no mapping is the legitimate forward-design / bottom-up state.
Only the dot form is accepted in v1; a bare `table orders` raises
`expected-id-after`, and a path that goes past the leaf (`table OrderDB.orders.extra`,
or a dot after `orders`) raises `infra-path-too-long`. Either way no mapping is recorded.

**Relations — one association, one edge.** Relations between entities use the
existing edge syntax (`->` sync, `-->` async) declared inside the
reference-holding entity's block. Unlike dependency edges between services /
domains, an entity relation is a single fact read in both directions, so it is
written **once**, on the side that holds the reference:

- `Order -> LineItem` means Order holds the reference (AR: `Order belongs_to
  :line_item`; physically `orders.line_item_id`). The reverse navigation
  (`LineItem has_many :orders`) is implied — do **not** write a second edge.
- The **edge origin scope** rule applies: an explicit relation inside
  `entity Order { … }` must start at `Order`; writing `Customer -> Order` there
  raises `edge-source-mismatch`. This is how the direction rule (origin = the
  reference holder) is enforced.
- Cardinality tags (`[n:1]`, `[n:m]`) and roll-up of entity relations into
  domain-level edges are **out of scope for v1** — relations are label-only for
  now.

**Intra- vs cross-domain targets — bare id vs `DomainId.EntityId`.** A relation
target is resolved by scope:

- A **bare id** (`Order -> LineItem`) is an **intra-domain** relation — it must
  name an entity owned by the same `domain`.
- A **cross-domain** relation references the target with a **qualified
  `DomainId.EntityId`** (`Order -> Customers.Customer`), the same dot-notation
  used elsewhere for crossing a boundary (`table OrderDB.orders`, cross-system
  `SystemId.ServiceId`). Qualification is required because entity ids are only
  _warning_-level unique (see **Anchor namespace** below), so a bare id cannot
  disambiguate a foreign entity. `DomainId.EntityId` resolves **within the owning
  system**. Where two services of that system hold a domain with that id, and
  both own such an entity, the one in the declaring entity's own domain is
  taken, and otherwise the first one declared; the whole path
  (`Shop.Crm.Customers.Customer`) names the other. Cross-**system** entity
  references are out of scope in v1: resolution is scoped to the domain's own
  system, so a `DomainId.EntityId` naming a domain in another system does not
  resolve (and is dropped from the entity view).

In the per-domain **entity view**, a qualified cross-domain target is drawn as a
muted **ghost** of the foreign entity (both directions: this domain's entities →
foreign, and foreign → this domain's entities). Ghosts sit in a band outside the
domain's frame, split by the direction of their relations: a ghost that
references this domain goes **above** the frame, and one this domain references
goes **below**. A ghost with relations both ways goes to the side with more of
them, and below on a tie. On each side, two or more ghosts of one foreign domain
share a muted frame titled with that domain; a ghost that is the only one of its
domain on that side is a card sub-labelled with its owning domain. Where
another domain on the canvas (the viewed one included) has the same label but
belongs to a service with a different label, or to none, the title and the sub-label name
the service as well (`Web › Account`); a top-level domain has no service and
keeps its label alone. The band
wraps into rows to keep the canvas screen-shaped. A **bare** id that does not match a local entity is **not** resolved
cross-domain — it is dropped from the entity view (write it qualified to surface
the relation).

> Related TPLs: [TPL-1936](../test-perspectives/TPL-1936-cross-domain-entity-reference-qualified.md) — a cross-domain entity relation must use a qualified `DomainId.EntityId` target; a bare id is intra-domain only and is dropped (not ghosted) across a domain boundary.

**Placement.** `entity` is valid **only** as a `domain` child. Declaring one
elsewhere raises `entity-not-in-domain` and the stray entity is dropped.

**Anchor namespace.** Entity ids and domain ids share one deep-link namespace
(the `entity` view token). An id claimed by two of them — an entity id
duplicated across domains, or an entity id equal to a domain id — raises the
`entity-anchor-collision` warning (it degrades deep-link addressability but does
not stop rendering). See [`docs/spec/diagnostics.md`](diagnostics.md).

**A usecase `resource` resolves to an entity — the canonical logical form.**
A bare `resource <id>` inside a `usecase` resolves to the `entity` of the same
id when exactly one such entity exists model-wide (ids form a flat namespace, so
the match may live in another domain / service). This logical reference is the
canonical form; the physical dot-notation (`resource OrderDB.orders`) stays
valid as a bottom-up intermediate state.

- **Zero-edit promotion.** A bare `resource Order` with no matching entity warns
  `unassigned-resource`. Declaring `entity Order { table OrderDB.orders }`
  anywhere in the model promotes the reference with **no edit** to the usecase —
  the warning disappears. The check is model-wide (the resolver, not the
  parser), which is what makes cross-declaration promotion possible.
- **Transitive derivation.** The resolver follows `usecase → entity → table →
  database` to derive the same `service → database` edge (and `[read]` /
  `[write]` tag synthesis) it derives for a physical dot-notation reference. An
  entity with no `table` mapping resolves logically but derives no store edge
  (the forward-design state) — and still does not warn.
- **No double counting.** A physical direct reference and an entity-mediated
  reference that reach the **same** store are counted once — derivation keys on
  the resolved store, the same exclusion class as an explicit edge suppressing
  the derived one.
- **Ambiguous stays unresolved.** A bare id matching more than one entity does
  not resolve (it keeps the `unassigned-resource` warning); the root-cause
  collision is reported by `entity-anchor-collision`.

> Related TPLs: [TPL-1882](../test-perspectives/TPL-1882-entity-carries-no-attributes.md) — an `entity` accepts only name / relations / physical mapping; attribute-like declarations (columns, types) must be rejected, keeping the model on the structural side of the DB-schema non-goal.
> [TPL-1720](../test-perspectives/TPL-1720-validation-target-set-enumerates-all-kinds.md) — the resource→store target set is consumed by several resolvers (`deriveInfraEdges`, `detectSharedInfraFanIn`, `detectUnassignedResources`); adding `entity` as a resolution target must be synchronized across all of them.
> [TPL-2170](../test-perspectives/TPL-2170-dangling-edge-preserves-node.md) — an unresolved bare `resource` / a cross-domain entity relation must not drop the node that did resolve.
> [TPL-510](../test-perspectives/TPL-510-derivation-tag-semantics.md) — read/write tag synthesis on the entity-mediated usecase→resource edge preserves the source resource's operation semantics.

#### Domain ownership of an infra leaf — cross-domain store access

An `entity` mapping (`entity Order { table OrderDB.orders }`) does more than
derive a store edge: it makes the mapped infra **leaf** _owned by_ the entity's
domain. Ownership is thus **derived from the logical layer, never declared on
the physical `table`** — the physical side stays domain-free, preserving the
logical/physical separation. Ownership is keyed at **leaf granularity**
(`OrderDB.orders`), not the whole `database`, because sibling tables in one store
can belong to different domains. A leaf may be owned by **more than one** domain
(each domain whose `entity` maps it) — a legitimate co-ownership fact.

When a `usecase` in one domain reads/writes a leaf whose owner set does **not**
include that domain, the compiler emits the **`cross-domain-store-access`** info
diagnostic — a boundary-crossing fact (legitimate under a shared kernel or
during migration), not a defect. It is scoped per system, excludes `[external]`
/ `[index]` stores, and carries the aggregated read/write `mode`. It is
**orthogonal** to `shared-infra-fan-in`: that keys on how many services share a
store; this keys on crossing an ownership boundary. A purely physical model with
no `entity` mapping a leaf leaves the leaf unowned, so no diagnostic fires
(adding an entity later promotes it with zero edits to the usecase). See the
[diagnostics reference](diagnostics.md).

> Related TPLs: [TPL-1967](../test-perspectives/TPL-1967-domain-ownership-derived-from-entity-not-declared.md) — infra-leaf domain ownership is derived from the `entity` layer (never declared on the physical `table`), keyed at leaf granularity, held as a set of owning domains, and scoped per system. [TPL-1415](../test-perspectives/TPL-1415-shared-vocabulary-dual-representation.md) — the same fact must not gain a second representation the two would have to keep in sync.

### Edge declaration

```
<from_id> ->  <to_id> "<label>"   // sync (solid-line arrow)
<from_id> --> <to_id> "<label>"   // async (dashed-line arrow)
```

Edges can be written inside `system`, `service`, and `domain` blocks.

The label is optional, and sits on the line where the target ends. A string that
comes right after the target, on a later line, is the source of the next edge when
an arrow follows it on that line, and otherwise a `label-on-later-line` error
(see [§ Statements and line breaks](#statements-and-line-breaks)).

An edge points one way. A two-way arrow (`<->`, `<-->`) is a `two-way-edge`
error: write one edge from each end instead. An `entity` relation is still written
once, on the side that holds the reference.

**Edge origin scope.** An edge declared inside a `service` or `domain` block
originates from that block. The implicit form `-> <to_id>` takes the enclosing
block id as its source, and an explicit `<from_id> -> <to_id>` must name that
same enclosing id; naming any other source raises an `edge-source-mismatch`
error (for both `->` and `-->`). Edges inside a `system` block may use any
declared node as their source. This rule and its diagnostic are catalogued in
the [diagnostics & rules reference](diagnostics.md).

A rejected declaration is kept in the AST so the rest of the block still parses,
but **no view outside the block draws it**: it gives no edge there, no arrow
between two services, no ghost domain, and no team dependency. The error is the
whole signal, and moving the edge to the block it starts from is what makes it
appear. Drawing it would give one relation a second spelling:
`service S1 { S2 -> S3 }` would render exactly like the `S2 -> S3` the rule
actually asks for, written inside `S2`.

The block's own view is the exception. It draws an edge between two of the
block's children as written, also while the error stands: `a -> b` in a
`service` that holds the domains `a` and `b`. An `entity` is no such child: it
is not on its domain's view.

**Cross-boundary dependencies.** The rule binds the _source_, not the _target_,
so a block can still depend on things it does not own:

- **On another service's domain** — keep your block as the source:
  `Billing -> Contract`, where `Contract` is a domain of a different service
  (see [Edges inside a domain block](#edges-inside-a-domain-block)).
- **On an external service** — declare it `[external]` and draw the edge to it:
  `ECommerce -> Payment` with `service Payment [external]`.
- **On something not modelled** — the edge is kept and the dangling endpoint is
  reported (`unresolved-edge-endpoint`, see §S6), rather than rejected.

To express an **inbound** dependency whose source you do not own (an external or
other-team service pointing _into_ your block), model that source as an
`[external]` node and declare the edge at `system` scope, where any source is
allowed — the edge stays co-located with its source.

#### Endpoint scope

An edge is drawn on the view where its endpoints stand side by side — the view
of the block it is declared in (`system`), or the view that draws that block as
a node (`service` / `domain` / `entity`). **How far an endpoint may reach is
decided by structure, not by spelling**: a bare id names something standing
beside the edge, and a path names a system and descends into it.

Write `peers(C)` for the nodes standing beside a block `C`:

- inside a `system` block — that block's own children (plus top-level
  `domain`s, which the root view splices in beside them);
- inside any other block — that block and its siblings.

Then:

- a **source** is always one id, never a path: `"Shop.Api" -> Web` is reported,
  because a quoted source names a block only when that is the block's own id;
- a **bare** endpoint must be in `peers(C)`;
- a **qualified** endpoint must spell the whole path from a top-level
  `system` down to the target, and the edge must be declared in a `system`
  block, in a block directly inside one, or in a top-level block other than a
  `client`. A whole path to a node in `peers(C)` is that peer, at any depth.

A block also draws, on its own view, an edge it declares **between two of its own
children**: two `table`s of a `database`, two queues of a `queue`, two buckets of
a `storage`, two `resource`s of a `usecase`. The target is the bare id or the
whole path, as above. An `entity` is not on its domain's view, so a relation
belongs in the `entity` block. A `service` or `domain` block must be the source
of its edges, so there the edge goes on the child it starts at.

```krs
system Shop {
  database DB {
    table orders {}
    table lines {}
    lines -> orders "belongs to"   // ✓ drawn on the view of DB
  }
}
```

Two kinds of edge reach further than `peers(C)`, within one `system`:

- a **`domain` → `domain`** edge between domains declared inside services, at any
  distance. The target may be the bare domain id or its whole path, and both draw
  the same edge. When two services hold a domain of that id, the bare id names the
  sibling. Services outside every system reach each other's domains too, by the
  bare id only;
- an **`entity` → `entity`** relation written `DomainId.EntityId`
  (see [`entity` declaration](#entity-declaration--conceptual-domain-entities)).

A top-level block declared beside the systems (a bare `domain`, an orphan
`service`) is drawn on no system's frame, so a path cannot be rooted at one —
there would be nothing to draw the target inside.

To point inside a system you name that system and descend from it, at any
depth. That is the two-segment `OtherSystem.Service` form generalised along
depth, which is why lifting the two-segment cap changed no existing model:

```krs
system Shop {
  service Checkout {
    domain Payment {}
  }
}

system Portal {
  service Web {
    -> Shop.Checkout.Payment    // ✓ descends from Shop, a top-level root
  }
}
```

A block nested deeper than that has no view that draws it beside another
system, so the same path written inside a `domain` of `Web` is reported. Declare
the edge on the service, as above.

Peers are counted per **block**, after imports are merged. Reopening a `system`
in another file unions the children into one block (§S3), so an edge may name a
peer that another file declared. Two `system` blocks with the same id in **one**
file are not merged — they stay separate blocks with separate peers.

Naming an endpoint that sits _below_ that scope leaves the edge on no view at
all. The most common shape is a domain dependency hoisted up to `system` scope:

```krs
system Shop {
  service OrderSvc {
    domain Ordering { usecase Place {} }
    domain Billing  { usecase Charge {} }
  }
  Ordering -> Billing   // ✗ renders nowhere — reported as edge-endpoint-not-at-scope
}
```

Write it anchored at its source instead, which is also what the origin-scope
rule above asks for:

```krs
domain Ordering {
  usecase Place {}
  -> Billing            // ✓ renders on the OrderSvc service view
}
```

Every edge whose target exists is therefore either drawn on some view or reported
as `edge-endpoint-not-at-scope`, whichever block declares it and however the
target is spelled. One edge is outside this rule: from a `system` block to a
top-level `domain`, which only the draw.io export draws and nothing reports. The
hint names a change that gets the edge drawn:

- **Respell the target.** `Checkout.Payment` names a node whose path starts at
  `Shop`, so the reference is a fragment rather than a path. The hint gives the
  anchored spelling (`Shop.Checkout.Payment`). A bare id for a node that does
  not stand beside the edge is the same case; for another domain's entity the
  spelling is `DomainId.EntityId`, or the whole path where that names another
  entity.
- **Declare it on another block.** Either on the block it starts at, as in the
  example above, with the target spelled so that it is drawn from there, or on an
  enclosing one: a `domain` → `service` edge, or a
  `domain` edge into another system, is drawn once the enclosing `service`
  declares it.
- **Connect other blocks**, when no view draws both ends at all. An `entity` →
  `usecase` relation is one such edge.

When a qualified endpoint reaches two or more nodes that differ in kind or
depth, `edge-target-ambiguous` lists the candidates so the author can qualify
further; a multi-match uniform in (kind, depth) is intentional broadcast and
stays silent. Two `system` blocks sharing an id in one file are not merged, so
one anchored path can genuinely name two nodes.

An endpoint that resolves nowhere is a different case. In every block, a bare one
is reported as `unresolved-edge-endpoint` and a qualified one as
`cross-system-ref-unresolved`. The edge is drawn on no view.
All of these diagnostics are catalogued in the
[diagnostics & rules reference](diagnostics.md).

> Related TPLs:
>
> - [TPL-2577](../test-perspectives/TPL-2577-endpoint-reach-is-one-rule-for-bare-and-qualified.md) — endpoint の到達範囲は bare / qualified に共通の 1 規則で決まる。綴りが検査を免れる例外を作らない

#### Optional edge id (`#<id>`)

A trailing `#<id>` gives an edge a stable, author-defined identifier that
the `.krs.style` resolver can target with the `edge#<id>` selector.

```krs
system Shop {
  service ECommerce
  service Payment
  service WebApp
  service Bff
  service A
  service B
  service "a b"
  service c

  ECommerce -> Payment "Process payment" #criticalWrite
  WebApp --> Bff #liveStream
  A -> B [important] #namedEdge
  "a b" -> c   // no #<id>: the computed id is "a b"->c
}
```

The `#<id>` token comes after the optional label and tags. Edge ids must
be unique within the project; duplicates raise a `duplicate-edge-id`
error. When the `#<id>` is omitted, the edge falls back to a computed
canonical id of `<from><arrow><to>` (with `->` for sync and `-->` for
async). An endpoint that is not one identifier is written as a string
literal in that id: `"a b" -> c` is `"a b"->c`, so its selector is
`edge#"a b"->c`, not `edge#a b->c`. The exact rule is in
[Endpoints that are not one identifier](style.md#endpoints-that-are-not-one-identifier).
If two edges share the same computed base and neither has an
`#<id>`, an `ambiguous-edge-base` warning is raised and per-edge style
selectors do not match either of them.

The same suffix is accepted on a `usecase` block's `resource` row to
identify the synthesized usecase→resource edge:

```krs fragment
usecase PlaceOrder {
  resource OrderDB.OrderTable #placeOrderWrite { operations create, read }
}
```

See [`docs/adr/1096-edge-id-selector.md`](../adr/1096-edge-id-selector.md)
for how the id flows into the `edge#<id>` style selector. The selector
itself is documented in [`docs/spec/style.md` — Edge ID selector](style.md#edge-id-selector-edgeid).

#### Property block (`{ label / description / link / facets }`)

A trailing `{ … }` block gives an edge a place to write what the positional
form cannot express. It is **additive**: `A -> B "calls"` stays valid and stays
the canonical spelling for an edge whose only property is its label.

```krs
facet pii { label "Personal data" }

system Shop {
  service OrderSvc {}
  service PaymentSvc {}

  OrderSvc --> PaymentSvc [async] #orderPlaced {
    label       "places an order"
    description "At-least-once delivery. Retries are idempotent on orderId."
    facets      pii
    link        "https://runbook.example.com/order-placed" "Runbook"
  }
}
```

The block accepts `label`, `description`, `facets` and `link`, each spelled
exactly as it is on a node: `link` takes `"<URL>"` followed by an optional
`"<label>"` and may repeat, and `facets` takes a comma-separated id list,
accumulating across repeated lines with duplicate ids collapsing. Any other
keyword inside the block is an `unexpected-token-in-block` error. Tags and
`#<id>` stay **outside** the block, matching
`service A [external] { label "…" }`.

Writing the label both positionally and in the block is a
`duplicate-edge-label` error rather than a precedence rule. Neither spelling
silently wins:

```krs invalid
system Shop {
  service A {}
  service B {}
  A -> B "calls" { label "invokes" }
}
```

**`karasu fmt` folds on one condition: does the block carry anything besides
`label`.** A block holding only a label is rewritten to the shorthand; a block
holding a `description`, a `link` or `facets` is kept, with `label` moved inside
it. Both spellings parse to the same AST, so which one you type never changes
the diagram.

Every property in the block is read back on the canvas. `description` and `link`
open the edge detail panel on a left click; `facets` puts the edge in the facet
overlay, so selecting that facet highlights the edge and `edge[facets=<id>]`
in a `.krs.style` sheet matches it. Right-clicking still opens the direction
menu, and an edge written in the shorthand behaves exactly as before.

#### Edges inside a service block

Declaring an edge inside a `service` block expresses a dependency of that
service. `from_id` is the declaring service (or omitted, which means the same
thing); `to_id` is any peer of that service — another service, an `[external]`
one, a `client`, or an infra block declared beside it.

```krs
system Shop {
  service Storefront {
    -> Checkout "place order"
    domain Catalog { usecase Browse {} }
  }
  service Checkout {
    Checkout --> Ledger "settlement requested"
    domain Ordering { usecase Place {} }
  }
  service Ledger [external] {}
}
```

The edge renders **on the view that draws the declaring service as a node** —
the system view, and the drill-down into that system — which is the same place
the `system`-scope spelling of the dependency lands. Prefer this anchored form:
it keeps the edge next to the source it belongs to, and it is what the
[edge origin scope](#edge-declaration) rule asks for.

A qualified target (`OtherSystem.Svc`) takes the cross-system path instead: the
target system is drawn as a ghost on the declaring service's view, and the
declaring service as a caller ghost on the target's view. Caller ghosts are on the
left and called ones on the right, so a service that does both has a card on each
side.

An explicit service edge — in either spelling — suppresses the implicit service
edge that cross-service domain edges would otherwise derive for the same pair
(see below).

> Related TPLs:
>
> - [TPL-2075](../test-perspectives/TPL-2075-parsed-construct-renders-or-warns.md) — an edge the parser accepts renders on some view or is reported; the anchored spelling must not drop silently

#### Edges inside a domain block

Declaring an edge inside a `domain` block expresses a dependency between domains.
`from_id` is the id of the declaring domain; `to_id` is the id of the dependency target,
a domain of the same `system`, or, for a service outside every system, of another such
service (see [Endpoint scope](#endpoint-scope)).

```krs
service ECommerce {
  domain Contract { label "Contract" }
}

service BillingService {
  domain Billing {
    label "Billing"
    Billing -> Contract "Created from a contract"       // sync dependency
    Billing --> AuditLog "Record an audit log entry"    // async dependency
  }
}
```

**Intra-service domain edges**: rendered in the service view (drill-down into the service).

**Cross-service domain edges**: automatically derived and rendered as "implicit service-level edges" on the system view.
When multiple domain edges aggregate to the same service pair, the edge label reads `"N domain edges"`.

Implicit edges are automatically tagged with `[implicit]`. By default they are rendered as an amber dashed line.
If an explicit service-level edge already exists in the same direction, the implicit edge is not derived.

See [`docs/spec/tags-annotations.md`](tags-annotations.md) for the full list of available tags and styles.

> Related TPLs:
>
> - [TPL-2075](../test-perspectives/TPL-2075-parsed-construct-renders-or-warns.md) — a construct the parser accepts is either rendered on some view or reported; an edge endpoint that is not at the edge's declaring scope must not drop silently (§ Endpoint scope)
> - [TPL-1936](../test-perspectives/TPL-1936-cross-domain-entity-reference-qualified.md) — a cross-domain entity relation must use a qualified `DomainId.EntityId` target
> - [TPL-2542](../test-perspectives/TPL-2542-sugar-form-shares-one-ast-and-element-ranges.md) — the shorthand and the property block are two spellings of one edge, so both must land on one AST and `karasu fmt` must fold them to a single canonical form (§ Property block)
> - [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — every property the block accepts ships with its visible effect; `facets` on an edge must reach the overlay and the `edge[facets=…]` selector, not parse and vanish (§ Property block)
> - [TPL-2174](../test-perspectives/TPL-2174-opt-in-visual-layer-is-inert-when-off.md) — writing `facets` on an edge must leave the rendered SVG byte-identical while no facet is selected (§ Property block)
> - [TPL-907](../test-perspectives/TPL-907-cross-reference-validation.md) / [TPL-2032](../test-perspectives/TPL-2032-reference-existence-validated-on-merged-space.md) — an edge's `facets` is a cross-reference like a node's, validated by `facet-not-declared` on the import-merged model (§ Property block)
> - [TPL-2161](../test-perspectives/TPL-2161-declared-membership-not-discarded-in-derived-index.md) — an edge's membership stays 1:N, and a derived edge (aggregated `"N domain edges"`, collapse stub) takes the union of what it folds rather than one constituent's (§ Property block)

---

## Writing physical diagrams

```krs
// deploy.krs
deploy "production" {

  war "order.war" {
    runtime  "Tomcat 9"
    realizes ECommerce
  }

  oci "inventory-service" {
    image    "inventory:2.1.0"
    runtime  "Node.js 20"
    realizes Inventory
  }

  assets "storefront" {
    runtime  "CloudFront / S3"
    realizes Frontend
  }

  job "data-migration" {          // no schedule → one-shot execution
    runtime  "Python 3.12"
    realizes Migration
  }

  job "monthly-billing" {         // with schedule → recurring execution
    schedule "0 0 1 * *"
    runtime  "Java 21"
    realizes Billing
  }

  artifact "legacy-settlement" {  // when no built-in kind fits
    type     "mainframe-batch"
    runtime  "COBOL / z/OS"
    realizes Settlement
  }
}
```

`realizes` corresponds to UML's Realization relationship. The arrow points from physical (concrete) to logical (abstract).

A `realizes` target may be any kind in the table below. A **`client`** is among them because a client
(SPA / mobile app) is a deployable logical node, so a `war` / `assets` bundle that realizes it records the
client's physical form, symmetrically to how an `oci` unit realizes a service (see _Realizing shared infra_
below for `database` / `queue` / `storage` targets).

<!-- gen:reference:realizes-target-kinds — DO NOT EDIT. Generated from `REALIZES_TARGET_KIND_SET` in packages/core/src/types/ast.ts (descriptions from reference-data.ts); run `pnpm gen:reference`. -->

| Keyword    | Meaning                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| `service`  | An independent unit of business capability                                                                     |
| `domain`   | A business-concern boundary (top-level, inside a system, or inside a service)                                  |
| `client`   | User-delegated software the project itself ships (mobile / web / desktop / cli / device / extension / embed)   |
| `database` | Shared database (top-level or directly inside a system). Infra that services depend on                         |
| `queue`    | Shared message queue (top-level or directly inside a system). Infra that services depend on                    |
| `storage`  | Shared storage, such as an object store (top-level or directly inside a system). Infra that services depend on |

<!-- /gen:reference:realizes-target-kinds -->

The target is written as a node reference path
(see [§ Node reference path notation](#node-reference-path-notation)): a bare id or a qualifying
suffix like `realizes Shop.Api`; a mixed-kind/depth multi-match draws `realizes-target-ambiguous`.

Multiple `realizes` entries can be listed to express that a single deployment unit realizes more than one service.
In that case, the same node is drawn inside each service's container on the deploy diagram.

```krs
deploy "production" {
  oci "monolith" {
    image    "monolith:1.0.0"
    realizes OrderService
    realizes InventoryService
  }
}
```

The targets may also be written as one comma-separated line. This is sugar: it produces exactly the
model above, and the two forms may be mixed within a node — every entry accumulates in document order.

```krs
deploy "production" {
  oci "monolith" {
    image    "monolith:1.0.0"
    realizes OrderService, InventoryService
  }
}
```

Repeated lines are the canonical form: `karasu fmt` emits one target per line and rewrites a comma
list into it. The list itself reads on the shared grammar in
[§ Comma-separated value lists](#comma-separated-value-lists): held to the `realizes` line, with a
dangling comma reported as [`expected-id-after`](./diagnostics.md) on the comma itself.

Naming the same target twice is idempotent, not an error. One relation is declared, so the repeat is
dropped wherever it sits — later in the same comma list or on a line of its own — the first spelling
is the one kept, and `karasu fmt` emits the single line. The unit is placed in that target's
container once; a second membership would reserve a second cell in the container's grid for a unit
that is drawn only once. Two refs that _resolve_ to one node (`realizes Api` alongside
`realizes Shop.Api`) stay two entries in the model, because each carries its own range for
`unresolved-realizes` / `realizes-target-ambiguous`, and the deploy view still places the unit in
that one container once.

> Related TPLs: [TPL-2552](../test-perspectives/TPL-2552-repeated-relation-is-idempotent-across-counting-and-keyed-consumers.md) — a reference list that can name one target twice reaches both a consumer that counts entries and a consumer that keys by identity; the two have to agree. [TPL-2542](../test-perspectives/TPL-2542-sugar-form-shares-one-ast-and-element-ranges.md) — adding a second accepted form for one property fixes, in the same change, that both forms land on one AST, that the formatter round-trips the non-canonical form, and that element-level diagnostics carry element-level ranges.

### Realizing shared infra (the `store` kind)

`realizes` can also point at a **shared infra node** (`database` / `queue` / `storage`), not just a
`service` / `domain`. This records the _physical form_ of a logical data store — which managed service
or engine actually backs it — symmetrically to how an `oci` unit realizes a service. Use the dedicated
**`store`** kind for managed data stores; its free-text `type` names the concrete technology.

```krs
deploy "production" {
  store "order-db" {
    type     "Aurora PostgreSQL 15"
    realizes OrderDB        // realizes the logical `database OrderDB`
  }
  store "order-events" {
    type     "Amazon SQS"
    realizes OrderEvents    // realizes the logical `queue OrderEvents`
  }
}
```

The unit is drawn inside the realized infra node's container on the deploy diagram, the same way a
service-realizing unit is. `store` carries `type` and `realizes` but no `runtime` / `schedule` — a
managed store has no runtime form of its own. Recommended style: model managed stores with `store`;
other kinds (`oci`, …) _may_ realize an infra node too, but `store` keeps the intent explicit.

When a service depends on a realized infra node (a usecase references it via `resource <Infra>.<Sub>`)
and both the service and the store are realized, the deploy diagram draws a dependency edge from the
service's container to the realized store's container ([ADR-1658](../adr/1658-deploy-infra-dependency-edges.md)).

> Scope: this stays within `deploy`'s **runtime-contract** layer (which concrete form backs the store).
> Infrastructure topology — regions, AZs, clusters, nodes — remains out of scope (see [concepts.md](../concepts.md)).
> Decided in [ADR-1632](../adr/1632-infra-physical-realize.md).

---

## Comma-separated value lists

`facets`, `delivers`, `handles`, `operations` and `realizes` each take a list of
values after the keyword, and they all read it on one grammar (#2551):

- **Elements are separated by `,`.** The same list may instead be written as
  repeated keyword lines, and the two forms accumulate into one array in
  document order. `handles Order, Catalog` and `handles Order` above
  `handles Catalog` produce the same model.
- **A list never jumps a line on its own.** Every separator, and every element
  after one, sits on the line where the previous element ended, so neither a
  trailing comma nor a comma opening the following line extends the list across
  the break: an id on the next line is reported where it sits rather than
  absorbed as an element. An element that spans lines itself carries the list
  with it, because a [node reference path](#node-reference-path-notation)'s dots
  continue one element rather than the list, so `handles Order` with
  `.Line, Catalog` on the next line still reads both targets.
- **A separator with no element is an error.** A bare keyword, a leading comma
  (`facets ,pii`) and a trailing comma (`facets pii,`) each raise one
  [`expected-id-after`](./diagnostics.md), anchored on the offending comma in
  either direction, and on the keyword only when the value is missing outright.
  The elements read before the mistake are kept, and so are the ones after a
  leading comma.

```krs
facet pii {}
facet pci {}
system Shop {
  client WebApp [web] {}
  service Backend {
    domain Order {}
    domain Catalog {}
  }
  service Api {
    facets   pii, pci        // comma list
    handles  Order, Catalog  // one relation, several targets
    delivers WebApp
  }

  Api -> Backend
}
```

Which form `karasu fmt` emits is a per-property decision, stated in each
property's section; the grammar above is what the parser accepts on input.

> Related TPLs: [TPL-2542](../test-perspectives/TPL-2542-sugar-form-shares-one-ast-and-element-ranges.md). A list form and a repeated-line form must land on one AST, elements must carry element-level ranges, and a dangling separator must be reported on the separator itself, symmetrically in both directions.

---

## Node reference path notation

Everywhere a property names a node by id, the reference shares one lexical
shape and one resolution rule (#2088):

- **Shape**: `Segment(.Segment)*` — e.g. `Shop.Checkout.Payment`. Segments
  are ids (string-literal segments allowed where the site accepts them), with
  no depth limit at any site — edge endpoints and entity relations were capped
  at two until slice E of #2088 lifted the cap together with the resolution
  that gives the deeper form an effect.
- **Resolution — the suffix rule**: a reference matches every node whose
  full path (root to node, ids joined by `.`) **ends with** the reference.
  A bare id is the length-1 case, so `owns Payment` claims every node with
  the id `Payment` (broadcast — unchanged behavior), while
  `owns Shop.Payment` narrows to the node that path names.
- **Ambiguity**: at the sites whose resolution runs through the shared
  resolver (`owns`, `contains`, `realizes`), a reference matching two or more
  nodes that are **not** uniform in (kind, depth) reports
  `*-target-ambiguous` (warning) listing the candidate full paths, and the
  author can qualify with a longer path. A uniform multi-match is intentional
  broadcast (migration coexistence, multi-tenant naming) and stays silent.
  `handles` has no such code, and that is a verdict rather than a gap: its
  candidates are the domains directly under a system-level child, so every
  multi-match there is uniform by construction and a longer path is not an
  available remedy — `unresolved-handles` carries what can go wrong. Edge
  endpoints report `edge-target-ambiguous` for a **qualified** reference only:
  a bare endpoint keeps its peer binding, where a multi-match is the
  pre-existing broadcast rather than a new question.
- **Sites keep their own scope rules.** The notation is shared; where a
  reference may point is still each site's business: an `import` path walks
  the imported file's tree (ADR-927), an edge endpoint is narrowed to the
  matches that spell a whole path from a top-level `system`
  ([§ Endpoint scope](#endpoint-scope)), a scoped `boundary … contains`
  resolves against the declaring node's direct children.
- **Accepting sites today**: `import { … }`, cross-system edge endpoints,
  cross-domain entity relations, `resource OrderDB.Orders`, the entity
  `table` mapping, `owns`, `contains` (top-level and scoped), `realizes`,
  and `handles` — all nine sites (#2088).
- **Recovery after a dangling dot is each site's own**, deliberately: `owns`,
  `contains`, `realizes` and `handles` report once and record nothing, never
  the first segment; `import { A. }`, `resource OrderDB.` and a cross-system
  edge endpoint keep their pre-#2088 recovery, reporting and still recording
  the segments they read. What the nine sites share is the notation and the
  suffix rule, not what a malformed reference leaves in the model.
- **The two-segment sites read the whole path.** `resource` and the entity
  `table` mapping name an infra block and one of its leaves, so a third
  segment (`resource OrderDB.Orders.Extra`) or a dot after the leaf is read
  with the rest and reported once as `infra-path-too-long` (#3499). `table`
  then records no mapping; `resource` keeps its first two segments, as it does
  after a dangling dot.
- **A dot does not take the next statement's edge source.** At every site, an
  id after a dot that sits on a later line and is followed by `->` / `-->` is
  left for the block as the source of that edge (#3499).

> Related TPLs: [TPL-2088](../test-perspectives/TPL-2088-id-reference-notation-uniform-across-sites.md) — ノード id を指す記法はサイト間で 1 つの規則を共有し、受理側と解決側が同じヘルパーを引く。[TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md) — path を受理する参照は path をキーに持つ索引を要求する（`ownerIndex` / `boundaryMembership` は full path キー）。

---

## Writing organization diagrams

An `organization` block declares the hierarchy of organizations, teams, and members.
It is rendered as a separate "Org view," independent of the logical and physical diagrams.

```krs
organization TechCorp {
  label "TechCorp Engineering"

  team "ec-team" {
    label "EC Team"
    description "Team responsible for developing and operating the EC site"

    owns ECommerce
    owns Order
    owns Catalog

    member alice {
      label "Alice Yamamoto"
      description "Tech lead of the EC team"
      link "https://example.com/alice"
      slack "@alice"
      github "alice-yamamoto"
    }
    member bob {
      label "Bob Tanaka"
      slack "@bob"
      github "bob-tanaka"
    }
  }

  team "platform-team" {
    label "Platform Team"

    team "infra" {
      label "Infrastructure"
      owns Kubernetes
      member dave { label "Dave Suzuki" }
    }
    team "security" {
      label "Security"
    }
  }
}
```

### team node

- `owns <ref>` declares a node the team owns, where `<ref>` is a node reference path (see [§ Node reference path notation](#node-reference-path-notation)): a bare id claims every node with that id (broadcast), a longer suffix path narrows to the node it names, and a mixed-kind/depth multi-match draws `owns-target-ambiguous`. When the same node is `owns`-ed by more than one team, it is a tolerated fact (transient co-ownership during an inverse-Conway migration): the first-declared team is kept as the node's primary owner and the overlap surfaces as the `duplicate-owner-assignment` **info** diagnostic — not an error (ADR-1566). A `@migration_target` team takes primary over unmarked, and `@deprecated` last.
- Under _Group by: team_, grouping resolves **per view, against the nodes rendered at the level being drawn**. `owns` has no level restriction, so a team owning a `domain` nested under a `service` gets a team frame in that service's drill-down view — the same per-view semantics as the `boundary` axis (see [§ Grouping the system view](#grouping-the-system-view-boundary)).
- Teams can be nested — placing child teams under a parent team expresses organizational hierarchy.
- Team IDs must be unique within the same organization. Duplicates produce an error.
- During parsing, an `ownerIndex` (`node full path → team id`, #2548) is built so that a logical-diagram node can look up its owner team; each `owns` reference is expanded through the suffix rule at build time.
- `owns` accepts the kinds in the table below, at any depth; an infra **leaf** (`table` / `queue-item` / `bucket`) and a `capability` are not ownership units and are reported by `invalid-owns`.
- Ownership is **rendered on the owned node's card** in the system view as a team chip (a person-group vector glyph, `data-meta-glyph="team"`), on the logical kinds only (`service` / `domain` / `client`) — an owned infra block draws no chip, as it draws no deploy button. Its ownership still reads on the system view under _Group by: team_, whose frames resolve by id, and in the org view. The chip shows the team's declared `label` (falling back to its id) so a card and a _Group by: team_ frame name the same team the same way; clicking it navigates to the org view by team **id**.

The kinds `owns` accepts:

<!-- gen:reference:owns-target-kinds — DO NOT EDIT. Generated from `OWNS_TARGET_KINDS` in packages/core/src/types/ast.ts (descriptions from reference-data.ts); run `pnpm gen:reference`. -->

| Keyword    | Meaning                                                                                                        |
| ---------- | -------------------------------------------------------------------------------------------------------------- |
| `service`  | An independent unit of business capability                                                                     |
| `domain`   | A business-concern boundary (top-level, inside a system, or inside a service)                                  |
| `client`   | User-delegated software the project itself ships (mobile / web / desktop / cli / device / extension / embed)   |
| `database` | Shared database (top-level or directly inside a system). Infra that services depend on                         |
| `queue`    | Shared message queue (top-level or directly inside a system). Infra that services depend on                    |
| `storage`  | Shared storage, such as an object store (top-level or directly inside a system). Infra that services depend on |

<!-- /gen:reference:owns-target-kinds -->

#### Ownership inheritance — the nearest owned ancestor

A node with no `owns` of its own belongs to the team that owns its **nearest owned ancestor**. The walk stops at the first ancestor any team owns; a node with no owned ancestor belongs to no team at all.

Inheritance is what makes ownership answerable at the granularity dependencies are actually recorded at. `owns` is normally written on services, while the edges that say who depends on whom are usually written between domains — so without the walk, almost every such edge would resolve to no team on either end.

```krs
system Shop {
  service Checkout {
    domain Cart {}          // no owns of its own -> checkout-team, inherited
  }
  service Payments {
    domain Settlement {}    // owned directly below -> pci
  }
  service Platform {}       // no owned ancestor -> no team
}

organization Shop {
  team "checkout-team" {
    owns Checkout
  }
  team "payments-team" {
    owns Payments

    team pci {
      owns Settlement
    }
  }
}
```

The nearest declaration wins outright rather than being unioned with what encloses it — `owns` on a descendant is a more specific statement about that subtree. `Settlement` above therefore belongs to `pci` alone, not to `pci` and `payments-team` together. Co-ownership is the one case that yields several teams for one node, and it does so because several teams named that same node (see the `duplicate-owner-assignment` bullet above), not because of the walk.

Inheritance governs **derived** readings of ownership, not the declared index. `ownerIndex` still records only the nodes `owns` names, and the team chip still marks only those cards. The reader that walks is the team-dependency derivation (`karasu team-dependencies`), which joins ownership against the logical edges; an endpoint that reaches no team through the walk is reported as unowned rather than dropped, so the derivation states how much of the model it covered. `user` endpoints are excluded from that count — an actor is not an ownership target.

> Related TPLs: [TPL-2157](../test-perspectives/TPL-2157-resolved-relation-rendered-for-every-kind.md) — 解決済みの `owns` を提示する側（カードのチップ・`NodeMetadata`・detail panel）の kind gate も、`owns` が許す全 kind を列挙する。[TPL-1720](../test-perspectives/TPL-1720-validation-target-set-enumerates-all-kinds.md) — `realizes` / `owns` の valid-target set は spec が許す全 kind（service / domain / client / infra）を列挙し、parser・resolver の重複した集合を同期させる。[TPL-1386](../test-perspectives/TPL-1386-diagnostic-register-fact-vs-style.md) — 重複 `owns` は tolerated fact として **info** 診断（`duplicate-owner-assignment`）で surface し error にしない（ADR-1566）。[TPL-2635](../test-perspectives/TPL-2635-ownership-resolution-declares-its-walk.md) — 所有を読む側は宣言だけを読むのか nearest owned ancestor まで遡るのかを宣言し、その選択を固定するテストを持つ。

### member node

`member` is declared directly under a `team` to describe an individual.

| Property      | Syntax                   | Description                                                      |
| ------------- | ------------------------ | ---------------------------------------------------------------- |
| `label`       | `label "<display-name>"` | Display name on the diagram                                      |
| `description` | `description "<text>"`   | Description of the member                                        |
| `link`        | `link "<URL>" "<label>"` | Link to related documentation (multiple allowed, label optional) |
| `slack`       | `slack "<handle>"`       | Slack handle                                                     |
| `github`      | `github "<username>"`    | GitHub username                                                  |

All properties are optional. `member` cannot be nested.

### How to specify a label

`organization`, `team`, and `member` take their label as the `label` property (`team backend { label "Backend Team" }`), like every node kind ([ADR-19](../adr/19-required-id-label-as-property.md)).
The legacy positional argument (`team backend "Backend Team"`) is **rejected** with the `positional-label-removed` error (#2133 deprecated it, #2208 removed it). The string is still read as the label so the org chart keeps its names while the file is fixed, but the file does not compile clean until the property form is used. `karasu fmt` rewrites the form only while it parses without an error, so migrate before upgrading. When both are specified, the property form takes precedence.

> Related TPLs: [TPL-2133](../test-perspectives/TPL-2133-parser-acceptance-documented-in-spec.md) — every form the parser accepts must be documented here; undocumented leniency is drift (this section's positional form went unspecified-but-accepted for four months, #2133).

---

## Grouping the system view (`boundary`)

> **Core notation from `.krs language v2.0`.** `boundary` (the declaration,
> `contains` and the scoped declaration) passed the notation promotion gate
> ([ADR-1820](../adr/1820-notation-promotion-gate.md)) and is promoted to core in
> language v2.0 ([#2678](https://github.com/kompiro/karasu/issues/2678)): its shape is
> backward-compatible from then on, and a breaking change needs a language major.

A `boundary` block declares a **semantic cluster** of system-view nodes — a
grouping the author draws on top of the logical structure, independent of the
kind tiers and of team ownership. It is the second **"Group by"** axis of the
system view (the first is team ownership, above): with `groupBy: "boundary"` the
renderer bands each boundary's members as a dependency-ordered group and draws a
boundary frame around it, exactly as the team axis does — both axes resolve
**per view, at every drill-down level** (see the `contains` bullet below), and
the two axes are **mutually exclusive** (you pick one at a time) and
**independent** (a node can sit in team A under _Group by: team_ and boundary X
under _Group by: boundary_).

```krs
boundary payments {
  label "Payments"
  contains Billing
  contains Wallet
}
```

- **Two placements**: the **top-level declaration** shown above (like
  `organization`), and a **scoped declaration inside a node block** (the next
  subsection). The top-level form groups nodes _by reference_ (`contains <id>`),
  not by containment, so it can gather nodes declared anywhere — including
  across imported files (the same file-crossing property as `owns`).
- **`contains <ref>`** lists one member per line (mirroring `owns`), where
  `<ref>` is a node reference path (see [§ Node reference path
  notation](#node-reference-path-notation)): a bare id gathers every node
  with that id, a longer suffix path narrows to the node it names, and a
  mixed-kind/depth multi-match draws `contains-target-ambiguous`. The parser
  accepts any declared node (no kind restriction, unlike `owns`; system
  containers themselves are excluded). Grouping resolves
  **per view, against the nodes rendered at the level being drawn**: each view
  frames the members present at that level; members living at other levels simply
  do not participate in that view's frames. A `domain` nested under a `service`
  is framed in that service's drill-down view; a `usecase` in its domain view; an
  `entity` in the entity view; an infra leaf (a `table`, a queue message, a
  `bucket`) in its store's drill-down view. One boundary may therefore produce
  frames on several levels (same label, disjoint frames — the same honest
  representation as the per-system team frames of the multi-system root view).
  Ghost nodes never participate in grouping. Every kind `contains` accepts is
  drawn at some level, so every resolved member has a view where its frame
  appears — only a reference to a nonexistent id (`contains-target-not-found`)
  stays inert. This per-view resolution is shared by **both** grouping axes:
  `owns` has no level restriction either, so a team owning a nested `domain`
  frames it in the same drill-down views under _Group by: team_.
- **Membership is 1:N.** A node may be listed in any number of boundaries, and
  **every one of those memberships is kept**: `boundary` is a grouping the
  author draws, and two authors' groupings legitimately overlap (a service can
  be both `payments` and `pci-scope`). Multi-membership is reported as the info
  diagnostic `duplicate-boundary-assignment` — a fact worth seeing, not an error
  (the same "smell is representable" register as `duplicate-owner-assignment`).
- **How a view resolves multi-membership**: the banded _Group by: boundary_
  layout can _place_ a node in only one band — its **first-declared** boundary
  (its _primary_) — but the frames are not limited to their band. A frame is
  widened into a rectilinear outline to enclose a member placed elsewhere, so a
  shared node is drawn **once** and sits inside **every** frame that can reach
  it, the two outlines overlapping over its card. Each boundary carries its own
  colour, cycled by declaration order, and fills it faintly; that is how an
  overlap reads as an overlap rather than as one frame nested in another.
- **The colours are settable.** The cycle is a default, not a claim by the
  author. A `.krs.style` sheet can name a boundary and take its frame colour
  over (`boundary#pci { border-color: ... }`); see
  [style.md § Boundary frame selectors](style.md#boundary-frame-selectors-boundary--boundaryid).
- **When a frame cannot reach, the membership goes on the card.** A frame is
  only widened when the corridor to the card holds no **non-member**: a frame
  must never enclose a node that is not its member, and that rule outranks
  showing the containment. Where it cannot, the card gets a dashed `◇
  <boundary>` tab in that boundary's colour, and the view reports the info
  diagnostic `boundary-membership-not-drawn`. Expect the tab to be the common
  case: whether the corridor is clear depends on where the dependency flow put
  the cards, which the author did not choose. Both readings are of the _view_ —
  the model holds every membership either way.
- **A boundary always gets a band if it can.** A boundary whose members are
  _all_ claimed by earlier ones would have nothing to band, and so no frame and
  no label at all. Rather than vanish, it **claims one of its shared members**
  on that canvas — the first declared member that is drawn there and whose
  current boundary keeps another member, so filling one band never empties
  another. When no member qualifies (the only candidate is the last member of
  its own band) the boundary keeps no band. Every node is still drawn exactly
  once, and no frame ever encloses a node that is not its member.
- **Shared members shape the layout.** Boundaries that share members are banded
  next to each other where the dependency flow allows it, and a shared node is
  seated on the row of its band that touches the other boundary's band. Neither
  ever costs the diagram its top-to-bottom dependency order: the band stack is
  still a minimum feedback-arc-set first, and a node only moves within its band
  when nothing inside that band depends on the move. Models without shared
  members lay out exactly as before
  ([#2176](https://github.com/kompiro/karasu/issues/2176)).
- **Membership indexes** are derived at parse time, per placement. The
  top-level form builds the flat **`boundaryMembership`**
  (`node id → boundary ids`), analogous to the org `ownerIndex`; scoped
  declarations build the per-scope **`scopedBoundaryMembership`**
  (`declaring scope → (child id → boundary ids)`), keyed by the scope path so a
  same-named child in another scope can never be confused with this one
  (TPL-1352). Where both name the same node on one canvas, the scoped entry
  wins — it is the more specific statement, written next to the node it names,
  and it restates that node's membership _for that canvas only_. Whole-file
  `import` merges the two files' memberships (union); a boundary declared in an
  imported file frames the importing model too.

### Scoped declaration — `boundary` inside a node block

A `boundary` block may also be declared **inside a node block**. Written there,
it is that layer's own concern: its members are the **direct children** of the
declaring node, referenced by bare id, and its frame appears on the declaring
node's canvas only.

```krs
system Shop {
  service Checkout {
    boundary core {
      label "Core domains"
      contains Ledger
      contains Cart
    }
    domain Ledger {}
    domain Cart {}
    domain Reporting {}   // not contained — drawn outside the frame
  }
}
```

- **Placement** — a `boundary` may be declared inside any kind that draws a
  canvas of its own (a drill-down view its children render on):

  | Host kind                                                                            | Scoped `boundary` allowed?                                                                                               |
  | ------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------ |
  | `system`, `service`, `domain`, `usecase`                                             | **yes**                                                                                                                  |
  | `database`, `queue`, `storage`                                                       | **yes** (frames the store's drill-down view of `table` / queue-item / `bucket` leaves)                                   |
  | `entity`, `resource`, `user`, `client`, infra leaves (`table`, queue item, `bucket`) | **no** — these draw no canvas, so there would be no peers to frame; declaring one is the error `boundary-not-in-context` |

  A `boundary` written directly in a `system` block scopes to the root system
  canvas — the same canvas the top-level form's root-level members frame on.

- **Members are direct children only.** `contains <id>` resolves against the
  declaring node's direct children — nothing else, not even grandchildren.
  Sibling ids are already error-unique (`duplicate-node-id-parent`), so a bare
  id names exactly one node and the ambiguity the flat form has at top level
  ([#2036](https://github.com/kompiro/karasu/issues/2036)) cannot arise. To
  group grandchildren, declare a `boundary` in _their_ parent's block — a
  per-layer concern is written in its layer. A `contains` target that is not a
  direct child is reported (`contains-target-not-found`) and stays inert.
  Members are direct children — but a `system` (or an infra block) may be
  **reopened in another file**, and the merged node's children are what a scoped
  `contains` resolves against. So a member, and the `boundary` block itself, may
  come from a different file than the one you are reading; what stays true is
  that both end up on the same declaring node.
- **Identity = declaring scope + id.** A same-named `boundary` in another scope
  is a **different boundary**: each frames its own canvas under its own group
  identity, is titled by its own `label`, and **collapses independently** — the
  frame's group id is scope-qualified internally, so collapse state never leaks
  between scopes. (Contrast the top-level form: one declaration, one identity —
  a top-level boundary whose members span levels shares one collapse state
  across its frames, like a team spanning systems, ADR-1884.) Within **one**
  scope the same id may not be declared twice (`duplicate-boundary-id`, error);
  whether two scopes' same-named boundaries mean the same _concern_ is
  deliberately unspecified.
- **Top-level compatibility.** The top-level form keeps today's behavior
  untouched: unrestricted member kinds and levels, cross-file references,
  per-view fragmentation across levels (ADR-1983), merged same-id declarations.
  The scoped form is a new, stricter placement — adding one changes nothing
  about any existing top-level declaration.

| Keyword    | Meaning                                                                                                                             | May contain |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| `boundary` | A named semantic cluster of system-view nodes. Multiple declarations allowed; top-level or inside a canvas-bearing node block       | `contains`  |
| `contains` | A member node id belonging to this boundary (one per line; a scoped block resolves it against the declaring node's direct children) | —           |

Diagnostics (see [diagnostics.md](diagnostics.md)):

- `duplicate-boundary-assignment` (info) — a node belongs to more than one `boundary` (see "Membership is 1:N" above for how a view resolves it).
- `contains-target-not-found` (warning) — a `contains` target does not exist (top-level: anywhere in the system hierarchy; scoped: among the declaring node's direct children).
- `boundary-not-in-context` (error) — a `boundary` block inside a node kind that draws no canvas of its own.
- `duplicate-boundary-id` (error) — two `boundary` blocks in the same enclosing node declare the same id. Top-level blocks are unaffected (they keep merging).
- `positional-label-removed` (error) — a positional label after the boundary id (`boundary payments "Payments"`). The `label` property is the only form ([ADR-19](../adr/19-required-id-label-as-property.md), #2133).

Under either _Group by_ axis the group frame is titled with the group's declared
`label`, falling back to the group id when no label is given (#2133).

> Related TPLs: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — a newly-accepted keyword must have a visible effect (a declared `boundary` must produce a frame under _Group by: boundary_, not parse-and-vanish). [TPL-2133](../test-perspectives/TPL-2133-parser-acceptance-documented-in-spec.md) — forms the parser accepts must be documented here (the retired positional label was accepted-but-unspecified, #2133). [TPL-1983](../test-perspectives/TPL-1983-view-state-gate-parity-across-surfaces.md) — the per-view scope promised above must hold identically on every render surface (interactive compile, the static export bundles, the entity view); a gate added or removed on one surface only ships an undocumented split (#1983). [TPL-1352](../test-perspectives/TPL-1352-composite-key-must-cover-all-distinguishing-dimensions.md) — the scoped membership index and the scoped group identity key by (declaring scope, id); dropping the scope dimension fuses same-named boundaries across scopes (#2036). [TPL-1101](../test-perspectives/TPL-1101-round-trip-guarantee.md) — the scoped block must round-trip through `karasu fmt`; guards derived from `KrsFile`'s top-level arrays do not cover per-node constructs. [TPL-2032](../test-perspectives/TPL-2032-reference-existence-validated-on-merged-space.md) — the scoped `contains-target-not-found` is re-derived on the merged model, like every existence check (#2036 slice A regressed exactly this). [TPL-2161](../test-perspectives/TPL-2161-declared-membership-not-discarded-in-derived-index.md) — boundary membership is 1:N in the model; the banded view's primary is a view-side resolution, and the group order comes from the declarations rather than from the axis map's values (#2178). [TPL-1738](../test-perspectives/TPL-1738-relayout-into-group-preserves-placement-and-edges.md) — placement is exactly-once across the whole band machinery: the seam bias and the band-less boundary's claim rewrite which band and which row a node takes, and neither may drop or duplicate one (#2176). [TPL-2179](../test-perspectives/TPL-2179-derived-outline-measured-on-coverage-not-bbox.md) — a frame widened to reach a member is measured on what it actually covers, and is widened only when the corridor holds no non-member; "no frame encloses a non-member" outranks showing the containment, and the fallback is the `◇` tab above (#2179). [TPL-2316](../test-perspectives/TPL-2316-declarable-construct-reachable-from-reference.md) — a declarable construct must be reachable from the in-app Reference; `boundary` and `facet` were shipped and spec'd yet absent from `REFERENCE_DATA`, while `facet`'s element-side `facets` property was listed on all 14 node kinds (#2316).

---

## Cross-cutting membership (`facet`)

> **Core notation** from `.krs language v2.0`: backward compatibility is promised, and `facet` is the only user extension point of the vocabulary ([ADR-2065](../adr/2065-tags-and-facets.md)).
>
> **Membership is shown by the overlay, which the reader turns on.** Pick facets
> in the preview's _Facets_ selector: members get a coloured ring, everything
> else dims, and the legend gains a colour key. Several facets can be on at once,
> and an element in more than one gets one ring per facet. The overlay is
> **orthogonal to Group by** — team or boundary banding stays readable at the
> same time — and it survives drill-down, collapse and SVG export.
>
> **The selection lives in the viewer, not in the model.** Nothing about which
> facets are highlighted is written to `.krs`; a `.krs` file renders identically
> for every reader until one of them selects something.
>
> Two surfaces sit alongside the overlay. A sheet can style by membership —
> [`[facets=<id>]`](style.md#facet-selectors-facetsid), the
> replacement for abusing an arbitrary tag selector. And **Membership overview**,
> at the bottom of the Facets menu, answers "which elements are in facet X" in
> one view. That list is **derived from the `facets` properties on every
> compile, never authored** — writing membership element-side is what costs the
> centralized list, and deriving it is how the cost is paid without giving up
> the locality.

A `facet` declares a set that is defined **outside** the architecture — by a
regulation, a policy, or an audit scope — and that elements belong to. A
`database` is a database whether or not it is in PCI scope; being in PCI scope
is imposed on it from outside. That is the register split: a **tag** says what
an element _is_ (its archetype), a `facet` says what externally-defined set it
_belongs to_. See [tags-annotations.md](tags-annotations.md#vocabulary-registers--boundary--annotation--tag--facet)
for the four-way split between `boundary` / `annotation` / `tag` / `facet`.

```krs
facet pii {
  label "Personal data"
  description "Handling follows ADR-1421"
  link "https://example.com/adr/1421" "ADR-1421"
}

facet requires_auth {
  label "Authenticated"
  description "Reachable only after login; who may call it is set by the IAM policy"
  link "https://example.com/policies/iam" "IAM policy"
}

system Shop {
  service Checkout {
    domain Ordering {
      usecase PlaceOrder {
        facets requires_auth
      }
      entity Order {
        table OrderDB.orders
        facets pii
      }
    }
  }

  database OrderDB {
    facets pii
  }
}
```

- **The declaration is top level** and carries only metadata: `label`,
  `description`, `link`. Writing a `facet` block inside a node block is an error
  — a facet id is a model-wide name, not a per-node one.
- **The declaration has no membership list.** There is no `contains`; membership
  is written on the elements. This keeps the membership next to the thing that
  has it, so renaming or moving an element does not mean editing a distant list.
- **The grammar is closed and value-free — permanently.** No predicates, no
  attribute declarations, no `policy` block. A facet says _which_ behaviours a
  policy covers; _what the policy says_ stays prose in `description` plus a
  `link` to the real policy document. This is the structural half of
  [ADR-832](../adr/832-no-runtime-authz-modeling.md)'s decision not to model
  runtime authorization: with no value language there is no gradient from
  "declare a scope" to "declare a rule".
- **`facets <id>[, <id>]*` is accepted on every node kind** — `system`,
  `service`, `domain`, `usecase`, `entity`, `resource`, `user`, `client`, the
  infra blocks (`database` / `queue` / `storage`) and their leaves (`table`,
  queue item, `bucket`). Membership is imposed from outside the architecture, so
  no kind is structurally excluded. The id list reads on the grammar in
  [§ Comma-separated value lists](#comma-separated-value-lists), which also
  governs where repeated `facets` lines may sit.
- **Edges take `facets` too**, written in the [edge property
  block](#property-block--label--description--link--facets-). A data flow that
  carries PII, or a call that sits inside PCI scope, is a fact about _the edge_:
  putting it on an endpoint would say the wrong thing about the endpoint and
  still not say the right thing about the flow. The spelling and the merge rules
  are the node's, and a selected facet highlights the edge the way it rings a
  card. The one place the property is **not** accepted is the `resource` row
  inside a `usecase`: that row already takes `facets`, and there it means the
  _resource node's_ membership, so one line cannot also mean the synthesized
  edge's.
- **A derived edge's membership is the union of what it folds.** The aggregated
  `"N domain edges"` on a service view, and the stub edge a collapsed group
  leaves behind, both belong to every facet their constituents belong to. There
  is no authoring site for either, and without the union a folded edge would go
  dark while a folded node in the same facet lit up.
- **Repeated properties and repeated ids merge.** `facets a, b` and two separate
  `facets` lines are the same thing, and naming the same id twice is idempotent,
  not an error. `karasu fmt` canonicalizes them to one comma-separated line.
- **An element may belong to any number of facets (1:N).** Multi-membership is a
  normal state — an `entity` can be both PII and in PCI scope — and never a
  diagnostic. Every declared membership is kept in the model; a view that can
  only show one at a time resolves that itself.
- **References name facet ids, never node ids.** `facets pii` resolves against
  the flat namespace of `facet` declarations, so the cross-layer addressing
  question that `boundary … contains` and `owns` have to answer simply does not
  arise here.
- **Declaration and reference may live in different files.** Both sides merge
  across imports and are validated on the merged model, so keeping the facet
  vocabulary in one file and importing it wholesale is a supported layout.
- **Typo detection is complete, not best-effort.** Because the declarations
  define the correct set, a slip between two author-defined names
  (`facets pcl` for `pii`) is caught just as reliably as a misspelt builtin —
  unlike `annotation-possible-typo` (an error), which can only compare against
  a fixed vocabulary. An undeclared facet stays a `facet-not-declared` warning.
- **Default rendering is unchanged.** Adding `facets` to an element never alters
  how the diagram is drawn; every effect of a facet is opt-in.

| Keyword  | Meaning                                                                                        | May contain                    |
| -------- | ---------------------------------------------------------------------------------------------- | ------------------------------ |
| `facet`  | A top-level declaration of an externally-defined set, with its metadata. Top level only        | `label`, `description`, `link` |
| `facets` | The facet ids an element belongs to (comma-separated; repeatable; accepted on every node kind) | —                              |

Diagnostics (see [diagnostics.md](diagnostics.md)):

- `facet-not-declared` (warning) — a `facets` reference names no declared `facet`. Checked on the merged model, so a declaration in an imported file counts.
- `duplicate-facet-id` (error) — two `facet` blocks declare the same id, in one file or across merged files. The first declaration is the one references resolve to.
- `positional-label-removed` (error) — a positional label after the facet id (`facet pii "Personal data"`). The `label` property is the only form ([ADR-19](../adr/19-required-id-label-as-property.md)).

> Related TPLs: [TPL-1503](../test-perspectives/TPL-1503-accepted-vocabulary-must-have-effect.md) — accepted vocabulary must have an effect; the overlay above is that effect. [TPL-2174](../test-perspectives/TPL-2174-opt-in-visual-layer-is-inert-when-off.md) — the overlay is opt-in, so it must emit nothing at all when no facet is selected. [TPL-907](../test-perspectives/TPL-907-cross-reference-validation.md) — `facets` is a cross-reference property, so it ships with a resolver-side validator and an unresolved warning, not parser-side acceptance alone. [TPL-2161](../test-perspectives/TPL-2161-declared-membership-not-discarded-in-derived-index.md) — the 1:N membership promised above is kept whole in the derived index and through every merge path; a view needing a single value resolves it on the view side. [TPL-2032](../test-perspectives/TPL-2032-reference-existence-validated-on-merged-space.md) — `facet-not-declared` and `duplicate-facet-id` are decided on the merged model, since declaration and reference may sit in different files. [TPL-1101](../test-perspectives/TPL-1101-round-trip-guarantee.md) — both the declaration block and the per-node `facets` property round-trip through `karasu fmt`; guards derived from `KrsFile`'s top-level arrays do not cover the per-node property. [TPL-2133](../test-perspectives/TPL-2133-parser-acceptance-documented-in-spec.md) — every kind that accepts `facets` is listed here, because the parser accepts it everywhere; edges accept it too and say so in § Property block (#2544). [TPL-1281](../test-perspectives/TPL-1281-keyword-lexical-ambiguity-fence-vs-deprecate.md) — the pull from "membership" toward "rule language" is fenced by ADR-832, linked above, rather than by renaming the keyword. [TPL-2316](../test-perspectives/TPL-2316-declarable-construct-reachable-from-reference.md) — a declarable construct must be reachable from the in-app Reference; `boundary` and `facet` were shipped and spec'd yet absent from `REFERENCE_DATA`, while `facet`'s element-side `facets` property was listed on all 14 node kinds (#2316).

## Diagram legend

A `legend` block declares color → meaning pairs that the renderer paints as a footer band below the diagram view. Use it to document what your colors, annotations, and tags signify so the rendered SVG is self-explanatory in reviews and exports.

### Top-level placement

`legend` blocks live at the top level of a `.krs` file — alongside `system`, `deploy`, and `organization`. Nesting inside any block (`system`, `service`, `domain`, `deploy`, `organization`, `team`, ...) is a parse error (`legend-not-top-level`); the parser reports it once and skips the whole nested legend block. Multiple `legend` blocks are allowed and stack vertically in declaration order on each view that contains them.

### Grammar

```
legend ::= "legend" view-scope? title? "{" entry* "}"

view-scope ::= "system" | "service" | "domain" | "deploy" | "org"
title      ::= <string-literal>
entry      ::= swatch-entry | ref-entry

swatch-entry ::= "swatch" "#" hex-digits <string-literal>
ref-entry    ::= "ref" ref-target <string-literal>

ref-target ::= "@" identifier      ; annotation
             | "[" identifier "]"  ; tag
             | "." identifier      ; class (forward-compat; always unresolved today)
             | "#" identifier      ; node id
             | identifier          ; node-kind type
```

### View scope

The scope vocabulary mixes view types (`system` / `deploy` / `org`) and logical drill-down depths (`service` / `domain`). Matching is **exact** — each rendered level shows only the legends declared for precisely that scope, with no cross-depth stacking (a `legend system` block does not follow you into a service drill-down, and a `legend service` block never appears at the top level).

| `<view-scope>` | Where the legend appears                           |
| -------------- | -------------------------------------------------- |
| omitted        | the top level of the system, deploy, and org views |
| `system`       | the top level of the system view only              |
| `service`      | drill-down views whose root is a `service` only    |
| `domain`       | drill-down views whose root is a `domain` only     |
| `deploy`       | deploy view only                                   |
| `org`          | org view only                                      |

Drill-down levels rooted at a node with no scope keyword of its own (for example a system frame or a usecase) render no legend. In the all-layers view, each stacked level band carries the legends for its own depth scope directly below the band. Legends on drill-down levels are opt-in: a file that only uses the pre-existing scopes (omitted / `system` / `deploy` / `org`) renders no legend below the top level.

### Example

```krs
system ECPlatform {
  service ECommerce { label "EC Site" }
  service Payment [external] { label "Payment" }
  service Legacy @deprecated { label "Legacy" }
}

deploy Production {
  oci "ec-api" { realizes ECommerce }
}

// Shown on every view.
legend "Owner team" {
  swatch #2563EB "Team Backend"
  swatch #16A34A "Team Frontend"
  swatch #DC2626 "Third-party"

  ref @deprecated "Deprecated"   // color from .krs.style
  ref [external]  "External"
  ref service     "Service"
  ref #ECommerce  "EC site"
}

// Deploy-only legend.
legend deploy "Hosting tier" {
  swatch #0EA5E9 "Cloud Run"
  swatch #F59E0B "On-prem"
}

// Shown only on drill-down views rooted at a domain.
legend domain "Data access" {
  swatch #3B82F6 "Read path"
  swatch #F97316 "Write path"
}
```

### Color resolution

- **`swatch`** uses the literal hex color verbatim (3, 4, 6, or 8 hex digits, with `#`).
- **`ref`** resolves through **the same `.krs.style` cascade the nodes use** — matching rules are merged per property, weakest first, ordered by specificity and then by declaration order across every sheet (the built-in sheet first, your sheets after it). The swatch takes the merged `background-color`, falling back to `badge-color`. A rule you write always outranks the built-in rule it ties on specificity, on the swatch exactly as on the card.
- A **fill-less** kind (merged `background-color: transparent`, e.g. the built-in `usecase`) is swatched with its `border-color`, because the border is what identifies it on the canvas.
- A `ref` whose target appears on at least one node in the file but has no painting style rule renders with a **neutral fallback swatch** so semantic-only annotations / tags (e.g. `[human]`, `[ai]`) still surface in the legend.
- A `ref` that matches no rule **and** no node is **dropped from the rendered footer** and surfaced in the diagnostics panel as `legend-ref-unresolved`. Authors can then either remove the entry or add a matching style rule.
- `.class` selectors are accepted by the parser for forward compatibility but always resolve as unresolved today (`.krs.style` has no class concept — see [`style.md`](style.md)).

> Related TPLs: [TPL-2234](../test-perspectives/TPL-2234-one-entity-one-appearance-resolver.md) — the swatch and the node it stands for are one appearance, so both read one cascade implementation rather than each deriving the order (Issue #2445).

### Labels are not localized

Legend labels are author-supplied strings, treated the same way as `name` and `label` properties on regular nodes — the renderer embeds them verbatim into the SVG and the app's i18n layer does **not** translate them. See [`i18n.md`](i18n.md) for the exemption list.

### Sample file

`examples/en/feature-samples/legend.krs` exercises every primitive in one self-contained file (paste into the app to try).

### What's not in v1

The following are deferred (see [`docs/adr/833-diagram-legend-syntax.md`](../adr/833-diagram-legend-syntax.md) for rationale):

- Shape / icon / pattern legends (only color today).
- Interactive legends (click to filter, etc.).
- Node-targeted legends (`legend #OrderService "..."`) — depth scopes cover the common case; per-node targeting waits for observed demand (Issue #1513).
- Auto-generation from used annotations / tags.
- Rendering on diff views (`compileSystemDiff` / `compileDeployDiff`) and on org focused-team / icon-mode return paths.

> **Related TPLs**:
>
> - [TPL-1223](../test-perspectives/TPL-1223-scoped-glance-drill-down.md) — scoped glance: each drill-down level shows only its own vocabulary (exact-match legend switching applies this to legends)
> - [TPL-219](../test-perspectives/TPL-219-parallel-function-parity.md) — top-level / drill-down / all-layers render paths must carry the same legend options
> - [TPL-1296](../test-perspectives/TPL-1296-spec-doc-reference-data-sync.md) — the view-scope vocabulary here must stay in sync with the built-in reference data

---

## Drill-down and external file references

Write with inline nesting first, then extract into separate files as things grow.

```krs
// Inline nesting (basic form)
system ECPlatform {
  label "EC Platform"
  service ECommerce {
    label "EC Site"
    domain Order { label "Orders" }
  }
}

// After extracting to an external file
import { ECommerce } from "ecommerce.krs"

system ECPlatform {
  label "EC Platform"
  service ECommerce
  service Payment [external] {
    label "Payment Service"
  }
  ECommerce -> Payment "Process payment"
}
```

### Path syntax — reaching nodes nested inside a `system` block

Use **dotted path** form to reach a node defined deeper than the direct child of a `system` in another file:

```
import { ECPlatform.ECommerce.Order } from "./services.krs"
```

The path is a node reference path resolved by the suffix rule (see [§ Node reference path notation](#node-reference-path-notation), #2088): the entry matches every node in the imported file whose full path ends with it. A root-anchored path resolves to exactly the node it always did; a **relative suffix** (`import { ECommerce.Order }`) is also legal and resolves through the same rule. Roots are not limited to systems — a chain under a top-level `service` / `client` / `domain` / infra bucket materializes into that bucket. Every match is imported (bare-id imports have always broadcast), and a multi-match not uniform in (kind, depth) additionally draws the `import-target-ambiguous` warning listing candidate full paths.

The importer only materializes the chain it asked for: in the example above, the merged file gains a stub of `ECPlatform` with a stub of `ECommerce` whose only child is the resolved `Order` (with `Order`'s full subtree intact). Sibling domains under `ECommerce` are not auto-imported. Bring more by listing them in the same import or by wildcard-importing the whole file.

An ancestor the path goes through is a **place** for the named node, not a second declaration. When the declaration itself arrives as well, before or after, the two are one node and nothing is reported:

```krs
import { ECPlatform.ECommerce.Order } from "./services.krs"  // a place for Order
import { ECPlatform } from "./services.krs"                  // fills it: all of ECPlatform
```

At the top level, where `service` / `domain` blocks of different declarations may share an id, the path enters only the block it names: the one its own file declares, or a `service` that only declarations without content have reached. Such a `service` takes the parts of one declaration. Any other block with that id stays beside it.

> **Related TPLs**: [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md) — a path import and the declaration it goes through are one node, in either order

#### When to use path syntax

Path syntax shines when the same id appears in multiple systems — system migration is the canonical case:

```krs
// services.krs
system OrderSystemV1 {
  service OrderService { domain Legacy {} }
}
system OrderSystemV2 {
  service OrderService { domain Modern {} }
}

// migration.krs — pull only V2 without renaming
import { OrderSystemV2.OrderService } from "./services.krs"
```

Bare ids (`import { ECommerce }`) keep working — they remain the simplest form when the id is unambiguous.

A bare id that names a node **inside** a `system` goes into the `system` of that id in the importing file, whether the file declares it or any of its `import` lines brings it. Where the file has none, the import brings nothing in, and `import-target-not-placed` (warning) says so. A path brings the node together with its `system`:

```krs
// index.krs (services.krs has: system ECPlatform { service ECommerce { … } })
import { ECommerce } from "./services.krs"             // warning: no system ECPlatform here

system Backoffice {
  service Billing {}
}
```

```krs
// index.krs, with the path instead
import { ECPlatform.ECommerce } from "./services.krs"  // ECPlatform, with ECommerce in it

system Backoffice {
  service Billing {}
}
```

The order of the `import` lines does not matter (S7): there is no warning when a later line brings the `system`. An id can name several things in the file it is imported from: a node in each of two `system`s, a `system`, a top-level `service`, a deploy unit. The warning is there only when none of them has come in.

#### Failure mode

A path that resolves to nothing emits an `import-path-not-found` diagnostic. The failing segment is found by narrowing right-to-left (the suffix analogue of walking down from the root): the reported segment is the one that eliminated every candidate, and `lastResolvedId` names the neighboring segment that still had matches:

```
import { ECPlatform.NotThere.Order } from "./services.krs"
// → Import path "ECPlatform.NotThere.Order" failed at segment "NotThere" (#1):
//   no ancestor with that id above "Order"
```

---

## Multi-file import semantics

This section defines what each `import` form means when a model is split across multiple `.krs` files. Implementation: `packages/core/src/fs/import-resolver.ts`. Related ADRs: [ADR-281](../adr/281-wildcard-import-two-pass-resolution.md) (wildcard / two-pass), [ADR-292](../adr/292-directory-import.md) (directory), [ADR-412](../adr/412-named-import-toplevel-service.md) (named top-level), [ADR-927](../adr/927-import-system-nested.md) (named path syntax).

### S1. The four import forms

```krs
@import "theme.krs.style"             // (a) style import — see §"@import scope" below
import { Foo, Bar.Baz } from "p.krs"  // (b) named import — see §"Drill-down and external file references"
import "p.krs"                        // (c) whole-file import — defined in this section
import "dir/"                         // (d) directory import — defined in this section
```

(c) and (d) share the same merge rules. (d) is defined as: list all `.krs` files directly under `dir/` in alphabetical order, then process each as if it were a separate `import "..."` declaration at the same place. Sub-directories are not recursed.

### S2. Whole-file import merge rules

`import "p.krs"` brings the **fully-resolved KrsFile of `p.krs`** into the importer. "Fully-resolved" means after recursively resolving all of `p.krs`'s own imports. This resolved snapshot is computed **once per file path** and reused — the same `p.krs` reached through multiple paths yields the same content (see S5).

The importer absorbs:

- all top-level nodes (`system` / `service` / `client` / `database` / `queue` / `storage` / `legend` / `deploy` / `organization`)
- all children inside each `system` block (`user` / `client` / `service` / `domain` / `usecase` / `resource` / edges / infra)
- all stylesheets referenced via `@import` in `p.krs` (added to the cascade)

### S3. Same-id `system` blocks merge (system reopen)

When the same `system` id appears in more than one file (the importer's own file and an imported file, or two imported files), the blocks are **merged into one** rather than treated as duplicates:

- **System body properties** (`label` / `description`): the declaration in the file **closer to the import-graph root** wins. The root is `ImportResolver.resolve(entryPath)`'s `entryPath` — in practice the file currently open in the App / VS Code extension, or the file passed to `karasu render`. The resolver walks the graph bottom-up; values from deeper imports fill in only where the closer file left them unset.
  - "Closer" is the shortest import path from the root, whatever order the `import` lines come in. A value filled in from a deeper file keeps that file's distance, so a file one level down beats a value carried up from two levels down. At equal distance, the file merged first (the earlier `import`) wins. This holds for every import that brings the block: a whole-file or directory import, a named import of a whole `system` (`import { S }`), a path import through it (`import { S.A }`), and a named import of a deploy unit. A bare-id import of a child of a `system` (`import { A }`) brings the child only, not the block's properties.
  - When two files declare conflicting non-empty values, the resolver picks the closer-to-root one and emits a `system-property-conflict` warning with the chosen and ignored values, located at the declaration that lost and naming the place of the one that won.
- **Tags, annotations, `facets` and `link` lines**: the union of every declaration's, with no diagnostic. The entries of the file closer to the root come first, by the same distance and tie-break as above, and one declared twice is kept once (a `link` with the same URL and label). An annotation's parameters (`@deprecated(until: "…")`) come from the closest declaration that gives them. This holds for every import above that brings a `system` block, a path import through it included (#3809).
- **Children**: merged by id with find-or-create. Two different ids merge cleanly. When a child arrives at an id the merged system already holds, what counts is which declaration each of the two is, not how it was imported:
  - **The same declaration**, reached twice or in parts (`import { S.A.B }`, then `import { S }`): one node with everything that arrived. No diagnostic.
  - **A place** a path import made, and a declaration: the declaration fills the place. The children already there stay, and `label`, properties, edges and boundaries are the declaration's. Where the declaration is a `service` without content, `label` and `description` follow the rule below.
  - **Two declarations**: a `duplicate-node-in-system` error, and the first one stays. It does not matter which import form brings the second: the whole file, `import { S }`, `import { A }` or `import { S.A }`. A `database` / `queue` / `storage` merges instead (S4.5).
  - **Two kinds**: the same error. Siblings have unique ids whatever their kind, so a `client A` and a `service A` collide even where one has no content. A path import that goes through `A` (`import { S.A.B }`) and meets another kind there reports `A`, and `B` stays out.
  - **A `service` without content** (no children, edges or boundaries) says that the service is defined elsewhere, so it is no second declaration. Whichever side it is on, the two are one node with the children, edges, boundaries, `label` and properties of the one that has content, and the parts path imports added stay. Where the definition has no `label` or `description`, the one without content fills it. The definition's values are the ones written in it, also where a path import only went through it; a value filled in from elsewhere does not count. Its own tags and annotations win where it has any, and its facets are added to the definition's. Two of them are one node, with the tags, annotations, `label` and `description` of the first that has each, and the other properties of the first. This holds at the top level too, except that two `service` blocks that each have content, or parts, from different declarations stay side by side, even where one declaration without content is behind both.
  - **A top-level `service` named by its id** (`import { A }`) goes to the first of these that there are, once the file's other imports are merged (S7):
    1. every `system` that asks for it: one that declares `A` without content, or one that has an edge from or to `A` written directly in it, and has neither an `A` whose content was written inside a `system` nor an `A` of another kind. In the edge, a whole path from that `system` through `A`, such as `S.A.B` in `S`, counts too. A `system` goes on asking after it got a definition, so a second, different one collides there
    2. every `system` that has `A` because a path import put it there, whole or in parts, where its content was not written inside a `system`
    3. a `system` that has an `A` whose content was written inside a `system`: the two collide. An `A` without content collides with none, and goes into each
    4. a `system` that has an edge from or to an `A` of another kind: the two collide

    So a migration can fill `New.A` and leave `Legacy.A` alone, as long as no file declares `Legacy.A` without content: an annotation such as `@deprecated` goes on the `Legacy.A` that has the content. A definition that collides in several `system`s is reported once. Where there is none of these, it stays at the top level, also beside an `A` of another kind that no edge points at. An import of the whole file (`import "a.krs"`) puts it into no `system`: it stays at the top level, beside the `A` of a `system`, and `node-id-multiple-locations` reports the two, unless the `system` does not declare `A` itself and has the same definition, or its `A` is a `user` / `database` / `queue` / `storage`.

  - The children of the two meet by the same rule, at every depth. Below the system's direct children a collision is a `duplicate-node-id-parent` error on the child that collides; its siblings are still merged.
- **Edges**: union. Exact duplicates (same `from`, `to`, kind, label) are deduplicated; otherwise both are kept. `to` is the node the edge names, so `A -> B` in one file and `A -> S.B` in another are duplicates.

This is the canonical way to split a large `system` into several files. The App / CLI's notion of "the current file" naturally becomes the source of truth for top-level system metadata.

An example of where a top-level definition goes when it is named by its id. `orders.krs` declares it:

```krs
service Orders {
  domain Checkout {}
}
```

The file that imports it has two `system`s. `Shop` gets the definition, because the edge goes through `Shop.Orders`, and `Legacy` keeps its own (`node-id-multiple-locations` warns about the two):

```krs
import { Orders } from "./orders.krs"

system Shop {
  client Web {}
  Web -> Shop.Orders.Checkout
}

system Legacy {
  service Orders {
    domain Cart {}
  }
}
```

### S4. Same-id `deploy` / `organization` blocks merge

Same rules as S3, applied to `deploy.nodes` (oci / k8s / vm / …) and `organization.teams` (and members). `realizes` / `owns` relations are unioned. Of the lists S3 unions, an `organization` has only `link` lines and a `deploy` has none: neither takes tags, annotations or `facets`. `import "p.krs"` therefore brings `deploy` and `organization` content alongside `system` content — there is no separate import form for the physical / org views.

### S5. DAG re-arrival vs. true cycles

The import graph is allowed to be a **DAG**. The same file may be reached through two different import chains (entry → A → C and entry → B → C) without warning. The resolver memoizes the resolved snapshot per file path so the second arrival reuses the first arrival's result.

A `circular-import` warning is emitted only on a **true cycle** — a file is already on the _currently-being-loaded_ stack when it is requested again. Detection uses a `loading` set (path stack, push on enter / pop on exit) distinct from a `loaded` memo. The latter does not warn.

```
// DAG — no warning
index.krs:  import "admin.krs"
            import "auth.krs"
admin.krs:  import { Service } from "auth.krs"  // reaches auth.krs via admin
auth.krs:   // (no imports)

// True cycle — warning at the second arrival on a.krs
a.krs:      import "b.krs"
b.krs:      import "a.krs"   // ← circular-import warning
```

### S6. Dangling edge endpoints preserve their nodes

When an edge `A -> B` cannot resolve one of its endpoints (because the target id is not present in the merged model), the resolver:

- drops the edge and emits an `unresolved-edge-endpoint` warning naming the unresolved id and the edge's source location;
- **keeps the node on the resolved side**. A node declared in some file is part of the model regardless of whether its outbound / inbound edges resolve.

The same rule applies to `realizes` / `owns` / `handles` cross-references: the source node stays, the unresolved relation is reported.

The **physical** dot-notation references follow it too: a usecase's `resource <Infra>.<Leaf>` and an entity's `table <Infra>.<Leaf>` must name a `database` / `queue` / `storage` block, and a leaf that block declares; a usecase's `resource` may instead name a `client` and the id of one of its storages (#3794, experimental). When they do not, the usecase or entity survives and the reference is reported (`unresolved-resource-ref` / `unresolved-table-ref`, both naming which half is missing). Which target a parent id names (an infra block and a client sharing it, or two same-id clients both declaring the child) is decided on the merged model too, and reported as `resource-target-ambiguous`. Two exemptions: a resource or entity tagged `[external]` deliberately points outside the model, and — like `owns` / `contains` — a document that still has imports to resolve does not decide the question at all, since the canonical place for a shared `database` block is the imported infra file of §S4.5.

An entity that carries **no** `table` mapping is a different thing entirely and is not reported here: modelling the logical side before (or without) the physical one is a supported state. Whether the physical layer is as complete as its declarations imply is a _measurement_, answered by `karasu coverage`, not a diagnostic.

### S4.5. Same-id infra reopen (`database` / `queue` / `storage`)

The same rules as S3 apply when the same `database`, `queue`, or `storage` id is declared in more than one file (or in more than one `system` block within one file's import graph):

- **Tags, annotations, `facets` and `link` lines**: the union of every declaration's, as in S3: the closer file's first, one declared twice kept once, and an annotation's parameters from the closest declaration that gives them (#4234). A facet a second file puts the block in is not dropped.
- **Body properties** (`label`, `description`): the declaration in the file closer to the root wins, by S3's distance and tie-break, and a value it leaves unset is filled in from a deeper file. At equal distance, a block inside a `system` that is named by its id (`import { UserDB }`) gives way to one that another import form brings, whichever line is first, since it is merged after them (S7). This also holds for a path import through the block (`import { UserDB.users }`), which brings what its declaration says of the block itself. Unlike S3 (which warns on conflicting non-empty `label`/`description`), infra body conflicts emit no diagnostic — the intentional asymmetry: shared infra is more often refactored across files than `system`, and a property warning would be noise during a migration.
- **Children** (`table` declarations and other leaves): merged by id with find-or-create. DAG re-arrival (same node instance reached via two import paths) dedups silently. Two **different** declarations with the same `(id, kind)` — e.g. `table users { ... cols A ... }` in one file and `table users { ... cols B ... }` in another — keep the first one and drop the second; an `infra-leaf-redeclared-silently` **info** diagnostic surfaces the dropped declaration so the loss is visible without blocking the build.
- **Diagnostic**: an `infra-redeclared-across-files` **info** diagnostic surfaces the fact that the infra was declared in multiple places — listing the id and kind — without prescribing how to fix it. One declaration that arrives in parts (`import { UserDB.users }`, then the whole file) is not a redeclaration. It does not matter whether the second declaration comes with its whole file or is named, also inside a `system` (`import { Shop.UserDB }`).

The info register (distinct from `warning`) is intentional: karasu visualizes shared infrastructure (one `database` written to by multiple services across files) but does not refuse to model it. The wording is fact-first; whether the sharing is a smell depends on the project's style and is left to its documentation. See the canonical pattern below.

#### Canonical pattern — dedicated infra file

The recommended way to share `database` / `queue` / `storage` declarations across slices is to put them in a dedicated infra file and `import "infra.krs"` from each slice that uses them. Because of S2's per-file memoization and S5's DAG handling, the infra file is resolved once and reused from every importer:

```krs
// infra.krs
system Blog {
  database ArticleDB { table articles }
}

// reader.krs
import "infra.krs"
system Blog {
  service ArticleDelivery {
    domain Delivery {
      usecase ReadArticle { resource ArticleDB.articles }
    }
  }
}

// editor.krs
import "infra.krs"
system Blog {
  service Authoring {
    domain Publish {
      usecase Publish { resource ArticleDB.articles }
    }
  }
}
```

No `infra-redeclared-across-files` diagnostic fires for this pattern — each infra id is declared exactly once in `infra.krs`; the other slices only reference it via `resource` paths. The diagnostic surfaces only when the **same `database UserDB { ... }`** declaration appears literally in two files, which is the fallback the resolver accepts but does not encourage.

### S7. Deterministic order

`mergedFile` order is determined by:

1. import declarations are processed in source order within each file, except that a bare-id entry (`import { A }`) that names a node inside a `system`, or a top-level `service`, waits until the file's other imports are merged. Then the nodes inside a `system` are placed, in source order, and after them the top-level `service`s, in source order;
2. directory imports expand to file names in alphabetical order;
3. nodes are inserted into merged collections on first encounter (later merges only mutate existing entries via find-or-create).

The same project always produces the same merged AST.

So where a bare-id import puts its node does not depend on where its line is: a `system`, or an edge that asks for the node, can come from a later line. Where the node collides with one that another import form brings, the other one stays.

Swapping `import` lines can change the order of the merged nodes and, where two declarations collide, which of them stays. It does not change whether something collides. Where nothing does, the nodes are the same in every order, and so are the codes and ids of the diagnostics; how many times one is reported can differ. The exception is which `label`, other properties, tags, facets and boundaries a block shows when several declarations are behind it and the rules above do not say whose, or say the first (at the same distance from the entry, or among declarations without content), and with it the diagnostics about those, such as `system-property-conflict` and `contains-target-not-found` (#3809, #4070).

> **Related TPLs**:
>
> - [TPL-1381](../test-perspectives/TPL-1381-import-dag-not-cycle.md) — DAG re-arrival is not a cycle (S5)
> - [TPL-1383](../test-perspectives/TPL-1383-whole-file-import-completeness.md) — whole-file import preserves all top-level and nested nodes (S2)
> - [TPL-2168](../test-perspectives/TPL-2168-system-reopen-merge.md) — reopened `system` merges children, root entry wins for properties (S3)
> - [TPL-2169](../test-perspectives/TPL-2169-deploy-org-wildcard-propagation.md) — `deploy` / `organization` propagate through whole-file import (S4)
> - [TPL-2170](../test-perspectives/TPL-2170-dangling-edge-preserves-node.md) — unresolved edge endpoint does not drop the surviving node (S6)
> - [TPL-907](../test-perspectives/TPL-907-cross-reference-validation.md) — every cross-reference form, including the physical `resource` / `table` dot-notation, carries resolver-side validation and an unresolved warning (S6)
> - [TPL-1385](../test-perspectives/TPL-1385-infra-redeclared-across-files.md) — same-id `database` / `queue` / `storage` reopens union-merge with an info diagnostic (S4.5)
> - [TPL-3847](../test-perspectives/TPL-3847-merge-does-not-write-into-shared-cached-result.md) — a reopened `system`, `deploy`, `organization` or infra block, or a path import into an imported node, changes only the importing file, not what other imports of the same file see (S2 / S3 / S4 / S4.5 / S5, § Path syntax)
> - [TPL-4048](../test-perspectives/TPL-4048-import-order-and-form-do-not-lose-nodes.md) — no import form or order drops a node without a diagnostic, or draws one declaration twice in one place, except a top-level `service` without content that is behind two definitions (S3 / S5 / S7, § Path syntax)
> - [TPL-4106](../test-perspectives/TPL-4106-per-place-value-not-on-shared-object.md) — a definition that an import puts into several systems draws or reports each of its edges in every one of them, as it would in one system alone, not only in the last (S2)

---

## @import scope

- Applies to the entire file (global scope).
- Must be written at the top of the file.
- The path is relative to the file that declares it, the same as an `import` path. A file finds its sheets in the same place whether it is opened directly or imported from another directory.
- A sheet that several files in one import graph `@import` is loaded once, at its first position in merge order: a file's own `@import`s come before those of the files it imports, which follow in the order of its `import` lines. A sheet cannot `@import`, so a style import never forms a cycle.
- When the same selector is defined in multiple files, the last one wins (a warning is emitted).

> Related TPLs: [TPL-1381](../test-perspectives/TPL-1381-import-dag-not-cycle.md) — a sheet reached a second time is a DAG re-arrival, not a cycle. [TPL-1383](../test-perspectives/TPL-1383-whole-file-import-completeness.md) — the `@import` an imported file holds enters the cascade, resolved beside that file.

---

## Property requirement and omission rules

All properties are optional. When omitted, a warning is emitted rather than an error.
This policy exists to tolerate a "not yet decided" state while iterating on the design.

| Property               | Behavior when omitted                                                                              |
| ---------------------- | -------------------------------------------------------------------------------------------------- |
| `runtime`              | `⚠ runtime is not specified` warning                                                               |
| `realizes`             | `⚠ realizes is not specified` warning (directly tied to the raison d'être of the physical diagram) |
| `schedule`             | Treated as one-shot execution (no warning)                                                         |
| `image` (oci only)     | Optional. Displayed on the diagram when specified                                                  |
| `type` (artifact only) | Optional. Displayed on the diagram when specified                                                  |

---

## Domain dispersal

If the same `domain id` appears in multiple `service` blocks within the same `system`, the tool emits an **informational** `domain-dispersal` diagnostic (info register, not an error). The diagram still renders.

```
ℹ domain "Order" appears under multiple services
  - ECommerce
  - Legacy
  DDD sometimes calls cross-service domain reuse a cohesion smell
```

This follows karasu's "visualize, don't prescribe" stance (see `docs/concepts.md` — "What karasu visualizes vs. what it doesn't prescribe"): a domain shared across services is a structural fact karasu draws truthfully and surfaces, leaving the cohesion judgment to the reader. Compilation is never refused on this ground.

Domain edges (`Billing -> Contract`) are resolved by domain ID. When the same ID is dispersed, navigation (the `nodePathIndex`) keeps the **first occurrence**; the higher-priority entry wins when one side carries a migration annotation (see "Deprecated domain migration").

**Detection scope**: per `system` block.
The same `domain` name across different `system` blocks is treated as intentionally independent parallel modeling and produces no diagnostic.

**Detection key**: the `id` of the `domain`. The `label` (display name) is not used for detection.

> Related TPLs: TPL-1386 — `Diagnostic register reflects "fact vs. style"`
