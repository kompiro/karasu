import { afterEach, describe, expect, it, vi } from "vitest";
import { assertStructureOnly, redact } from "./redact.js";
import { REDACTION_RULES } from "./rules.js";

// Fences what TPL-2287 asks of every redaction rule, not of the rules that
// happened to have a bug. The table is keyed by rule id and checked against
// `REDACTION_RULES`, so a new rule cannot land without its row: a near-miss, a
// hostile input and, where the secret is a capture group, a decoy.
//
// The timing checks are evidence, not proof. They caught three quadratic rules,
// but a new rule can be slow on an input neither its row nor the generated ones
// try, which is why TPL-2287's timing item carries no guard marker.

interface RuleContract {
  /** The text around the secret; the secret between them is what gets replaced. */
  before: string;
  secret: string;
  after: string;
  /** Reads like this rule's input, and no rule may touch it. */
  nearMiss: string;
  /** Repeated, this makes the rule's pattern work hard. It need not end up redacted. */
  hostile: string;
  /**
   * A match holding an earlier copy of the secret, so a splice by substring
   * would hit the copy. `null` when the rule cannot hold one: the secret is the
   * whole match, or the text before it is fixed.
   */
  decoy: { source: string; expected: string } | null;
}

/**
 * Capture-group rules with no room for a decoy, because the text before the
 * secret is a fixed word that the secret's own pattern cannot repeat.
 */
const FIXED_TEXT_BEFORE_SECRET = ["basic-auth-header"];

/**
 * `linear`, or how scanning grows faster than the input, with its timings: two
 * sizes four times apart, where a linear scan takes about 4x as long and a
 * quadratic one about 16x. Wall-clock time would depend on the machine, and a
 * budget at `MAX_SUBMISSION_BYTES` would make a quadratic rule run for minutes
 * before it failed. A scan under `NEGLIGIBLE_MS` at the large size passes, since
 * the timing is noise down there.
 */
const SMALL_BYTES = 64 * 1024;
const LARGE_BYTES = SMALL_BYTES * 4;
const NEGLIGIBLE_MS = 30;
const MAX_RATIO = 8;
const FIRST_ROUNDS = 3;
const MAX_ROUNDS = 7;
/** Keeps a really quadratic scan, whose large reading can take seconds, to the first rounds. */
const REMEASURE_BUDGET_MS = 1000;
/** This test runs under Node; the package's types are for Workers, which have no `process`. */
declare const process: {
  cpuUsage(previous?: { user: number; system: number }): { user: number; system: number };
};

/** The upper one of an even count, so one more slow round cannot hide growth. */
const median = (values: number[]): number =>
  [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)] ?? 0;

function growthOf(unit: string, scan: (input: string) => void): string {
  // CPU time, so a busy machine cannot read as growth: on the wall clock a short
  // scan fits in one scheduler slice and a longer one gets preempted. Vitest runs
  // each file in its own process here, so the count is this scan's.
  const reader = (bytes: number): (() => number) => {
    const input = unit.repeat(Math.ceil(bytes / unit.length));
    return () => {
      const started = process.cpuUsage();
      scan(input);
      const { user, system } = process.cpuUsage(started);
      return (user + system) / 1000;
    };
  };
  const readSmall = reader(SMALL_BYTES);
  const readLarge = reader(LARGE_BYTES);
  const small: number[] = [];
  const large: number[] = [];
  const ratio = (): number => median(large.map((ms, round) => ms / Math.max(small[round] ?? 0, 1)));
  const grows = (): boolean => Math.min(...large) > NEGLIGIBLE_MS && ratio() > MAX_RATIO;

  // A CI runner's CPU has two speeds, about 2x apart, and stays at one for many
  // readings. Comparing the fastest reading of each size can compare the two
  // speeds, and a linear scan then reads as 4 x 2 = 8x (#4434). So the sizes take
  // turns, each round compares two neighbouring readings, and the median drops
  // the rounds where the speed changed or a garbage collection ran. A ratio over
  // the limit gets more rounds before it is believed.
  let spent = 0;
  while (
    large.length < FIRST_ROUNDS ||
    (grows() && large.length < MAX_ROUNDS && spent < REMEASURE_BUDGET_MS)
  ) {
    const before = readSmall();
    const after = readLarge();
    small.push(before);
    large.push(after);
    spent += before + after;
  }
  if (!grows()) return "linear";
  const list = (readings: number[]): string => readings.map((ms) => ms.toFixed(1)).join(", ");
  return (
    `${JSON.stringify(unit)} grew ${ratio().toFixed(1)}x for 4x the size ` +
    `(median round, limit ${MAX_RATIO}x); CPU ms at 64 KiB: ${list(small)}; at 256 KiB: ${list(large)}`
  );
}

