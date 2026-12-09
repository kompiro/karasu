---
"karasu": patch
"karasu-vscode": patch
"karasu-skills": patch
---

Remove the in-app Chat panel from the karasu app (#3978). The app that `karasu serve` and the VS Code preview bundle no longer depends on the Anthropic SDK, so its entry is gone from the bundled third-party notices. The team contact convention in the bundled `tags-annotations` reference no longer describes Chat queries; to have an AI write `.krs`, use the `karasu-author` or `reverse-architecture` skill.
