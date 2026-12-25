// Entry of the MCP App build (`vite.mcp.config.ts`, spike #4285): the viewer in
// the sandboxed iframe an MCP host puts in the conversation. The host sends the
// `show` tool's arguments, so the `.krs` reaches the view without a request.
import { App } from "@modelcontextprotocol/ext-apps";
import { resolveLocaleTag } from "@karasu-tools/i18n";
import { Button } from "@/components/ui/button";
import type { PreviewToolbarSlot } from "../../components/preview-toolbar-slot.js";
import { VIEW_VERSION } from "../../../../mcp/src/view-version.js";
import { assemble } from "../../../../mcp/src/parts.js";
import { bindBackAndForward, createMemoryHistory } from "../../hooks/navigation-history.js";
import { mountViewer, type ViewerHandle } from "../mount-viewer.js";
import { SingleFileFileSystemProvider } from "../single-file-fs.js";
import "../../styles/index.css";

const ENTRY = "/index.krs";

const app = new App({ name: "karasu-diagram", version: "0.0.0-spike" });
const fs = new SingleFileFileSystemProvider();
const history = createMemoryHistory();
let viewer: ViewerHandle | undefined;
let model = "";

function toggleFullscreen() {
  const mode = app.getHostContext()?.displayMode === "fullscreen" ? "inline" : "fullscreen";
  void app.requestDisplayMode({ mode });
}

// A detailed model is too long for the agent to write out once more for the
// user, so the view hands over the file.
function saveKrs() {
  void app.downloadFile({
    contents: [
      {
        type: "resource",
        resource: { uri: "file:///index.krs", mimeType: "text/plain", text: model },
      },
    ],
  });
}

function toolbar(): PreviewToolbarSlot {
  const canExpand = app.getHostContext()?.availableDisplayModes?.includes("fullscreen") ?? false;
  const canSave = app.getHostCapabilities()?.downloadFile !== undefined;
  return {
    extras: (
      <>
        <span className="text-xs opacity-60">v{VIEW_VERSION}</span>
        {canSave && (
          <Button variant="actionable" onClick={saveKrs}>
            Save .krs
          </Button>
        )}
        {canExpand && (
          <Button variant="actionable" onClick={toggleFullscreen}>
            Full screen
          </Button>
        )}
      </>
    ),
    // They need a download, the clipboard or a second window, which the
    // sandbox does not promise (as in the VS Code webview).
    hide: ["share", "export", "allLayers", "docs"],
  };
}

bindBackAndForward(window, history);

let connected: Promise<void>;

async function draw(krs: string) {
  model = krs;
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
    history,
    onOpenExternal: (url) => void app.openLink({ url }),
  });
}

function applyDisplayMode() {
  document.documentElement.dataset.displayMode = app.getHostContext()?.displayMode ?? "inline";
}

// Set before `connect`, or the first notification could be missed.
app.ontoolinput = ({ arguments: args }) => {
  if (typeof args?.krs !== "string") return;
  const parts = Array.isArray(args.parts) ? args.parts.filter((p) => typeof p === "string") : [];
  try {
    void draw(assemble(args.krs, parts));
  } catch {
    // `show` refuses the same model and tells the agent why.
  }
};
app.onhostcontextchanged = (context) => {
  if (context.theme) viewer?.setTheme(context.theme);
  applyDisplayMode();
};
// Nothing to save, and the diagram stays: a host that keeps the frame after
// this would show an empty one.
app.onteardown = async () => ({});

connected = app.connect().then(applyDisplayMode);
