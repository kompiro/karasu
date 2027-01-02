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