/** Separators worth repeating: each is a word boundary, a class member, or both. */
const STRESS_SEPARATORS = ["", ".", "-", "+", "_", "=", ":", "/", " ", "\n"];

/**
 * Inputs built from a rule's own secret: its leading characters and a separator,
 * repeated. Restarting at each repeat is how all three quadratic rules failed.
 */
const stressUnits = (secret: string): string[] =>
  [2, 3, 4, 6, 8].flatMap((length) =>
    STRESS_SEPARATORS.map((separator) => secret.slice(0, length) + separator),
  );

// Composed at runtime so this file trips neither `gitleaks` nor a reader's
// alarm: none of these are real.
const PRIVATE = "PRIVATE KEY";
const alnum = (length: number): string => "a1B2c3D4e5F6g7H8".repeat(8).slice(0, length);

const CONTRACTS: Record<string, RuleContract> = {
  "github-token": {
    before: 'const key = "',
    secret: `ghp_${alnum(36)}`,
    after: '";',
    nearMiss: `const key = "ghp_${alnum(35)}";`,
    hostile: "ghp_",
    decoy: null,
  },
  "github-fine-grained-token": {
    before: 'const key = "',
    secret: `github_pat_${alnum(22)}`,
    after: '";',
    nearMiss: `const key = "github_pat_${alnum(21)}";`,
    hostile: "github_pat-",
    decoy: null,
  },
  "aws-access-key-id": {
    before: 'const id = "',
    secret: `AKIA${"A1B2C3D4".repeat(2)}`,
    after: '";',
    nearMiss: `const id = "AKIA${"A1B2C3D4".repeat(2).slice(1)}";`,
    hostile: "AKIA",
    decoy: null,
  },
  "slack-token": {
    before: 'const key = "',
    secret: `xoxb-${alnum(10)}`,
    after: '";',
    nearMiss: `const key = "xoxb-${alnum(9)}";`,
    hostile: "xoxb_",
    decoy: null,
  },
  "stripe-key": {
    before: 'const key = "',
    secret: `sk_live_${alnum(16)}`,
    after: '";',
    nearMiss: `const key = "sk_live_${alnum(15)}";`,
    hostile: "sk_live_",
    decoy: null,
  },
  "google-api-key": {
    before: 'const key = "',
    secret: `AIza${alnum(35)}`,
    after: '";',
    nearMiss: `const key = "AIza${alnum(34)}";`,
    hostile: "AIza.",
    decoy: null,
  },
  "sendgrid-key": {
    before: 'const key = "',
    secret: `SG.${alnum(16)}.${alnum(16)}`,
    after: '";',
    nearMiss: `const key = "SG.${alnum(16)}.${alnum(15)}";`,
    hostile: "SG.",
    decoy: null,
  },
  "twilio-key": {
    before: 'const sid = "',
    secret: `AC${"0123456789abcdef".repeat(2)}`,
    after: '";',
    nearMiss: `const sid = "AC${"0123456789ABCDEF".repeat(2)}";`,
    hostile: "AC0123456789abcdef.",
    decoy: null,
  },
  "anthropic-key": {
    before: 'const key = "',
    secret: `sk-ant-${alnum(20)}`,
    after: '";',
    nearMiss: `const key = "sk-ant-${alnum(19)}";`,
    hostile: "sk-ant.",
    decoy: null,
  },
  "openai-key": {
    before: 'const key = "',
    secret: `sk-proj-${alnum(20)}`,
    after: '";',
    nearMiss: `const key = "sk-${alnum(19)}";`,
    hostile: "sk.",
    decoy: null,
  },
  "private-key-block": {
    before: "const key = `",
    secret: [
      `-----BEGIN RSA ${PRIVATE}-----`,
      "MIIEowIBAAKCAQEA",
      `-----END RSA ${PRIVATE}-----`,
    ].join("\n"),
    after: "`;",
    nearMiss: "const key = `-----BEGIN PUBLIC KEY-----\nMIIBIjAN\n-----END PUBLIC KEY-----`;",
    hostile: `-----BEGIN ${PRIVATE}-----\n`,
    decoy: null,
  },
  "bcrypt-hash": {
    before: 'users.push({ hash: "',
    secret: `$2b$10$${alnum(53)}`,
    after: '" });',
    nearMiss: `users.push({ hash: "$2b$10$${alnum(52)}" });`,
    hostile: "$2b$10$.",
    decoy: null,
  },
  "basic-auth-header": {
    before: "Authorization: Basic ",
    secret: alnum(16),
    after: "",
    nearMiss: "Basic authentication is required",
    hostile: "Basic ",
    decoy: null,
  },
  jwt: {
    before: 'const token = "',
    secret: `eyJ${alnum(8)}.${alnum(8)}.${alnum(8)}`,
    after: '";',
    nearMiss: `const pair = "eyJ${alnum(8)}.${alnum(8)}";`,
    hostile: "eyJ-",
    decoy: null,
  },
  "connection-string-password": {
    before: "postgres://app_user:",
    secret: alnum(12),
    after: "@db.internal:5432/orders",
    nearMiss: "postgres://app_user@db.internal:5432/orders",
    hostile: "a.",
    decoy: {
      source: "postgres://s3cr3tadmin:s3cr3t@db.internal/orders",
      expected: "postgres://s3cr3tadmin:[REDACTED:connection-string-password]@db.internal/orders",
    },
  },
  "assigned-secret": {
    before: 'database_password = "',
    secret: alnum(12),
    after: '"',
    nearMiss: `database_name = "${alnum(12)}"`,
    hostile: "token_",
    decoy: {
      source: 'hunter2plus_password = "hunter2plus"',
      expected: 'hunter2plus_password = "[REDACTED:assigned-secret]"',
    },
  },
  "assigned-secret-bare": {
    before: "API_KEY=",
    secret: alnum(16),
    after: "",
    nearMiss: `API_URL=${alnum(16)}`,
    hostile: "token=",
    decoy: {
      source: "s3cr3tplus_token=s3cr3tplus",
      expected: "s3cr3tplus_token=[REDACTED:assigned-secret-bare]",
    },
  },
};

