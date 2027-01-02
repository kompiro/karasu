# Review rules for packages/nest

Adds to the root `REVIEW.md`. Rules end with their source TPLs (`docs/test-perspectives/`).
The dependency and error-message rules in `.coderabbit.yaml` also apply here.

- When a diff adds a key builder or argument kind in `src/store/gallery-keys.ts`, check that the key
  carries no subject identifier other than the account id. _(Important)_ (TPL-2226)
- When a diff adds a key space to `GALLERY_KEY_SPACES`, check that its retention class fits:
  author-managed content gets `content` (no TTL); sessions, tokens and one-time state get
  `credential` (TTL required). _(Important)_ (TPL-2587)
- When a diff adds a read-then-write path that stores data derived from a record account deletion
  must remove, check that a state-based sweep removes writes landing after the purge, or that it
  serves from a TTL cache behind a visibility check instead of storing. _(Important)_ (TPL-2995)
- When a diff changes how a session or credential expiry is extended, check that the cookie
  `Max-Age` still equals the absolute cap and that older records have a stated default.
  _(Important)_ (TPL-2655)
- When a diff hands work to `ctx.waitUntil` or leaves a promise un-awaited, check that the work is
  short against the platform ceiling and that its failure cannot leave a state record stuck.
  _(Important)_ (TPL-2288)
- When a diff narrows a rule in `src/redact/rules.ts` (a value class, a stop character, a length),
  check that the tests show real credentials of that shape still caught next to the narrowed text,
  and that the near-misses include prose without word spacing, such as Japanese. _(Important)_
  (TPL-2287)
