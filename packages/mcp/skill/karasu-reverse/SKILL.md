---
name: karasu-reverse
description: Turn a GitHub repository into a karasu architecture diagram, down to domains, and show it in the conversation. Use when the user asks to draw, map or reverse-engineer a repository's architecture with karasu, for example "このリポジトリを karasu にして" or "show me the architecture of owner/repo".
---

# Turn a repository into a karasu diagram

You read the repository with your own tools, write one karasu model (`.krs`),
validate it with the `check` tool, and draw it with the `show` tool.

- Read the source yourself. Never send source code to the karasu tools: they
  take the `.krs` you wrote. The one exception is `translate` (step 1).
- Stop at domains. Do not model individual functions, tables or usecases.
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

## 4. Show

Call `show` with the same file. Then tell the user, briefly:

- what the diagram covers, and that clicking a service opens its domains
- which parts are `@draft` or a guess, as questions they can answer
- that they can ask for changes: edit the `.krs`, `check`, and `show` again

If the user wants to keep the model, call `fmt` once and give them the result to
save as `index.krs` in the repository.

## 5. Go deeper, only when the user asks

To detail one domain, read its source again and add `usecase` and `entity`
blocks inside it. `subtree` returns that domain alone, so you can work on it
without the rest. A detailed domain looks like this:

```krs
domain Lending {
  label "Lending"

  usecase BorrowCopy {
    label "Borrow a copy"
  }
  entity Loan {
    label "Loan"
    Loan -> Copy "lends"
  }
  entity Copy {
    label "Copy"
  }
}
```

Then `check` and `show` the whole file. `coverage` lists the
domains that are still thin. Do not use it on a model that stops at domains.
