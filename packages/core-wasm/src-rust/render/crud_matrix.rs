//! The CRUD matrix a drawing is given, and the text of its cells
//! (`crud-matrix-extract.ts`). The extraction itself stays in TypeScript (#4257).

use serde::Deserialize;

use crate::ordered_map::OrderedMap;

#[derive(Clone, Copy, Debug, Deserialize, PartialEq)]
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
    pub fn initial(self) -> char {
        match self {
            Self::Create => 'C',
            Self::Read => 'R',
            Self::Update => 'U',
            Self::Delete => 'D',
        }
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrudMatrixRow {
    pub usecase_id: String,
    pub label: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CrudMatrixColumn {
    pub resource_id: String,
    pub label: String,
    pub external: bool,
}

#[derive(Default, Deserialize)]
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
#[derive(Clone, Copy, Default, Deserialize)]
pub struct CrudTally {
    create: usize,
    read: usize,
    update: usize,
    delete: usize,
}

impl CrudTally {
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
#[derive(Default, Deserialize)]
pub struct Omitted {
    pub rows: usize,
    pub columns: usize,
}

#[derive(Default, Deserialize)]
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
