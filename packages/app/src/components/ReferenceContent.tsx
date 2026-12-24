import { Fragment, useState } from "react";
import { getReference, renderPictogram } from "@karasu-tools/core";
import type { GroupingConstructInfo, RefView } from "@karasu-tools/core";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useClipboardCopy } from "../hooks/useClipboardCopy.js";
import { DOCS_SITE_ROUTES, docsSiteUrl } from "@karasu-tools/i18n";
import type { ActiveView } from "../state/app-reducer.js";
import { useTranslation } from "../i18n/index.js";
import { useTheme } from "../theme/index.js";
import { InjectedHtml } from "./InjectedHtml.js";

type Tab = "syntax" | "styles" | "tags" | "builtin" | "samples";

const TAB_LABELS: Record<Tab, string> = {
  syntax: "Syntax",
  styles: "Styles",
  tags: "Tags & Annotations",
  builtin: "Built-in Theme",
  samples: "Samples",
};

// The reference content (syntax snippets, selector examples, the specificity
// table) is sourced entirely from core's `getReference()` payload — moved out
// of this component so the snippets can't drift from `docs/spec/*.md` (#1586).
const refViewOf = (v: ActiveView): RefView =>
  v === "deploy" ? "deploy" : v === "org" ? "org" : "system";

/**
 * The reference body — tab bar + per-view content. Rendered standalone in the
 * pop-out reference window (see {@link ReferenceWindow}) so the user can consult
 * it while editing in the main window (#1548 follow-up: the modal Dialog trapped
 * focus and blocked the editor).
 */
