//! The pages a fragment opens, each hidden until then (`drill-down-plan.ts`, and
//! `collectDrillDownLevels()` of `drill-down-svg.ts`).

use std::collections::HashSet;

use super::anchor_owner::{AnchorOwner, Names, ROOT, anchor_id};
use super::svg_parts::SvgParts;
use crate::compile::findings::Findings;
use crate::ordered_map::OrderedMap;
use crate::render::palette::Palette;
use crate::view::drill_levels::{DrillChild, Levels};

/// A page of the bundle, decided on before any is drawn.
pub struct PlannedLevel {
    pub path: Vec<String>,
    id: String,
    /// What the button back opens: the nearest node above that has a page.
    parent: Option<String>,
    /// The anchors of the pages its cards open, by the key a card asks with.
    pub links: OrderedMap<String, String>,
}

/// `planDrillDown()`: each page before those below it. A node whose anchor opens another
/// one has no page, and those below it may have theirs.
pub fn plan_drill_down(
    levels: &mut impl Levels,
    anchors: &mut AnchorOwner,
    names: &mut impl Names,
    link_key: impl Fn(&[String]) -> String,
    findings: &mut Findings,
) -> Vec<PlannedLevel> {
    let mut planned: Vec<(PlannedLevel, Vec<DrillChild>)> = Vec::new();
    // What is at a path a second time has no page, and neither has anything below it.
    let mut visited = HashSet::new();
    let mut open = vec![(Vec::new(), String::from(ROOT), None)];
    while let Some((path, id, parent)) = open.pop() {
        let level = levels.at(&path);
        if !level.has_content || !visited.insert(path.clone()) {
            continue;
        }
        let is_root = path.is_empty();
        let is_named = is_root || names.names(&path);
        let has_level = is_root || anchors.claim(names, &path, findings);
        let drillable = levels.drillable(&level);
        if is_named {
            // Before what is below any of them: the first one asked about may win.
            for child in &drillable {
                names.names(&child.path);
            }
        }
        let shown = if has_level {
            Some(&id)
        } else {
            parent.as_ref()
        };
        let below = drillable.iter().rev();
        open.extend(below.map(|child| (child.path.clone(), child.id.clone(), shown.cloned())));
        if has_level {
            let level = PlannedLevel {
                path,
                id,
                parent,
                links: OrderedMap::default(),
            };
            planned.push((level, drillable.into_iter().cloned().collect()));
        }
    }
    // Which card keeps a shared anchor is known only now.
    let linked = planned.into_iter().map(|(mut level, children)| {
        for child in children {
            if anchors.opens(names, &child.path) {
                let anchor = anchor_id(anchors.view, &child.id);
                level.links.set(link_key(&child.path), anchor);
            }
        }
        level
    });
    linked.collect()
}

/// A drawn page in its group.
pub struct BundledLevel {
    pub element: String,
    pub width: f64,
    pub height: f64,
}

pub fn back_button(id: &str, view: &str) -> String {
    let anchor = anchor_id(view, id);
    format!(
        r##"<a href="#{anchor}" tabindex="0"><g class="krs-back-button" transform="translate(20, 10)"><rect x="0" y="0" width="80" height="26" rx="4"/><text x="40" y="17" text-anchor="middle">&#x2190; Back</text></g></a>"##
    )
}

/// The page at the anchor `id` of a view. The button comes after the canvas, which would
/// hide it.
pub fn bundled_level(view: &str, id: &str, is_top: bool, svg: &str, back: &str) -> BundledLevel {
    let parts = SvgParts::of(svg);
    let anchor = anchor_id(view, id);
    let class = if is_top {
        "krs-view krs-root-level"
    } else {
        "krs-view"
    };
    let SvgParts {
        view_box, inner, ..
    } = parts;
    BundledLevel {
        element: format!(
            r#"<g id="{anchor}" class="{class}"><svg xmlns="http://www.w3.org/2000/svg" viewBox="{view_box}" width="100%" height="100%">{inner}{back}</svg></g>"#
        ),
        width: parts.width,
        height: parts.height,
    }
}

impl PlannedLevel {
    pub fn bundled(&self, view: &str, svg: &str) -> BundledLevel {
        let parent = self.parent.as_ref();
        let back = parent.map_or(String::new(), |parent| back_button(parent, view));
        bundled_level(view, &self.id, parent.is_none(), svg, &back)
    }
}

