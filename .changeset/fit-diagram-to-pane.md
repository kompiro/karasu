---
"karasu": minor
"karasu-vscode": minor
---

The preview (`karasu serve`, and the diagram in VS Code) opens a diagram with all of it inside the pane (#3883). A diagram taller than the pane used to be fitted to its width only, with the top and bottom cut off. **⤢ Fit** in the toolbar, or `Shift+1` outside VS Code, goes back to the whole diagram after zooming or panning. The wheel now zooms around the cursor, up to five times the natural size, and a redraw of the same diagram (a collapse, a group by, an edit) keeps the size it was zoomed to. **⇄ Relations** no longer covers a card drawn smaller than itself, and stays inside the pane on a card larger than it.
