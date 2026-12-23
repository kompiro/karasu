import { describe, expect, it } from "vitest";
import { assertStructureOnly, locateFindings, redact, StructureOnlyViolation } from "./redact.js";

/**
 * Composed at runtime rather than written as literals, so this file trips
 * neither `gitleaks` nor a reader's alarm: none of these are real.
 */
const PEM_LABEL = "RSA PRIVATE KEY";

const fake = {
  githubToken: `ghp_${"A1b2C3d4E5f6G7h8I9j0".repeat(2)}`,
  awsKeyId: `AKIA${"IOSFODNN7EXAMPLE".slice(0, 16)}`,
  slack: `xoxb-${"1".repeat(12)}-${"2".repeat(12)}-${"a1b2c3d4e5f6".slice(0, 12)}`,
  stripe: `sk_live_${"4eC39HqLyjWDarjtT1zdp7dc".slice(0, 24)}`,
  google: `AIza${"SyD-1234567890abcdefghijklmnopqrstu".slice(0, 35)}`,
  anthropic: `sk-ant-${"api03-abcdefghijklmnopqrstuvwxyz".slice(0, 28)}`,
  jwt: `eyJ${"hbGciOiJIUzI1NiJ9"}.${"eyJzdWIiOiIxMjM0NTY3ODkwIn0"}.${"dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk"}`,
  pem: [`-----BEGIN ${PEM_LABEL}-----`, "MIIEowIBAAKCAQEA", `-----END ${PEM_LABEL}-----`].join(
    "\n",
  ),
};

describe("redact", () => {
  it.each([
    ["github-token", fake.githubToken],
    ["aws-access-key-id", fake.awsKeyId],
    ["slack-token", fake.slack],
    ["stripe-key", fake.stripe],
    ["google-api-key", fake.google],
    ["anthropic-key", fake.anthropic],
    ["jwt", fake.jwt],
  ])("redacts a %s and nothing around it", (ruleId, secret) => {
    // The exact text matters. A `contains` assertion passes even if the rule
    // is `/\S+/` and shredded the whole line, which is how an unanchored
    // pattern would ship looking tested.
    const result = redact(`const key = "${secret}";`);
    expect(result.text).toBe(`const key = "[REDACTED:${ruleId}]";`);
    expect(result.findings).toEqual([{ ruleId, where: "input", length: secret.length }]);
  });

  it("redacts a whole PEM block, not just its armour", () => {
    const result = redact(`const key = \`${fake.pem}\`;`);
    expect(result.text).not.toContain("MIIEowIBAAKCAQEA");
    expect(result.text).toContain("[REDACTED:private-key-block]");
  });

  it("keeps the key name and drops only the value", () => {
    // The model still learns the config has a password field, which is real
    // structure, without learning the password.
    const result = redact('database_password = "hunter2-but-longer-and-real"');
    expect(result.text).toBe('database_password = "[REDACTED:assigned-secret]"');
  });

  it("keeps a connection string's scheme, user and host", () => {
    const result = redact("postgres://app_user:s3cr3t-p4ssw0rd@db.internal:5432/orders");
    expect(result.text).toBe(
      "postgres://app_user:[REDACTED:connection-string-password]@db.internal:5432/orders",
    );
  });

  it("reports a finding's length but never the secret", () => {
    const result = redact(`const key = "${fake.githubToken}";`, "src/config.ts");
    expect(result.findings).toEqual([
      { ruleId: "github-token", where: "src/config.ts", length: fake.githubToken.length },
    ]);
    expect(JSON.stringify(result.findings)).not.toContain(fake.githubToken.slice(0, 12));
  });

  it("redacts every occurrence, not only the first", () => {
    const result = redact(`${fake.githubToken} and ${fake.githubToken}`);
    expect(result.text).toBe("[REDACTED:github-token] and [REDACTED:github-token]");
    expect(result.findings).toHaveLength(2);
  });

  it("is not stateful across calls", () => {
    // A shared global regex would make every other call miss.
    const source = `const key = "${fake.githubToken}";`;
    const counts = [0, 1, 2].map(() => redact(source).findings.length);
    expect(counts).toEqual([1, 1, 1]);
  });

  describe("what it must leave alone", () => {
    it.each([
      ["a normal identifier", "const applicationSecretsManager = new SecretsManager();"],
      ["a git commit SHA", `const base = "${"a1b2c3d4".repeat(5)}";`],
      ["a UUID", 'const id = "3f2504e0-4f89-11d3-9a0c-0305e82c3301";'],
      ["a base64 asset", 'const px = "iVBORw0KGgoAAAANSUhEUg==";'],
      ["an import path", 'import { sign } from "./crypto/private-key-loader.js";'],
      ["a type name", "interface ApiKeyRotationPolicy { intervalDays: number }"],
      ["a tokenizer name", 'tokenizer = "gpt2-base-cased"'],
      ["a password-strength helper", "passwordStrength(candidate)"],
      ["an env reference", 'password = "${DB_PASSWORD}"'],
      ["a shell env reference", 'api_key = "$OPENAI_API_KEY"'],
      ["a function call", 'secret = "getSecret(name)"'],
      ["a documented placeholder", 'password = "changeme"'],
      ["a mask", 'token = "xxxxxxxxxxxx"'],
      ["a two-segment base64 string", 'const pair = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0";'],
    ])("leaves %s untouched", (_name, source) => {
      // A rule set that eats ordinary code produces a worthless model, and a
      // worthless safety measure is one that gets turned off.
      expect(redact(source)).toEqual({ text: source, findings: [] });
    });

    it("leaves an unquoted assignment alone", () => {
      // `password = getenv("DB_PASSWORD")` is a reference. Redacting it would
      // erase the fact that the value comes from the environment.
      const source = 'password = getenv("DB_PASSWORD")';
      expect(redact(source).findings).toEqual([]);
    });

    it("leaves a short assigned value alone", () => {
      expect(redact('token = "abc"').findings).toEqual([]);
    });

    it("leaves a dotted reference alone", () => {
      expect(redact("apiKey = config.credentials.token").findings).toEqual([]);
    });

    it("leaves an empty document alone", () => {
      expect(redact("")).toEqual({ text: "", findings: [] });
    });

    it("defaults the finding's location to input", () => {
      expect(redact(`const k = "${fake.githubToken}";`).findings[0]?.where).toBe("input");
    });
  });
});

