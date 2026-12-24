#!/usr/bin/env bash
# PreToolUse hook of the `wasm-porter` agent (#4257): it writes only the port,
# and never sees the hidden inputs. Exit 2 refuses the call and tells it why.
# This stops accidents; the coordinator also checks `git status` and the
# agent's transcript, because a shell command can write anywhere.
set -euo pipefail

input=$(cat)
refuse() {
  echo "$1" >&2
  exit 2
}
tool=$(jq -r '.tool_name' <<<"$input")
path=$(jq -r '.tool_input.file_path // .tool_input.notebook_path // ""' <<<"$input")
command=$(jq -r '.tool_input.command // ""' <<<"$input")

case "$path$command" in
  *karasu-wasm-parity* | *hidden-key* | *KARASU_PARITY_CACHE*)
    refuse "The comparison's cache holds the hidden inputs. Use the output of \`pnpm wasm-parity\`, and \`--show <input>\` for a public input."
    ;;
esac
case "$tool" in
  Edit | Write | NotebookEdit)
    root=$(git -C "$(dirname "$0")" rev-parse --show-toplevel)
    case "$(realpath -m "$path")" in
      "$root"/packages/core-wasm/*) ;;
      *) refuse "Only files under packages/core-wasm/ may be written. Ask the coordinator for anything else." ;;
    esac
    ;;
  Bash)
    if grep -qE '\bgit +(-[^ ]+ +)*(commit|push|checkout|restore|reset|stash|merge|rebase|clean|switch)\b' <<<"$command"; then
      refuse "The coordinator commits. Leave your changes in the working tree."
    fi
    ;;
esac
