import { describe, expect, it } from "vitest";
import { validateSubmission, type SubmissionRejection } from "./validate.js";
import { MAX_SUBMISSION_BYTES, MAX_TITLE_LENGTH } from "../store/submissions.js";

const KRS = "system Shop {\n  service api\n}\n";

/** Split so the literal never appears in this file; see the PEM test below. */
const PEM_LABEL = "RSA PRIVATE KEY";

/** A valid document whose free-text field carries `text`. */
const withDescription = (text: string): string =>
  `system Shop {\n  service api {\n    description "${text}"\n  }\n}\n`;

const rejectionOf = (title: unknown, krs: unknown): string | undefined => {
  const result = validateSubmission(title, krs);
  return result.ok ? undefined : result.rejection.code;
};

/** The rejection, or a failure that names what was accepted instead. */
const rejection = (title: unknown, krs: unknown): SubmissionRejection => {
  const result = validateSubmission(title, krs);
  if (result.ok) throw new Error("expected a rejection, but the submission was accepted");
  return result.rejection;
};

describe("validateSubmission", () => {
  it("accepts a document that parses, and trims the title", () => {
    const result = validateSubmission("  Shop  ", KRS);
    expect(result).toEqual({ ok: true, title: "Shop", krs: KRS });
  });

  it("reads the first system's description for the page's OGP (#2995)", () => {
    const krs =
      'system Shop {\n  description "  The storefront.  "\n}\nsystem Other {\n  description "no"\n}\n';
    const result = validateSubmission("Shop", krs);
    expect(result.ok && result.description).toBe("The storefront.");
  });

  it("leaves the description out when the first system has none", () => {
    const result = validateSubmission("Shop", KRS);
    expect(result.ok && "description" in result).toBe(false);
  });

  it("refuses a document that cannot be opened", () => {
    // Not a quality bar: the difference between an entry and a broken link.
    expect(rejectionOf("Shop", "system Shop {\n  service\n")).toBe("does_not_parse");
  });

  it("says how many errors there are, not what they are", () => {
    // The submitter has the same compiler locally and gets the messages there
    // with line numbers. Relaying them would make this a second, worse
    // diagnostics surface that has to be kept in step with the first.
    expect(rejection("Shop", "system Shop {\n  service\n").message).toMatch(/error\(s\)/);
  });

  it("refuses a document carrying something credential-shaped", () => {
    const withSecret = withDescription(`ghp_${"a".repeat(36)}`);
    expect(rejectionOf("Shop", withSecret)).toBe("credential_shaped");
  });

  it("names the rule that fired, never the value it matched", () => {
    // Echoing the value would put the secret in a response, a log, and
    // possibly a screenshot.
    const secret = `ghp_${"a".repeat(36)}`;
    expect(rejection("Shop", withDescription(secret)).message).not.toContain(secret);
  });

  it("refuses an empty document and a missing one alike", () => {
    expect(rejectionOf("Shop", "")).toBe("empty");
    expect(rejectionOf("Shop", "   \n")).toBe("empty");
    expect(rejectionOf("Shop", undefined)).toBe("empty");
  });

  it("requires a title, and bounds it", () => {
    expect(rejectionOf("", KRS)).toBe("invalid_title");
    expect(rejectionOf("   ", KRS)).toBe("invalid_title");
    expect(rejectionOf("x".repeat(MAX_TITLE_LENGTH + 1), KRS)).toBe("invalid_title");
    expect(rejectionOf("x".repeat(MAX_TITLE_LENGTH), KRS)).toBeUndefined();
  });

  it("measures the cap in bytes, so multibyte labels are not three times the size", () => {
    // A `.krs` full of Japanese labels costs three bytes per character.
    // Counting characters would let a document three times the cap through.
    const multibyte = "あ".repeat(MAX_SUBMISSION_BYTES / 3);
    expect(multibyte.length).toBeLessThan(MAX_SUBMISSION_BYTES);
    expect(rejectionOf("Shop", `system Shop {\n  service api "${multibyte}"\n}\n`)).toBe(
      "too_large",
    );
  });

  it("accepts a document whose only errors are semantic, not syntactic", () => {
    // `compile` runs the project-level checks after parsing, so two edges
    // sharing an author-given id came back as `does_not_parse` -- a refusal
    // the decision does not authorise, and a false statement about a document
    // that parses cleanly and renders. Found by CodeRabbit on #2601.
    const duplicateEdgeIds = `system Shop {
  service api
  service worker
  database db
  api -> db #shared
  worker -> db #shared
}
`;
    expect(validateSubmission("Shop", duplicateEdgeIds).ok).toBe(true);
  });

  it("still refuses a document with a real syntax error", () => {
    expect(rejectionOf("Shop", "system Shop {\n  service\n")).toBe("does_not_parse");
  });

  it("scans the title, which is stored and published like the document", () => {
    const secret = `ghp_${"a".repeat(36)}`;
    expect(rejectionOf(`Shop ${secret}`, KRS)).toBe("credential_shaped");
  });

  it("says which field tripped, so the submitter knows where to look", () => {
    const secret = `ghp_${"a".repeat(36)}`;
    expect(rejection(`Shop ${secret}`, KRS).message).toContain("title");
    expect(rejection("Shop", withDescription(secret)).message).toContain(".krs");
  });

  it("gives a line number, because a rule id alone is not actionable", () => {
    // A rule id against a document of any length tells a submitter what was
    // recognised but not where; both are needed to fix it.
    const secret = `ghp_${"a".repeat(36)}`;
    const document = `system Shop {\n  service api {\n    description "${secret}"\n  }\n}\n`;
    expect(rejection("Shop", document).message).toMatch(/github-token at line 3/);
  });

  it("places a multi-line rule on the line where it begins", () => {
    // `private-key-block` spans lines on purpose. A line-by-line pass could not
    // see it and reported it without a line; the lines now come from the scan
    // itself (#3667), so the block is placed where it starts.
    // The armour is assembled from a label rather than written out, so the
    // literal `gitleaks` scans for never appears in this source file
    // (`redact.test.ts` builds its fixture the same way).
    const pem = [`-----BEGIN ${PEM_LABEL}-----`, "a".repeat(64), `-----END ${PEM_LABEL}-----`].join(
      "\n",
    );
    const message = rejection(
      "Shop",
      `system Shop {\n  service api {\n    description "${pem}"\n  }\n}\n`,
    ).message;
    expect(message).toContain("(private-key-block at line 3)");
  });

  it("names every line a rule fired on, once each, in order", () => {
    const secret = `ghp_${"a".repeat(36)}`;
    const document =
      `system Shop {\n  service api {\n    description "${secret} ${secret}"\n  }\n` +
      `  service web {\n    description "${secret}"\n  }\n}\n`;
    expect(rejection("Shop", document).message).toContain("(github-token at line 3, 6)");
  });

  it("names the first ten lines of a rule and counts the rest", () => {
    // A document at the size cap can hold tens of thousands of findings.
    const secret = `ghp_${"a".repeat(36)}`;
    const services = Array.from(
      { length: 12 },
      (_unused, index) => `  service s${index} {\n    description "${secret}"\n  }\n`,
    ).join("");
    const message = rejection("Shop", `system Shop {\n${services}}\n`).message;
    expect(message).toContain(
      "(github-token at line 3, 6, 9, 12, 15, 18, 21, 24, 27, 30 and 2 more)",
    );
  });

  it("locates a refusal in a document at the size cap in bounded time (#3667)", () => {
    // Locating used to scan every line again with every rule: 1 MiB of blank
    // lines holding one token took over four seconds, against a 5-second CPU
    // limit on the Worker. One scan places it in tens of milliseconds.
    const secret = `ghp_${"a".repeat(36)}`;
    const tail = `  service api {\n    description "${secret}"\n  }\n}\n`;
    const head = "system Shop {\n";
    const blank = MAX_SUBMISSION_BYTES - head.length - tail.length;
    const document = head + "\n".repeat(blank) + tail;
    const started = performance.now();
    const message = rejection("Shop", document).message;
    expect(performance.now() - started).toBeLessThan(1000);
    expect(message).toContain(`(github-token at line ${blank + 3})`);
  });

  it("accepts Japanese prose after a secret-sounding name (#3879)", () => {
    // The same sentence in English was accepted: its value stopped at the
    // first space. Japanese has none, so the whole sentence read as a secret.
    const krs = withDescription("ApiKeySetup: 保存されたキーがないとき、Chat タブに通知を表示する");
    expect(validateSubmission("Shop", krs).ok).toBe(true);
  });

  it("still refuses a bare secret written inside Japanese prose (#3879)", () => {
    // Built at run time so no literal in this file reads as a key to `gitleaks`.
    const value = "a1B2c3D4".repeat(2);
    const krs = withDescription(`APIキーは API_KEY=${value} を使う`);
    expect(rejection("Shop", krs).message).toMatch(/assigned-secret-bare at line 3/);
  });

  it("never puts the matched value in the message, wherever it was found", () => {
    const secret = `ghp_${"a".repeat(36)}`;
    expect(rejection(`Shop ${secret}`, KRS).message).not.toContain(secret);
    expect(rejection("Shop", withDescription(secret)).message).not.toContain(secret);
  });

  it("does not judge the decomposition, only that it opens", () => {
    // The quality of the decomposition is the submitter's own. A service that
    // rejected their idea of a boundary would be vouching for something it
    // has no standing to vouch for.
    const oneBigDomain = `system Everything {\n  domain all {\n${Array.from(
      { length: 40 },
      (_unused, index) => `    usecase u${index}`,
    ).join("\n")}\n  }\n}\n`;
    expect(validateSubmission("Everything", oneBigDomain).ok).toBe(true);
  });
});
