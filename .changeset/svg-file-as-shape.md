---
"@karasu-tools/core": minor
"karasu": minor
"karasu-vscode": minor
---

A node can have your own icon: `shape: url("./icons/payment.svg")` in a style sheet draws an SVG file of the project in the card's top-left corner. The path is relative to the sheet. The file goes into the diagram as an image, so nothing in it runs or loads, and exported SVGs and shared links carry it. A file that is missing, too large or not an SVG is reported (`style-shape-file-not-found`, `style-shape-file-unusable`); a file whose XML is broken in another way may not be, and can show as a broken image. The notation is experimental (#4501).

For hosts that embed `@karasu-tools/core`: an icon name that ends in `.svg` is now read as a path and no longer finds an icon registered under it (a name with a scheme, such as `brand:logo.svg`, still does), and `registerShape()` is deprecated, to be made private in the next breaking release. For an icon, use `registerIcon()` or an SVG file. There is no replacement for drawing an outline that follows the size of a card; if you need that, please open an issue.
