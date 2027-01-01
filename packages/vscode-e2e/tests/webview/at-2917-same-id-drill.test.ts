import * as assert from "node:assert";
import {
  By,
  EditorView,
  type TextEditor,
  type WebDriver,
  Workbench,
  until,
} from "vscode-extension-tester";
import {
  ELEMENT_TIMEOUT_MS,
  type FrameContext,
  SUITE_TIMEOUT_MS,
  breadcrumbSegments,
  dispatchClick,
  ensureWebViewFrame,
  leaveWebViewFrame,
  openFileWithRetry,
  openFixtureAndPreview,
  reacquireFrame,
  readBreadcrumb,
  readEditorCursorLine,
  switchToView,
} from "./harness";

/**
 * AT-2917 (WebView E2E): the multi-system root draws both same-named
 * services, and a click lands on the card that was clicked.
 *
 * Two systems both declare `service Api`. The root canvas carries two
 * `data-node-id="Api"` cards, one per system frame, each with its own
 * `data-node-path`. The viewer (the app's, since #3312) drills by that path
 * and reads the detail panel through the path-keyed metadata map, so:
 *   AT-N-1: the root shows two `Api` cards with distinct `data-node-path`.
 *   AT-N-2: clicking the `Admin.Api` card drills into Admin (breadcrumb
 *           "Admin › Api", Admin's domain drawn, Shop's not).
 *   AT-N-3: clicking Admin's leaf `Ops` opens the panel with Admin's
 *           description, not Shop's same-named leaf's.
 *   AT-4237 AT-N: Cmd/Ctrl+clicking the team `T` of organization B moves the
 *           editor cursor to B's `T`, not to A's. It shares this suite's
 *           fixture, so no second file has to be opened.
 *   AT-4481 AT-A: the document that `Worker` links to opens in the preview, and
 *           an unsaved edit of it reaches the pane.
 *
 * Selectors address a card by `data-node-path` (TPL-2920): `[data-node-id="Api"]`
 * matches two elements on purpose. The drill happens in place; a settle
 * after the click gives the viewer's compile time to draw. The
 * "File: Open File..." simple-dialog stalls intermittently under xvfb; the
 * shared `openFixtureAndPreview` carries the 3-attempt retry.
 */

const FIXTURE_NAME = "at-2917.krs";

// Settle after the drill click for the viewer's debounced compile (300ms),
// with room to spare on a slow CI runner.
const DRILL_REACQUIRE_SLEEP_MS = 1500;

// Where organization B declares its `T` in the fixture (run-webview-tests.mjs), 1-indexed.
const TEAM_T_OF_B_LINE = 26;