/// `buildDrillDownCss()` around the pages of one view.
pub fn drill_down_svg(levels: &[BundledLevel], palette: &Palette) -> String {
    let css = format!(
        ".krs-view {{ display: none; }}
  svg:not(:has(.krs-view:target)) .krs-root-level {{ display: block; }}
  .krs-view:target {{ display: block; }}
{}",
        back_button_css(palette)
    );
    let elements = levels.iter().map(|level| &*level.element);
    let elements: String = elements.collect();
    format!(
        r#"<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%"><style>{css}</style>{elements}</svg>"#
    )
}

pub fn back_button_css(palette: &Palette) -> String {
    let Palette {
        border,
        text_muted,
        text_primary,
        ..
    } = palette;
    format!(
        "  .krs-back-button rect {{ fill: {border}; stroke: {text_muted}; stroke-width: 1; }}
  .krs-back-button text {{ fill: {text_primary}; font-family: sans-serif; font-size: 13px; }}
  .krs-back-button {{ cursor: pointer; }}"
    )
}

#[cfg(test)]
mod tests {
    use std::collections::HashMap;
    use std::rc::Rc;

    use super::super::anchor_owner::{EveryNode, NamedNodes};
    use super::*;
    use crate::parser::node_path::node_path_ref_id;
    use crate::view::drill_levels::Level;

    /// The cards of each path.
    struct Pages(&'static [(&'static str, &'static [&'static str])]);

    impl Levels for Pages {
        fn at(&mut self, path: &[String]) -> Rc<Level> {
            let own = self.0.iter().find(|(own, _)| *own == path.join("."));
            let child = |id: &&str| DrillChild {
                id: (*id).into(),
                name: (*id).into(),
                path: [path, &[(*id).into()]].concat(),
                has_children: true,
                scope: None,
            };
            Rc::new(Level {
                has_content: own.is_some(),
                children: own.map_or(Vec::new(), |(_, ids)| ids.iter().map(child).collect()),
            })
        }
    }

    /// The path of each page, where its button back leads and what its cards open.
    fn planned(mut pages: Pages, names: &mut impl Names) -> Vec<(String, String, String)> {
        let mut anchors = AnchorOwner::new("v");
        let findings = &mut Findings::default();
        let planned = plan_drill_down(&mut pages, &mut anchors, names, node_path_ref_id, findings);
        let told = planned.into_iter().map(|own| {
            let links = own.links.entries().iter().map(|(key, _)| key.as_str());
            let links = links.collect::<Vec<_>>().join(" ");
            (own.path.join("."), own.parent.unwrap_or_default(), links)
        });
        told.collect()
    }

    fn page(path: &str, back: &str, links: &str) -> (String, String, String) {
        (path.into(), back.into(), links.into())
    }

    #[test]
    fn back_leads_to_the_nearest_node_with_a_page() {
        // The second `x` opens the first, so the node in it goes back to `b`.
        let pages = Pages(&[
            ("", &["a", "b"]),
            ("a", &["x"]),
            ("a.x", &[]),
            ("b", &["x"]),
            ("b.x", &["y", "none"]),
            ("b.x.y", &[]),
        ]);
        let expected = [
            page("", "", "a b"),
            page("a", "root", "a.x"),
            page("a.x", "a", ""),
            page("b", "root", ""),
            page("b.x.y", "b", ""),
        ];
        assert_eq!(planned(pages, &mut EveryNode), expected);
    }

    #[test]
    fn a_path_that_is_there_twice_has_one_page() {
        let pages = Pages(&[("", &["a", "a"]), ("a", &["b"]), ("a.b", &[])]);
        let expected = [
            page("", "", "a"),
            page("a", "root", "a.b"),
            page("a.b", "a", ""),
        ];
        assert_eq!(planned(pages, &mut EveryNode), expected);
    }

    #[test]
    fn the_cards_of_a_page_are_asked_about_before_those_below() {
        // Neither `x` is in the index: the one on the top comes first, though the page of
        // `a.x` would.
        let pages = Pages(&[("", &["a", "x"]), ("a", &["x"]), ("a.x", &[]), ("x", &[])]);
        let mut names = NamedNodes {
            index: &OrderedMap::default(),
            others: OrderedMap::default(),
            first_seen: HashMap::new(),
        };
        let expected = [
            page("", "", "a x"),
            page("a", "root", ""),
            page("x", "root", ""),
        ];
        assert_eq!(planned(pages, &mut names), expected);
    }
}
