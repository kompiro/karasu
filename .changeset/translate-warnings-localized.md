---
"@karasu-tools/core": minor
"karasu": minor
---

`karasu translate` warnings follow the display language (#3280): the CLI and the app's Translate dialog show them in Japanese in a Japanese locale. The English text is unchanged.

In `@karasu-tools/core`, `TranslateResult.warnings` and `TranslatorContext.onWarning` now carry `{ code, params }` (`TranslateWarning`) instead of an English string.
