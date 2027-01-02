import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeRecordAddresses, findRecordAddresses } from "./record-addresses.ts";

const kinds = (source: string) => findRecordAddresses("x.md", source).map((f) => f.kind);

describe("findRecordAddresses (TPL-2254)", () => {
  it.each([
    ["a branch preview", "`feat-permalink.karasu.pages.dev` で確認済み", "preview-host"],
    ["a hash preview", "https://d5b2bda2.karasu.pages.dev/r/foo", "preview-host"],
    ["a docs preview", "https://fix-x.karasu-docs.pages.dev/karasu/", "preview-host"],
    ["a worktree path", "cd .worktrees/cli-render", "session-path"],
    ["a claude worktree path", "`.claude/worktrees/feat/x/index.krs`", "session-path"],
    ["npm run dev", "- App running (`npm run dev`)", "dev-server-command"],
    ["pnpm dev", "1. `pnpm dev` で起動", "dev-server-command"],
    ["pnpm run dev", "pnpm run dev", "dev-server-command"],
    ["a filtered dev", "`pnpm --filter @karasu-tools/app dev` →", "dev-server-command"],
    ["-F", "pnpm -F @karasu-tools/app dev", "dev-server-command"],
    ["--filter=", "pnpm --filter=@karasu-tools/app dev", "dev-server-command"],
    ["-C", "pnpm -C packages/app dev", "dev-server-command"],
    ["-r", "pnpm -r dev", "dev-server-command"],
    ["npm -w", "npm -w packages/app run dev", "dev-server-command"],
    ["yarn", "yarn dev", "dev-server-command"],
    ["pnpm preview", "pnpm --filter @karasu-tools/app preview", "dev-server-command"],
    ["run preview", "pnpm --filter @karasu-tools/docs-site run preview", "dev-server-command"],
    ["npm start", "npm start", "dev-server-command"],
    ["pnpm exec vite", "pnpm exec vite", "dev-server-command"],
    ["a filtered exec", "pnpm --filter @x/app exec vite --port 5173", "dev-server-command"],
    ["flags after run", "pnpm run --filter @x/app dev", "dev-server-command"],
    ["npm run with a workspace", "npm run --workspace=packages/app dev", "dev-server-command"],
    ["yarn vite", "yarn vite", "dev-server-command"],
    ["npx vite", "npx vite --port 5173", "dev-server-command"],
    ["vite dev", "vite dev", "dev-server-command"],
    ["astro dev", "`astro dev` で開く", "dev-server-command"],
    ["the dev server's address", "http://localhost:5173/", "dev-server-command"],
    ["a relative worktree path", "../.worktrees/x/a", "session-path"],
    ["a home worktree path", "~/.claude/worktrees/x/a", "session-path"],
    ["an absolute worktree path", "/workspaces/karasu/.claude/worktrees/feat/x/a", "session-path"],
    ["a dev container path", "`/workspaces/dify/index.krs` を開く", "machine-path"],
    ["a linux home", "karasu render /home/alice/model/index.krs", "machine-path"],
    ["a mac home", "open /Users/alice/model/index.krs", "machine-path"],
    ["a file URL to a home", "file:///Users/alice/all.svg", "machine-path"],
    ["a path from the home shorthand", "`~/dify/index.krs`", "machine-path"],
    ["a path from $HOME", "$HOME/dify/index.krs", "machine-path"],
    ["a path in a code tag", "<code>/workspaces/x</code>", "machine-path"],
    ["a path in a strong tag", "<strong>/home/alice/x</strong>", "machine-path"],
    ["a path right after a quote marker", ">/workspaces/x", "machine-path"],
    ["root's home", "/root/dify/index.krs", "machine-path"],
    ["a windows home seen from WSL", "/mnt/c/Users/alice/index.krs", "machine-path"],
    ["a folder name in Japanese", "/workspaces/日本/index.krs", "machine-path"],
    ["a path right after Japanese prose", "手元で/home/alice/index.krs を開く", "machine-path"],
    ["a path in prose after a code span", "`index.krs`から/home/alice/x.krs", "machine-path"],
    ["a plain worktrees folder", "/workspaces/worktrees/feat/index.krs", "machine-path"],
    ["a folder ending in worktrees", "/home/alice/my-worktrees/x/index.krs", "machine-path"],
    ["a windows home", "`C:\\Users\\alice\\index.krs`", "machine-path"],
    [
      "an absolute path with a placeholder worktree",
      "/workspaces/karasu/.claude/worktrees/<branch>",
      "machine-path",
    ],
  ])("flags %s", (_name, source, kind) => {
    expect(kinds(source)).toEqual([kind]);
  });

  it.each([
    ["the production host", "https://karasu.pages.dev/"],
    ["a placeholder host", "`<branch>.karasu.pages.dev`"],
    ["an elided host", "`…pages.dev/karasu/`"],
    ["another site's host", "https://foo.other.pages.dev"],
    ["a mention of the directory", "places the checkout under .claude/worktrees of the main one"],
    ["wrangler, which is the subject of a record", "`wrangler pages dev` は無視する"],
    ["karasu serve", "`karasu serve` を起動し http://localhost:3000 を開く"],
    ["a build command", "pnpm --filter @karasu-tools/app build"],
    ["a word starting with dev", "pnpm devtools"],
    ["a test run", "pnpm vitest run src/a.test.ts"],
    ["a package named after a tool", "pnpm --filter vite-plugin-x build"],
    ["a script named after one", "pnpm dev-tools"],
    ["vite preview as a subject", "`vite preview` を相手にする e2e には現れない"],
    ["a build", "pnpm --filter @karasu-tools/docs-site run build"],
    ["npx vitest", "npx vitest run"],
    ["vite build", "pnpm exec vite build"],
    ["a placeholder worktree", "`.claude/worktrees/<branch-name>`"],
    ["the worktree directory", "`.claude/worktrees/` 配下に置く"],
    ["a source path through a home directory", "`packages/docs-site/home/en.md`"],
    ["a URL whose path has home in it", "https://example.com/home/en"],
    ["a path under a placeholder host", "`<origin>/home/en` と `{base}/home/en`"],
    ["a source path through a folder in Japanese", "packages/日本/home/en.md"],
    ["a relative path whose first folder is in Japanese", "`日本/home/index.krs` を開く"],
    ["the same path in a second code span", "`a` と `日本/home/index.krs`"],
    ["a URL through a segment in Japanese", "https://example.com/日本/home/en"],
    ["a URL with a user directory", "https://example.com/~/x"],
    ["a placeholder home", "`/home/<user>/`"],
    ["an elided path", "`/workspaces/...` のような絶対パス"],
    ["other placeholder homes", "`/home/{user}/x` と `/home/$USER/x`"],
    ["roots listed in Japanese prose", "「/workspaces/」や /workspaces/、/home/ の下"],
    ["the workspace root by itself", "`/workspaces/` の下"],
    ["a step's own output", "karasu render index.krs -o /tmp/out.svg"],
    ["a kept AT's serve port", "http://localhost:3000"],
  ])("leaves %s alone", (_name, source) => {
    expect(kinds(source)).toEqual([]);
  });

  it("does not backtrack on a long run of flags", () => {
    const started = performance.now();
    expect(kinds(`pnpm ${"--flag ".repeat(60)}build`)).toEqual([]);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("reports a markdown link's repeated host once", () => {
    const link = "[a.karasu.pages.dev](https://a.karasu.pages.dev)";
    expect(kinds(link)).toEqual(["preview-host"]);
  });

  it("reports the line and the text as written", () => {
    expect(findRecordAddresses("x.md", "one\n> at `abc.karasu.pages.dev` で\n")).toEqual([
      { file: "x.md", line: 2, kind: "preview-host", text: "abc.karasu.pages.dev" },
    ]);
    expect(findRecordAddresses("x.md", "run `/workspaces/dify/index.krs`")).toEqual([
      { file: "x.md", line: 1, kind: "machine-path", text: "/workspaces/dify/index.krs" },
    ]);
    expect(findRecordAddresses("x.md", "`C:\\Users\\alice\\index.krs`")).toEqual([
      { file: "x.md", line: 1, kind: "machine-path", text: "C:\\Users\\alice\\index.krs" },
    ]);
    expect(findRecordAddresses("x.md", "「/home/alice/x」を開く")[0]?.text).toBe("/home/alice/x");
    // Two code tags are two references, and neither takes the closing markup.
    const tags = "<code>/home/alice/a</code>,<code>/Users/bob/b</code>";
    expect(findRecordAddresses("x.md", tags).map((f) => f.text)).toEqual([
      "/home/alice/a",
      "/Users/bob/b",
    ]);
    expect(findRecordAddresses("x.md", "cd .worktrees/cli-render")[0]?.text).toBe(
      ".worktrees/cli-render",
    );
  });
});

describe("analyzeRecordAddresses", () => {
  it("finds nothing in this repo's records", () => {
    expect(analyzeRecordAddresses(resolve(import.meta.dirname, "../.."))).toEqual([]);
  });

  it("reports nothing for a repo without records", () => {
    expect(analyzeRecordAddresses("/nonexistent")).toEqual([]);
  });
});
