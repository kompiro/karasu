//! What the entry points in `lib.rs` answer, before it becomes JSON.

use serde::Serialize;
use serde::de::DeserializeOwned;

use crate::bundle::bundle_call::{BundleAnswer, BundleCall};
use crate::compile::compile_call::{CompileAnswer, CompileCall};
use crate::diff::diff_call::{DiffAnswer, DiffCall};
use crate::lexer::char_classes::{is_bare_word, is_ident_part, is_ident_start, is_whitespace};
use crate::lexer::keywords::KEYWORDS;
use crate::lexer::krs;
use crate::parser::{ParseResult, TooDeep};
use crate::render::crossing_marks::{CrossingMarks, Edge, compute_crossing_marks};
use crate::render::deploy_renderer::DeployCall;
use crate::render::deploy_view::DeployViewSlice;
use crate::render::label_placement::{
    LabelPlacementInput, LabelPlacements, resolve_label_placements,
};

use crate::render::matrix_svg::{MatrixAnswer, MatrixCall};
use crate::render::org_renderer::OrgCall;
use crate::render::org_tree_renderer::OrgTreeCall;
use crate::render::render_call::{RenderAnswer, RenderCall};
use crate::render::routing_call::{RoutingAnswer, RoutingCall};
use crate::render::team_dependency_graph::TeamGraphCall;
use crate::resolver::styles_call::{StylesAnswer, StylesCall};
use crate::tokens::{Token, TokenType};
use crate::view::org_view_extract::OrgViewSlice;
use crate::view::other_pages::{self, EntityPagesAnswer};
use crate::view::system_pages::{SystemPagesAnswer, SystemPagesCall};
use crate::view::tables::{TablesAnswer, TablesCall};

#[derive(Serialize)]
pub struct Probe {
    bytes: usize,
    utf16: usize,
    chars: usize,
}

/// The input's length in UTF-8 bytes, UTF-16 units and characters.
pub fn probe(text: &str) -> Probe {
    Probe {
        bytes: text.len(),
        utf16: text.encode_utf16().count(),
        chars: text.chars().count(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CharClasses {
    /// Per character: whitespace 1, starts a word 2, continues a word 4.
    classes: Vec<u8>,
    bare_word: bool,
    keywords: Vec<&'static str>,
    keyword_types: Vec<TokenType>,
}

pub fn char_classes(text: &str) -> CharClasses {
    let bits = |ch| {
        u8::from(is_whitespace(ch))
            | u8::from(is_ident_start(ch)) << 1
            | u8::from(is_ident_part(ch)) << 2
    };
    CharClasses {
        classes: text.chars().map(bits).collect(),
        bare_word: is_bare_word(text),
        keywords: KEYWORDS.iter().map(|&(name, _)| name).collect(),
        keyword_types: KEYWORDS.iter().map(|&(_, kind)| kind).collect(),
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KrsTokens<'a> {
    tokens: Vec<Token<'a>>,
    with_comments: Vec<Token<'a>>,
}

pub fn krs_tokens(source: &str) -> KrsTokens<'_> {
    KrsTokens {
        tokens: krs::tokenize(source),
        with_comments: krs::tokenize_with_comments(source),
    }
}

/// What `parse_krs` answers.
#[derive(Serialize)]
#[serde(untagged)]
pub enum KrsParse<'a, 't> {
    Parsed(&'a ParseResult<'a, 't>),
    TooDeep(TooDeep),
}

/// What `compute` makes of the arguments in `json`, or why they cannot be read.
fn of_json<I: DeserializeOwned, T>(json: &str, compute: impl FnOnce(I) -> T) -> Result<T, String> {
    let input = serde_json::from_str(json).map_err(|error| error.to_string())?;
    Ok(compute(input))
}

pub fn crossing_marks(edges: &str) -> Result<CrossingMarks, String> {
    of_json(edges, |edges: Vec<Edge>| compute_crossing_marks(&edges))
}

pub fn label_placements(input: &str) -> Result<LabelPlacements, String> {
    of_json(input, |input: LabelPlacementInput| {
        resolve_label_placements(&input)
    })
}

pub fn routing(input: &str) -> Result<RoutingAnswer, String> {
    of_json(input, RoutingCall::run)
}

pub fn render(input: &str) -> Result<RenderAnswer, String> {
    of_json(input, RenderCall::run)
}

pub fn deploy(input: &str) -> Result<String, String> {
    of_json(input, DeployCall::run)
}

pub fn matrix(input: &str) -> Result<MatrixAnswer, String> {
    of_json(input, MatrixCall::run)
}

pub fn org(input: &str) -> Result<String, String> {
    of_json(input, OrgCall::run)
}

pub fn org_tree(input: &str) -> Result<String, String> {
    of_json(input, OrgTreeCall::run)
}

pub fn team_graph(input: &str) -> Result<String, String> {
    of_json(input, TeamGraphCall::run)
}

pub fn system_pages(input: &str) -> Result<SystemPagesAnswer, String> {
    of_json(input, SystemPagesCall::run)
}

pub fn entity_pages(input: &str) -> Result<EntityPagesAnswer, String> {
    of_json(input, other_pages::entity_pages)
}

pub fn org_pages(input: &str) -> Result<Vec<OrgViewSlice>, String> {
    of_json(input, other_pages::org_pages)
}

pub fn deploy_pages(input: &str) -> Result<Vec<DeployViewSlice>, String> {
    of_json(input, other_pages::deploy_pages)
}

pub fn tables(input: &str) -> Result<TablesAnswer, String> {
    of_json(input, TablesCall::run)
}

pub fn styles(input: &str) -> Result<StylesAnswer, String> {
    of_json(input, StylesCall::run)
}

pub fn compile(input: &str) -> Result<CompileAnswer, String> {
    of_json(input, CompileCall::run)
}

pub fn bundle(input: &str) -> Result<BundleAnswer, String> {
    of_json(input, BundleCall::run)
}

pub fn diff(input: &str) -> Result<DiffAnswer, String> {
    of_json(input, DiffCall::run)
}

#[cfg(test)]
mod tests {
    use super::probe;

    #[test]
    fn counts_an_emoji_in_each_unit() {
        assert_eq!(
            serde_json::to_string(&probe("a鴉🐦")).unwrap(),
            r#"{"bytes":8,"utf16":4,"chars":3}"#
        );
    }
}