describe("the limits the timing fixes put on detection", () => {
  const password = "s3cr3t-p4ssw0rd";
  const uri = (scheme: string) => `${scheme}://app_user:${password}@db.internal`;

  it("finds a URI at the end of a long run of scheme characters", () => {
    // `.` is a word boundary, so the match restarts at `postgres`.
    expect(redact(uri(`${"a.".repeat(100)}postgres`)).text).not.toContain(password);
  });

  it("finds a scheme of 32 characters and, by the bound, not one of 33", () => {
    expect(redact(uri("a".repeat(32))).text).not.toContain(password);
    expect(redact(uri("a".repeat(33))).text).toContain(password);
  });

  it("finds a scheme holding `_`, as SQLAlchemy URLs do", () => {
    expect(redact(uri("oracle+cx_oracle")).text).not.toContain(password);
  });

  it("redacts a password holding `@`, `?` or `#`, whatever it starts with", () => {
    for (const secret of ["pa@ss", "pa?ss", "pa#ss", "1234?ss", "1234#ss"]) {
      expect(redact(`postgres://u:${secret}@host/db`).text).toBe(
        "postgres://u:[REDACTED:connection-string-password]@host/db",
      );
    }
  });

  it("over-redacts a port before a query holding `@`, which reads the same", () => {
    expect(redact("http://host:8080?x=a@b").text).toBe(
      "http://host:[REDACTED:connection-string-password]@b",
    );
  });

  it("finds a JWT with a long header, and by `(?<!-)` not one right after `-`", () => {
    const token = `eyJ${alnum(100).repeat(80)}.${alnum(8)}.${alnum(8)}`;
    expect(redact(`token ${token}`).findings.map((f) => f.ruleId)).toEqual(["jwt"]);
    expect(redact(`x-${token}`).findings).toEqual([]);
  });

  it("redacts both of two private key blocks, and not a body with no END", () => {
    const block = `-----BEGIN ${PRIVATE}-----\nMIIE\n-----END ${PRIVATE}-----`;
    expect(redact(`${block}\n${block}`).text).toBe(
      "[REDACTED:private-key-block]\n[REDACTED:private-key-block]",
    );
    expect(redact(`-----BEGIN ${PRIVATE}-----\nAAA\n${block}`).text).toBe(
      `-----BEGIN ${PRIVATE}-----\nAAA\n[REDACTED:private-key-block]`,
    );
  });
});

describe("names inside another name's value (#3879)", () => {
  // Each unit is one more name in the same run, so work done per name over the
  // rest of the run shows as quadratic. The values differ in how the scan turns
  // them down: too short, cut by Japanese, a call, a reference, a template.
  const values = ["", "a", "は", "aは", "f(", "<", "{", "{abcdefgh", "abcdefghは", "config.token"];
  const units = ["/", "?", "&", ":"].flatMap((before) =>
    values.map((value) => `${before}token=${value}`),
  );

  it.each(units)("scans a run of `%s` in linear time", (unit) => {
    expect(growthOf(unit, (input) => redact(`note:abcdefgh${input}`))).toBe("linear");
  });
});

