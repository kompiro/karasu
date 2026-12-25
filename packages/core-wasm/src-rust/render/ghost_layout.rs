//! Places the ghosts around the focus: users, the band, and the systems beside the
//! outermost frame (`ghost-layout.ts`).

use super::geometry::{Bounds, Rect};
use super::ghost_band::{BandItem, GhostBandRun, place_ghost_band};
use super::layout_constants::{CONTAINER_LABEL_HEIGHT, CONTAINER_PADDING, GHOST_MARGIN};
use super::layout_measure::{CardInput, CardMaker, make_layout_node};
use super::layout_types::{ContainerRect, FrameDetail, LayoutNode, Nodes};
use crate::parser::node_path::{node_path_key, node_path_ref_id};
use crate::view::view_slice::{GhostSystem, ViewSlice};

const GHOST_SYSTEM_GAP: f64 = 80.0;
/// The end of a frame's side at which an edge would meet the round corner.
const FRAME_CORNER: f64 = 8.0;

/// Stacks the users left of the focus frame, and grows the frames around them.
pub fn place_ghost_users(
    view: &ViewSlice,
    maker: &CardMaker,
    nodes: &mut Nodes,
    containers: &mut [ContainerRect],
) {
    if view.ghost_users.is_empty() {
        return;
    }
    let gap = maker.options.display_mode.gaps().node;
    let main_at = containers
        .iter()
        .position(ContainerRect::is_main)
        .unwrap_or(0);
    let main = containers
        .get(main_at)
        .map(|frame| frame.rect)
        .unwrap_or_default();
    let mut y = main.y + CONTAINER_LABEL_HEIGHT + gap;
    let mut users: Vec<Rect> = Vec::new();
    for &at in &view.ghost_users {
        let user = &maker.options.model[at];
        let size = maker.measure(user, None, None);
        let rect = Rect {
            x: main.x - 20.0 - size.width,
            y,
            width: size.width,
            height: size.height,
        };
        let input = CardInput {
            label: user.name(),
            annotations: maker.effective_annotations(user),
            rect,
            ghost: true,
            ..CardInput::default()
        };
        nodes.set(
            user.id.clone(),
            make_layout_node(maker.options.model, user, &user.id, input),
        );
        users.push(rect);
        y += size.height + gap / 2.0;
    }
    if containers.is_empty() {
        return;
    }
    let around = Bounds::around_rects(users.iter().copied());
    let mut bottom = around.max_y + GHOST_MARGIN;
    if main_at != 0 {
        // The edge of a user meets the focus frame level with the user.
        let last_edge = users
            .iter()
            .map(|user| user.centre().y)
            .fold(f64::NEG_INFINITY, f64::max);
        let main = &mut containers[main_at].rect;
        if last_edge > main.bottom() - FRAME_CORNER {
            let main_bottom = around.max_y + gap / 2.0;
            main.height = main_bottom - main.y;
            bottom = bottom.max(main_bottom + GHOST_MARGIN);
        }
    }
    let outer = &mut containers[0].rect;
    let left = around.min_x - GHOST_MARGIN;
    if left < outer.x {
        outer.width += outer.x - left;
        outer.x = left;
    }
    outer.height = outer.height.max(bottom - outer.y);
}

/// Places the ghosts of domains and those of entities; a canvas has one of the
/// two. Answers whether the width budget cut a row.
pub fn place_ghost_bands(
    view: &ViewSlice,
    run: GhostBandRun,
    nodes: &mut Nodes,
    containers: &mut Vec<ContainerRect>,
) -> bool {
    let model = run.maker.options.model;
    let domains: Vec<BandItem> = view
        .ghost_domains
        .iter()
        .map(|ghost| BandItem {
            node: &model[ghost.node],
            key: &ghost.key,
            source_path: &ghost.path,
            group_id: &ghost.parent_service_id,
            group_label: &ghost.parent_service_label,
        })
        .collect();
    let entities: Vec<BandItem> = view
        .ghost_entities
        .iter()
        .map(|ghost| BandItem {
            node: &model[ghost.node],
            key: &ghost.key,
            source_path: &ghost.path,
            group_id: &ghost.parent_domain_id,
            group_label: &ghost.parent_domain_label,
        })
        .collect();
    let domains = place_ghost_band(run, &domains, &view.ghost_domain_edges, nodes, containers);
    let entities = place_ghost_band(run, &entities, &view.ghost_entity_edges, nodes, containers);
    domains || entities
}

