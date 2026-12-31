import type { Locator, Page } from "@playwright/test";
import { openDiagnostics, replaceEditorContent } from "../fixtures/editor.js";
import { clickEdge } from "../fixtures/edges.js";
import { treeContextMenuAction, treeItem } from "../fixtures/file-tree.js";
import { expect, test } from "../fixtures/opfs.js";

/**
 * AT-4479 (`docs/acceptance/4479-documents-beside-diagram.md`): a `link` to a Markdown
 * file of the project opens it beside the diagram, from every place that offers it.
 */
const MODEL = `import { Mail } from "./parts/mail.krs"

system Shop {
  service Orders {
    description "Takes orders"
    link "./notes/Orders.md" "Orders note"
    domain Billing { usecase Pay {} }
    domain Cart { usecase Fill {} }
  }
  service Admin {
    link "./notes/Orders.md"
    link "./notes/Admin.md" "Admin note"
    domain Billing { usecase Refund {} }
  }
  service Stock {
    link "./notes/gone.md" "Lost note"
    link "../q/secret.md"
  }
  Orders -> Admin { link "./notes/Admin.md" "Why Admin" }
}
`;
const MAIL = `system Shop {
  service Mail { link "../notes/Mail.md" "Mail note" }
}
`;
const ORDERS = `# Orders

[Admin](./Admin.md#decisions), [Lost](./gone.md), [Secret](../../q/secret.md)

\`Admin\` \`Pay\` \`Billing\`
`;
const FILES = {
  "index.krs": MODEL,
  "parts/mail.krs": MAIL,
  "notes/Orders.md": ORDERS,
  "notes/Admin.md": `# Admin\n\n${"A paragraph.\n\n".repeat(60)}## Decisions\n\nTwo people.\n`,
  "notes/Mail.md": "# Mail\n",
};

const card = (page: Page, path: string): Locator =>
  page.locator(`.preview-container svg [data-node-path="${path}"]`);
const pane = (page: Page): Locator => page.getByRole("complementary", { name: "Document" });
const heading = (page: Page, name: string): Locator =>
  pane(page).getByRole("heading", { name, exact: true });

