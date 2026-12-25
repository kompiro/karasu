//! The CRUD matrix, and the text of its cells (`crud-matrix-extract.ts`). The
//! extraction is in `view/crud_matrix_extract.rs`.

use serde::{Deserialize, Serialize};

use crate::ordered_map::OrderedMap;
use crate::spec::physical_targets::InfraKind;

#[derive(Clone, Copy, Debug, Deserialize, Eq, Hash, PartialEq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum CrudVerb {
    Create,
    Read,
    Update,
    Delete,
}

/// The order of the letters in a cell and of the totals.
pub const CRUD_VERB_ORDER: [CrudVerb; 4] = [
    CrudVerb::Create,
    CrudVerb::Read,
    CrudVerb::Update,
    CrudVerb::Delete,
];

impl CrudVerb {
    pub fn of(verb: &str) -> Option<Self> {
        match verb {
            "create" => Some(Self::Create),
            "read" => Some(Self::Read),
            "update" => Some(Self::Update),
            "delete" => Some(Self::Delete),
            _ => None,
        }
    }

    pub fn initial(self) -> char {
        match self {
            Self::Create => 'C',
            Self::Read => 'R',
            Self::Update => 'U',
            Self::Delete => 'D',
        }
    }
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrudMatrixRow {
    pub usecase_id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub service_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub service_label: Option<String>,
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrudMatrixColumn {
    pub resource_id: String,
    pub label: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub infra_kind: Option<InfraKind>,
    pub external: bool,
    /// Of a client's storage that one declaration alone answers to, as is the kind.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub client_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub storage_kind: Option<String>,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrudMatrixCell {
    pub recognized: Vec<CrudVerb>,
    pub has_unknown: bool,
    pub unknown_verbs: Vec<String>,
    pub declared: bool,
    pub is_write: bool,
}

impl CrudMatrixCell {
    /// The use case names the resource but not what it does with it.
    pub fn is_undeclared(&self) -> bool {
        !self.declared && self.recognized.is_empty() && !self.has_unknown
    }
}

/// How often each verb occurs in a row or a column.
#[derive(Clone, Copy, Default, Deserialize, Serialize)]
pub struct CrudTally {
    create: usize,
    read: usize,
    update: usize,
    delete: usize,
}

impl CrudTally {
    pub fn add(&mut self, verb: CrudVerb) {
        match verb {
            CrudVerb::Create => self.create += 1,
            CrudVerb::Read => self.read += 1,
            CrudVerb::Update => self.update += 1,
            CrudVerb::Delete => self.delete += 1,
        }
    }

    pub fn of(self, verb: CrudVerb) -> usize {
        match verb {
            CrudVerb::Create => self.create,
            CrudVerb::Read => self.read,
            CrudVerb::Update => self.update,
            CrudVerb::Delete => self.delete,
        }
    }
}

/// How many empty rows and columns the extraction left out.
#[derive(Default, Deserialize, Serialize)]
pub struct Omitted {
    pub rows: usize,
    pub columns: usize,
}

#[derive(Default, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CrudMatrix {
    pub rows: Vec<CrudMatrixRow>,
    pub columns: Vec<CrudMatrixColumn>,
    /// By [`cell_key`].
    pub cells: OrderedMap<String, CrudMatrixCell>,
    pub row_totals: OrderedMap<String, CrudTally>,
    pub column_totals: OrderedMap<String, CrudTally>,
    pub omitted: Omitted,
}

pub fn cell_key(row_id: &str, column_id: &str) -> String {
    format!("{row_id}::{column_id}")
}

/// The initials of the verbs, with a `?` for those that are no CRUD verb. A `?`
/// alone also stands for a relation without any verb.
pub fn format_cell(cell: &CrudMatrixCell) -> String {
    let known = CRUD_VERB_ORDER
        .iter()
        .filter(|verb| cell.recognized.contains(verb));
    let mut text: String = known.map(|verb| verb.initial()).collect();
    if cell.has_unknown || cell.is_undeclared() {
        text.push('?');
    }
    text
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_cell_lists_its_verbs_in_crud_order() {
        let mut cell = CrudMatrixCell {
            recognized: vec![CrudVerb::Delete, CrudVerb::Create],
            declared: true,
            ..Default::default()
        };
        assert_eq!(format_cell(&cell), "CD");
        cell.has_unknown = true;
        assert_eq!(format_cell(&cell), "CD?");
    }

    #[test]
    fn only_a_cell_without_operations_is_undeclared() {
        let mut cell = CrudMatrixCell::default();
        assert_eq!(format_cell(&cell), "?");
        cell.declared = true;
        assert_eq!(format_cell(&cell), "");
    }
}
