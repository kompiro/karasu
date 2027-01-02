import type { Command } from "commander";
import { apply } from "./apply.js";

/** Options, help and action of `apply <file>`, registered in `index.ts` with the other commands. */
export function configureApplyCommand(command: Command): void {
  command
    .description(
      "Apply piped .krs content from stdin to an existing .krs file. " +
        "Merges a system the file has, replaces any other block of the same kind and ID, " +
        "and appends the rest.",
    )
    .addHelpText(
      "after",
      `
A child of a system that only the file has stays; \`karasu remove\` takes one out.
A node without children, edges and boundaries in stdin keeps the file's.
Exits 1 and writes nothing when stdin has a parse error or the result would have
a new error. Exits 1 and applies the rest when a block has no one place in the file
or repeats an earlier one of stdin.

Examples:
  # Translate and apply to an existing file
  $ karasu translate --from compose docker-compose.yml | karasu apply deploy.krs

  # Apply a hand-written snippet
  $ echo 'service NewService { label "New" }' | karasu apply arch.krs

  # Create a new file from translate output
  $ karasu translate --from k8s manifests/deployment.yaml | karasu apply deploy.krs`,
    )
    .action((file: string) => {
      apply(file);
    });
}
