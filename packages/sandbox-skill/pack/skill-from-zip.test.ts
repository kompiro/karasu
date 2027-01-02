import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { RAW_CHARACTERS } from "@karasu-tools/app/embedded-project";
import { type Browser, chromium, type FrameLocator, type Page } from "playwright";
import { unzipSync } from "fflate";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  formatPackage,
  noticedPackages,
  packagesOfModules,
  viteChunksInMemory,
} from "../../../scripts/ci/bundled-packages.ts";
import { parseZipForImport } from "../../app/src/utils/import-project-zip.ts";

/**
 * The skill as a user gets it (#4569, TPL-1024 / TPL-1681): built by the
 * package's own `build`, unpacked outside the repository, and run with no
 * network. The unit tests import the sources, so they cannot see a ZIP that
 * misses a file.
 */
const PACKAGE = resolve(import.meta.dirname, "..");
const REPO = resolve(PACKAGE, "../..");
const APP = join(REPO, "packages/app");

let temp: string;
let skill: string;
let work: string;
/** The environment of the sandbox: no network, and not Vitest's own variables. */
let sandbox: NodeJS.ProcessEnv;

beforeAll(() => {
  const env = { ...process.env, VITEST: undefined, NODE_ENV: undefined };
  execFileSync("pnpm", ["run", "build"], { cwd: PACKAGE, env, stdio: "pipe" });
  temp = mkdtempSync(join(tmpdir(), "karasu-sandbox-skill-"));
  for (const [path, bytes] of Object.entries(
    unzipSync(readFileSync(join(PACKAGE, "dist/karasu-reverse-sandbox.zip"))),
  )) {
    mkdirSync(dirname(join(temp, path)), { recursive: true });
    writeFileSync(join(temp, path), bytes);
  }
  skill = join(temp, "karasu-reverse-sandbox");
  work = join(temp, "work");

  const offline = join(temp, "offline.mjs");
  writeFileSync(
    offline,
    `import net from "node:net";
import dgram from "node:dgram";
import dns from "node:dns";
import { syncBuiltinESMExports } from "node:module";
const refuse = () => {
  process.stderr.write("NETWORK USED\\n");
  process.exit(86);
};
net.Socket.prototype.connect = refuse;
dgram.Socket.prototype.send = refuse;
dns.lookup = dns.promises.lookup = refuse;
syncBuiltinESMExports();
`,
  );
  sandbox = { ...env, NODE_OPTIONS: `--import=${offline}` };
  setup("exit 1");
});
afterAll(() => {
  if (temp) rmSync(temp, { recursive: true, force: true });
});

/** Runs `setup.mjs` with an `npm` that does `npm`. */
function setup(npm: string) {
  const bin = join(temp, "bin");
  mkdirSync(bin, { recursive: true });
  writeFileSync(join(bin, "npm"), `#!/bin/sh\n${npm}\n`);
  chmodSync(join(bin, "npm"), 0o755);
  return execFileSync("node", [join(skill, "scripts/setup.mjs"), work], {
    cwd: temp,
    encoding: "utf8",
    env: { ...sandbox, PATH: `${bin}:${process.env.PATH}` },
  });
}

/** Runs one of the two commands in the working folder. */
function run(command: "karasu" | "handover", args: string[], input?: string) {
  const { status, stdout, stderr } = spawnSync(join(work, command), args, {
    cwd: work,
    encoding: "utf8",
    env: sandbox,
    input,
  });
  return { status, stdout, stderr };
}

function ok(command: "karasu" | "handover", args: string[], input?: string): string {
  const result = run(command, args, input);
  expect(result, `${command} ${args.join(" ")}`).toMatchObject({ status: 0 });
  return result.stdout;
}

function files(contents: Record<string, string>): void {
  for (const [path, text] of Object.entries(contents)) {
    mkdirSync(dirname(join(work, path)), { recursive: true });
    writeFileSync(join(work, path), text);
  }
}

const read = (path: string) => readFileSync(join(work, path), "utf8");

