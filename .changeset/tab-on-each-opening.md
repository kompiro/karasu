---
"karasu": patch
"karasu-vscode": patch
---

The app no longer lands on an empty tab when it opens a file (#4289). A file with a `system` opens on the System tab even right after an organization-only or deploy-only file, and an organization-only or deploy-only file opens on its own tab every time it is opened, not only the first time. Going Back from such a file no longer stops at its empty System tab.
