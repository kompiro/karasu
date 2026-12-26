---
"@karasu-tools/core": patch
"karasu": patch
---

The built-in `usecase` icon shows its U again. It was drawn in the card's background color, which is `transparent` for a usecase in the default style, and the `shape: url("usecase")` card of shape mode, the outline and the node details left the raw `{{fill}}` in the SVG, so all of them showed a plain disc. The U is now cut out of the disc and shows on any background (#4278).
