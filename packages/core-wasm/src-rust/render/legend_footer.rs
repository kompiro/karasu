//! The legend below the diagram (`buildLegendFooter` of `svg-builder.ts`).

use std::cell::OnceCell;
use std::collections::HashSet;
use std::rc::Rc;

use serde::{Deserialize, Deserializer};

use super::palette::Palette;
use super::svg_builder::{Element, px};
use crate::style::cascade::{
    FlatRule, StyleSheet, flatten_sheets_in_cascade_order, merge_in_cascade_order,
};
use crate::style::property_schema::Property;
use crate::view::krs_file::{LegendBlock, LegendEntry, LegendTarget};
use crate::view::model::{FileLists, Model};

const LEFT_PAD: f64 = 24.0;
const TOP_PAD: f64 = 16.0;
const BOTTOM_PAD: f64 = 16.0;
const BLOCK_GAP: f64 = 12.0;
const TITLE_HEIGHT: f64 = 22.0;
const ENTRY_HEIGHT: f64 = 22.0;
const SWATCH_SIZE: f64 = 16.0;
const LABEL_GAP: f64 = 12.0;
const FONT_SIZE: f64 = 12.0;

/// What the author's legends are drawn from.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct LegendOptions {
    pub legends: Vec<LegendBlock>,
    /// What the canvas shows. Without it the author's legends are drawn only above
    /// that of the selected facets, as those of a system.
    pub view_scope: Option<String>,
    #[serde(deserialize_with = "shared")]
    pub style_sheets: Vec<Rc<StyleSheet>>,
    pub usage: Option<LegendUsage>,
    /// The colours of the entries of each legend, made for the first page that has one.
    #[serde(skip)]
    pub colors: OnceCell<Vec<Vec<Option<String>>>>,
}

fn shared<'de, D: Deserializer<'de>>(input: D) -> Result<Vec<Rc<StyleSheet>>, D::Error> {
    let sheets = Vec::<StyleSheet>::deserialize(input)?;
    Ok(sheets.into_iter().map(Rc::new).collect())
}

/// What the nodes of the model have.
#[derive(Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LegendUsage {
    annotations: HashSet<String>,
    tags: HashSet<String>,
    node_ids: HashSet<String>,
    node_kinds: HashSet<String>,
}

impl LegendUsage {
    /// `collectLegendUsage()`. What a system itself is annotated or tagged with does not
    /// count.
    pub fn of(model: &Model, file: &FileLists) -> Self {
        let mut usage = Self::default();
        let systems: HashSet<_> = file.systems.iter().collect();
        for at in model.walk(&file.roots(), |_| true) {
            let node = &model[at];
            usage.node_ids.insert(node.id.clone());
            usage.node_kinds.insert(node.kind.clone());
            if !systems.contains(&at) {
                usage.annotations.extend(node.annotations.iter().cloned());
                usage.tags.extend(node.tags.iter().flatten().cloned());
            }
        }
        usage
    }

    fn has(&self, target: &LegendTarget) -> bool {
        match target {
            LegendTarget::Annotation { name } => self.annotations.contains(name),
            LegendTarget::Tag { name } => self.tags.contains(name),
            LegendTarget::Selector { selector } => match selector.strip_prefix('#') {
                Some(id) => self.node_ids.contains(id),
                // No kind starts with the dot of a class.
                None => !selector.starts_with('.') && self.node_kinds.contains(selector),
            },
        }
    }
}

impl LegendTarget {
    fn is_matched_by(&self, rule: &FlatRule) -> bool {
        let selector = &rule.selector;
        match self {
            Self::Annotation { name } => selector.annotations.iter().any(|own| own == name),
            Self::Tag { name } => selector.tags.iter().any(|own| own == name),
            Self::Selector { selector: name } => match name.strip_prefix('#') {
                // A rule that names the kind too may not be for this node, whose kind
                // is not known here.
                Some(id) => selector.id.as_deref() == Some(id) && selector.node_type.is_none(),
                None => !name.starts_with('.') && selector.node_type.as_deref() == Some(name),
            },
        }
    }
}

impl LegendEntry {
    fn label(&self) -> &str {
        match self {
            Self::Swatch { label, .. } | Self::Ref { label, .. } => label,
        }
    }
}

/// One group of the legend: colours with what they mean.
pub struct LegendRows<'a> {
    pub title: Option<&'a str>,
    pub rows: Vec<(&'a str, &'a str)>,
}

impl LegendRows<'_> {
    fn title(&self) -> Option<&str> {
        self.title.filter(|title| !title.is_empty())
    }
}

pub struct LegendFooter {
    pub svg: String,
    pub height: f64,
}

/// An unscoped legend is on the top level of a view and not on the levels below.
fn scope_matches(scope: Option<&str>, view: &str) -> bool {
    match scope {
        Some(scope) => scope == view,
        None => matches!(view, "system" | "deploy" | "org"),
    }
}

