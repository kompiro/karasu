import type { Command } from "commander";
import { reference } from "./reference.js";
import { REFERENCE_TOPICS } from "./reference-topics.js";

/** Help and action of `reference [topic]` (#3015). */
export function configureReferenceCommand(command: Command): void {
  command
    .description("Print the docs that match this CLI as Markdown (no topic: list the topics)")
    .addHelpText(
      "after",
      `
Topics: ${REFERENCE_TOPICS.map((t) => t.topic).join(", ")}

Examples:
  # List the topics
  $ karasu reference

  # Save the grammar for an agent to read
  $ karasu reference syntax > syntax.md

  # Look a diagnostic up by its ID
  $ karasu reference diagnostics | grep KRS041`,
    )
    .action((topic: string | undefined) => {
      reference(topic);
    });
}