describe("AT-2917 (WebView) — same-id cards drill and describe their own node", function () {
  this.timeout(SUITE_TIMEOUT_MS);

  let ctx: FrameContext;
  let driver: WebDriver;

  before(async () => {
    ctx = await openFixtureAndPreview({
      envVar: "KARASU_E2E_FIXTURE_KRS_AT2917",
      fixtureName: FIXTURE_NAME,
    });
    driver = ctx.driver;
  });

  beforeEach(async () => {
    await ensureWebViewFrame(ctx);
  });

  after(async () => {
    await leaveWebViewFrame(ctx);
    await new EditorView().closeAllEditors();
  });

  it("AT-N-1: the root draws two Api cards, each with its own data-node-path", async () => {
    const paths = (await driver.executeScript(
      "return Array.from(document.querySelectorAll('.preview-container [data-node-id=\"Api\"]'))" +
        ".map(el => el.getAttribute('data-node-path')).sort();",
    )) as string[];
    assert.deepStrictEqual(
      paths,
      ["Admin.Api", "Shop.Api"],
      `expected one Api card per system frame; saw data-node-path values ${JSON.stringify(paths)}`,
    );
  });

  it("AT-4481 AT-A: a linked document opens, and an unsaved edit of it reaches the pane", async () => {
    const button = '.preview-container [data-node-path="Shop.Worker"] [data-document-button]';
    await driver.wait(until.elementLocated(By.css(button)), ELEMENT_TIMEOUT_MS);
    await dispatchClick(driver, button);
    const showsHeading = (text: string) =>
      driver.wait(
        async () =>
          (await driver.executeScript(
            "return document.querySelector('.document-body h1')?.textContent ?? '';",
          )) === text,
        ELEMENT_TIMEOUT_MS,
        `the document pane never showed "${text}"`,
      );
    await showsHeading("On disk");

    await leaveWebViewFrame(ctx, { swallowErrors: false });
    const editors = new EditorView();
    // In the first group, so that the document does not open over the preview.
    await editors.openEditor(FIXTURE_NAME, 0);
    const note = process.env.KARASU_E2E_DOCUMENT_AT4481!;
    await openFileWithRetry(driver, new Workbench(), editors, note, "Worker.md");
    const editor = (await editors.openEditor("Worker.md", 0)) as TextEditor;
    try {
      await editor.setTextAtLine(1, "# Not saved");
      assert.strictEqual(await editor.isDirty(), true, "the edit should stay unsaved");
      await ensureWebViewFrame(ctx);
      await showsHeading("Not saved");
    } finally {
      await leaveWebViewFrame(ctx);
      await editors.openEditor("Worker.md", 0);
      await new Workbench().executeCommand("File: Revert File");
      await editors.closeEditor("Worker.md", 0);
    }
    await ensureWebViewFrame(ctx);
    await showsHeading("On disk");
    await dispatchClick(driver, ".document-pane .node-detail-close");
  });

  it("AT-N-3: clicking Admin's leaf opens the panel with Admin's description", async () => {
    await dispatchClick(driver, '.preview-container [data-node-path="Admin.Ops"]');

    let lastBody = "";
    try {
      await driver.wait(
        async () => {
          lastBody = (await driver.executeScript(
            "const p = document.querySelector('.node-detail-panel'); return p ? p.textContent : '';",
          )) as string;
          return lastBody.includes("Admin operations");
        },
        ELEMENT_TIMEOUT_MS,
        "detail panel did not show Admin's description",
      );
    } catch (err) {
      throw new Error(
        `detail panel did not show Admin's description; last body: "${lastBody}". Original: ${(err as Error).message}`,
        { cause: err },
      );
    }
    assert.ok(
      !lastBody.includes("Shop operations"),
      `detail panel should not show Shop's same-named leaf; saw: ${lastBody}`,
    );
    // Close the panel so the drill test below starts from a clean root.
    await dispatchClick(driver, ".node-detail-panel .node-detail-close");
  });

  it("AT-N-2: clicking the Admin.Api card drills into Admin, not into Shop", async () => {
    await dispatchClick(driver, '.preview-container [data-node-path="Admin.Api"]');

    // The drill happens in place; settle for the viewer's compile.
    await reacquireFrame(ctx, DRILL_REACQUIRE_SLEEP_MS);

    let lastBreadcrumb = "";
    try {
      await driver.wait(
        async () => {
          lastBreadcrumb = await readBreadcrumb(driver);
          return breadcrumbSegments(lastBreadcrumb).length > 1;
        },
        ELEMENT_TIMEOUT_MS,
        "breadcrumb did not advance past the root after the drill click",
      );
    } catch (err) {
      throw new Error(
        `breadcrumb did not advance past the root after the drill click; last seen: "${lastBreadcrumb}". Original: ${(err as Error).message}`,
        { cause: err },
      );
    }
    const segments = breadcrumbSegments(lastBreadcrumb);
    assert.ok(
      segments.includes("Admin") && !segments.includes("Shop"),
      `expected the drill path to run through Admin; breadcrumb was "${lastBreadcrumb}"`,
    );

    const drawn = (await driver.executeScript(
      "return Array.from(document.querySelectorAll('.preview-container [data-node-id]'))" +
        ".map(el => el.getAttribute('data-node-id'));",
    )) as string[];
    assert.ok(
      drawn.includes("Users"),
      `Admin's domain should be drawn; saw ${JSON.stringify(drawn)}`,
    );
    assert.ok(
      !drawn.includes("Orders"),
      `Shop's domain should not be drawn after drilling into Admin; saw ${JSON.stringify(drawn)}`,
    );
  });

  it("AT-4237 AT-N: Cmd/Ctrl+clicking B's team T moves the cursor to B's T, not A's", async () => {
    // Park the cursor on line 1, so that reaching the line proves the jump.
    await leaveWebViewFrame(ctx, { swallowErrors: false });
    const editor = (await new EditorView().openEditor(FIXTURE_NAME, 0)) as TextEditor;
    await editor.moveCursor(1, 1);
    const [parked] = await editor.getCoordinates();
    assert.strictEqual(parked, 1, "failed to park the cursor before the click");

    await switchToView(ctx, "org");
    const selector = '.preview-container [data-node-path="B.T"]';
    await driver.wait(until.elementLocated(By.css(selector)), ELEMENT_TIMEOUT_MS);

    let lastLine = 1;
    try {
      await driver.wait(
        async () => {
          await ensureWebViewFrame(ctx);
          await dispatchClick(driver, selector, { ctrlKey: true });
          await driver.sleep(200);
          lastLine = await readEditorCursorLine(ctx, FIXTURE_NAME);
          // Any jump ends the wait: a jump to A's T is a failure, not a retry.
          return lastLine !== 1;
        },
        ELEMENT_TIMEOUT_MS,
        "the editor cursor did not move after Cmd/Ctrl+Click on B.T",
      );
    } finally {
      await ensureWebViewFrame(ctx);
    }
    assert.strictEqual(lastLine, TEAM_T_OF_B_LINE);
  });
});
