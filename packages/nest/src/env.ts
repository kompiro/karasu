/**
 * The bindings and secrets the karasu-nest Worker expects, and the guard that
 * turns a missing one into a startup-shaped error instead of an `undefined is
 * not a function` deep inside a request.
 *
 * ADR-2578 decision 5 puts this service on its own deploy precisely so state
 * and secrets never enter the static Pages app. The gallery needs that more
 * than generation did, not less: the console is the first surface that holds a
 * session, and a session cannot live in a static deploy at all.
 *
 * Every field is optional in the type because Workers hands us whatever the
 * environment actually has — `requireBinding` is where "configured" is
 * asserted, once, at the edge of a handler that needs it.
 */
import type {
  GalleryKey,
  GalleryKeySpace,
  GalleryPrefix,
  GalleryPutArgs,
} from "./store/gallery-keys.js";

/** A minimal structural stand-in for the Workers `ExecutionContext`. */
export interface NestExecutionContext {
  waitUntil(promise: Promise<unknown>): void;
  passThroughOnException?(): void;
}

/**
 * The shortest `expirationTtl` the real binding accepts; it rejects anything
 * below this outright.
 *
 * Declared beside the binding it constrains, because two places need it and
 * they must agree: `store/sessions.ts` refuses to write a TTL under it, and
 * `testing/memory-kv.ts` rejects one so a misconfigured TTL cannot pass a unit
 * test and fail only in production. A fake with its own copy of the number
 * would keep certifying TTLs after the real floor moved.
 */
export const KV_MINIMUM_TTL_SECONDS = 60;

/**
 * A KV namespace, narrowed to the operations this service uses. Declared
 * structurally rather than imported from `@cloudflare/workers-types` so the
 * package stays dependency-free and the store can be faked in unit tests with
 * an object literal.
 *
 * **Narrowed in its keys, too.** The real binding takes any string; this
 * declaration takes only a `GalleryKey` / `GalleryPrefix`, which only the
 * builders in `store/gallery-keys.ts` produce, and `put` takes the options the
 * key's space allows. Being our own declaration of someone else's object is
 * what makes that possible, and it is the point of declaring it: every key
 * this deploy writes then goes through the registry of key spaces, so a
 * prefix nobody registered (and so nobody purges) cannot be written without
 * a type error (TPL-2226, TPL-2587). The runtime object is unchanged; only
 * what our code may hand it is.
 *
 * `list` names come back typed as keys because they are: everything under a
 * `GalleryPrefix` was written through a builder.
 *
 * **Where the narrowing stops.** It binds code whose parameter is typed
 * `KVNamespaceLike`. A store that declares its own `{ put(key: string, …) }`
 * and is handed this binding still compiles: TypeScript compares method
 * parameters bivariantly, so `string` is accepted where `GalleryKey` was
 * declared. What refuses that store's keys is the test `MemoryKV`, at
 * runtime, and only on paths a test exercises.
 */
export interface KVNamespaceLike {
  get(key: GalleryKey): Promise<string | null>;
  put<S extends GalleryKeySpace>(
    key: GalleryKey<S>,
    value: string,
    ...options: GalleryPutArgs<S>
  ): Promise<void>;
  delete(key: GalleryKey): Promise<void>;
  list(options: { prefix: GalleryPrefix; cursor?: string; limit?: number }): Promise<{
    keys: { name: GalleryKey; metadata?: unknown }[];
    list_complete: boolean;
    cursor?: string;
  }>;
}

/**
 * The Workers static-assets binding, narrowed to what this service uses:
 * reading staged files it never serves itself (the viewer template,
 * `gallery/viewer-assets.ts`, and the OGP image's fonts, `gallery/og-image.ts`).
 * Structural for the same reason as `KVNamespaceLike`.
 */
export interface AssetsFetcherLike {
  fetch(request: Request): Promise<Response>;
}

export interface NestEnv {
  /**
   * The gallery viewer's staged build (#2998, `assets` in `cloudflare.config.ts`).
   * The Worker reads the page template from it; browsers load `/assets/*`
   * from it directly.
   */
  ASSETS?: AssetsFetcherLike;
  /**
   * Accounts, sessions and submissions. One namespace, separated by key
   * prefix (`acct/`, `sess/`, `sub/`) rather than by binding, because account
   * deletion has to see all three.
   */
  NEST_STORE?: KVNamespaceLike;
  /**
   * GitHub OAuth client id for submitter sign-in (#2586).
   *
   * A dedicated OAuth App. The GitHub App's own user-to-server credentials
   * would work identically, but #2590 retired the App, so there is nothing
   * left for it to be attached to.
   */
  GITHUB_OAUTH_CLIENT_ID?: string;
  /** GitHub OAuth client secret. Paired with the id above. */
  GITHUB_OAUTH_CLIENT_SECRET?: string;
  /**
   * The public origin this deploy answers on, e.g. `https://nest.example`.
   *
   * Not derived from the incoming request. It is the OAuth `redirect_uri` and
   * the value every state-changing request's `Origin` is checked against, and
   * both of those stop meaning anything if an attacker-supplied `Host` header
   * can decide them.
   */
  NEST_PUBLIC_ORIGIN?: string;
  /**
   * GitHub numeric user ids allowed to sign in, separated by commas or
   * whitespace (#2969). Keeps the gallery to its operator until #2691; see
   * `auth/allowlist.ts`.
   */
  NEST_SIGN_IN_ALLOWLIST?: string;
  /** Deploy environment name, surfaced by `/healthz` for smoke checks. */
  ENVIRONMENT?: string;
}

/** Thrown when a handler needs a binding the deploy did not provide. */
export class MissingBindingError extends Error {
  constructor(readonly binding: string) {
    super(`karasu-nest is missing the required binding or secret: ${binding}`);
    this.name = "MissingBindingError";
  }
}

/**
 * Assert that a binding was configured, and narrow it.
 *
 * Deliberately throws rather than returning a nullable: a service that quietly
 * degraded when its OAuth credentials were absent would send people to a
 * broken consent screen instead of saying which binding is missing.
 */
export function requireBinding<K extends keyof NestEnv>(
  env: NestEnv,
  key: K,
): NonNullable<NestEnv[K]> {
  const value = env[key];
  if (value === undefined || value === null || value === "") throw new MissingBindingError(key);
  return value as NonNullable<NestEnv[K]>;
}
