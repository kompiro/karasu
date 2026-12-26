---
"@karasu-tools/core": patch
"karasu": patch
---

The SVG with System / Deploy / Org tabs (`karasu render`, `karasu diff`, and the app's all-views window) now opens on the first view that has content. A model without a `system` used to open blank (#4353). The open view's tab is highlighted from the start, all three tabs fit a narrow diagram, the bottom of the diagram is no longer cut off, and an organization-only file whose teams have sub-teams still shows them after `svgo`.
