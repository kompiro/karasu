---
"@karasu-tools/core": patch
"karasu": patch
---

`karasu render index.krs | svgo -` keeps the diagram working with svgo's default settings (#4286). The pass used to delete the target of every link, so tabs, cards and Back buttons did nothing, to leave a diagram with a single level empty, and to take the colours off the tab bar. Each link in the SVG now carries `xlink:href` beside `href`, which makes the file up to about 4% larger before optimization. Without svgo it looks the same as before.
