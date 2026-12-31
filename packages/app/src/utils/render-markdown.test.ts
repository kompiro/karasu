// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { renderMarkdown } from "./render-markdown.js";

const dom = (source: string): HTMLElement => {
  const root = document.createElement("div");
  root.innerHTML = renderMarkdown(source);
  return root;
};

describe("renderMarkdown", () => {
  it("keeps every element Markdown produces", () => {
    const root = dom(
      [
        "# h1\n\n###### h6",
        "**strong** _em_ ~~del~~ `code` [link](https://example.com/a?b=1 'title')  \nnext line",
        "> quote",
        "- a\n- b",
        "3. three\n4. four",
        "```ts\nconst a = 1 < 2;\n```",
        "| l | r |\n| :-- | --: |\n| 1 | 2 |",
        "---",
      ].join("\n\n"),
    );
    const tags =
      "h1 h6 strong em del code a br blockquote ul li ol pre table thead tbody th td hr".split(" ");
    expect(tags.filter((tag) => !root.querySelector(tag))).toEqual([]);
    const link = root.querySelector("a")!;
    expect(link.getAttribute("href")).toBe("https://example.com/a?b=1");
    expect(link.title).toBe("title");
    expect(root.querySelector("ol")!.getAttribute("start")).toBe("3");
    expect(root.querySelector("td:last-child")!.getAttribute("align")).toBe("right");
    expect(root.querySelector("pre")!.textContent).toContain("1 < 2");
  });

  it("keeps inline HTML that Markdown has no mark for", () => {
    expect(renderMarkdown("H<sub>2</sub>O <kbd>Esc</kbd>")).toContain(
      "H<sub>2</sub>O <kbd>Esc</kbd>",
    );
  });

  it("shows an image as its alternative text and a task list as marks", () => {
    const image = dom("before ![a <b> diagram](https://example.com/a.png) after");
    expect(image.textContent!.trim()).toBe("before a <b> diagram after");
    expect(image.querySelector("img, b")).toBeNull();

    const marks = dom(
      "![AT&amp;T **b** `&lt;c>` \\* &lt;img src=x&gt;](https://example.com/a.png)",
    );
    expect(marks.textContent!.trim()).toBe("AT&T b &lt;c> * <img src=x>");
    expect(marks.querySelector("img")).toBeNull();

    const literal = dom(
      String.raw`![\&copy; **\&lt;** <https://example.com/?a=1&copy;> &copy; [&copy;](x)](https://example.com/a.png)`,
    );
    expect(literal.textContent!.trim()).toBe("&copy; &lt; https://example.com/?a=1&copy; © ©");

    const tasks = dom("- [x] done\n- [ ] open");
    expect([...tasks.querySelectorAll("li")].map((li) => li.textContent!.trim())).toEqual([
      "☑ done",
      "☐ open",
    ]);
  });

  it.each([
    "<style>body { color: red }</style>",
    '<p style="position: fixed">x</p>',
    '<p id="root" class="node-detail-panel" name="x" data-node-id="A" aria-label="y">x</p>',
    '<img src="https://example.com/a.png">',
    '!["><img src=https://example.com/a.png>](https://example.com/b.png)',
    '<video poster="https://example.com/a.png" src="https://example.com/a.mp4"></video>',
    '<audio src="https://example.com/a.mp3"></audio>',
    '<svg><image href="https://example.com/a.png" /></svg>',
    '<math><mtext><img src="https://example.com/a.png"></mtext></math>',
    '<table background="https://example.com/a.png"><tr><td background="https://example.com/a.png">x</td></tr></table>',
    '<form action="https://example.com"><input type="image" src="https://example.com/a.png"><button>go</button></form>',
    '<iframe src="https://example.com"></iframe>',
    '<link rel="stylesheet" href="https://example.com/a.css">',
    '<a href="javascript:alert(1)" onclick="alert(1)">x</a>',
    "[x](javascript:alert(1))",
    "<script>alert(1)</script>",
  ])("drops what Markdown does not produce: %s", (source) => {
    const root = dom(`text\n\n${source}`);
    const elements = [...root.querySelectorAll("*")];
    const attributes = elements.flatMap((el) => el.getAttributeNames());
    expect(elements.map((el) => el.localName)).not.toEqual(
      expect.arrayContaining([
        expect.stringMatching(
          /^(style|img|video|audio|svg|image|math|form|input|button|iframe|link|script)$/,
        ),
      ]),
    );
    expect(attributes).toEqual([]);
    expect(root.textContent).toContain("text");
  });
});
