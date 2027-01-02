For one domain at a time, **read its source again, the files and not only the
names**, and write one `domain` block with everything inside it:

```krs
domain Lending {
  label "Lending"
  description "src/api/loans, src/api/holds"
  Lending -> Catalog {
    label "looks up copies"
    description "findCopy() in src/api/loans/checkout.ts"
  }

  usecase BorrowCopy {
    label "Borrow a copy"
    description "POST /loans: refuses when the member has 10 loans or an unpaid fine"
    resource LibraryDb.loans { operations create, read }
    resource LibraryDb.copies { operations read }
    resource Jobs.Reminder { operations enqueue:create }
  }
  usecase KeepDraft {
    label "Keep an unsent request"
    description "useDraft(): saves the form on every change"
    resource WebApp.Draft { operations save:update, load:read }
  }

  entity Loan {
    label "Loan"
    description "One copy lent to one member until a due date"
    table LibraryDb.loans
    Loan -> Catalog.Copy "lends"
    Loan -> DueDate "ends on"
  }
  entity DueDate {
    label "Due date"
    description "Computed from the member's class; not stored"
  }
}
```

**usecase**: an operation the domain performs for a caller, such as a route, a
command, a screen action or a public function of a library.

- Go through the whole public surface: every route file, command table, exported
  entry point and screen of the domain. A helper that only other code of the
  domain calls is not a usecase.
- The `description` says what a reader cannot guess from the label: the entry
  point, and the rule or limit that matters.

**resource**: a store the usecase really touches.

- `resource <StoreId>.<ItemId>`, declared in the outline. Add a store you find
  only now to the outline first.
- `operations` is a comma-separated list of `create`, `read`, `update` and
  `delete`. Keep the source's own verb with its meaning: `list:read`,
  `enqueue:create`. Put plain verbs before those, and give each of the four only
  once: `list:read, read` warns.
- Write it also when another domain owns the table.
- Pure computation has no resource. Do not invent one. The domains of a library
  usually have none, and their usecases are its exported functions, grouped by
  what a caller wants from them.

**entity**: a noun the domain is about, with its relations and no attributes.

- A concept that lives only in memory counts (a parsed document, a session, a
  diff). A usecase's input and output, and its states, often name one.
- `table <StoreId>.<ItemId>` only when the entity is that stored record. One
  per entity, and only in the domain that owns it. It cannot name client storage.
- Write each relation once, inside the entity that holds the reference, starting
  at that entity. An entity with no relation at all is suspicious.
- Name an entity of another domain as `DomainId.EntityId`. The bare id is
  dropped.

**Edges between domains**: when the code calls another domain, or an entity
refers to one there, write `Self -> Other` in the domain block. Keep the label
to a few words, and put function names and files in the edge's `description`.
A call to an outside service is an edge of the `service`, in the outline.
