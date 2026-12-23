---
"@karasu-tools/core": minor
"karasu": minor
"karasu-skills": minor
---

A label written on a later line than its edge's target, or than its `link`'s URL, is now the error `label-on-later-line` (KRS120, #3766). It used to be read as the label without a word, a form the spec never described:

```
a -> b
  "calls"
```

Write the label on the line where the target (or the URL) ends: `a -> b "calls"`. `karasu fmt` does this for you, but only before you upgrade, because it refuses a file that has an error. While the error stands, no new diagram is drawn. The spec now says which parts of a statement may continue on a later line; every other form that was accepted still is. The language version stays 2.0.

A `capability` with no name is now reported as `expected-id-after` and left out of the model, where it used to take the next word or brace as its name. An `operations read:` with no CRUD word, and a client `resource` with no storage kind, no longer take the source of the edge on the next line as the missing word.
