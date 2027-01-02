// Builds the skill's guide from its frame and the fragments it shares with the
// hosted skill (`pnpm --filter @karasu-tools/sandbox-skill gen:skill`).
import { writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { assembleSkill } from "../../mcp/scripts/assemble-skill.ts";

const SKILL_DIR = resolve(import.meta.dirname, "../skill");
export const FRAME = join(SKILL_DIR, "frame.md");
export const SKILL_FILE = join(SKILL_DIR, "SKILL.md");

if (import.meta.main) writeFileSync(SKILL_FILE, assembleSkill(FRAME));
