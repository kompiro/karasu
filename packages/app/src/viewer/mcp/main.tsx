// Entry of the MCP App build (`vite.mcp.config.ts`, spike #4285): the viewer in
// the sandboxed iframe an MCP host puts in the conversation. The host sends the
// `show` tool's arguments, so the `.krs` reaches the view without a request.
import { App } from "@modelcontextprotocol/ext-apps";
import { resolveLocaleTag } from "@karasu-tools/i18n";
import { Button } from "@/components/ui/button";
import type { PreviewToolbarSlot } from "../../components/preview-toolbar-slot.js";
import { mountViewer, type ViewerHandle } from "../mount-viewer.js";
import { SingleFileFileSystemProvider } from "../single-file-fs.js";
import "../../styles/index.css";

const ENTRY = "/index.krs";

const app = new App({ name: "karasu-diagram", version: "0.0.0-spike" });
const fs = new SingleFileFileSystemProvider();
let viewer: ViewerHandle | undefined;

function toggleFullscreen() {
  const mode = app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen";
  void app.requestDisplayMode({ mode });
}

function toolbar(): PreviewToolbarSlot {
  const canExpand = app.getHostContext()?.availableDisplayModes?.includes("fullscreen") ?? false;
  return {
    extras: canExpand ? (
      <Button variant="actionable" onClick={toggleFullscreen}>
        Full screen
      </Button>
    ) : null,
    // They need a download, the clipboard or a second window, which the
    // sandbox does not promise (as in the VS Code webview).
    hide: ["share", "export", "allLayers", "docs"],
  };
}

let connected: Promise<void>;

async function draw(krs: string) {
  await connected;
  await fs.writeFile(ENTRY, krs);
  if (viewer) {
    viewer.filesChanged([ENTRY]);
    return;
  }
  const context = app.getHostContext();
  viewer = mountViewer(document.getElementById("root")!, {
    fs,
    entryPath: ENTRY,
    initialTheme: context?.theme,
    initialLocale: resolveLocaleTag(context?.locale),
    toolbar: toolbar(),
    readOnly: true,
    keyboardShortcuts: false,
    onOpenExternal: (url) => void app.openLink({ url }),
  });
}

function applyDisplayMode() {
  document.documentElement.dataset.displayMode = app.getHostContext()?.displayMode ?? "inline";
}

// Set before `connect`, or the first notification could be missed.
app.ontoolinput = ({ arguments: args }) => {
  if (typeof args?.krs === "string") void draw(args.krs);
};
app.onhostcontextchanged = (context) => {
  if (context.theme) viewer?.setTheme(context.theme);
  applyDisplayMode();
};
app.onteardown = async () => {
  viewer?.unmount();
  return {};
};

connected = app.connect().then(applyDisplayMode);
