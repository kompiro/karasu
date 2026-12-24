//! `packages/core/src/spec/operations.ts`

use serde::Serialize;

pub fn is_recognized_resource_operation(value: &str) -> bool {
    matches!(value, "create" | "read" | "update" | "delete")
}

/// One entry of a resource's `operations`.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ResourceOperation<'t> {
    pub verb: &'t str,
    /// The CRUD verbs written after `:`. Empty when what was written is none.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub decorated_as: Option<Vec<&'t str>>,
}