describe("the unpacked skill", () => {
  it("names the CLI version it carries, and has no mark left", () => {
    const { version } = JSON.parse(
      readFileSync(join(REPO, "packages/cli/package.json"), "utf8"),
    ) as { version: string };
    const guide = readFileSync(join(skill, "SKILL.md"), "utf8");
    expect(guide).toContain(`karasu ${version}`);
    expect(guide).not.toMatch(/\{\{|\}\}/);
    expect(ok("karasu", ["--version"])).toContain(`karasu ${version}\n`);
  });

  it("the offline preload stops a command that uses the network", () => {
    const result = spawnSync("node", ["-e", 'fetch("http://127.0.0.1:8099").catch(() => {})'], {
      env: sandbox,
      encoding: "utf8",
    });
    expect(result).toMatchObject({ status: 86, stderr: "NETWORK USED\n" });
  });

  it("names every package in the viewer", async () => {
    const chunks = await viteChunksInMemory(APP, "vite.standalone.config.ts", { inlined: true });
    const packages = packagesOfModules(
      chunks.flatMap(({ modules }) => modules),
      APP,
    ).map(formatPackage);
    expect(packages.some((name) => name.startsWith("react-dom@"))).toBe(true);
    const named = noticedPackages(readFileSync(join(skill, "THIRD_PARTY_NOTICES.md"), "utf8"));
    expect(named.map(formatPackage)).toEqual(expect.arrayContaining(packages));
  });
});

describe("setup.mjs", () => {
  it("has one line for the user when npm has a newer version", () => {
    const output = setup("echo 999.0.0");
    expect(output).toContain("karasu 999.0.0 is out");
    expect(output).toContain("https://github.com/kompiro/karasu/releases?q=karasu-reverse-sandbox");
  });

  it("has none when npm fails, has the same version, or does not answer", () => {
    const { version } = JSON.parse(
      readFileSync(join(skill, "vendor/karasu/package.json"), "utf8"),
    ) as { version: string };
    expect(setup("exit 1")).not.toContain("is out");
    expect(setup(`echo ${version}`)).not.toContain("is out");
    const started = Date.now();
    expect(setup("exec sleep 60")).not.toContain("is out");
    expect(Date.now() - started).toBeLessThan(15_000);
  });
});

describe("the commands of the guide, with no network", () => {
  it("draft, extend, check and format a model", () => {
    files({
      "index.krs": "system Shop {\n  service Api {\n    domain Orders @draft { }\n  }\n}\n",
      "compose.yml": "services:\n  api:\n    image: shop/api\n",
      "karasu.map.yaml": "api: Api\n",
    });
    ok("karasu", [
      ...["translate", "--from", "compose", "compose.yml"],
      ...["--map", "karasu.map.yaml", "-o", "deploy.krs"],
    ]);
    ok("karasu", ["apply", "index.krs"], read("deploy.krs"));
    expect(read("index.krs")).toMatch(/realizes\s+Api/);
    ok("karasu", ["check", "index.krs"]);

    // The block of step 5 takes the place of the outline's, wherever that is.
    ok(
      "karasu",
      ["apply", "index.krs"],
      'domain Orders {\n  label "Orders"\n  usecase Place { label "Place an order" }\n}\n',
    );
    expect(read("index.krs").match(/domain Orders/g)).toHaveLength(1);
    expect(read("index.krs")).toContain("usecase Place");
    expect(read("index.krs")).not.toContain("@draft");

    ok("karasu", ["fmt", "index.krs"]);
    expect(ok("karasu", ["coverage", "index.krs"])).toContain("Orders");
    expect(ok("karasu", ["reference", "syntax"])).toContain("usecase");

    files({ "broken.krs": "system {" });
    expect(run("karasu", ["check", "broken.krs"]).status).toBe(1);
  });
});

describe("the configuration files of the guide", () => {
  it("fill the store and the service that the outline has, once each", () => {
    files({
      "infra/index.krs":
        'system Shop {\n  service Api {\n    domain Orders {}\n  }\n  database ShopDb {}\n  Api -> ShopDb "reads"\n}\n',
      "infra/schema.sql": "CREATE TABLE orders (id int primary key);",
      "infra/wrangler.toml":
        'name = "api"\nmain = "x.ts"\n[[d1_databases]]\nbinding = "ShopDb"\ndatabase_name = "s"\ndatabase_id = "x"\n',
    });
    const into = (args: string[]) =>
      ok("karasu", ["apply", "infra/index.krs"], ok("karasu", ["translate", ...args]));
    into(["--from", "wrangler", "infra/wrangler.toml", "--system", "Shop"]);
    into(["--from", "db", "infra/schema.sql", "--granularity", "table", "--database", "ShopDb"]);

    const model = read("infra/index.krs");
    expect(model.match(/^system /gm)).toHaveLength(1);
    expect(model.match(/service Api/g)).toHaveLength(1);
    expect(model.match(/database ShopDb/g)).toHaveLength(1);
    expect(model).toContain("domain Orders");
    expect(model).toContain("table OrdersTable");
    expect(model).toMatch(/realizes ShopDb/);
    // What the guide says to delete: outside the system, so easy to find.
    expect(model).toMatch(/^domain ShopDb/m);
  });
});

/** What a repository could hold to get out of the page, as text that must be shown. */
const HOSTILE = "</script><script>globalThis.ran=1</script><!-- $& $' \u200b";

