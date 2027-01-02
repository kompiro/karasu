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

<!-- include: scout -->

If the repository is public and has a compose, k8s, OpenAPI, SQL schema or
`wrangler.toml` file, `translate` turns it into a `.krs` draft. Replace every
password, token and key in the file first. Copy only what helps from the draft:
it follows the file, not the bounded contexts. Skip this when the file is short
enough to read. Never send a file from a private repository.

<!-- include: boundaries -->

## 2. Write the `.krs`

<!-- include: outline -->

## 3. Check

Call `check` with the whole file. Fix every error and call it again. Fix a
warning when it points at a mistake; a warning that describes the real system
can stay. After three failed rounds, tell the user what is still wrong.

## 4. Show the outline

Call `show` with the same file, and tell the user in one or two sentences what
it covers and that you go on to the inside of each domain. Go on without
waiting. If there are more than about ten domains, say which ones you start
with, so that the user can change the order.

<!-- include: stores -->

## 5. Detail each domain

<!-- include: domain -->

Then call `check` with the outline as `krs` and this domain in `parts`. A part
holds `domain` blocks only: an `import`, or an edge that belongs to the service
or the system, goes in the outline. Fix the errors. Expect a warning about an
entity in a domain you have not detailed yet. Keep the finished block and go on
to the next domain; do not send the finished ones again until step 6.

<!-- include: depth -->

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
