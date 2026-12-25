---
"karasu": minor
"karasu-skills": minor
---

`karasu reference [topic]` prints the karasu docs that match the CLI you have installed (#3015). The topics are `syntax`, `notation-cookbook`, `tags-annotations`, `diagnostics` and `style`; without a topic, it lists them.

The `karasu-author` and `reverse-architecture` skills now read the docs from this command and no longer carry their own copies, so a skill you have not updated in a while still follows the grammar your karasu accepts. They need this version of karasu or later, and say so when yours is older.

Both skills also say to read the longer docs to the end, and `reverse-architecture` says which tables `karasu translate --from db` folds into their parent, and that `--granularity table` declares every table.
