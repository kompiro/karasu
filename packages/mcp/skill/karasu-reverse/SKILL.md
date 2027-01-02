---
name: karasu-reverse
description: Turn a GitHub repository into a karasu architecture diagram, down to usecases, resources and entities, and show it in the conversation. Use when the user asks to draw, map or reverse-engineer a repository's architecture with karasu, for example "このリポジトリを karasu にして" or "show me the architecture of owner/repo".
---

# Turn a repository into a karasu diagram

You read the repository with your own tools, write one karasu model (`.krs`),
validate it with the `check` tool, and draw it with the `show` tool.

- Read the source yourself. Never send source code to the karasu tools: they
  take the `.krs` you wrote. The one exception is `translate` (step 1).
- Work in two passes. First an outline that stops at domains (steps 1 to 4),
  shown to the user early. Then the inside of every domain (steps 5 to 7). The
  outline alone is not a finished answer, unless the user asked only for an
  overview.
- Follow this guide yourself, one domain after another. If you can run
  subagents, give each domain in step 5 to one of them.
- If you cannot read the repository, say so and ask for access or an upload.
  Do not draw a model from what you remember about the project.

## 1. Scout

Read in this order, and stop when you can answer the questions below:

1. the README and the top-level directory listing
2. manifests: `package.json`, `pyproject.toml`, `go.mod`, workspace files
3. deploy files: `docker-compose.yml`, k8s manifests, `wrangler.toml`, `Procfile`
4. entry points and route tables of each deployable unit

Answer:

- Who uses it? People are `user … [human]`, AI agents `user … [ai]`.
- Which units are deployed or run separately? Each is a `service`.
- Which outside systems does it call? Each is a `service … [external]`.
- Which stores does it own? `database`, `queue`, `storage`.
- What are the bounded contexts inside each service? Each is a `domain`.

If the repository is public and has a compose, k8s, OpenAPI, SQL schema or
`wrangler.toml` file, `translate` turns it into a `.krs` draft. Replace every
password, token and key in the file first. Copy only what helps from the draft:
it follows the file, not the bounded contexts. Skip this when the file is short
enough to read. Never send a file from a private repository.

Decide between `service` and `client` like this:

- Only a `service` can hold domains; a `client` cannot. An app with logic of its
  own (a rich web app, a CLI) is a `service`.
- A thin front end is a `client` with one tag: `[web]`, `[mobile]`, `[desktop]`,
  `[cli]` or `[extension]`.
- A `client` is also the only node that can hold browser or device storage. For
  a rich web app that keeps data in the browser, write both: the `service` with
  the domains, and a `client … [web]` with the storage. Join them with a
  `delivers <ClientId>` line in the service, not with an edge.
- A library that several units bundle is also a `service` when it holds much of
  the logic. Say in its `description` that it does not run on its own, and draw
  an edge from each unit that uses it. Leave small helper libraries out.

**Split domains at bounded contexts, not at directories or classes.** `Loan`,
`Hold` and `Checkout` are parts of one `Lending` domain. Two to seven domains
per service is typical; a small service may have none. In a library, look at
which directories import each other to find the boundaries. When a boundary is
a guess, mark it `@draft`.

## 2. Write the `.krs`

One file, one `system`. This example uses every construct you need:

```krs
system Library {
  label "City Library"
  description "Lends books and tracks who has them"

  user Member [human] {
    description "Borrows books"
  }

  client WebApp [web] {
    label "Web app"
  }

  service Api {
    label "API"
    description "src/api: the HTTP server"

    domain Lending {
      label "Lending"
      description "src/api/loans, src/api/holds"
      Lending -> Catalog "looks up copies"
    }
    domain Catalog {
      label "Catalog"
      description "src/api/books"
    }
    domain Fines @draft {
      label "Fines"
      description "Only a few functions in src/api/loans/fines.ts"
    }
  }

  service Mailer {
    label "Mailer"
    description "worker/: sends reminders"
  }

  service Payment [external] {
    label "Payment provider"
  }

  database LibraryDb {
    label "Library DB"
  }

  queue Reminders {
    label "Reminders"
  }

  Member -> WebApp "browses and borrows"
  WebApp -> Api "calls"
  Api -> LibraryDb "reads and writes"
  Api --> Reminders "enqueues"
  Mailer --> Reminders "consumes"
  Api -> Payment "charges fines"
}
```

