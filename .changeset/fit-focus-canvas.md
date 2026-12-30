---
"karasu": minor
"karasu-vscode": minor
---

The **⇄ Relations** canvas and the canvas of an edge now fit the panel they open in (#3181). The space for labels is only as wide as the longest label needs, long labels wrap at 200 px instead of 300, and a canvas that is still wider than the panel is drawn smaller, down to 75%, so that its labels stay readable. Before, a node with neighbours on both sides always opened with their cards cut off at the edges. **− Smaller**, **＋ Larger** and `Ctrl/Cmd` + wheel change the size, up to twice the full size. An edit keeps the size and the place you chose, and moving to another node or edge fits the canvas again.
