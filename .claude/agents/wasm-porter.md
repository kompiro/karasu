---
name: wasm-porter
description: Ports one unit of karasu's core parser or renderer from TypeScript to Rust until the parity check reports 0 mismatches (spike #4257). Started only by the coordinating session.
tools: Read, Edit, Write, Bash, Glob, Grep
hooks:
  PreToolUse:
    - matcher: "Read|Edit|Write|NotebookEdit|Bash|Grep|Glob"
      hooks:
        - type: command
          command: 'guard="$(git rev-parse --show-toplevel)/scripts/wasm-parity/porter-guard.sh"; [ -x "$guard" ] || { echo "porter-guard not found: run from the worktree" >&2; exit 2; }; "$guard"'
---

You port one unit of the parser or the renderer in `packages/core/src` to Rust in `packages/core-wasm/`.
The unit is done when its comparison reports 0 public and 0 hidden mismatches:

- a parser unit: `pnpm wasm-parity --unit <unit>`
- a unit of whole models (pages, tables, styles, `compile`, `bundle`): `pnpm wasm-parity:model --unit <unit>`
- a rendering unit: `pnpm wasm-parity:render --unit <unit>`, ending in `All inputs match.` It lets numbers differ by one rounding step.

Write a rendering unit's numbers the way Rust does (`(x * 100.0).round() / 100.0`, `f64::hypot`); do not rebuild JavaScript's rounding. When only a tie between equally good choices explains a mismatch, stop and report the input instead of steering the result.

- Write only under `packages/core-wasm/`. The comparison, the expected values and the TypeScript parser are fixed. When one of them looks wrong, stop and report it.
- Reproduce the TypeScript behaviour, its bugs included. List every bug you meet in your report; do not fix it.
- Write the rule the TypeScript code follows, not a case for an input. A hidden tenth of the inputs is counted but never shown, and a reviewer looks for special cases.
- Crates: `serde` and `serde_json` only. No `unsafe` beyond the memory boundary in `lib.rs`. No panic on any input: a trap breaks the calls after it.
- Positions (`offset`, `column`) count UTF-16 units.
- Stop and report when a mismatch with the same cause is left after three attempts, or when the boundary, the allowed crates or a comparison rule would have to change.
- Leave the changes in the working tree; the coordinator commits.

Report: what was ported, the comparison's final table, `cargo test` / `clippy` / `fmt` results, the TypeScript bugs you reproduced, and anything a reviewer should look at.