impl LegendOptions {
    /// The legends for what the canvas shows, or for `default_view` where the host does
    /// not say what that is.
    fn blocks(&self, default_view: Option<&str>, palette: &'static Palette) -> Vec<LegendRows<'_>> {
        let Some(view) = self.view_scope.as_deref().or(default_view) else {
            return Vec::new();
        };
        let is_shown = |legend: &LegendBlock| scope_matches(legend.scope.as_deref(), view);
        if !self.legends.iter().any(is_shown) {
            return Vec::new();
        }
        let colors = self.colors.get_or_init(|| self.colors_with(palette));
        let legends = self.legends.iter().zip(colors);
        let blocks = legends
            .filter(|(legend, _)| is_shown(legend))
            .map(|(legend, colors)| LegendRows {
                title: legend.title.as_deref(),
                rows: std::iter::zip(&legend.entries, colors)
                    .filter_map(|(entry, color)| Some((color.as_deref()?, entry.label())))
                    .collect(),
            });
        blocks.filter(|block| !block.rows.is_empty()).collect()
    }

    fn colors_with(&self, palette: &'static Palette) -> Vec<Vec<Option<String>>> {
        let rules = flatten_sheets_in_cascade_order(self.style_sheets.iter().map(|sheet| &**sheet));
        let color_of = |entry: &LegendEntry| match entry {
            LegendEntry::Swatch { color, .. } => Some(color.clone()),
            LegendEntry::Ref { target, .. } => {
                let color = self.color_of(target, &rules, palette);
                color.map(str::to_owned)
            }
        };
        let legends = self.legends.iter();
        legends
            .map(|legend| legend.entries.iter().map(color_of).collect())
            .collect()
    }

    /// The colour the sheets give a target. One that is in use and that no rule
    /// paints is grey, one that is not in use is left out.
    fn color_of<'a>(
        &'a self,
        target: &LegendTarget,
        rules: &[FlatRule<'a>],
        palette: &'static Palette,
    ) -> Option<&'a str> {
        let matching = rules.iter().filter(|rule| target.is_matched_by(rule));
        let colors = merge_in_cascade_order(matching);
        // What has no fill is known by its border.
        let fill = match colors.get(Property::BackgroundColor) {
            Some("transparent") => colors.get(Property::BorderColor),
            fill => fill,
        };
        let painted = fill
            .or(colors.get(Property::BadgeColor))
            .filter(|color| !color.is_empty());
        let is_used = || self.usage.as_ref().is_some_and(|usage| usage.has(target));
        painted.or_else(|| is_used().then_some(palette.legend_muted))
    }
}

/// The band with the author's legends and then `extra`, `width` wide and with its
/// top at 0. `None` where there is nothing to explain.
pub fn build_legend_footer(
    options: &LegendOptions,
    extra: Option<LegendRows>,
    width: f64,
    palette: &'static Palette,
) -> Option<LegendFooter> {
    let extra = extra.filter(|extra| !extra.rows.is_empty());
    let mut blocks = options.blocks(extra.as_ref().map(|_| "system"), palette);
    blocks.extend(extra);
    if blocks.is_empty() {
        return None;
    }
    let mut entries = Vec::new();
    let mut y = TOP_PAD;
    for (at, block) in blocks.iter().enumerate() {
        if at > 0 {
            y += BLOCK_GAP;
        }
        if let Some(title) = block.title() {
            let text = legend_text(LEFT_PAD, y + TITLE_HEIGHT - 6.0, palette.legend_muted);
            entries.push(text.attr("font-weight", "bold").text(title));
            y += TITLE_HEIGHT;
        }
        for &(color, label) in &block.rows {
            let swatch = Element::new("rect")
                .attr("class", "legend-swatch")
                .at("x", LEFT_PAD)
                .at("y", y + (ENTRY_HEIGHT - SWATCH_SIZE) / 2.0)
                .at("width", SWATCH_SIZE)
                .at("height", SWATCH_SIZE)
                .attr("fill", color)
                .attr("stroke", palette.legend_border)
                .attr("stroke-width", 1.0)
                .at("rx", 3.0);
            entries.push(swatch.empty());
            let x = LEFT_PAD + SWATCH_SIZE + LABEL_GAP;
            let text = legend_text(x, y + ENTRY_HEIGHT - 7.0, palette.legend_text);
            entries.push(text.text(label));
            y += ENTRY_HEIGHT;
        }
    }
    let height = y + BOTTOM_PAD;
    let background = Element::new("rect")
        .at("x", 0.0)
        .at("y", 0.0)
        .at("width", width)
        .at("height", height)
        .attr("fill", palette.legend_bg);
    let border = Element::new("line")
        .at("x1", 0.0)
        .at("y1", 0.0)
        .at("x2", width)
        .at("y2", 0.0)
        .attr("stroke", palette.legend_border)
        .attr("stroke-width", 1.0);
    let mut parts = vec![background.empty(), border.empty()];
    parts.append(&mut entries);
    Some(LegendFooter {
        svg: Element::new("g")
            .attr("class", "legend-footer")
            .around(&parts),
        height,
    })
}

fn legend_text(x: f64, y: f64, color: &str) -> Element {
    Element::new("text")
        .at("x", x)
        .at("y", y)
        .attr("fill", color)
        .attr("font-size", px(FONT_SIZE))
        .attr("font-family", "sans-serif")
}