describe("the timing check itself (#4434)", () => {
  afterEach(() => vi.restoreAllMocks());

  /** Makes the scans take these CPU times, as `[64 KiB, 256 KiB]` rounds; the last one repeats. */
  const replay = (...rounds: [number, number][]): void => {
    const readings = rounds.flat();
    let next = 0;
    vi.spyOn(process, "cpuUsage").mockImplementation((previous) => {
      if (previous === undefined) return { user: 0, system: 0 };
      const ms = readings[next < readings.length ? next : readings.length - 2 + (next % 2)] ?? 0;
      next += 1;
      return { user: ms * 1000, system: 0 };
    });
  };
  const verdict = (): string => growthOf("x", () => {});

  it("passes a linear scan whose CPU slowed down after the first reading", () => {
    replay([3.6, 30.6], [7.5, 30.4], [7.4, 30.2]);
    expect(verdict()).toBe("linear");
  });

  it("measures again before it believes a ratio over the limit", () => {
    replay([3.6, 30.6], [3.7, 30.4], [7.4, 30.2], [7.5, 30.1], [7.4, 30.3]);
    expect(verdict()).toBe("linear");
  });

  it("fails a quadratic scan, and says what it measured", () => {
    replay([5, 80]);
    expect(verdict()).toBe(
      '"x" grew 16.0x for 4x the size (median round, limit 8x); ' +
        "CPU ms at 64 KiB: 5.0, 5.0, 5.0, 5.0, 5.0, 5.0, 5.0; " +
        "at 256 KiB: 80.0, 80.0, 80.0, 80.0, 80.0, 80.0, 80.0",
    );
  });

  it("fails a quadratic scan though a slow small reading hides it in one round", () => {
    replay([10, 80], [5, 80], [5, 80]);
    expect(verdict()).toContain("grew 16.0x for 4x the size");
  });

  it("keeps measuring a quadratic scan while half its rounds are noisy", () => {
    replay([5, 80], [5, 80], [10, 80], [10, 80], [5, 80]);
    expect(verdict()).toContain("grew 16.0x for 4x the size");
  });

  it("passes a scan too short to time, whatever its ratio", () => {
    replay([1, 20]);
    expect(verdict()).toBe("linear");
  });

  it("stops after three rounds when the scan is slow enough to use up the budget", () => {
    replay([400, 6400]);
    expect(verdict()).toMatch(/at 256 KiB: 6400\.0, 6400\.0, 6400\.0$/);
  });
});

describe("every redaction rule meets the detector contract (TPL-2287)", () => {
  it("has a contract row for exactly the rules in REDACTION_RULES", () => {
    expect(Object.keys(CONTRACTS).sort()).toEqual(REDACTION_RULES.map((r) => r.id).sort());
  });

  it("has a decoy for every rule whose secret is a capture group", () => {
    const missing = REDACTION_RULES.filter(
      (rule) =>
        rule.secretGroup > 0 &&
        CONTRACTS[rule.id]?.decoy === null &&
        !FIXED_TEXT_BEFORE_SECRET.includes(rule.id),
    ).map((rule) => rule.id);
    expect(missing).toEqual([]);
  });

  it.each(
    Object.entries(CONTRACTS).flatMap(([id, { decoy }]) => (decoy ? [[id, decoy] as const] : [])),
  )("%s splices by position, not by searching for the secret text", (id, decoy) => {
    expect(decoy.expected).toContain(`[REDACTED:${id}]`);
    expect(redact(decoy.source).text).toBe(decoy.expected);
  });

  describe.each(REDACTION_RULES.map((rule) => rule.id))("%s", (id) => {
    const contract = (): RuleContract => {
      const row = CONTRACTS[id];
      if (!row) throw new Error(`no contract row for ${id}`);
      return row;
    };
    const source = (): string => {
      const { before, secret, after } = contract();
      return `${before}${secret}${after}`;
    };

    it("replaces the secret and nothing around it", () => {
      const { before, secret, after } = contract();
      expect(redact(source())).toEqual({
        text: `${before}[REDACTED:${id}]${after}`,
        findings: [{ ruleId: id, where: "input", length: secret.length }],
      });
    });

    it("leaves its near-miss untouched", () => {
      const { nearMiss } = contract();
      expect(redact(nearMiss)).toEqual({ text: nearMiss, findings: [] });
    });

    it("does not re-detect its own output", () => {
      const { text } = redact(source());
      expect(redact(text)).toEqual({ text, findings: [] });
      expect(() => assertStructureOnly(text)).not.toThrow();
    });

    it("scans its hostile input in linear time", () => {
      expect(growthOf(contract().hostile, redact)).toBe("linear");
    });

    it("scans inputs built from its own secret in linear time", () => {
      const rule = REDACTION_RULES.find((r) => r.id === id)!;
      const flags = `${rule.pattern.flags.replace(/[gd]/g, "")}gd`;
      const scan = (input: string): void => {
        // Draining the matches is the work being timed.
        for (const _ of input.matchAll(new RegExp(rule.pattern.source, flags)));
      };
      // One at a time, so a regression fails on its first slow input.
      for (const unit of stressUnits(contract().secret)) {
        expect(growthOf(unit, scan)).toBe("linear");
      }
    });
  });
});