const MODEL = {
  "shop/index.krs": `@import "./look.krs.style"
import { Payment } from "./parts/payment.krs"
system Shop {
  service Api {
    label "API"
    domain Orders {
      label "Orders ${HOSTILE}"
      link "./notes/Orders $& <!--.md" "Orders note"
      usecase Place { label "Place an order" }
    }
  }
  Api -> Payment "charges"
}
`,
  "shop/look.krs.style": "#Api { background-color: #ffeecc; }\n",
  "shop/parts/payment.krs": 'service Payment { label "Payment" }\n',
  "shop/notes/Orders $& <!--.md": `# Orders note\n\nThe boundary. \`${HOSTILE}\`\n\n<script>globalThis.ran=1</script>\n`,
  "shop/notes/unlinked.md": "nobody links to this",
};

describe("handover.mjs", () => {
  let html: string;
  let output: string;
  beforeAll(() => {
    files(MODEL);
    output = ok("handover", ["shop/index.krs", "--name", "acme/shop"]);
    html = read("architecture.html");
  });

  it("says what it wrote", () => {
    expect(output).toContain("architecture.html and shop-karasu.zip");
  });

  it("the page has no raw control character, and neither file has the note nobody links to", () => {
    expect(html.match(RAW_CHARACTERS)).toBeNull();
    expect(html).not.toContain("nobody links to this");
    const zip = unzipSync(readFileSync(join(work, "shop-karasu.zip")));
    expect(Object.keys(zip).sort()).toEqual(
      Object.keys(MODEL)
        .filter((path) => !path.includes("unlinked"))
        .sort(),
    );
  });

  it("the app imports the ZIP as the same project", () => {
    const bytes = new Uint8Array(readFileSync(join(work, "shop-karasu.zip")));
    const imported = JSON.stringify(parseZipForImport(bytes));
    expect(imported).toContain("Orders $& <!--.md");
    expect(imported).toContain("background-color: #ffeecc");
    expect(imported).toContain("parts/payment.krs");
  });

  it("writes nothing and names the file when the model uses one that is not there", () => {
    files({ "lost/index.krs": 'system S { service A { link "./gone.md" "Gone" } }' });
    const result = run("handover", ["lost/index.krs", "--name", "lost", "--out", "lost/out"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("gone.md");
    expect(() => read("lost/out/architecture.html")).toThrow(/ENOENT/);
  });

  describe("in a frame with an opaque origin, as Claude shows a file", () => {
    let browser: Browser;
    let server: Server;
    let page: Page;
    let frame: FrameLocator;
    const requests: string[] = [];
    const errors: string[] = [];

    beforeAll(async () => {
      server = createServer((request, response) => {
        response.setHeader("content-type", "text/html; charset=utf-8");
        response.end(
          request.url === "/page"
            ? html
            : '<link rel="icon" href="data:,"><iframe sandbox="allow-scripts" src="/page" style="width:1000px;height:640px">',
        );
      }).listen(0, "127.0.0.1");
      await new Promise((listening) => server.once("listening", listening));
      browser = await chromium.launch();
      page = await browser.newPage({ viewport: { width: 1100, height: 720 } });
      page.setDefaultTimeout(10_000);
      page.on("request", (request) => requests.push(request.url()));
      page.on("pageerror", (error) => errors.push(String(error)));
      page.on("console", (message) => {
        if (message.type() === "error") errors.push(message.text());
      });
      const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
      await page.goto(`${origin}/`);
      frame = page.frameLocator("iframe");
    });
    afterAll(async () => {
      await browser?.close();
      server?.close();
    });

    it("drills down and opens a note, runs no text of the model, and asks for nothing", async () => {
      const node = (id: string) => frame.locator(`svg [data-node-id="${id}"]`);
      await node("Payment").waitFor();
      await node("Api").click();
      await node("Orders").waitFor();
      const drawn = await node("Orders").evaluate((card) => card.textContent);
      expect(drawn).toContain("<script>");

      await node("Orders").locator("[data-document-button]").click();
      const note = frame.getByRole("complementary", { name: "Document" });
      await note.getByRole("heading", { name: "Orders note" }).waitFor();
      expect(await note.textContent()).toContain(HOSTILE);

      await node("Orders").click({ position: { x: 20, y: 12 } });
      await node("Place").waitFor();

      const ran = await frame.locator("body").evaluate(() => (globalThis as { ran?: 1 }).ran);
      expect(ran).toBeUndefined();
      expect(errors).toEqual([]);
      // The test's own page and the handed-over one, and nothing after them.
      const asked = requests.filter((url) => !/^(data|blob):/.test(url));
      expect(asked.map((url) => new URL(url).pathname)).toEqual(["/", "/page"]);
    });
  });
});