test.beforeEach(async ({ page, opfs }) => {
  await opfs.seed({
    projects: [
      { id: "p", name: "P", files: FILES },
      { id: "q", name: "Q", files: { "index.krs": "system Q {}\n", "secret.md": "# Secret\n" } },
    ],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/");
  await expect(card(page, "Shop.Orders")).toBeVisible();
});

test("the card, the panels, the drill-path row and the tree open the documents (AT-A)", async ({
  page,
}) => {
  await card(page, "Shop.Orders").locator("[data-document-button]").click();
  await expect(heading(page, "Orders")).toBeVisible();
  await expect(card(page, "Shop.Orders")).toBeInViewport();

  // Two documents: the panel lists them.
  await card(page, "Shop.Admin").locator("[data-document-button]").click();
  const panel = page.locator(".node-detail-panel");
  await panel.getByRole("button", { name: "📖 Admin note" }).click();
  await expect(heading(page, "Admin")).toBeVisible();
  await panel.getByRole("button", { name: "📖 notes/Orders.md" }).click();
  await expect(heading(page, "Orders")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(pane(page)).toHaveCount(0);
  await panel.getByRole("button", { name: "Close" }).click();

  await clickEdge(page, "Orders->Admin");
  await page.getByRole("button", { name: "📖 Why Admin" }).click();
  await expect(heading(page, "Admin")).toBeVisible();
  await page.locator(".node-detail-panel").getByRole("button", { name: "Close" }).click();

  // Written in an imported file, in another folder.
  await card(page, "Shop.Mail").locator("[data-document-button]").click();
  await expect(heading(page, "Mail")).toBeVisible();

  // The pane stays from one level to the next.
  await card(page, "Shop.Orders").getByText("Orders", { exact: true }).first().click();
  await expect(card(page, "Shop.Orders.Billing")).toBeVisible();
  await expect(heading(page, "Mail")).toBeVisible();
  await page
    .locator(".preview-context-row")
    .getByRole("button", { name: "📖 Orders note" })
    .click();
  await expect(heading(page, "Orders")).toBeVisible();

  await treeItem(page, "notes").click();
  await treeItem(page, "Mail.md").click();
  await expect(heading(page, "Mail")).toBeVisible();
  await expect(treeItem(page, "index.krs")).toHaveClass(/file-tree-item-selected/);
  await treeItem(page, "parts").click();
  await treeItem(page, "mail.krs").click();
  await expect(pane(page)).toHaveCount(0);
});

test("a document the project does not have is a name in the panel, and a warning (AT-B)", async ({
  page,
}) => {
  await expect(card(page, "Shop.Stock").locator("[data-document-button]")).toHaveCount(0);
  await card(page, "Shop.Stock").locator("[data-info-button]").click();
  const panel = page.locator(".node-detail-panel");
  await expect(panel).toContainText("📖 Lost note (./notes/gone.md)");
  await expect(panel).toContainText("📖 ../q/secret.md");
  await expect(panel.getByRole("button", { name: "📖" })).toHaveCount(0);
  await openDiagnostics(page);
  await expect(
    page.locator(".diagnostics-panel__item--warning", { hasText: "gone.md" }),
  ).toHaveCount(1);
  await expect(
    page.locator(".diagnostics-panel__item--warning", { hasText: "secret.md" }),
  ).toHaveCount(1);
});

test("links in a document stay in the project, and a deleted one is reported (AT-C)", async ({
  page,
}) => {
  await card(page, "Shop.Orders").locator("[data-document-button]").click();
  await pane(page).getByRole("link", { name: "Admin", exact: true }).first().click();
  await expect(heading(page, "Decisions")).toBeInViewport();
  await pane(page).getByRole("button", { name: "← Back" }).click();
  await pane(page).getByRole("link", { name: "Secret" }).click();
  await expect(pane(page).getByRole("status")).toBeVisible();
  await expect(pane(page)).not.toContainText("# Secret");
  await pane(page).getByRole("button", { name: "← Back" }).click();
  await expect(heading(page, "Orders")).toBeVisible();

  page.on("dialog", (dialog) => void dialog.accept());
  await treeItem(page, "notes").click();
  await treeContextMenuAction(page, "Orders.md", "Delete");
  await expect(pane(page).getByRole("status")).toContainText("notes/Orders.md");
  // The model is compiled again: the card no longer offers it.
  await expect(card(page, "Shop.Orders").locator("[data-document-button]")).toHaveCount(0);
});

test("an id in a document lights its card, on this level or the one it is on (AT-D)", async ({
  page,
}) => {
  await card(page, "Shop.Orders").locator("[data-document-button]").click();
  await expect(heading(page, "Orders")).toBeVisible();
  // Two Billings: not a link.
  await expect(pane(page).getByRole("link", { name: "Billing" })).toHaveCount(0);

  await pane(page)
    .locator("a", { has: page.locator("code", { hasText: "Admin" }) })
    .click();
  await expect(card(page, "Shop.Admin")).toHaveClass(/karasu-highlighted/);
  await expect(card(page, "Shop.Orders")).toBeVisible();

  // The canvas of the relations covers the diagram: the link uncovers it.
  await card(page, "Shop.Orders").hover();
  await page.locator(".node-focus-pill").click();
  const canvas = page.locator(".focus-canvas");
  await expect(canvas).toBeVisible();
  await pane(page)
    .locator("a", { has: page.locator("code", { hasText: "Admin" }) })
    .click();
  await expect(canvas).toHaveCount(0);

  await pane(page).getByRole("link", { name: "Pay" }).click();
  await expect(card(page, "Shop.Orders.Billing.Pay")).toHaveClass(/karasu-highlighted/);
  await expect(heading(page, "Orders")).toBeVisible();
});

test("a document reaches no other host and leaves the app as it is (AT-E)", async ({
  page,
  opfs,
}) => {
  const hostile = [
    "# Hostile",
    "![shot](https://evil.example/a.png)",
    '<img src="https://evil.example/b.png"><video src="https://evil.example/c" autoplay></video>',
    "<style>@import url(https://evil.example/d.css); .app{display:none}</style>",
    '<svg><image href="https://evil.example/e.png"/></svg><script>fetch("https://evil.example/f")</script>',
    '<p id="root" class="preview-column" style="position:fixed;inset:0;background:url(https://evil.example/g)">cover</p>',
    '<form action="https://evil.example/h"><input autofocus></form><iframe src="https://evil.example/i"></iframe>',
    "[run](javascript:alert(1))",
  ].join("\n\n");
  await opfs.seed({
    projects: [
      {
        id: "p",
        name: "P",
        files: { "index.krs": 'system S { service A { link "./n.md" } }\n', "n.md": hostile },
      },
    ],
    lastProjectId: "p",
  });
  await opfs.gotoApp("/");
  const outside: string[] = [];
  page.on("request", (request) => {
    if (request.url().includes("evil.example")) outside.push(request.url());
  });
  await card(page, "S.A").locator("[data-document-button]").click();
  await expect(heading(page, "Hostile")).toBeVisible();
  await expect(pane(page)).toContainText("shot");
  await expect(
    pane(page).locator(
      "img, video, style, svg, script, form, input, iframe, a, .document-body [style], .document-body [id]",
    ),
  ).toHaveCount(0);
  await expect(card(page, "S.A")).toBeVisible();
  await page.waitForLoadState("networkidle");
  expect(outside).toEqual([]);
});

test("the pane is resized by dragging and by keys, and covers a narrow preview (AT-F)", async ({
  page,
}) => {
  await card(page, "Shop.Orders").locator("[data-document-button]").click();
  const width = async () => Math.round((await pane(page).boundingBox())!.width);
  const diagram = async () =>
    Math.round((await page.locator(".document-split-diagram").boundingBox())!.width);
  const split = Math.round((await page.locator(".document-split").boundingBox())!.width);
  expect(await diagram()).toBe(split - (await width()));

  const handle = pane(page).getByRole("separator");
  await handle.focus();
  const before = await width();
  await page.keyboard.press("ArrowRight");
  expect(await width()).toBe(before - 16);
  const box = (await handle.boundingBox())!;
  await page.mouse.move(box.x + 3, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 33, box.y + 100, { steps: 3 });
  await page.mouse.up();
  expect(await width()).toBe(before - 46);

  await page.setViewportSize({ width: 900, height: 720 });
  await expect
    .poll(diagram)
    .toBe(Math.round((await page.locator(".document-split").boundingBox())!.width));
  await expect(heading(page, "Orders")).toBeInViewport();
});

test("a document from the details over the focus canvas is in front, and Esc closes it alone (AT-F)", async ({
  page,
}) => {
  await page.setViewportSize({ width: 900, height: 720 });
  await card(page, "Shop.Orders").hover();
  await page.locator(".node-focus-pill").click();
  await page.locator('.focus-canvas [data-focus-info="Orders"]').click();
  const details = page.locator(".node-detail-panel");
  await details.getByRole("button", { name: "📖 Orders note" }).click();
  await expect(heading(page, "Orders")).toBeVisible();
  const covered = await page.locator(".document-split").evaluate((split) => {
    const r = split.getBoundingClientRect();
    const shown = split.querySelector(".document-pane")!;
    const p = shown.getBoundingClientRect();
    const points = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap((x) =>
      [0.1, 0.3, 0.5, 0.7, 0.9].map((y) => [p.left + p.width * x, r.top + r.height * y]),
    );
    return points.every(([x, y]) => shown.contains(document.elementFromPoint(x, y)));
  });
  expect(covered).toBe(true);

  await page.keyboard.press("Escape");
  await expect(pane(page)).toHaveCount(0);
  await expect(details).toBeVisible();
  await expect(page.locator(".focus-canvas")).toBeVisible();
});

test("the facet overview stands beside the document that opened from it (AT-F)", async ({
  page,
}) => {
  await replaceEditorContent(
    page,
    `facet pii { label "Personal data" link "./notes/Mail.md" "Rules" }
system Shop { service Orders { facets pii } }
`,
  );
  await page.getByRole("button", { name: /Facets/ }).click();
  await page.getByRole("menuitem", { name: /Membership overview/ }).click();
  const overview = page.locator(".facet-overview-panel");
  await overview.getByRole("button", { name: "📖 Rules" }).click();
  await expect(heading(page, "Mail")).toBeVisible();
  const edges = async () => {
    const [panel, document] = [await overview.boundingBox(), await pane(page).boundingBox()];
    const split = await page.locator(".document-split").boundingBox();
    return {
      gap: Math.round(document!.x - (panel!.x + panel!.width)),
      inside: panel!.x >= split!.x,
    };
  };
  await expect.poll(edges).toEqual({ gap: 16, inside: true });
  await page.keyboard.press("Escape");
  await expect(pane(page)).toHaveCount(0);
  const [panel, split] = [
    await overview.boundingBox(),
    await page.locator(".document-split").boundingBox(),
  ];
  expect(Math.round(split!.x + split!.width - panel!.x - panel!.width)).toBe(16);
});

test("the Relations pill leaves the card's document button free (AT-G)", async ({ page }) => {
  await card(page, "Shop.Orders").hover();
  const pill = page.locator(".node-focus-pill");
  await expect(pill).toBeVisible();
  await card(page, "Shop.Orders").locator("[data-document-button]").click();
  await expect(heading(page, "Orders")).toBeVisible();
});

test("an edit of the model finds a document that is there (AT-H)", async ({ page }) => {
  await replaceEditorContent(page, 'system Shop { service New { link "./notes/Mail.md" } }\n');
  await card(page, "Shop.New").locator("[data-document-button]").click();
  await expect(heading(page, "Mail")).toBeVisible();
});

test("an id opens the folded group that has its card (AT-M)", async ({ page }) => {
  await replaceEditorContent(
    page,
    `system Shop {
  service Orders { link "./notes/Orders.md" domain Billing { usecase Pay {} } }
  service Admin {}
}
organization Org { team Ops { owns Admin } }
`,
  );
  await page.getByLabel("Group by").selectOption("team");
  const fold = page.locator(".krs-group-collapse").first();
  await fold.click();
  await expect(card(page, "Shop.Admin")).toHaveCount(0);
  await card(page, "Shop.Orders").locator("[data-document-button]").click();
  const admin = pane(page).locator("a", { has: page.locator("code", { hasText: "Admin" }) });
  await admin.click();
  await expect(card(page, "Shop.Admin")).toHaveClass(/karasu-highlighted/);

  // Folded, and asked for before the diagram has drawn that.
  await fold.click();
  await admin.click();
  await page.waitForTimeout(1000);
  await expect(card(page, "Shop.Admin")).toHaveClass(/karasu-highlighted/);

  // Folded again, and asked for from another level.
  await fold.click();
  await expect(card(page, "Shop.Admin")).toHaveCount(0);
  await pane(page).getByRole("link", { name: "Pay" }).click();
  await expect(card(page, "Shop.Orders.Billing.Pay")).toHaveClass(/karasu-highlighted/);
  await admin.click();
  await expect(card(page, "Shop.Admin")).toHaveClass(/karasu-highlighted/);
});

test("an id opens a group folded in a folded category (AT-M)", async ({ page }) => {
  await replaceEditorContent(
    page,
    `system Shop {
  service Orders { link "./notes/Orders.md" }
  service Admin [external] {}
  service Mail [external] {}
}
organization Org { team Ops { owns Admin } }
`,
  );
  await page.getByLabel("Group by").selectOption("team");
  await expect(page.locator(".krs-group-collapse")).toHaveCount(1);
  await page.getByRole("button", { name: /Collapse all/ }).click();
  // The stub of the category holds the card, and the group has no control of its own.
  await expect(card(page, "Shop.Admin")).toHaveCount(0);
  await expect(page.locator(".krs-category-stub")).toHaveCount(1);
  await card(page, "Shop.Orders").locator("[data-document-button]").click();
  await pane(page)
    .locator("a", { has: page.locator("code", { hasText: "Admin" }) })
    .click();
  await expect(card(page, "Shop.Admin")).toHaveClass(/karasu-highlighted/);
});
