//! The frame of the blocks without a system (`view/unassigned-system.ts`).

use super::model::{FileLists, KrsNode, Model, NodeAt};

const UNASSIGNED_SYSTEM_ID: &str = "__unassigned__";

/// The systems of the file, and after them one that is made of its top-level blocks.
pub fn with_unassigned_system(model: &mut Model, file: &FileLists) -> Vec<NodeAt> {
    let mut systems = file.systems.clone();
    let children = [
        &file.services[..],
        &file.databases,
        &file.queues,
        &file.storages,
        &file.domains,
    ]
    .concat();
    if !children.is_empty() {
        systems.push(model.add_node(KrsNode {
            kind: "system".into(),
            id: UNASSIGNED_SYSTEM_ID.into(),
            label: Some("Unassigned".into()),
            tags: Some(Vec::new()),
            has_children: true,
            children,
            ..KrsNode::default()
        }));
    }
    systems
}

pub fn is_unassigned_system(node: &KrsNode) -> bool {
    node.id == UNASSIGNED_SYSTEM_ID
}

/// The path without the made system, which no path in a model has.
pub fn without_unassigned_segment(path: &[String]) -> &[String] {
    match path {
        [first, below @ ..] if first == UNASSIGNED_SYSTEM_ID => below,
        _ => path,
    }
}

/// The path of what stands in this system, as far as the system itself.
pub fn system_path(system: &KrsNode) -> &[String] {
    without_unassigned_segment(std::slice::from_ref(&system.id))
}
