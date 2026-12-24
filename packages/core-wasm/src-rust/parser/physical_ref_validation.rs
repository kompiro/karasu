//! `resource <Parent>.<Child>` and an entity's `table <Infra>.<Leaf>`
//! (`packages/core/src/parser/physical-ref-validation.ts`).

use super::reference_validation::DeclaredNodes;
use crate::ast::{KrsFile, KrsNode, NodeKind};
use crate::diagnostic::{Diagnostic, Params, Severity, params};
use crate::spec::infra_index::{Missing, PhysicalRef, PhysicalTargets};

pub fn validate_physical_refs<'t>(
    file: &KrsFile<'t>,
    declared: &DeclaredNodes<'_, 't>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    if !file.node_imports.is_empty() {
        return;
    }
    let nodes = || declared.nodes.iter().map(|declared| declared.node);
    let roots = declared.nodes.iter().filter(|node| node.depth == 1);
    let targets = PhysicalTargets::new(roots.map(|root| root.node));
    for node in nodes().filter(|node| !node.tags.iter().any(|tag| tag == "external")) {
        match node.kind {
            NodeKind::Resource => check_resource(node, &targets, diagnostics),
            NodeKind::Entity => check_table(node, &targets, diagnostics),
            _ => {}
        }
    }
}

fn check_resource<'t>(
    node: &KrsNode<'t>,
    targets: &PhysicalTargets<'_>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    let Some(target) = node.reference else {
        return;
    };
    let mut warn = |code, params: Params<'t>| {
        diagnostics.push(Diagnostic::new(Severity::Warning, code, params, node.loc));
    };
    let ambiguous = |reason| {
        params![
            "ref" => format!("{}.{}", target.parent, target.child),
            "parent" => target.parent,
            "child" => target.child,
            "reason" => reason,
        ]
    };
    let resolved = targets.resolve(target.parent, target.child);
    if let PhysicalRef::Infra {
        shadows_client: true,
    }
    | PhysicalRef::Unresolved {
        shadows_client: true,
        ..
    } = resolved
    {
        warn("resource-target-ambiguous", ambiguous("infra-and-client"));
    }
    match resolved {
        PhysicalRef::Ambiguous => {
            warn("resource-target-ambiguous", ambiguous("multiple-clients"));
        }
        PhysicalRef::Unresolved { missing, .. } => {
            let mut params = params![
                "infraId" => target.parent,
                "subId" => target.child,
                "missing" => missing.name(),
            ];
            if let Missing::Leaf(parent_kind) = missing {
                params.push(("parentKind", parent_kind.into()));
            }
            warn("unresolved-resource-ref", params);
        }
        PhysicalRef::Infra { .. } | PhysicalRef::Client => {}
    }
}

fn check_table<'t>(
    node: &KrsNode<'t>,
    targets: &PhysicalTargets<'_>,
    diagnostics: &mut Vec<Diagnostic<'t>>,
) {
    let Some(table) = node.table_ref else {
        return;
    };
    if let Some(missing) = targets.missing_table(table.parent, table.child) {
        diagnostics.push(Diagnostic::new(
            Severity::Warning,
            "unresolved-table-ref",
            params![
                "entityId" => node.id.clone(),
                "infraId" => table.parent,
                "subId" => table.child,
                "missing" => missing.name(),
            ],
            node.loc,
        ));
    }
}
