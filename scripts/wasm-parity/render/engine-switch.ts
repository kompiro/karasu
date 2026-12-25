import { swapCompile } from "./swap-compile.ts";

/**
 * Runs in the page before the app. The choice is read once per load: the app keeps what it
 * drew until an input changes, so the button loads the page again.
 */
const PAGE_SCRIPT = `
(function () {
  var KEY = "karasu-spike-engine";
  var LABELS = { rust: "Rust (wasm)", typescript: "TypeScript" };
  var engine = "rust";
  try {
    if (localStorage.getItem(KEY) === "typescript") engine = "typescript";
  } catch (e) {}
  globalThis.__karasuEngine = engine;
  var other = engine === "rust" ? "typescript" : "rust";
  var button = document.createElement("button");
  button.type = "button";
  button.dataset.testid = "spike-engine";
  button.title = "Click to draw with " + LABELS[other];
  button.style.cssText =
    "position:fixed;left:50%;bottom:8px;transform:translateX(-50%);z-index:99999;" +
    "padding:4px 10px;border-radius:6px;border:1px solid #0006;cursor:pointer;" +
    "font:12px system-ui;color:#fff;background:" + (engine === "rust" ? "#b7410e" : "#2f6fb3");
  button.textContent = LABELS[engine];
  button.addEventListener("click", function () {
    try {
      localStorage.setItem(KEY, other);
    } catch (e) {}
    location.reload();
  });
  globalThis.__karasuEngineDrew = function (drew) {
    var what = drew.name === "_compileFromPreparedInput" ? "compile" : drew.name;
    button.dataset.drew = drew.engine;
    button.dataset.failed = String(drew.failed);
    button.textContent =
      LABELS[drew.engine] + " · " + what + " " +
      (drew.failed ? "FAILED" : drew.ms.toFixed(1) + " ms");
  };
  addEventListener("DOMContentLoaded", function () {
    document.body.append(button);
  });
})();
`;

/**
 * Vite plugins of the app on the spike preview: a button that chooses whether TypeScript or
 * Rust draws, and says which one drew last (#4257). Reading the files and the views that
 * compare two versions stay in TypeScript with either.
 */
export function engineSwitch() {
  return [
    swapCompile({ isSwitch: true }),
    {
      name: "engine-switch-button",
      transformIndexHtml: () => [
        { tag: "script", children: PAGE_SCRIPT, injectTo: "head" as const },
      ],
    },
  ];
}
