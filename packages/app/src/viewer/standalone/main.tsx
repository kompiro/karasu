// Entry of the one-file page that the sandbox skill hands over
// (`vite.standalone.config.ts`, #4569): the viewer with the model and its
// documents inside the page. It may be open in a frame with an opaque origin,
// and it asks the network for nothing.
import { type DocumentStatus, InMemoryFileSystemProvider } from "@karasu-tools/core";
import { bindBackAndForward, createMemoryHistory } from "../../hooks/navigation-history.js";
import { mountViewer } from "../mount-viewer.js";
import { ViewerToolbarSwitches } from "../ViewerToolbarSwitches.js";
import { readEmbeddedProject } from "./embedded-project.js";
import "../../styles/index.css";

const ROOT = "/model/";

/** A document is in the page or it is nowhere: `handover.mjs` put in every linked one. */
class EmbeddedFileSystemProvider extends InMemoryFileSystemProvider {
  async documentStatus(path: string): Promise<DocumentStatus> {
    return (await this.exists(path)) ? "found" : "missing";
  }
}

async function open() {
  const project = readEmbeddedProject(document);
  if (!project) return;
  document.title = `${project.name} - karasu`;
  const fs = new EmbeddedFileSystemProvider();
  for (const [path, text] of Object.entries(project.files)) await fs.writeFile(ROOT + path, text);
  // Not the browser's: Back would empty the host's frame instead of stepping back.
  const history = createMemoryHistory();
  bindBackAndForward(window, history);
  mountViewer(document.getElementById("root")!, {
    fs,
    entryPath: `${ROOT}index.krs`,
    toolbar: {
      extras: <ViewerToolbarSwitches />,
      // They need a download, the clipboard or a second window, which a
      // sandboxed frame does not promise (as in the MCP view).
      hide: ["share", "export", "allLayers", "docs"],
    },
    readOnly: true,
    keyboardShortcuts: false,
    history,
  });
}

void open();
