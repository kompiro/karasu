//! The tables of one model, for the comparison with TypeScript.

use serde::{Deserialize, Serialize};

use super::crud_matrix_extract::{CrudMatrixOptions, extract_crud_matrix};
use super::krs_file::KrsFile;
use super::team_dependency_extract::{TeamDependencyReport, extract_team_dependencies};
use super::unassigned_system::with_unassigned_system;
use crate::render::crud_matrix::CrudMatrix;
use crate::spec::physical_targets::PhysicalTargets;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TablesCall {
    file: KrsFile,
    matrix_options: Vec<CrudMatrixOptions>,
}

#[derive(Serialize)]
pub struct TablesAnswer {
    matrices: Vec<CrudMatrix>,
    teams: TeamDependencyReport,
}

impl TablesCall {
    pub fn run(self) -> TablesAnswer {
        let mut file = self.file;
        let teams = extract_team_dependencies(&file);
        let systems = with_unassigned_system(&mut file.model, &file.lists);
        let targets = PhysicalTargets::new(&file.model, &file.lists);
        let options = self.matrix_options.iter();
        let matrices = options
            .map(|options| extract_crud_matrix(&file.model, &systems, options, &targets))
            .collect();
        TablesAnswer { matrices, teams }
    }
}