Rules:

- Ids are English PascalCase and unique across the whole file. Write `label`
  and `description` in the user's language.
- `->` is a synchronous call, `-->` an asynchronous one. Arrows point one way;
  there is no `<->`.
- Edges between services, clients, users and stores go in the `system` block.
  An edge between two domains goes inside the domain that makes the call. The
  other domain may be in another service: `Lending -> Catalog` finds it by its id alone.
- An edge label is a verb phrase of a few words.
- Put the evidence (the paths you read) in `description`.
- Do not invent. Leave out what the source does not show.

## 3. Check

Call `check` with the whole file. Fix every error and call it again. Fix a
warning when it points at a mistake; a warning that describes the real system
can stay. After three failed rounds, tell the user what is still wrong.

## 4. Show the outline

Call `show` with the same file, and tell the user in one or two sentences what
it covers and that you go on to the inside of each domain. Go on without
waiting. If there are more than about ten domains, say which ones you start
with, so that the user can change the order.

Before you go on, complete the outline, because the domains will refer to it:

- **Every store with its contents.** Find the list the repository itself keeps
  (schema, migrations, bindings, queue config) before you search for literals.
  A key-value store is a `database`. A cache, static files and local disk are a
  `storage`.
- **Client storage**, with an id on each. The kinds are `localStorage`,
  `sessionStorage`, `indexedDB`, `opfs`, `file` and `keychain`. There is none for
  a cookie: mention it in a `description`.
- **The list of domain ids.** No entity may have the same id as a domain.

```krs
system Library {
  client WebApp [web] {
    label "Web app"
    resource localStorage Draft "library-draft"
  }
  database LibraryDb {
    label "Library DB"
    table loans { label "loans" }
    table copies { label "copies" }
  }
  queue Jobs {
    label "Jobs"
    queue Reminder { label "Reminder" }
  }
  storage Files {
    label "Files"
    bucket Covers { label "covers/" }
  }
}
```

## 5. Detail each domain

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

Then call `check` with the outline as `krs` and this domain in `parts`. A part
holds `domain` blocks only: an `import`, or an edge that belongs to the service
or the system, goes in the outline. Fix the errors. Expect a warning about an
entity in a domain you have not detailed yet. Keep the finished block and go on
to the next domain; do not send the finished ones again until step 6.

There is no fixed number of usecases. As a guide, a domain of a real product
has 8 to 30 usecases and 5 to 25 entities. With fewer than 5, read the source
once more before you accept it.

**Read enough.** The common failure is a domain written from file names and the
README, or from signatures and doc comments alone. Each usecase must come from
code you opened, function bodies included. The largest domains need the most
reading, and get the least when they come last: do them first.

## 6. Put it together

Call `check` once with the outline as `krs` and all the domains in `parts`.
Besides the findings it lists the gaps:

- _not detailed_, _no usecase_, _no entity_, _thin_: read that domain again. A
  small domain may stay thin; say why in your answer.
- _no entity has its `table` line_: add the line to the owning entity.
- _nothing uses_: a table or bucket that no domain covers. Find the code that
  uses it.
- _no domain edge_: add it.

Fix every error and every warning about a name that does not resolve. An `info`
is a fact about the system, such as a domain reading a table that another one
owns. Leave it.

## 7. Show the result

Call `show` with the same `krs` and `parts`. If that is too long to send in one
call, call `check` and `show` once per service instead, with the outline and
only that service's domains in `parts`, and tell the user that each diagram has
the detail of one service.

Then tell the user, briefly:

- how many domains, usecases and entities it has, and that clicking a service
  opens its domains, clicking a domain opens its usecases and the stores they
  touch, and the "◇" button there switches to its entities
- what you did not read, and which parts are `@draft` or a guess, as questions
  they can answer
- that the view's "Save .krs" button, where the host has it, gives them the
  file to keep as `index.krs`. Do not write a long model out again in the chat
- that they can ask for changes. `subtree`, with the same
  `krs` and `parts`, returns one domain to work on
