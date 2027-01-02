---
"@karasu-tools/core": minor
"karasu": minor
---

In the app, in `karasu serve` and in the VS Code preview, an entity view with 20 or more entities of other domains now opens with each frame of another domain folded to one card (#4541). Pressing a card opens that frame alone, **Expand all** opens every one, and a line to a folded card says how many relations it stands for and lists them. **Export SVG** on an entity view writes every entity, also when domains are folded on screen. The files that the CLI writes are not folded. In every entity view and drill-down view, a line from an outside card in a second row or further out now goes round the cards nearer to the diagram's frame instead of behind them.
