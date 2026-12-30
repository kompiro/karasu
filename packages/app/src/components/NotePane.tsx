import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Marked } from "marked";
import DOMPurify from "dompurify";
import { projectNotePath, resolvePath, type SystemNode } from "@karasu-tools/core";
import { useAppContext } from "../state/app-context.js";
import { usePreview } from "../state/preview-context.js";
import { Button } from "@/components/ui/button";
import { InjectedHtml } from "./InjectedHtml.js";
import { closeNote, followNote, noteBack, openNote, useNoteTrail } from "./note-store.js";

/** Every id a note may name, so that `Gallery` in backticks opens Gallery in the diagram. */
function modelIds(systems: readonly SystemNode[]): Set<string> {
  const ids = new Set<string>();
  const walk = (node: { id: string; children?: readonly unknown[] }) => {
    ids.add(node.id);
    for (const child of (node.children ?? []) as { id?: string }[]) {
      if (typeof child.id === "string") walk(child as { id: string });
    }
  };
  for (const system of systems) walk(system);
  return ids;
}

const escapeHtml = (text: string) =>
  text.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

function renderNote(source: string, ids: ReadonlySet<string>): string {
  const marked = new Marked({
    renderer: {
      codespan({ text }) {
        const code = `<code>${escapeHtml(text)}</code>`;
        return ids.has(text) ? `<a class="note-node" href="#krs-system-${text}">${code}</a>` : code;
      },
    },
  });
  return DOMPurify.sanitize(marked.parse(source, { async: false }) as string);
}

/**
 * SPIKE #4447. An architecture note, read beside the diagram: the diagram stays
 * usable, and an id in the note opens that node in it.
 */
export function NotePane() {
  const trail = useNoteTrail();
  const note = trail.at(-1);
  const { fs } = useAppContext();
  const { systemView, displayRoot } = usePreview();
  const [loaded, setLoaded] = useState<{ path: string; source: string | null } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const path = note?.path;

  useEffect(() => {
    if (!path) return;
    let current = true;
    fs.readFile(path).then(
      (source) => current && setLoaded({ path, source }),
      () => current && setLoaded({ path, source: null }),
    );
    return () => {
      current = false;
    };
    // `systemView` changes on every recompile, which also follows a changed note in serve mode.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [fs, path, systemView]);

  const ids = useMemo(() => modelIds(systemView.systems), [systemView.systems]);
  const source = loaded?.path === path ? loaded?.source : undefined;
  const html = useMemo(() => (source ? renderNote(source, ids) : ""), [source, ids]);

  useEffect(() => {
    const body = bodyRef.current;
    if (!body || !note) return;
    const target = [...body.querySelectorAll("h1, h2, h3")].find(
      (h) => note.heading && h.textContent?.trim() === note.heading,
    );
    if (target) target.scrollIntoView({ block: "start" });
    else body.scrollTop = 0;
    // Only a move to another note scrolls; a recompile keeps the reader's place.
    // eslint-disable-next-line react-hooks/exhaustive-deps, react/exhaustive-effect-dependencies
  }, [note, html === ""]);

  if (!note) return null;

  const handleClick = (e: MouseEvent) => {
    const link = (e.target as Element).closest("a");
    const href = link?.getAttribute("href");
    if (!link || !href || href.startsWith("#krs-")) return;
    e.preventDefault();
    const [file = "", hash = ""] = href.split("#");
    if (file === "" || projectNotePath(file) !== null) {
      followNote(file === "" ? note.path : resolvePath(note.path, file), decodeURIComponent(hash));
    } else if (/^https?:/.test(href)) {
      window.open(href, "_blank", "noopener");
    }
  };
  const shown = displayRoot ? note.path.slice(displayRoot.length + 1) : note.path;

  return (
    <aside
      className="note-pane"
      aria-label="ノート"
      onKeyDown={(e) => e.key === "Escape" && closeNote()}
    >
      <div className="note-pane-bar">
        {trail.length > 1 && (
          <button className="node-detail-close" onClick={noteBack} aria-label="前のノートへ戻る">
            ←
          </button>
        )}
        <span className="note-pane-path">{shown}</span>
        <button className="node-detail-close" onClick={closeNote} aria-label="ノートを閉じる">
          ×
        </button>
      </div>
      <div className="note-pane-body" ref={bodyRef} onClick={handleClick} tabIndex={-1}>
        {source === null ? (
          <p>ノートが見つかりません: {shown}</p>
        ) : (
          <InjectedHtml className="note-body" html={html} />
        )}
      </div>
    </aside>
  );
}

interface LevelNode {
  id: string;
  children?: readonly unknown[];
  properties?: { links?: readonly { url: string; label?: string }[] };
}

/**
 * SPIKE #4447. The note of the level on screen. Inside a domain its own card is not
 * drawn, so the detail panel cannot offer the note there.
 */
export function LevelNoteButton() {
  const { systemView, currentFilePath } = usePreview();
  let nodes = systemView.systems as readonly LevelNode[];
  if (nodes.length === 1 && systemView.viewPath[0] !== nodes[0]?.id) {
    nodes = (nodes[0]?.children ?? []) as LevelNode[];
  }
  let level: LevelNode | undefined;
  for (const id of systemView.viewPath) {
    level = nodes.find((node) => node.id === id);
    nodes = (level?.children ?? []) as LevelNode[];
  }
  const link = level?.properties?.links?.find((l) => projectNotePath(l.url) !== null);
  if (!link || !currentFilePath) return null;
  return (
    <Button onClick={() => openNote(resolvePath(currentFilePath, link.url))}>
      📖 {link.label || link.url}
    </Button>
  );
}
