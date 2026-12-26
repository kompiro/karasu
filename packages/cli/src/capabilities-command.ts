import type { Command } from "commander";
import { buildCapabilities, capabilitiesText } from "./capabilities.js";
import { DEPRECATIONS } from "./deprecations.js";
import { cliPackageVersion } from "./version.js";

/** Options, help and action of `capabilities`, which reports every command of `program`. */
export function configureCapabilitiesCommand(command: Command, program: Command): void {
  command
    .description("List this CLI's commands, flags and deprecated names (for skills and scripts)")
    .option("--json", "Print machine-readable JSON")
    .addHelpText(
      "after",
      `
Deprecated names still work and print one stderr line:
  karasu: deprecated: 'old' -> 'new' (since X, removal Y)
Removed names exit 1 with the same line, starting \`karasu: removed:\`.

Examples:
  # Check what the installed CLI accepts before calling it
  $ karasu capabilities --json`,
    )
    .action((options: { json?: boolean }) => {
      const caps = buildCapabilities(program, cliPackageVersion(), DEPRECATIONS);
      process.stdout.write(
        options.json ? JSON.stringify(caps, null, 2) + "\n" : capabilitiesText(caps),
      );
    });
}
