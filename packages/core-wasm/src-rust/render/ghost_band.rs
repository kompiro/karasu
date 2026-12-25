//! Places the ghosts of a domain's or an entity's neighbours in rows above and
//! below the focus frame (`ghost-band.ts`).

use std::collections::{HashMap, HashSet};

use super::collapse_stub::Remap;
use super::geometry::{Bounds, Rect, by_value};
use super::layer_layout_logics::{Size, grid_column_count};
use super::layout_constants::{CONTAINER_LABEL_HEIGHT, CONTAINER_PADDING, GHOST_MARGIN};
use super::layout_measure::{CardInput, CardMaker, make_layout_node};
use super::layout_types::{BandSide, ContainerRect, FrameDetail, Nodes};
use crate::ordered_map::OrderedMap;
use crate::view::model::{EdgeAt, KrsNode};

const GHOST_ROW_GAP: f64 = 60.0;

/// Extra room before the rows of the band, counted from the focus outwards.
pub type BandGaps = HashMap<(BandSide, usize), f64>;

pub struct BandItem<'a> {
    pub node: &'a KrsNode,
    /// The card's id, and the ghost's end of its edges.
    pub key: &'a str,
    pub source_path: &'a [String],
    /// The node the ghost belongs to.
    pub group_id: &'a str,
    pub group_label: &'a str,
}

/// What the ghosts of a canvas are placed by.
#[derive(Clone, Copy)]
pub struct GhostBandRun<'a> {
    pub maker: &'a CardMaker<'a>,
    pub remap: &'a Remap,
    pub width_budget: f64,
    pub gaps: Option<&'a BandGaps>,
}

/// The edges of a ghost, by who holds the reference, and the middles of the cards
/// at their other ends.
#[derive(Default)]
struct GhostTally {
    incoming: usize,
    outgoing: usize,
    partner_xs: Vec<f64>,
}

impl GhostTally {
    /// The ghosts that refer to this canvas are above it.
    fn side(&self) -> BandSide {
        match self.incoming > self.outgoing {
            true => BandSide::Above,
            false => BandSide::Below,
        }
    }
}

struct GhostCard<'a> {
    item: &'a BandItem<'a>,
    size: Size,
    partner_x: f64,
}

/// The ghosts of one owner on one side: one card, or a frame with several.
struct BandBox<'a> {
    side: BandSide,
    /// That of the first ghost found, which need not be the first in the frame.
    label: &'a str,
    size: Size,
    partner_x: f64,
    rows: Vec<Vec<GhostCard<'a>>>,
    column_width: f64,
}

/// Places the band and grows the outermost frame around it. Answers whether the
/// width budget cut one of its rows.
pub fn place_ghost_band(
    run: GhostBandRun,
    items: &[BandItem],
    edges: &[EdgeAt],
    nodes: &mut Nodes,
    containers: &mut Vec<ContainerRect>,
) -> bool {
    if items.is_empty() || containers.is_empty() {
        return false;
    }
    let gap = run.maker.options.display_mode.gaps().node;
    let focus_at = containers
        .iter()
        .position(ContainerRect::is_main)
        .unwrap_or(0);
    let focus = containers[focus_at].rect;
    // The band is outside every frame but the outermost.
    let inner = match containers.len() {
        1 => vec![focus],
        _ => containers[1..].iter().map(|frame| frame.rect).collect(),
    };
    let inner = Bounds::around_rects(inner);
    let ghosts = nodes
        .values()
        .filter(|node| node.ghost)
        .map(|node| node.rect);
    let ghosts = Bounds::around_rects(ghosts);
    let centre = focus.x + focus.width / 2.0;
    let limit = run.width_budget.max(focus.width);

    let (boxes, mut width_bound) = band_boxes(run, items, edges, nodes, centre, limit);
    let mut placed = Vec::new();
    for side in [BandSide::Above, BandSide::Below] {
        let mut own: Vec<&BandBox> = boxes.iter().filter(|own| own.side == side).collect();
        own.sort_by(|a, b| by_value(a.partner_x, b.partner_x));
        let rows = wrap_rows(&own, limit, gap);
        width_bound |= rows.len() > 1;
        let (mut edge_y, step) = match side {
            BandSide::Below => (inner.max_y.max(ghosts.max_y), 1.0),
            BandSide::Above => (inner.min_y, -1.0),
        };
        for (row, boxes) in rows.into_iter().enumerate() {
            let before = if row == 0 { GHOST_ROW_GAP } else { gap };
            let extra = run.gaps.and_then(|gaps| gaps.get(&(side, row)));
            edge_y += step * (before + extra.unwrap_or(&0.0));
            let widths: f64 = boxes.iter().map(|own| own.size.width).sum();
            let width = widths + (boxes.len() - 1) as f64 * gap;
            let height = boxes.iter().map(|own| own.size.height).fold(0.0, f64::max);
            let mut x = centre - width / 2.0;
            for own in boxes {
                let y = match side {
                    BandSide::Below => edge_y,
                    BandSide::Above => edge_y - own.size.height,
                };
                placed.push(own.place(run.maker, x, y, nodes, containers));
                x += own.size.width + gap;
            }
            edge_y += step * height;
        }
    }
    if focus_at != 0 {
        grow_around(&mut containers[0].rect, placed);
    }
    width_bound
}

