---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

An edge that names another block as its source is an error in a `service` or `domain`, and no longer counts as a team dependency. One in a `domain` no longer gives an arrow between two services or a ghost domain either. It used to, when its target was a domain of another service, and the app's draw.io export showed both (#4142).
