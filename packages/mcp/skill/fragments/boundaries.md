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