/// One box for each owner and side, in the order of the first ghost in it.
fn band_boxes<'a>(
    run: GhostBandRun,
    items: &'a [BandItem<'a>],
    edges: &[EdgeAt],
    nodes: &Nodes,
    centre: f64,
    limit: f64,
) -> (Vec<BandBox<'a>>, bool) {
    let maker = run.maker;
    let gap = maker.options.display_mode.gaps().node;
    let tallies = tally_ghosts(run, items, edges, nodes);
    let none = GhostTally::default();
    let tally_of = |item: &BandItem| tallies.get(item.key).unwrap_or(&none);
    let mean = |xs: &[f64]| match xs {
        [] => centre,
        _ => xs.iter().sum::<f64>() / xs.len() as f64,
    };
    let mut groups: OrderedMap<(BandSide, &str), Vec<&BandItem>> = OrderedMap::default();
    for item in items {
        groups
            .or_default((tally_of(item).side(), item.group_id))
            .push(item);
    }
    let mut width_bound = false;
    let mut boxes = Vec::new();
    for ((side, _), members) in groups.into_entries() {
        let partners = members.iter().flat_map(|item| &tally_of(item).partner_xs);
        let partner_x = mean(&partners.copied().collect::<Vec<_>>());
        let label = members[0].group_label;
        let card = |item: &'a BandItem<'a>| GhostCard {
            item,
            size: maker.measure(item.node, None, Some(item.source_path)),
            partner_x: mean(&tally_of(item).partner_xs),
        };
        let mut cards: Vec<GhostCard> = members.into_iter().map(card).collect();
        cards.sort_by(|a, b| by_value(a.partner_x, b.partner_x));
        let column_width = cards.iter().map(|card| card.size.width).fold(0.0, f64::max);
        let mut size = cards[0].size;
        let mut columns = 1;
        if cards.len() > 1 {
            let preferred = grid_column_count(cards.len(), None).min(cards.len());
            let fitting = (limit - CONTAINER_PADDING * 2.0 + gap) / (column_width + gap);
            // The cast turns what is below 0 into 0.
            columns = preferred.min(fitting.floor() as usize).max(1);
            width_bound |= columns < preferred;
            let rows = cards.chunks(columns);
            let gaps = (rows.len() - 1) as f64 * (gap / 2.0);
            let heights = rows.map(row_height).sum::<f64>() + gaps;
            let columns = columns as f64;
            size = Size {
                width: columns * column_width + (columns - 1.0) * gap + CONTAINER_PADDING * 2.0,
                height: CONTAINER_LABEL_HEIGHT + CONTAINER_PADDING + heights,
            };
        }
        let mut rows = Vec::new();
        let mut rest = cards.into_iter().peekable();
        while rest.peek().is_some() {
            rows.push(rest.by_ref().take(columns).collect());
        }
        boxes.push(BandBox {
            side,
            label,
            size,
            partner_x,
            rows,
            column_width,
        });
    }
    (boxes, width_bound)
}

fn row_height(row: &[GhostCard]) -> f64 {
    row.iter().map(|card| card.size.height).fold(0.0, f64::max)
}

