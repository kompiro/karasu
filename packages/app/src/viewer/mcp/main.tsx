// Entry of the MCP server's diagram (`vite.mcp.config.ts`, #4331): the viewer
// in the sandboxed iframe an MCP host puts in the conversation. The host sends
// the `show` tool's arguments, so the `.krs` reaches the view without a request.
import { App, type McpUiHostContext } from "@modelcontextprotocol/ext-apps";
import { assembleKrs } from "@karasu-tools/core";
import { bindTranslate, resolveLocaleTag, type Locale } from "@karasu-tools/i18n";
import { bindBackAndForward, createMemoryHistory } from "../../hooks/navigation-history.js";
import { mountViewer, type ViewerHandle } from "../mount-viewer.js";
import { SingleFileFileSystemProvider } from "../single-file-fs.js";
import { McpToolbarExtras } from "./McpToolbarExtras.js";
import "../../styles/index.css";

const ENTRY = "/index.krs";

const root = document.getElementById("root")!;
const app = new App(
  { name: "karasu-diagram", version: "0.0.0" },
  { availableDisplayModes: ["inline", "fullscreen"] },
);
const fs = new SingleFileFileSystemProvider();
// Not the browser's: Back would empty the host's frame instead of stepping back.
const history = createMemoryHistory();
const contextListeners = new Set<() => void>();
let isFullscreen = false;
let viewer: ViewerHandle | undefined;
let model = "";
/** What stands in for the diagram while the last model cannot be drawn. */
let notDrawn: HTMLElement | undefined;

function warn(message: string, error: unknown) {
  // eslint-disable-next-line no-console -- the frame has no other place for it
  console.warn(`karasu: ${message}`, error);
}

/** The host may refuse any request; the diagram stays as it is. */
function ask(request: Promise<unknown>) {
  request.then(
    (result) => {
      if ((result as { isError?: boolean } | undefined)?.isError) {
        warn("the host refused a request", result);
      }
    },
    (error: unknown) => warn("the host refused a request", error),
  );
}

/** The host's language, or undefined to follow the browser's. */
function hostLocale(context: McpUiHostContext | undefined): Locale | undefined {
  return context?.locale ? resolveLocaleTag(context.locale) : undefined;
}

/** The host names the mode in its answer to a request, in its context, or both. */
function setDisplayMode(mode: string | undefined) {
  isFullscreen = mode === "fullscreen";
  document.documentElement.dataset.displayMode = isFullscreen ? "fullscreen" : "inline";
  for (const listener of contextListeners) listener();
}

const fullscreen = {
  subscribe(listener: () => void) {
    contextListeners.add(listener);
    return () => contextListeners.delete(listener);
  },
  offered: () => app.getHostContext()?.availableDisplayModes?.includes("fullscreen") ?? false,
  active: () => isFullscreen,
  toggle: () =>
    ask(
      app
        .requestDisplayMode({ mode: isFullscreen ? "inline" : "fullscreen" })
        .then(({ mode }) => setDisplayMode(mode)),
    ),
};

// A detailed model is too long for the agent to write out once more for the
// user, so the view hands over the file.
function saveKrs() {
  ask(
    app.downloadFile({
      contents: [
        {
          type: "resource",
          resource: { uri: "file:///index.krs", mimeType: "text/plain", text: model },
        },
      ],
    }),
  );
}

function mount(): ViewerHandle {
  const context = app.getHostContext();
  const can = app.getHostCapabilities();
  return mountViewer(root, {
    fs,
    entryPath: ENTRY,
    initialTheme: context?.theme,
    initialLocale: hostLocale(context),
    toolbar: {
      extras: (
        <McpToolbarExtras
          fullscreen={fullscreen}
          onSaveKrs={can?.downloadFile ? saveKrs : undefined}
        />
      ),
      // They need a download, the clipboard or a second window, which the
      // sandbox does not promise (as in the VS Code webview).
      hide: ["share", "export", "allLayers", "docs"],
    },
    readOnly: true,
    keyboardShortcuts: false,
    history,
    onOpenExternal: can?.openLinks ? (url) => ask(app.openLink({ url })) : undefined,
  });
}

/** The host's language and theme, for the message that no viewer is there to style. */
function dressNotDrawn(problem: HTMLElement) {
  const context = app.getHostContext();
  if (context?.theme) document.documentElement.dataset.theme = context.theme;
  const locale = hostLocale(context) ?? resolveLocaleTag(navigator.language);
  const text = bindTranslate(locale)("preview.mcp.notDrawn");
  problem.lang = locale;
  // An alert written again is read out again, so not for a change of theme.
  if (problem.textContent !== text) problem.textContent = text;
}

async function draw(krs: string, parts: unknown) {
  try {
    if (!Array.isArray(parts) || parts.some((part) => typeof part !== "string")) {
      throw new Error("parts is not a list of strings");
    }
    model = assembleKrs(krs, parts);
  } catch (error) {
    // `show` refuses the same model and tells the agent why; the reader of the
    // conversation sees this instead of a blank box.
    warn("the model was not drawn", error);
    viewer?.unmount();
    viewer = undefined;
    notDrawn = document.createElement("p");
    notDrawn.setAttribute("role", "alert");
    dressNotDrawn(notDrawn);
    root.replaceChildren(notDrawn);
    return;
  }
  await fs.writeFile(ENTRY, model);
  if (viewer) {
    viewer.filesChanged([ENTRY]);
    return;
  }
  notDrawn = undefined;
  root.replaceChildren();
  viewer = mount();
}

bindBackAndForward(window, history);

// Set before `connect`, or the first notification could be missed. One draw at
// a time, so the last model sent is the one left on screen.
app.ontoolinput = ({ arguments: args }) => {
  const krs = args?.krs;
  if (typeof krs !== "string") return;
  drawing = drawing.then(() => draw(krs, args?.parts ?? []));
};
app.onhostcontextchanged = (context) => {
  if (context.theme) viewer?.setTheme(context.theme);
  const locale = hostLocale(context);
  if (locale) viewer?.setLocale(locale);
  if (notDrawn) dressNotDrawn(notDrawn);
  // The update names only what changed; the listeners also read the offered modes.
  setDisplayMode(context.displayMode ?? (isFullscreen ? "fullscreen" : "inline"));
};
// Nothing to save, and the diagram stays: a host that keeps the frame after
// this would show an empty one.
app.onteardown = async () => ({});

let drawing = app.connect().then(() => setDisplayMode(app.getHostContext()?.displayMode));
