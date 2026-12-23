/**
 * Account deletion is a promise, so it gets a machine check rather than a
 * habit.
 *
 * The console exists to take routine withdrawal requests off a human's queue
 * (#2589), and the heaviest of those is "remove everything and close my
 * account". If a new feature adds a KV prefix and forgets the purge, the
 * button keeps reporting success while leaving keys behind that name someone
 * who asked to be gone — silently, because the code goes on working and only
 * the promise breaks.
 *
 * That is exactly what happened once already on the generation side: `reads/`
 * was added in #2226 and not swept, in a change whose own comment explained
 * why metrics had to be. So the check here is behavioural rather than
 * structural: write something under every prefix the gallery uses, purge, and
 * assert the store is empty.
 *
 * `SEEDERS` is deliberately a short list a reviewer can read, and it cannot
 * fall behind the registry. It is typed as a `Record` over the
 * registered key spaces (`GALLERY_KEY_SPACES` in `gallery-keys.ts`), and the
 * stores cannot write a key outside them, so a new space does not compile
 * until it has a seeder here, and from then on every case below runs it
 * through `GalleryStore.purgeAccount`. A space registered without wiring the
 * purge is caught by the compiler in `gallery-store.ts`; one whose purge
 * leaves something behind is caught here.
 *
 * See TPL-2226. The generation-side twin is `nest-purge-coverage.test.ts`,
 * which #2590 removes along with the service it guards.
 */
import { describe, expect, it } from "vitest";
import { AccountStore } from "./accounts.js";
import { GALLERY_KEY_SPACES, type GalleryKey, type GalleryKeySpace } from "./gallery-keys.js";
import { GalleryStore } from "./gallery-store.js";
import { SessionStore } from "./sessions.js";
import { SubmissionStore } from "./submissions.js";
import { MemoryKV } from "../testing/memory-kv.js";

const ACCOUNT = 42;
const at = new Date("2026-08-02T00:00:00Z");

type Seeder = (kv: MemoryKV, accountId: number) => Promise<void>;

/** One writer per registered key space, through the store that owns it. */
const SEEDERS: Record<GalleryKeySpace, Seeder> = {
  accounts: async (kv, accountId) => {
    await new AccountStore(kv).signIn(accountId, "kompiro", at);
  },
  sessions: async (kv, accountId) => {
    await new SessionStore(kv).issue(accountId, "kompiro", at);
  },
  submissions: async (kv, accountId) => {
    await new SubmissionStore(kv).create(accountId, { title: "Shop", krs: "system Shop {}\n" }, at);
  },
};

const SPACES = Object.keys(GALLERY_KEY_SPACES) as GalleryKeySpace[];

async function seedEverything(kv: MemoryKV, accountId: number): Promise<void> {
  for (const space of SPACES) await SEEDERS[space](kv, accountId);
}

const remaining = async (kv: MemoryKV): Promise<string[]> =>
  (await kv.list({ limit: 1000 })).keys.map((key) => key.name);

describe("account purge coverage", () => {
  it("leaves nothing behind when an account is deleted", async () => {
    const kv = new MemoryKV();
    await seedEverything(kv, ACCOUNT);
    expect((await remaining(kv)).length).toBe(SPACES.length);

    await new GalleryStore(kv).purgeAccount(ACCOUNT);
    expect(await remaining(kv)).toEqual([]);
  });

  it("can run again on a purged account, and reports nothing the second time", async () => {
    // A purge interrupted halfway is retried by running it again, so a
    // second run has to be harmless: no throw, and zero in every space.
    const kv = new MemoryKV();
    await seedEverything(kv, ACCOUNT);
    const store = new GalleryStore(kv);
    await store.purgeAccount(ACCOUNT);
    expect(await store.purgeAccount(ACCOUNT)).toEqual(
      Object.fromEntries(SPACES.map((space) => [space, 0])),
    );
  });

  it("covers every prefix the gallery writes, so a new one is noticed", async () => {
    // The type makes a seeder exist for every space; this makes each one
    // actually write into the space it is filed under, so a seeder that wrote
    // somewhere else (or stopped writing) cannot reduce the check to
    // nothing while the ledger still looks complete.
    for (const space of SPACES) {
      const kv = new MemoryKV();
      await SEEDERS[space](kv, ACCOUNT);
      const keys = await remaining(kv);
      expect(keys.length).toBeGreaterThan(0);
      expect(keys.every((key) => key.startsWith(`${GALLERY_KEY_SPACES[space].prefix}/`))).toBe(
        true,
      );
    }
  });

  it("counts what it deleted in every category", async () => {
    // A purge reporting zeroes while deleting things is indistinguishable
    // from one that deleted nothing. Each seeder writes one record, so every
    // registered space has to report exactly one. Built from the registry,
    // so a new space is expected in the result without anyone adding it here.
    const kv = new MemoryKV();
    await seedEverything(kv, ACCOUNT);
    expect(await new GalleryStore(kv).purgeAccount(ACCOUNT)).toEqual(
      Object.fromEntries(SPACES.map((space) => [space, 1])),
    );
  });

  it("touches nothing belonging to an account whose id merely extends it", async () => {
    // `acct/v1/42` is a textual prefix of `acct/v1/420`. Getting this wrong
    // deletes a stranger's account on someone else's request.
    const kv = new MemoryKV();
    await seedEverything(kv, ACCOUNT);
    await seedEverything(kv, 420);

    await new GalleryStore(kv).purgeAccount(ACCOUNT);
    const left = await remaining(kv);
    expect(left.length).toBe(SPACES.length);
    expect(left.every((key) => key.includes("420"))).toBe(true);
  });
});