export function ReferenceContent({ activeView = "system" }: { activeView?: ActiveView }) {
  const [activeTab, setActiveTab] = useState<Tab>("syntax");
  const { locale } = useTranslation();
  const ref = getReference(locale);

  return (
    <div className="reference-content-root">
      <Tabs value={activeTab} onValueChange={(v) => setActiveTab(v as Tab)}>
        <TabsList className="reference-panel-tabs">
          {(Object.keys(TAB_LABELS) as Tab[]).map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {TAB_LABELS[tab]}
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>

      <Signpost />

      <div className="reference-panel-content">
        {activeTab === "syntax" && <SyntaxTab activeView={activeView} />}
        {activeTab === "styles" && <StylesTab activeView={activeView} />}
        {activeTab === "tags" && <TagsTab activeView={activeView} />}
        {activeTab === "builtin" && (
          <CopyableSourceTab
            descriptionKey="referencePanel.builtin.description"
            source={ref.builtinStyleSource}
          />
        )}
        {activeTab === "samples" && (
          <CopyableSourceTab
            descriptionKey="referencePanel.samples.description"
            source={ref.samplesByView[refViewOf(activeView)]}
          />
        )}
      </div>
    </div>
  );
}

/**
 * The way out of the reference. Every tab here is a catalog of forms — what you
 * *can* write — and nothing on any of them says when you would reach for one or
 * what it looks like rendered. Both answers are already published; only the
 * signpost was missing (#2350).
 *
 * It lives in `ReferenceContent`, not in the Preview toolbar's Docs menu, because
 * the pop-out window has no toolbar: the mode the reference was designed for
 * (kept open beside the editor, #1548) was the one mode with no way out at all.
 * Rendered outside `.reference-panel-content`, so it stays put while a tab scrolls.
 */
function Signpost() {
  const { t, locale } = useTranslation();
  // The `↗` lives inside the translated label, and each link carries an
  // aria-label saying it opens a new tab — the same shape the toolbar's Docs
  // menu uses for the docs-site link (`preview.docs.site.*`).
  const links = [
    {
      route: DOCS_SITE_ROUTES.guide,
      label: t("referencePanel.signpost.guide.label"),
      ariaLabel: t("referencePanel.signpost.guide.ariaLabel"),
    },
    {
      route: DOCS_SITE_ROUTES.cookbook,
      label: t("referencePanel.signpost.cookbook.label"),
      ariaLabel: t("referencePanel.signpost.cookbook.ariaLabel"),
    },
    {
      route: DOCS_SITE_ROUTES.examples,
      label: t("referencePanel.signpost.examples.label"),
      ariaLabel: t("referencePanel.signpost.examples.ariaLabel"),
    },
  ];
  return (
    <div className="reference-signpost">
      <p>{t("referencePanel.signpost.description")}</p>
      <nav>
        {links.map(({ route, label, ariaLabel }) => (
          <a
            key={route}
            href={docsSiteUrl(locale, route)}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={ariaLabel}
          >
            {label}
          </a>
        ))}
      </nav>
    </div>
  );
}

interface KindRow {
  kind: string;
  description: string;
  canContain?: string[];
  properties: string[];
}

/** Kind table shared by the system / deploy / org syntax tabs. Deploy units
 *  have no containment, so the "Contains" column is omitted for them. */
function KindTable({ kinds, showContains }: { kinds: KindRow[]; showContains: boolean }) {
  return (
    <table className="reference-table">
      <thead>
        <tr>
          <th>Kind</th>
          <th>Description</th>
          {showContains && <th>Contains</th>}
          <th>Properties</th>
        </tr>
      </thead>
      <tbody>
        {kinds.map((k) => (
          <tr key={k.kind}>
            <td>
              <code>{k.kind}</code>
            </td>
            <td>{k.description}</td>
            {showContains && (
              <td>
                {k.canContain && k.canContain.length > 0
                  ? k.canContain.map((c) => <code key={c}>{c}</code>)
                  : "—"}
              </td>
            )}
            <td>
              {k.properties.map((p) => (
                <code key={p}>{p}</code>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

/**
 * `boundary` / `facet` — constructs that group or label existing elements
 * rather than declaring one, so they belong in neither the kind table nor the
 * tag list (#2316). The "Membership" column is the point of the table: it is
 * what the `facets` property listed on every node kind actually points at.
 */
function GroupingConstructTable({ constructs }: { constructs: GroupingConstructInfo[] }) {
  const { t } = useTranslation();
  return (
    <table className="reference-table">
      <thead>
        <tr>
          <th>{t("referencePanel.grouping.construct")}</th>
          <th>{t("referencePanel.grouping.description")}</th>
          <th>{t("referencePanel.grouping.membership")}</th>
          <th>{t("referencePanel.grouping.properties")}</th>
        </tr>
      </thead>
      <tbody>
        {constructs.map((g) => (
          <tr key={g.construct}>
            <td>
              <code>{g.construct}</code>
            </td>
            <td>{g.description}</td>
            <td>{g.membership}</td>
            <td>
              {g.properties.map((p) => (
                <code key={p}>{p}</code>
              ))}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function SyntaxTab({ activeView }: { activeView: ActiveView }) {
  const { locale, t } = useTranslation();
  const ref = getReference(locale);
  const view = refViewOf(activeView);
  const kinds: KindRow[] =
    view === "deploy" ? ref.deployUnitKinds : view === "org" ? ref.orgKinds : ref.nodeKinds;

  return (
    <div className="reference-tab-body">
      {ref.syntaxByView[view].map((section) => (
        <Fragment key={section.heading}>
          <h3>
            {section.heading}
            {section.experimental && (
              <span
                className="reference-experimental-badge"
                title={t("referencePanel.experimental.hint")}
              >
                {t("referencePanel.experimental.badge")}
              </span>
            )}
          </h3>
          {"code" in section ? (
            <div className="reference-code-block">
              <pre>{section.code}</pre>
            </div>
          ) : "groupingTable" in section ? (
            <GroupingConstructTable constructs={ref.groupingConstructs} />
          ) : (
            <KindTable kinds={kinds} showContains={view !== "deploy"} />
          )}
        </Fragment>
      ))}
    </div>
  );
}

/** The size the built-in pictograms are designed at. */
const ICON_SIZE = 20;

/**
 * A built-in icon's pictogram, drawn the way the outline and the node detail
 * panel draw it: core's markup in the surrounding text color. The second color
 * is the window's own background, which `usecase` cuts its U out with.
 * Decorative: the icon's name is in the next cell.
 */
function BuiltinIcon({ name }: { name: string }) {
  // Trusted markup: core's own icon set, not user input.
  const html = renderPictogram(name, "currentColor", ICON_SIZE, "var(--bg-raised)");
  if (html === undefined) return null;
  return <InjectedHtml as="span" className="reference-icon" aria-hidden="true" html={html} />;
}

function StylesTab({ activeView }: { activeView: ActiveView }) {
  const { t, locale } = useTranslation();
  const ref = getReference(locale);

  return (
    <div className="reference-tab-body">
      <h3>Selector Examples</h3>
      <div className="reference-code-block">
        <pre>{ref.styleSelectorExamplesByView[refViewOf(activeView)]}</pre>
      </div>

      <h3>Selector Specificity</h3>
      <table className="reference-table">
        <thead>
          <tr>
            <th>Selector</th>
            <th>Example</th>
            <th>Specificity</th>
          </tr>
        </thead>
        <tbody>
          {ref.selectorSpecificity.map((row) => (
            <tr key={row.label + row.example}>
              <td>{row.label}</td>
              <td>
                <code>{row.example}</code>
              </td>
              <td>{row.specificity}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Style Properties</h3>
      <table className="reference-table">
        <thead>
          <tr>
            <th>Property</th>
            <th>Applies To</th>
            <th>Type</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {ref.styleProperties.map((p) => (
            <tr key={p.name}>
              <td>
                <code>{p.name}</code>
              </td>
              <td>{p.appliesTo}</td>
              <td>{p.keywords ? p.keywords.map((k) => <code key={k}>{k}</code>) : p.valueType}</td>
              <td>{p.description}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Shapes</h3>
      <table className="reference-table">
        <thead>
          <tr>
            <th>Shape</th>
            <th>Description</th>
            <th>Default For</th>
          </tr>
        </thead>
        <tbody>
          {ref.shapes.map((s) => (
            <tr key={s.name}>
              <td>
                <code>{s.name}</code>
              </td>
              <td>{s.description}</td>
              <td>{s.defaultFor ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>{t("referencePanel.icons.heading")}</h3>
      <table className="reference-table">
        <thead>
          <tr>
            <th>{t("referencePanel.icons.drawing")}</th>
            <th>{t("referencePanel.icons.name")}</th>
            <th>{t("referencePanel.icons.example")}</th>
          </tr>
        </thead>
        <tbody>
          {ref.builtinIcons.map((icon) => (
            <tr key={icon.name}>
              <td>
                <BuiltinIcon name={icon.name} />
              </td>
              <td>
                <code>{icon.name}</code>
              </td>
              <td>
                <code>{icon.example}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function TagsTab({ activeView }: { activeView: ActiveView }) {
  const { t, locale } = useTranslation();
  const ref = getReference(locale);
  // The swatch has to resolve the same palette the diagram draws in — the
  // panel is where a reader picks an annotation, so a dark-palette swatch
  // under the light theme advertises a color the diagram never uses (#2482).
  const { effectiveTheme } = useTheme();

  if (activeView !== "system") {
    return (
      <div className="reference-tab-body">
        <p className="reference-unsupported">{t("referencePanel.unsupportedMessage")}</p>
      </div>
    );
  }

  return (
    <div className="reference-tab-body">
      <h3>Tags</h3>
      <table className="reference-table">
        <thead>
          <tr>
            <th>Tag</th>
            <th>Applies To</th>
            <th>Description</th>
          </tr>
        </thead>
        <tbody>
          {ref.tags.map((tag) => (
            <tr key={tag.name}>
              <td>
                <code>[{tag.name}]</code>
              </td>
              <td>{tag.appliesTo.join(", ")}</td>
              <td>{tag.description}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Annotations</h3>
      <table className="reference-table">
        <thead>
          <tr>
            <th>Annotation</th>
            <th>Description</th>
            <th>Badge</th>
          </tr>
        </thead>
        <tbody>
          {ref.annotations.map((a) => (
            <tr key={a.name}>
              <td>
                <code>@{a.name}</code>
              </td>
              <td>{a.description}</td>
              <td>
                <span
                  className="reference-badge-preview"
                  style={{ backgroundColor: a.defaultBadge.color[effectiveTheme] }}
                >
                  {a.defaultBadge.icon} {a.defaultBadge.label}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * A tab that shows a copyable source block — the single component the
 * previously character-for-character-identical `BuiltinTab` / `SamplesTab`
 * collapse into (#1548). The only per-tab difference is the description key.
 */
function CopyableSourceTab({
  descriptionKey,
  source,
}: {
  descriptionKey: "referencePanel.builtin.description" | "referencePanel.samples.description";
  source: string;
}) {
  const { t } = useTranslation();
  const { copy, copied } = useClipboardCopy();
  return (
    <div className="reference-tab-body">
      <div className="reference-builtin-header">
        <span>{t(descriptionKey)}</span>
        <Button className="reference-copy-btn" onClick={() => copy(source)}>
          {copied ? t("referencePanel.copy.copied") : t("referencePanel.copy.label")}
        </Button>
      </div>
      <div className="reference-code-block">
        <pre>{source}</pre>
      </div>
    </div>
  );
}
