import type { Page } from "@playwright/test";
import { expect } from "./expect.js";

/**
 * Press an app keyboard shortcut. `chord` is the part after the primary
 * modifier, in Playwright key syntax: `pressChord(page, "Shift+P")` presses
 * `ControlOrMeta+Shift+P`, which is `mod+shift+p` in the app's chord notation
 * (`packages/app/src/keyboard/chord.ts`). `ControlOrMeta` resolves to Control
 * on the Linux runners, which is what the app reads as `mod` off macOS.
 *
 * Digits go through as-is (`"Shift+1"`): the app resolves digit-row keys from
 * `event.code`, so Shift does not turn `1` into `!`.
 *
 * Write the chord as a literal at the call site.
 * `scripts/lint/e2e-command-coverage.ts` finds a keybinding's spec by this
 * argument (or by the full `ControlOrMeta+…` form), so a chord assembled from
 * a variable is invisible to it.
 */
export async function pressChord(page: Page, chord: string): Promise<void> {
  await page.keyboard.press(`ControlOrMeta+${chord}`);
}

/**
 * Move keyboard focus off every text input by clicking the preview's empty
 * corner, so `whenTextInputFocused: "skip"` shortcuts fire. The preview
 * container is not focusable, so focus falls back to `<body>`; the corner
 * keeps the click off any node (a node click would drill or highlight).
 *
 * The assertion is the point: a shortcut spec that starts with the editor
 * still focused would see every `skip` chord ignored and fail far from here.
 */
export async function blurToPreview(page: Page): Promise<void> {
  await page.locator(".preview-container").click({ position: { x: 4, y: 4 } });
  await expect
    .poll(() =>
      page.evaluate(() => {
        const el = document.activeElement;
        if (!el) return false;
        return (
          el.tagName === "INPUT" ||
          el.tagName === "TEXTAREA" ||
          (el as HTMLElement).isContentEditable
        );
      }),
    )
    .toBe(false);
}

/**
 * Wait until every chord pressed before this call has been handled, by
 * opening and closing the command palette. A "this shortcut is ignored here"
 * assertion has nothing to wait on; the palette's `mod+shift+p` fires
 * wherever focus is (`whenTextInputFocused: "allow"`) and key events are
 * handled in order, so once the palette is open the earlier chord has been
 * processed. Closing it with Escape puts focus back where it was.
 *
 * This replaced selecting the Chat tab with `mod+shift+2`, which was the
 * barrier until the Chat panel was removed (#3978).
 */
export async function flushPriorChords(page: Page): Promise<void> {
  await pressChord(page, "Shift+P");
  const search = page.getByRole("combobox", { name: "Search commands" });
  await expect(search).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(search).toBeHidden();
}

/** The Monaco editor's focus target (an EditContext `role="textbox"`). */
export function editorTextbox(page: Page) {
  return page.getByRole("textbox", { name: "Editor content" });
}

/** Focus the Monaco editor and wait until it holds focus. */
export async function focusEditor(page: Page): Promise<void> {
  const textbox = editorTextbox(page);
  await textbox.focus();
  await expect(textbox).toBeFocused();
}

/**
 * Type `text` at the end of the editor one key at a time, `delay` ms apart, for
 * a spec about what happens between the keys. Any other spec uses
 * `replaceEditorContent`: Monaco completes brackets and quotes while typing.
 */
export async function typeAtEditorEnd(page: Page, text: string, delay: number): Promise<void> {
  await focusEditor(page);
  const textbox = editorTextbox(page);
  await textbox.press("Control+End");
  for (const key of text) {
    await textbox.press(key === " " ? "Space" : key);
    await page.waitForTimeout(delay);
  }
}

/**
 * Put `text` at the end of the editor as one edit, for a spec where the first
 * character already takes the focus away. The page needs the clipboard
 * permissions, which `playwright.config.ts` grants.
 */
export async function pasteAtEditorEnd(page: Page, text: string): Promise<void> {
  await focusEditor(page);
  const textbox = editorTextbox(page);
  await textbox.press("Control+End");
  await page.evaluate((pasted) => navigator.clipboard.writeText(pasted), text);
  await textbox.press("Control+V");
}