/// Level with the outermost frame inside the system's, or with the system's.
fn ghost_system_top(containers: &[ContainerRect]) -> f64 {
    let inner = containers[1..].iter().find(|frame| frame.is_nest());
    inner.map_or(containers[0].rect.y, |frame| frame.rect.y - GHOST_MARGIN)
}

/// Places the systems that call this one left of the outermost frame.
pub fn place_caller_ghost_systems(
    view: &ViewSlice,
    maker: &CardMaker,
    nodes: &mut Nodes,
    containers: &mut Vec<ContainerRect>,
) {
    if view.caller_ghost_systems.is_empty() || containers.is_empty() {
        return;
    }
    let top = ghost_system_top(containers);
    let mut frames = Vec::new();
    let mut end = 0.0;
    for system in &view.caller_ghost_systems {
        let frame = layout_ghost_system(system, maker, end, top, nodes);
        end += frame.rect.width + GHOST_SYSTEM_GAP;
        frames.push(frame);
    }
    let dx = containers[0].rect.x - end;
    let services = view.caller_ghost_systems.iter();
    // A card two places name moves twice, as in the TypeScript.
    for service in services.flat_map(|system| &system.visible_services) {
        if let Some(node) = nodes.get_mut(&node_path_key(&service.path)) {
            node.rect.x += dx;
        }
    }
    for mut frame in frames {
        frame.rect.x += dx;
        containers.push(frame);
    }
}

/// Places the systems this one calls right of the outermost frame.
pub fn place_outgoing_ghost_systems(
    view: &ViewSlice,
    maker: &CardMaker,
    nodes: &mut Nodes,
    containers: &mut Vec<ContainerRect>,
) {
    if view.ghost_systems.is_empty() || containers.is_empty() {
        return;
    }
    let mut x = containers[0].rect.right() + GHOST_SYSTEM_GAP;
    let top = ghost_system_top(containers);
    for system in &view.ghost_systems {
        let frame = layout_ghost_system(system, maker, x, top, nodes);
        x += frame.rect.width + GHOST_SYSTEM_GAP;
        containers.push(frame);
    }
}

/// Stacks the visible services of a system and answers the frame around them.
fn layout_ghost_system(
    system: &GhostSystem,
    maker: &CardMaker,
    x: f64,
    y: f64,
    nodes: &mut Nodes,
) -> ContainerRect {
    let model = maker.options.model;
    let gap = maker.options.display_mode.gaps().node;
    let mut card_y = y + CONTAINER_LABEL_HEIGHT + CONTAINER_PADDING;
    let mut width: f64 = 0.0;
    let mut bottom = f64::NEG_INFINITY;
    for service in &system.visible_services {
        let node = &model[service.node];
        let key = node_path_key(&service.path);
        let owner = maker.owner_of(&node.kind, &node_path_ref_id(&service.path));
        let size = maker.measure(node, owner.as_ref(), Some(&service.path));
        let input = CardInput {
            label: node.name(),
            annotations: &node.annotations,
            owner,
            rect: Rect {
                x: x + CONTAINER_PADDING,
                y: card_y,
                width: size.width,
                height: size.height,
            },
            sub_label: service.sub_label.as_deref(),
            ghost: true,
            source_path: Some(&service.path),
            ..CardInput::default()
        };
        let card: LayoutNode = make_layout_node(maker.options.model, node, &key, input);
        width = width.max(size.width);
        bottom = card.rect.bottom();
        nodes.set(key, card);
        card_y = bottom + gap / 2.0;
    }
    let system = &model[system.system_node];
    ContainerRect {
        id: system.id.clone(),
        rect: Rect {
            x,
            y,
            width: (width + CONTAINER_PADDING * 2.0).max(200.0),
            height: (bottom + CONTAINER_PADDING - y).max(100.0),
        },
        detail: FrameDetail {
            label: system.name().into(),
            ghost: true,
            ..FrameDetail::default()
        },
        ..ContainerRect::default()
    }
}
