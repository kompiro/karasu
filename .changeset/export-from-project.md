---
"@karasu-tools/core": minor
"karasu": patch
"karasu-vscode": patch
---

The drill-down and all-diagrams exports, Open All Views and Show All Layers now show the whole project, as the preview does. They were made from the one file on screen, so they left out what it imports, and in the app said "No diagram" while a `.krs.style` or an `.svg` file was open. For hosts that embed `@karasu-tools/core`: `loadProjectBundles()` reads a project once and builds these SVGs on request (#4564).
