//! The style sheet of the states, for an SVG that is opened by itself (`diff-style.ts`).

const MARK: &str = "/* karasu-diff-style */";

const RULES: &str = r##"[data-diff-state="unchanged"] { opacity: 0.55; }
[data-diff-state="added"],
[data-diff-state="removed"],
[data-diff-state="changed"] { opacity: 1; }

[data-diff-state="added"] rect:where(:not([data-facet-ring], .krs-edge__label-hit)),
[data-diff-state="added"] path:where(:not([data-facet-casing])),
[data-diff-state="added"] circle,
[data-diff-state="added"] polygon { stroke: #22c55e; stroke-width: 2.5; }
[data-diff-state="added"] line:where(:not(.krs-edge__hitline, [data-facet-casing])),
[data-diff-state="added"] polyline:where(:not(.krs-edge__hitline, [data-facet-casing])) { stroke: #22c55e; }

[data-diff-state="removed"] rect:where(:not([data-facet-ring], .krs-edge__label-hit)),
[data-diff-state="removed"] path:where(:not([data-facet-casing])),
[data-diff-state="removed"] circle,
[data-diff-state="removed"] polygon { stroke: #ef4444; stroke-width: 2; stroke-dasharray: 6 4; opacity: 0.7; }
[data-diff-state="removed"] line:where(:not(.krs-edge__hitline, [data-facet-casing])),
[data-diff-state="removed"] polyline:where(:not(.krs-edge__hitline, [data-facet-casing])) { stroke: #ef4444; stroke-dasharray: 6 4; }

[data-diff-state="changed"] rect:where(:not([data-facet-ring], .krs-edge__label-hit)),
[data-diff-state="changed"] path:where(:not([data-facet-casing])),
[data-diff-state="changed"] circle,
[data-diff-state="changed"] polygon { stroke: #f59e0b; stroke-width: 2.5; }
[data-diff-state="changed"] line:where(:not(.krs-edge__hitline, [data-facet-casing])),
[data-diff-state="changed"] polyline:where(:not(.krs-edge__hitline, [data-facet-casing])) { stroke: #f59e0b; }

/* The badge ring is drawn on the chip's pill — a rect since #2420. */
[data-node-badge] { opacity: 1; }
[data-node-badge][data-diff-state="added"] rect { stroke: #22c55e; stroke-width: 2; }
[data-node-badge][data-diff-state="removed"] rect { stroke: #ef4444; stroke-width: 2; stroke-dasharray: 3 2; }
[data-node-badge][data-diff-state="changed"] rect { stroke: #f59e0b; stroke-width: 2; }"##;

/// `injectDiffStyle()`. As in TypeScript, a drawing in which an author wrote the mark is
/// taken to have the sheet.
pub fn inject_diff_style(svg: String) -> String {
    if svg.contains(MARK) {
        return svg;
    }
    let Some((tag, rest)) = svg.split_once('>') else {
        return svg;
    };
    format!("{tag}><style>{MARK}\n{RULES}\n</style>{rest}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sheet_is_the_first_in_the_drawing_and_there_once() {
        let styled = inject_diff_style(r#"<svg width="1"><g>a</g></svg>"#.into());
        assert!(styled.starts_with(r#"<svg width="1"><style>/* karasu-diff-style */"#));
        assert!(styled.ends_with("</style><g>a</g></svg>"));
        assert_eq!(inject_diff_style(styled.clone()), styled);
    }
}
