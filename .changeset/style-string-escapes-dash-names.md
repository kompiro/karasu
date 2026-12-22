---
"@karasu-tools/core": patch
"karasu": patch
---

`.krs.style` fixes ([#3523](https://github.com/kompiro/karasu/issues/3523), [#3430](https://github.com/kompiro/karasu/issues/3430), [#3613](https://github.com/kompiro/karasu/issues/3613)):

- A string in a style sheet now reads escapes as a `.krs` string does: `\n` is a newline (it used to read as `n`), so a quoted id copied from a model names the same element in a selector. Every other escape keeps its meaning. `karasu fmt` now writes a string value back with its escapes, where it used to write `"say \"hi\""` as `"say "hi""`.
- An unquoted value word may start with `-`, so `font-family: -apple-system, "Segoe UI", sans-serif` is accepted instead of refused. A `-` with a space after it, a lone `-` and `--` are still refused, and so is a selector that starts a word with `-`.
- The source range of a string value now ends at its closing quote.
