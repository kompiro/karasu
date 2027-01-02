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