/**
 * A KV whose listing lags its deletes: a deleted key keeps coming back from
 * `list` for `lag` more calls, the way Cloudflare KV re-lists a key whose
 * delete has not propagated yet. `Infinity` is a listing that never catches
 * up, which is what a delete that did not stick looks like from the purge.
 *
 * Only the listing lags. `get` and the stored entries see the delete at once,
 * so `keys()` is what is really left.
 */
class LaggingListKV extends MemoryKV {
  private readonly ghosts = new Map<string, number>();
  /** Every prefix `list` was asked for, so a test can tell who swept. */
  readonly listed: string[] = [];
  /** How many deleted keys `list` has handed back, so a test can tell the lag bit. */
  reappeared = 0;

  constructor(private readonly lag: number) {
    super();
  }

  override async delete(key: string): Promise<void> {
    if (this.keys().includes(key)) this.ghosts.set(key, this.lag);
    await super.delete(key);
  }

  override async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
    const page = await super.list(options);
    const prefix = options?.prefix ?? "";
    const after = options?.cursor;
    this.listed.push(prefix);
    // Re-listed keys join the page like live ones: in key order, after the
    // cursor, and within the limit, so the page still means what a caller that
    // walks the cursor expects.
    const live = new Set(page.keys.map((key) => key.name));
    const ghosts = [...this.ghosts]
      .filter(([key, left]) => left > 0 && key.startsWith(prefix) && !live.has(key as GalleryKey))
      .filter(([key]) => after === undefined || key > after)
      .map(([key]) => key as GalleryKey);
    const merged = [...page.keys, ...ghosts.map((name) => ({ name }))]
      .sort((a, b) => (a.name < b.name ? -1 : 1))
      .slice(0, options?.limit ?? 1000);
    for (const { name } of merged) {
      const left = this.ghosts.get(name);
      if (left !== undefined && ghosts.includes(name)) {
        this.ghosts.set(name, left - 1);
        this.reappeared += 1;
      }
    }
    const complete = page.list_complete && merged.length === page.keys.length + ghosts.length;
    return {
      keys: merged,
      list_complete: complete,
      cursor: complete ? undefined : merged[merged.length - 1]?.name,
    };
  }
}

describe("account purge under a listing that lags its deletes (TPL-2284)", () => {
  it("counts each record once and leaves nothing when the listing catches up", async () => {
    // A key re-listed before its delete propagates is the same record. Every
    // space goes through the facade, so a new store that counts deletes
    // rather than records reports more than it deleted here. At least one
    // space's listing must have handed a deleted key back, or the case says
    // nothing.
    const relisted: GalleryKeySpace[] = [];
    for (const space of SPACES) {
      const kv = new LaggingListKV(2);
      await SEEDERS[space](kv, ACCOUNT);
      const counts = await new GalleryStore(kv).purgeAccount(ACCOUNT);
      expect({ space, count: counts[space] }).toEqual({ space, count: 1 });
      expect({ space, left: kv.keys() }).toEqual({ space, left: [] });
      if (kv.reappeared > 0) relisted.push(space);
    }
    expect(relisted.length).toBeGreaterThan(0);
  });

  it("does not report success while the listing it swept still shows the account", async () => {
    // A single call cannot know a listing is complete. A purge that found the
    // account's keys by listing them, and then resolved while that listing
    // still hands them back, tells someone their account is gone on the
    // strength of one look; it has to fail so the purge is run again. A space
    // whose purge never lists its prefix (the account record, deleted by
    // exact key) has to have removed its records for real instead. A sweep
    // that listed a prefix other than its space's own is filed in that branch
    // here; the `420` case above is what catches one that lists too broadly.
    // At least one space must list, or the case says nothing.
    const results: { space: GalleryKeySpace; swept: boolean; outcome: string; left: string[] }[] =
      [];
    for (const space of SPACES) {
      const kv = new LaggingListKV(Infinity);
      await SEEDERS[space](kv, ACCOUNT);
      kv.listed.length = 0;
      const outcome = await new GalleryStore(kv).purgeAccount(ACCOUNT).then(
        () => "resolved",
        () => "rejected",
      );
      const prefix = `${GALLERY_KEY_SPACES[space].prefix}/`;
      const swept = kv.listed.some((listed) => listed.startsWith(prefix));
      results.push({ space, swept, outcome, left: kv.keys() });
    }
    const swept = results.filter((result) => result.swept);
    const exact = results.filter((result) => !result.swept);
    expect(swept.map(({ space, outcome }) => ({ space, outcome }))).toEqual(
      swept.map(({ space }) => ({ space, outcome: "rejected" })),
    );
    expect(exact.map(({ space, outcome, left }) => ({ space, outcome, left }))).toEqual(
      exact.map(({ space }) => ({ space, outcome: "resolved", left: [] })),
    );
    expect(swept.length).toBeGreaterThan(0);
  });
});

