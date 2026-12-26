---
id: AT-1911
title: cross-domain ghost entities in the entity view
type: acceptance-test
issue: "#1911"
date: 2026-07-14
---

## Overview

Verify that the per-domain **entity view** surfaces **cross-domain relations**:
a relation whose target is a **qualified `DomainId.EntityId`** reference draws the
foreign entity as a muted **ghost** node (both outgoing and incoming), while
intra-domain relations and bare cross-domain references behave as before.

Scope: PR 2b-2, core only. Reuses the existing layout-node ghost mechanism
(`layoutNode.ghost` → muted `ghost-nodes` group at `GHOST_OPACITY`), mirroring
`ghostDomains` (ADR-460). No renderer or app change.

## Design

Entity ids are only *warning*-level unique (`entity-anchor-collision`), so a bare
id cannot disambiguate a foreign entity. Cross-domain relations therefore use a
qualified `DomainId.EntityId` target, or a longer path where two services
declare the same domain id. See
`docs/spec/syntax.md` § entity relations and TPL-1936.

`Order` below relates to one entity by the qualified form and to two by a longer path:

```krs
system Shop {
  service Sales {
    domain Ordering {
      entity Order {
        Order -> Catalog.Product "contains"
        Order -> Shop.Web.Account.User "placed by"
        Order -> Shop.Back.Account.User "handled by"
      }
    }
    domain Catalog { entity Product {} }
  }
  service Web {
    domain Account { entity User { label "Customer" } }
  }
  service Back {
    domain Account { entity User { label "Staff" } }
  }
}
```

## Acceptance Criteria

### Outgoing cross-domain relation → ghost

> ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `cross-domain ghost entities (#1911)` › `surfaces an outgoing qualified reference as a ghost, keyed DomainId.EntityId`

- [ ] `Order -> Customers.Customer` surfaces `Customer` in `slice.ghostEntities`,
      keyed `Customers.Customer`, sub-labelled with its owning domain
- [ ] The foreign entity is **not** in `childNodes`
- [ ] The edge is in `ghostEntityEdges`, normalized (`Order->Customers.Customer`)

### Incoming cross-domain relation → ghost

> ✅ Automated — same describe › `surfaces an incoming qualified reference (foreign entity → this domain) as a ghost`

- [ ] Drilling into the target domain surfaces the referencing foreign entity as a ghost
- [ ] The incoming edge is normalized (foreign endpoint qualified, local endpoint bare)

### Dedup across directions

> ✅ Automated — same describe › `dedups a foreign entity referenced in both directions into one ghost`

- [ ] A foreign entity referenced both outgoing and incoming appears once in `ghostEntities`; both edges are kept

### Bare / non-entity references are not ghosted

> ✅ Automated — same describe › `does not ghost a qualified reference to a resource / unknown target` and `extractEntityView (#1870)` › `drops a bare cross-domain relation (only qualified DomainId.EntityId is a ghost)`

- [ ] A bare cross-domain reference (`Order -> Customer`) is dropped, not ghosted
- [ ] A qualified reference to a resource / unknown target (`Order -> OrderDB.orders`) is dropped
- [ ] A qualified reference to a local entity (`Order -> ThisDomain.LineItem`) is an intra-domain edge

### Rendering — muted ghost

> ✅ Automated — `packages/core/src/renderer/drill-down-svg.test.ts` › `renderEntityView (#1907)` › `renders a cross-domain foreign entity as a muted ghost (#1911)`

- [ ] `renderEntityView` output draws the foreign entity (`data-node-id="Customers.Customer"`)
      inside `<g class="ghost-nodes" opacity="0.3">` (layout-node-flag muting, not tag/style)

### Two foreign entities whose short names are equal (#3490)

- [ ] Where `domain D { entity c }` is declared in two services, each `c` is its own
      ghost: the first keeps the key `D.c`, the second takes in its service (`Y.D.c`),
      and the two are not grouped as one domain

  > ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `two foreign entities whose short names are equal (#3490)` › `draws both, each in the frame of its own domain`

- [ ] A top-level `domain D`, which has no service, is told apart from the `domain D` of a service

  > ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `two foreign entities whose short names are equal (#3490)` › `draws both when one of the domains is top-level`

- [ ] Each relation, outgoing or incoming, ends at the ghost of the entity it names

  > ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `two foreign entities whose short names are equal (#3490)` › `joins each relation, in both directions, to the entity it names`

- [ ] Where the domains of two services have one label (or, without a label, one id) and the
      services have different ones, the line under each ghost puts the service first: `(Web › Account)` and `(Back › Account)`
      in the model above. It does so whether or not the entities have labels of their own.
      A frame around several ghosts of one domain has the same text as its title

  > ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `two foreign entities whose short names are equal (#3490)` › `puts the service in front of the domain, by label or else by id` / `goes by the label of the domain, whatever its id`

- [ ] The same holds for a ghost whose domain has the label of the viewed domain: in the view
      of `Web.Account`, the `User` of `Back.Account` says `(Back › Account)`

  > ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `two foreign entities whose short names are equal (#3490)` › `names the service where the viewed domain has the label of the ghost's`

- [ ] A top-level domain has no service: its line is its label alone (`(D)` beside `(X › D)`),
      and the internal `__unassigned__` never appears there

  > ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `two foreign entities whose short names are equal (#3490)` › `keeps the bare label for a top-level domain, and never names the internal system`

- [ ] Two domains that share a label keep it alone where the label of their service is the same
      too (one service, or two of one label) and no third domain of that label is in another,
      because the service would not tell them apart

  > ✅ Automated — `packages/core/src/view/view-extract.test.ts` › `two foreign entities whose short names are equal (#3490)` › `leaves the domain alone where the service would not tell the two apart` / `does the same for two services of one label, until a third one differs`

- [ ] In a diagram shown at half its size or larger, a line longer than its card does not run
      into the line of the next card, and the title of a frame stays inside the frame. Below
      that, a font that rounds its glyphs to whole pixels of the screen can draw them wider

  > ✅ Automated — `packages/core/src/renderer/ghost-band.test.ts` › `keeps the lines under neighbouring cards apart, centred under their cards` / `makes a frame as wide as its title, with its cards in the middle`
  > ✅ Automated — `packages/e2e/tests/at-1911-ghost-label-widths.spec.ts` › `the lines and the frame titles that name a service fit, as drawn (English)` / `the lines and the frame titles that name a service fit, as drawn (Japanese)`

### Manual verification

> manual / visual review — open a `.krs` with `Order -> Customers.Customer`, drill
> into the Ordering domain, toggle **◇ Entities**, and confirm `Customer` renders
> faded below the local entities with its domain shown as a sub-label, and the
> relation edge connects to it.
