---
"@karasu-tools/core": patch
"karasu": patch
---

Exported SVGs (`karasu render`, and the app's all-layers and all-views output) now draw the systems that have content when the first `system` in the file is empty. They used to say "No diagram" while the live view drew the later system (#4354).