impl BandBox<'_> {
    /// Draws the box at `x`, `y`.
    fn place(
        &self,
        maker: &CardMaker,
        x: f64,
        y: f64,
        nodes: &mut Nodes,
        containers: &mut Vec<ContainerRect>,
    ) -> Rect {
        let Size { width, height } = self.size;
        let place = Rect {
            x,
            y,
            width,
            height,
        };
        let mut store = |card: &GhostCard, x: f64, y: f64, sub_label: Option<&str>| {
            let BandItem {
                node,
                key,
                source_path,
                ..
            } = *card.item;
            let input = CardInput {
                label: node.name(),
                annotations: maker.effective_annotations(node),
                rect: Rect {
                    x,
                    y,
                    width: card.size.width,
                    height: card.size.height,
                },
                sub_label,
                ghost: true,
                ghost_band: Some(self.side),
                source_path: Some(source_path),
                ..CardInput::default()
            };
            nodes.set(
                key.into(),
                make_layout_node(maker.options.model, node, key, input),
            );
        };
        let first = &self.rows[0][0];
        if self.rows.len() == 1 && self.rows[0].len() == 1 {
            store(first, x, y, Some(self.label));
            return place;
        }
        let gap = maker.options.display_mode.gaps().node;
        let mut row_y = y + CONTAINER_LABEL_HEIGHT + CONTAINER_PADDING / 2.0;
        for row in &self.rows {
            let mut cell_x = x + CONTAINER_PADDING;
            for card in row {
                let inset = (self.column_width - card.size.width) / 2.0;
                store(card, cell_x + inset, row_y, None);
                cell_x += self.column_width + gap;
            }
            row_y += row_height(row) + gap / 2.0;
        }
        let side = match self.side {
            BandSide::Above => "above",
            BandSide::Below => "below",
        };
        containers.push(ContainerRect {
            // One owner can have a frame on each side.
            id: format!("ghost-band:{side}:{}", first.item.group_id),
            rect: place,
            detail: FrameDetail {
                label: self.label.into(),
                ghost_band: Some(self.side),
                ..FrameDetail::default()
            },
            ..ContainerRect::default()
        });
        place
    }
}

fn tally_ghosts<'a>(
    run: GhostBandRun,
    items: &'a [BandItem],
    edges: &[EdgeAt],
    nodes: &Nodes,
) -> HashMap<&'a str, GhostTally> {
    let keys: HashSet<&str> = items.iter().map(|item| item.key).collect();
    let mut tallies: HashMap<&str, GhostTally> = HashMap::new();
    for &at in edges {
        let edge = &run.maker.options.model[at];
        let [from, to] = [&edge.from, &edge.to].map(|end| run.remap.of(end));
        let (ghost, partner, is_incoming) = match (keys.get(from), keys.get(to)) {
            (Some(&ghost), _) => (ghost, to, true),
            (None, Some(&ghost)) => (ghost, from, false),
            (None, None) => continue,
        };
        let tally = tallies.entry(ghost).or_default();
        match is_incoming {
            true => tally.incoming += 1,
            false => tally.outgoing += 1,
        }
        let partner = nodes.get(partner);
        tally
            .partner_xs
            .extend(partner.map(|node| node.rect.centre().x));
    }
    tallies
}

fn wrap_rows<'s, 'a>(boxes: &[&'s BandBox<'a>], limit: f64, gap: f64) -> Vec<Vec<&'s BandBox<'a>>> {
    let mut rows: Vec<Vec<&BandBox>> = Vec::new();
    let mut width = 0.0;
    for &own in boxes {
        let wider = width + gap + own.size.width;
        match rows.last_mut() {
            Some(row) if wider <= limit => {
                row.push(own);
                width = wider;
            }
            _ => {
                rows.push(vec![own]);
                width = own.size.width;
            }
        }
    }
    rows
}

fn grow_around(outer: &mut Rect, placed: Vec<Rect>) {
    let band = Bounds::around_rects(placed).grown(GHOST_MARGIN, GHOST_MARGIN);
    let own = outer.bounds();
    *outer = Rect::from(Bounds {
        min_x: own.min_x.min(band.min_x),
        min_y: own.min_y.min(band.min_y - CONTAINER_LABEL_HEIGHT),
        max_x: own.max_x.max(band.max_x),
        max_y: own.max_y.max(band.max_y),
    });
}
