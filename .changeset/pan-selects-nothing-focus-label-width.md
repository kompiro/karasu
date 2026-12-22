---
"@karasu-tools/core": patch
"karasu": patch
"karasu-vscode": patch
---

Dragging the diagram from a card no longer selects the card's text (#4060). The node's detail panel and the Relations canvas keep their text selectable. On the Relations canvas, a long label now wraps before it reaches the next card, in Japanese as in English (#4087). `estimateTextWidth` takes an optional width for a CJK character.
