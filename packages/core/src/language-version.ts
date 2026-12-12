/**
 * The `.krs` / `.krs.style` language version implemented by this build.
 *
 * Single source of truth for the language axis (ADR-2124): independent from
 * every package's npm semver. The spec docs (docs/spec/syntax.md / style.md
 * and their ja variants) state the same version as the canonical token
 * `.krs language v<version>`; language-version.test.ts guards the two
 * representations against drift (TPL-1296) by rejecting *stale* tokens
 * — ones naming a version the language has moved past. Forward references stay
 * legal: prose may register future behaviour against a later language version,
 * so the guard must not fire on them.
 *
 * The version moves per ADR-1314 semantics: additive changes bump the minor,
 * breaking changes wait for the next major.
 */
export const KRS_LANGUAGE_VERSION = "2.0";