/**
 * A KV whose listing has not caught up with recent writes: a key put while
 * `hiding` is on stays out of `list` until `reveal()`, the way a record
 * written during a purge can be missing from that purge's listing. `get`
 * sees it at once.
 */
class LateWritesKV extends MemoryKV {
  hiding = true;
  private readonly hidden = new Set<string>();

  override put(key: string, value: string, options?: Parameters<MemoryKV["put"]>[2]) {
    if (this.hiding) this.hidden.add(key);
    return super.put(key, value, options);
  }

  reveal(): void {
    this.hidden.clear();
  }

  override async list(options?: { prefix?: string; cursor?: string; limit?: number }) {
    const page = await super.list(options);
    return { ...page, keys: page.keys.filter((key) => !this.hidden.has(key.name)) };
  }
}

describe("account purge run again after a late write shows up (TPL-2284)", () => {
  it("deletes on the second run what the first run's listing could not see", async () => {
    // One call cannot see a record its listing has not caught up with, so
    // the purge is complete only once it is run again after the listing
    // catches up. The second run, on the same store, has to find and delete
    // what the first missed, and between them every record is counted once:
    // a purge that remembered "this account is done" would leave it behind.
    // A space found by listing deletes nothing on the first run, and at least
    // one space must, or the case says nothing.
    const missedFirst: GalleryKeySpace[] = [];
    for (const space of SPACES) {
      const kv = new LateWritesKV();
      await SEEDERS[space](kv, ACCOUNT);
      kv.hiding = false;
      const store = new GalleryStore(kv);
      const first = await store.purgeAccount(ACCOUNT);
      kv.reveal();
      const second = await store.purgeAccount(ACCOUNT);
      expect({ space, total: first[space] + second[space], left: kv.keys() }).toEqual({
        space,
        total: 1,
        left: [],
      });
      if (first[space] === 0) missedFirst.push(space);
    }
    expect(missedFirst.length).toBeGreaterThan(0);
  });
});

describe("GalleryStore.authenticate", () => {
  it("resolves a live session to its account", async () => {
    const kv = new MemoryKV();
    const store = new GalleryStore(kv);
    await store.accounts.signIn(ACCOUNT, "kompiro", at);
    const { sessionId } = await store.sessions.issue(ACCOUNT, "kompiro", new Date());
    expect((await store.authenticate("42", sessionId))?.account.login).toBe("kompiro");
  });

  it("reads a deleted account's surviving cookie as not signed in", async () => {
    // Sessions go first in the purge, so this state is what a lost write looks
    // like rather than something deletion produces. The deletion still wins.
    const kv = new MemoryKV();
    const store = new GalleryStore(kv);
    await store.accounts.signIn(ACCOUNT, "kompiro", at);
    const { sessionId } = await store.sessions.issue(ACCOUNT, "kompiro", new Date());
    await store.accounts.purgeAccount(ACCOUNT);
    expect(await store.authenticate("42", sessionId)).toBeUndefined();
  });

  it("reads a forged cookie as not signed in rather than as an error", async () => {
    // Expired, revoked and forged all mean the same thing to a caller.
    // Telling them apart in a response would say whether an account exists.
    const store = new GalleryStore(new MemoryKV());
    expect(await store.authenticate("42", "not-a-session-id")).toBeUndefined();
    expect(await store.authenticate("nonsense", "x".repeat(32))).toBeUndefined();
  });
});