describe("what the review found leaking", () => {
  it("redacts the value, not an earlier copy of it in the key name", () => {
    // `match.replace(secret, ...)` replaced the *first* occurrence inside the
    // match, so the key name was redacted and the value shipped.
    expect(redact('hunter2plus_password = "hunter2plus"').text).toBe(
      'hunter2plus_password = "[REDACTED:assigned-secret]"',
    );
  });

  it("redacts the password, not a matching substring of the username", () => {
    expect(redact("postgres://s3cr3tadmin:s3cr3t@db.internal:5432/orders").text).toBe(
      "postgres://s3cr3tadmin:[REDACTED:connection-string-password]@db.internal:5432/orders",
    );
  });

  it("redacts a bcrypt hash instead of reading it as an env reference", () => {
    // `^[$<{]` treated every `$2b$…` as `${VAR}`.
    const hash = `$2b$10$${"N9qo8uLOickgx2ZMRZoMye".padEnd(53, "IjZAgcfl7p92ldGxad68LJZd")}`;
    const result = redact(`users.push({ hash: "${hash}" });`);
    expect(result.text).not.toContain(hash);
    expect(result.findings.map((f) => f.ruleId)).toContain("bcrypt-hash");
  });

  // Values are assembled at runtime so this file holds no literal that a
  // secret scanner will match — the same reason `fake` is built above.
  const configValue = ["aBcDeFgHiJ", "kLmNoPqRsT", "uVwXyZ0123"].join("");
  it.each([
    [".env", `API_KEY=${configValue}`],
    [".npmrc", `//registry.npmjs.org/:_authToken=${configValue}`],
    ["YAML", `  client_secret: ${configValue}`],
    ["JSON", `  "clientSecret": "${configValue}",`],
    ["Dockerfile", `ENV DB_PASSWORD=${configValue}`],
  ])("redacts an unquoted or config-style secret in %s", (_name, line) => {
    // The most common place a real credential lives does not use quotes.
    const result = redact(line);
    expect(result.findings.length).toBeGreaterThan(0);
    expect(result.text).not.toContain(configValue);
    expect(result.text).toContain("[REDACTED:");
  });

  it("keeps a specific finding rather than letting a generic rule overwrite it", () => {
    // `github_token = "ghp_…"` matched github-token, then assigned-secret
    // re-matched the placeholder and relabelled it.
    const result = redact(`github_token = "${fake.githubToken}"`);
    expect(result.findings.map((f) => f.ruleId)).toEqual(["github-token"]);
    expect(result.text).toBe('github_token = "[REDACTED:github-token]"');
  });

  it("does not refuse a document that quotes its own placeholder", () => {
    // A plausible echo of redacted input, and it made assertStructureOnly
    // throw on output it had itself produced.
    expect(() =>
      assertStructureOnly('system S {\n  service Api\n  description "token: [REDACTED:jwt]"\n}\n'),
    ).not.toThrow();
  });

  it("scans a pathological near-miss input in bounded time", () => {
    // The old `prefix + keyword + suffix` regex was quadratic here: 240 KB
    // took about four seconds, which is a CPU-limit kill on a Worker.
    const hostile = `${"token_".repeat(40_000)}x`;
    const started = performance.now();
    redact(hostile);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("Japanese text around an assignment (#3879)", () => {
  // #3879 narrows `assigned-secret-bare` so that Japanese prose after a
  // secret-sounding name stops reading as a value. The `catches` rows are the
  // real credentials that sit next to Japanese text and must stay caught; they
  // were pinned before the rule changed.
  const value = "a1B2c3D4e5F6g7H8";
  const bare = "[REDACTED:assigned-secret-bare]";

  it.each([
    [
      "a .env line followed by a Japanese comment",
      `API_KEY=${value} # 本番用`,
      `API_KEY=${bare} # 本番用`,
    ],
    ["Japanese right before the name", `本番のAPI_KEY=${value}`, `本番のAPI_KEY=${bare}`],
    [
      "a YAML line with a Japanese comment",
      `api_key: ${value}  # 開発環境`,
      `api_key: ${bare}  # 開発環境`,
    ],
    [
      ".npmrc next to Japanese",
      `社内用 //registry.npmjs.org/:_authToken=${value}`,
      `社内用 //registry.npmjs.org/:_authToken=${bare}`,
    ],
    [
      "a quoted value inside Japanese prose",
      `設定は password = "${value}" です`,
      '設定は password = "[REDACTED:assigned-secret]" です',
    ],
    [
      "a .krs description in Japanese",
      `description "APIキーは API_KEY=${value} を使う"`,
      `description "APIキーは API_KEY=${bare} を使う"`,
    ],
  ])("catches %s", (_name, source, expected) => {
    const ruleId = expected.includes(bare) ? "assigned-secret-bare" : "assigned-secret";
    expect(redact(source)).toEqual({
      text: expected,
      findings: [{ ruleId, where: "input", length: value.length }],
    });
  });

  it("catches a vendor token in Japanese prose", () => {
    expect(redact(`トークン: ${fake.githubToken} を使う`)).toEqual({
      text: "トークン: [REDACTED:github-token] を使う",
      findings: [{ ruleId: "github-token", where: "input", length: fake.githubToken.length }],
    });
  });

  it.each([
    ["kana", `${value}です`],
    ["a kanji", `${value}本番`],
  ])("runs a bare value on through %s to a real stop", (_name, secret) => {
    expect(redact(`API_KEY=${secret} を使う`)).toEqual({
      text: `API_KEY=${bare} を使う`,
      findings: [{ ruleId: "assigned-secret-bare", where: "input", length: secret.length }],
    });
  });

  it.each([
    [
      "the sentence #3879 reported",
      "ApiKeySetup: 保存されたキーがないとき、Chat タブに通知を表示する",
    ],
    ["a sentence after token:", "token: 認証に使う文字列をここに保存する"],
    ["a sentence after password=", "password=ユーザーが入力したものをそのまま使わない"],
    ["a sentence ending in a full stop", "SecretStore: 鍵を暗号化して保存する。"],
    ["a short ASCII word inside the sentence", "authToken: 有効期限はConfigで決める"],
  ])("leaves %s untouched", (_name, source) => {
    // Japanese puts no space between words, so a whole sentence after the
    // colon used to read as one long bare value.
    expect(redact(source)).toEqual({ text: source, findings: [] });
  });

  it.each([
    ["a placeholder word", "DB_PASSWORD=", ["change_me", "９r7V2"]],
    ["a placeholder word, with two CJK runs", "DB_PASSWORD=", ["change_me", "９r7V2９Q3"]],
    ["a placeholder word, ending in CJK", "DB_PASSWORD=", ["change_me", "９r7V2９"]],
    ["a mask", "token=", ["xxxxxxxx", "本番r7V2"]],
    ["a dotted path", "password=", ["config.token", "本番a1B2"]],
    // Prose, refused as the price of judging the whole value: nothing in the
    // text tells it from the rows above.
    ["a dotted path, in a sentence", "token: ", ["config.token", "から読む"]],
  ])("catches a value whose prefix before a CJK character reads as %s", (_name, key, parts) => {
    // Judging only that prefix let the whole credential pass (found by
    // CodeRabbit on #4229). Joined at run time so `gitleaks` reads no literal.
    const secret = parts.join("");
    expect(redact(`${key}${secret}`)).toEqual({
      text: `${key}${bare}`,
      findings: [{ ruleId: "assigned-secret-bare", where: "input", length: secret.length }],
    });
  });

  it.each([
    ["a digit", "password=", ["hunterhunter", "2です"]],
    ["a fullwidth digit", "password=", ["hunterhunter", "９です"]],
    ["a digit after the Japanese", "token=", ["hunterhunter", "本番7"]],
    ["a symbol", "password=", ["correct-horse", "-batteryです"]],
    ["an underscore before the Japanese", "password=", ["hunter_hunter", "です"]],
    ["a fullwidth digit after the Japanese", "password=", ["hunterhunter", "です９"]],
    ["a symbol after the Japanese", "password=", ["hunterhunter", "です!"]],
    ["an underscore after the Japanese", "password=", ["hunterhunter", "です_x"]],
    ["an accented letter", "password=", ["Sécurité", "secretです"]],
    ["fullwidth Latin letters", "password=", ["correcthorse", "ｂａｔｔｅｒｙ"]],
    ["fullwidth Latin letters and Japanese", "password=", ["correcthorse", "ＢＡＴです"]],
    ["fullwidth punctuation but no Japanese letter", "password=", ["correcthorse", "＿battery"]],
    ["letters only, with no Japanese", "password=", ["correcthorse", "battery"]],
  ])("catches a value holding %s, which the prose test must not pass", (_name, key, parts) => {
    // Pinned before the prose test was added.
    const secret = parts.join("");
    expect(redact(`${key}${secret} を使う`)).toEqual({
      text: `${key}${bare} を使う`,
      findings: [{ ruleId: "assigned-secret-bare", where: "input", length: secret.length }],
    });
  });

  it.each([
    ["an identifier", "apiKey: localStorageに保存する"],
    ["an identifier, with more ASCII letters later", "token: TokenManagerがAPIを呼ぶ"],
    ["a placeholder word", "password=changemeです"],
    ["an identifier and halfwidth katakana", "apiKey: localStorageﾆﾎｿﾞﾝ"],
    ["a placeholder word and a bracketed note", "password=changeme（初期値）"],
  ])("leaves %s running into Japanese untouched", (_name, source) => {
    expect(redact(source)).toEqual({ text: source, findings: [] });
  });

  it("needs eight characters before the Japanese, and no more", () => {
    const eight = "a1B2c3D4";
    expect(redact(`token=${eight}です`).text).toBe(`token=${bare}`);
    expect(redact(`token=${eight.slice(1)}です`).findings).toEqual([]);
  });

  it.each([",", ";", "#", "}", ")", "'"])(
    "ends a value that ran through Japanese at `%s`, and catches the next one",
    (stop) => {
      expect(redact(`token=${value}です${stop}API_KEY=${value}`).text).toBe(
        `token=${bare}${stop}API_KEY=${bare}`,
      );
    },
  );

  it("does not catch a letters-only secret with Japanese right after it, unless quoted", () => {
    // The cost of the prose test, written down (kompiro accepted it on #4229).
    const secret = ["correcthorse", "batteryです"].join("");
    expect(redact(`password=${secret}`).findings).toEqual([]);
    expect(redact(`password="${secret}"`).findings.map((f) => f.ruleId)).toEqual([
      "assigned-secret",
    ]);
  });

  it("leaves a placeholder before an ideographic space untouched", () => {
    // U+3000 is in the CJK ranges, but it is a space and ends the value.
    const source = `password=changeme${String.fromCharCode(0x3000)}status`;
    expect(redact(source)).toEqual({ text: source, findings: [] });
  });

  it("catches a Japanese passphrase only when it is quoted", () => {
    // The cost of the narrowing, written down: an unquoted value that starts
    // with Japanese text reads as prose. Quoted, it is still a value.
    expect(redact("PASSPHRASE=日本語のパスフレーズです").findings).toEqual([]);
    expect(redact('PASSPHRASE="日本語のパスフレーズです"').findings.map((f) => f.ruleId)).toEqual([
      "assigned-secret",
    ]);
  });

  it.each([
    ["an accented password", "DB_PASSWORD=", ["Sécurité", "2024!xyz"]],
    ["a German password", "password: ", ["Passwört", "-sehr-geheim-123"]],
    ["a Cyrillic password", "password=", ["пароль", "_очень_секретный"]],
    ["an Arabic token", "token: ", ["ابجد", "_سري_جدا_123456"]],
    ["a Greek-led key", "api_key=", ["π3.1415", "9265358979abc"]],
  ])("still catches %s, written in a script that spaces its words", (_name, key, parts) => {
    // Only the scripts that put no space between words are kept out of the
    // first eight characters. Keeping out every non-ASCII character missed
    // these (found by the review of #3879).
    // Joined at run time so no literal here reads as a key to `gitleaks`.
    const secret = parts.join("");
    expect(redact(`${key}${secret}`)).toEqual({
      text: `${key}[REDACTED:assigned-secret-bare]`,
      findings: [{ ruleId: "assigned-secret-bare", where: "input", length: secret.length }],
    });
  });

  /** Eight characters from one range, so only that range can keep it from being one. */
  const run = (first: number): string =>
    Array.from({ length: 8 }, (_unused, index) => String.fromCharCode(first + index)).join("");

  it.each([
    ["fullwidth letters", "password=ＡＢＣＤＥＦＧＨＩＪ"],
    ["fullwidth brackets and letters", "token: （ＡＢＣＤＥＦＧ）"],
    ["halfwidth katakana", "apiKey: ｶﾀｶﾅﾃﾞｶｲﾀｾﾂﾒｲﾌﾞﾝ"],
    ["CJK unified ideographs", `token: ${run(0x4e00)}`],
    ["CJK Extension A ideographs", `token: ${run(0x3400)}`],
    ["CJK compatibility ideographs", `token: ${run(0xf900)}`],
  ])("leaves %s in Japanese prose untouched", (_name, source) => {
    expect(redact(source)).toEqual({ text: source, findings: [] });
  });
});

describe("a secret inside the value of a name that is not one (#3879)", () => {
  const value = "a1B2c3D4e5F6g7H8";
  const bare = "[REDACTED:assigned-secret-bare]";

  it.each([
    ["after Japanese", "note: AuthServiceはtoken=", ""],
    ["after a path", "note:TokenService/token=", ""],
    ["in a URL query", "url:https://host.example/?token=", ""],
    ["in a later query parameter", "url:https://host.example/?page=2&api_key=", ""],
    ["after a second name that is not one", "note:a/kind=b/password=", ""],
    ["after a port on a secret-sounding host", "url:http://token-service:8080/?token=", ""],
    ["with spaces around `=`", "note: api_token = ", " を使う"],
    [
      "in a query parameter after a reference",
      "url:https://host.example/?token=<token>&api_key=",
      "",
    ],
    ["inside a call", "note:x/token=f(password=", ")"],
    // These four were caught before the scan looked inside a value.
    ["inside a call, after a colon", "note: db_password: connect(password=", ")"],
    ["inside a call, after ` = `", "note: db_password = connect(password=", ")"],
    ["in a URL inside a call", "note: api_token: fetch(host/?token=", ")"],
    ["after a reference and a second ` = `", "note: api_token = settings.api_token = ", ""],
    ["after Japanese and a second ` = `", "note: api_token = localStorageのpassword = ", ""],
  ])("catches one %s", (_name, before, after) => {
    expect(redact(`${before}${value}${after}`)).toEqual({
      text: `${before}${bare}${after}`,
      findings: [{ ruleId: "assigned-secret-bare", where: "input", length: value.length }],
    });
  });

  it("catches one made of letters only after `=`", () => {
    const secret = ["correcthorse", "battery"].join("");
    expect(redact(`note:x/token=${secret}`).text).toBe(`note:x/token=${bare}`);
  });

  it("looks past a word after a colon for an `=` in the same run", () => {
    const secret = ["correcthorse", "battery"].join("");
    expect(redact(`note:x/token: see?token=${secret}`).text).toBe(
      `note:x/token: see?token=${bare}`,
    );
  });

  it("catches one on each side of a stop", () => {
    expect(redact(`note:x/token=${value},note:y/token=${value}`).text).toBe(
      `note:x/token=${bare},note:y/token=${bare}`,
    );
  });

  it.each([
    ["a port on a secret-sounding host", "url: https://token-service:8080/health/live"],
    ["an ARN", "arn:aws:secretsmanager:us-east-1:123456789012:secret:prod/orders-db-1"],
    ["a URN", "urn:ietf:params:oauth:token-type:access_token2"],
    ["an image tag", "image: ghcr.io/example/auth-token:release-2024.1"],
    ["a sentence after a URL", "see https://host.example/oauth/token: exchanges the code"],
    ["a sentence after two names", "Note: ApiKeySetup: displays the notice"],
    ["a sentence with a digit after two names", "Note: ApiKeySetup: OAuth2.0 flow"],
    ["a Japanese sentence after a path", "note:AuthService/token: 認証に使う文字列を保存する"],
    ["Japanese after an identifier", "note:AuthService/apiKey=localStorageに保存する"],
    ["a query with no secret name", "url:https://host.example/?page=2&sort=descending"],
    ["a short query value", "url:https://host.example/?token=abc"],
    ["a short query value before another", "url:https://host.example/?token=abc&sort=descending"],
    ["a placeholder in a query", "url:https://host.example/?token=<your-token>&page=2"],
    ["a variable in a query", "url:https://host.example/?page=2&token=$API_TOKEN&sort=name"],
    ["a URL template", "url:https://host.example/?access_token={access_token}&page=2"],
    ["a URL template with `$`", "url:https://host.example/?token=${ACCESS_TOKEN}"],
    ["a reference", "note:AuthService/token=config.token"],
    ["a placeholder word", "note:AuthService/password=changeme"],
    [
      "an empty query value, then the next line",
      "url:https://host.example/?token=\nPayments2Service",
    ],
    ["a name ending a line", "note: TokenService/token:\nPayments2Service"],
  ])("leaves %s untouched", (_name, source) => {
    expect(redact(source)).toEqual({ text: source, findings: [] });
  });

  it("ends a value at `&` in a URL query only", () => {
    const eight = value.slice(0, 8);
    const caught = [{ ruleId: "assigned-secret-bare", where: "input", length: 12 }];
    expect(redact(`note:x/?token=${eight}&p=1`).findings).toEqual(caught);
    expect(redact(`note:x/?token=${eight.slice(1)}&p=1`).findings).toEqual([]);
    expect(redact(`note:x/token=${eight.slice(1)}&p=12`).findings).toEqual(caught);
  });

  it("reads `{` in a URL query as a template only when it is closed", () => {
    const name = `{${value}`;
    expect(redact(`url:https://host.example/?token=${name}}`).findings).toEqual([]);
    expect(redact(`url:https://host.example/?token=${name}`).text).toBe(
      `url:https://host.example/?token=${bare}`,
    );
  });

  it("does not catch a query value cut short by a raw `&`", () => {
    // The cost of reading a query by its `&`.
    expect(redact(`url:https://host.example/?password=Ab1&${value}`).findings).toEqual([]);
  });

  it("reads `<` as a reference only when it is closed", () => {
    expect(redact(`note:x/token=<${value}>`).findings).toEqual([]);
    expect(redact(`note:x/token=<${value}`).text).toBe(`note:x/token=${bare}`);
    expect(redact(`url:https://host.example/?token=<${value}`).text).toBe(
      `url:https://host.example/?token=${bare}`,
    );
  });

  it.each(["password", "settings.api_token"])(
    "catches an open `<` after `%s`, a value that is the next name",
    (name) => {
      expect(redact(`note: api_token = ${name} = <${value}`).text).toBe(
        `note: api_token = ${name} = ${bare}`,
      );
    },
  );

  it("looks inside a `<…>` that holds another one", () => {
    expect(redact(`note:x/token=<a?password=${value}&b=<c>`).text).toBe(
      `note:x/token=<a?password=${bare}`,
    );
  });

  it("does not look inside the value of a secret name that comes first", () => {
    expect(redact(`db_password: connect(password=${value})`).findings).toEqual([]);
    expect(redact(`api_token = settings.api_token = ${value}`).findings).toEqual([]);
  });

  it("does not catch one after a colon", () => {
    // The cost of leaving ports, ARNs, URNs and sentences alone, written down.
    expect(redact(`note:AuthService/token:${value}`).findings).toEqual([]);
    expect(redact(`note: api_token: ${value}`).findings).toEqual([]);
  });

  it.each([
    ["a query value that names a field", "url:https://host.example/?page_token=nextPageToken"],
    ["a condition", "note:hasToken=isAuthenticated"],
  ])("refuses %s, which reads the same as a secret", (_name, source) => {
    // The cost of looking inside a value, written down.
    expect(redact(source).findings.map((f) => f.ruleId)).toEqual(["assigned-secret-bare"]);
  });

  const LETTERS = 80_000;
  const REPEATS = 100_000;
  it.each([
    // 10 seconds at 80,000 letters while the first letter was a run of them.
    ["letters that turn out not to be prose", `note: ${"a".repeat(LETTERS)}です1`],
    ["the same after a secret name", `token: ${"a".repeat(LETTERS)}です1`],
    // Measuring the value again at each name would be quadratic.
    ["many names in one run", "abc:".repeat(REPEATS)],
    ["many secret names in one run", `note:${"token:".repeat(REPEATS)}`],
    ["many secret calls in one run", `note:${"token=f(".repeat(REPEATS)}`],
    ["many short runs", "note:abcdefgh ".repeat(REPEATS)],
    ["many `<` in one run", `note:${"token=<".repeat(REPEATS)}>`],
    ["many `<` in one query", `note:${"?token=<".repeat(REPEATS)}>`],
    ["many closed `<…>` in one run", `note:${"/token=<abcdefgh>".repeat(REPEATS)}`],
    ["many query parameters", `note:?${"token=abc&".repeat(REPEATS)}`],
  ])("scans %s in bounded time", (_name, hostile) => {
    const started = performance.now();
    redact(hostile);
    expect(performance.now() - started).toBeLessThan(1000);
  });
});

describe("assertStructureOnly", () => {
  it("accepts a .krs that carries no credential", () => {
    expect(() => assertStructureOnly("system Payments {\n  service Ledger\n}\n")).not.toThrow();
  });

  it("refuses rather than scrubs", () => {
    // A hit means a submitter was about to publish something credential-shaped.
    // Scrubbing would store the document and hide the fault, which is the
    // reason this refuses instead.
    const krs = `system S {\n  service Api "${fake.githubToken}"\n}\n`;
    expect(() => assertStructureOnly(krs)).toThrowError(StructureOnlyViolation);
  });

  it("names the rules it matched, and no secret, in the error", () => {
    const krs = `system S {\n  service Api "${fake.stripe}"\n}\n`;
    const thrown = (() => {
      try {
        assertStructureOnly(krs);
        return undefined;
      } catch (cause) {
        return cause as StructureOnlyViolation;
      }
    })();
    expect(thrown?.message).toContain("stripe-key");
    expect(thrown?.message).not.toContain(fake.stripe);
    expect(thrown?.findings[0]?.where).toBe("submission");
  });

  it("accepts a document that describes a redaction", () => {
    // A submitter may legitimately describe a redaction in their model; the
    // placeholder must not itself read as a credential.
    expect(() =>
      assertStructureOnly("system S {\n  service Api\n  // auth: [REDACTED:jwt]\n}\n"),
    ).not.toThrow();
  });
});

describe("locateFindings (#3667)", () => {
  it("gives each finding the line it starts on in the original text", () => {
    const password = "a1B2c3D4".repeat(2);
    const source = [`const a = "${fake.githubToken}";`, `password = "${password}"`].join("\n");
    expect(locateFindings(source)).toEqual([
      { ruleId: "github-token", line: 1 },
      { ruleId: "assigned-secret", line: 2 },
    ]);
  });

  it("counts the lines a replaced multi-line block took, for findings after it", () => {
    // `private-key-block` runs before `jwt`, so by the time `jwt` matches, the
    // three lines of the block are one placeholder. Counting newlines in that
    // rewritten text would put the token on line 4.
    const source = ["system S {", fake.pem, "", `token = "${fake.jwt}"`, "}"].join("\n");
    expect(locateFindings(source)).toEqual([
      { ruleId: "private-key-block", line: 2 },
      { ruleId: "jwt", line: 6 },
    ]);
  });

  it("composes the mapping across several rules that each replaced something", () => {
    // `github-token` and `private-key-block` both rewrite the text before `jwt`
    // runs, so the jwt's offset has to map back through both.
    const source = [`x ${fake.githubToken}`, fake.pem, "", "", `t = "${fake.jwt}"`].join("\n");
    expect(locateFindings(source)).toEqual([
      { ruleId: "github-token", line: 1 },
      { ruleId: "private-key-block", line: 2 },
      { ruleId: "jwt", line: 7 },
    ]);
  });

  it("places a value that starts on an earlier placeholder where the placeholder was", () => {
    const source = `\n\npassword = "${fake.githubToken} suffix"`;
    expect(locateFindings(source)).toEqual([
      { ruleId: "github-token", line: 3 },
      { ruleId: "assigned-secret", line: 3 },
    ]);
  });

  it("places a finding that swallowed an earlier placeholder where its own value starts", () => {
    const source = `\npassword = "prefix ${fake.githubToken} suffix"`;
    expect(locateFindings(source)).toEqual([
      { ruleId: "github-token", line: 2 },
      { ruleId: "assigned-secret", line: 2 },
    ]);
  });

  it("finds what redact finds, in the same order", () => {
    const source = [fake.pem, `k = "${fake.stripe}"`, `API_KEY=${"a1B2c3D4".repeat(2)}`].join("\n");
    expect(locateFindings(source).map((f) => f.ruleId)).toEqual(
      redact(source).findings.map((f) => f.ruleId),
    );
  });

  it("finds nothing in a document with no credential", () => {
    expect(locateFindings("system S {\n  service Api\n}\n")).toEqual([]);
  });
});
