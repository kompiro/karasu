//! `LOGICAL_CONTAINMENT` of `packages/core/src/builtins/reference-data.ts`.

use crate::ast::NodeKind;

/// Whether a `child` may be declared directly in a `parent`.
pub fn can_contain(parent: NodeKind, child: NodeKind) -> bool {
    use NodeKind::*;
    match parent {
        System => matches!(
            child,
            Service | User | Client | Domain | Database | Queue | Storage
        ),
        Service => child == Domain,
        Domain => matches!(child, Usecase | Entity),
        Usecase => child == Resource,
        Database => child == Table,
        Queue => child == QueueItem,
        Storage => child == Bucket,
        User | Client | Resource | Entity | Table | QueueItem | Bucket => false,
    }
}
