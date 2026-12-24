//! What a parse reports (`Diagnostic` of `packages/core/src/types/ast.ts`).

use serde::{Serialize, Serializer};

use crate::ast::{SourceRange, Text};
use crate::tokens::TokenType;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Severity {
    Error,
    Warning,
    Info,
}

/// A node a reference may mean, named by its full path.
#[derive(Debug, Serialize)]
pub struct Candidate {
    pub kind: &'static str,
    pub path: String,
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum Param<'t> {
    Text(Text<'t>),
    TokenType(TokenType),
    Candidates(Vec<Candidate>),
}

impl<'t> From<&'t str> for Param<'t> {
    fn from(value: &'t str) -> Self {
        Self::Text(value.into())
    }
}

impl From<String> for Param<'_> {
    fn from(value: String) -> Self {
        Self::Text(value.into())
    }
}

impl<'t> From<Text<'t>> for Param<'t> {
    fn from(value: Text<'t>) -> Self {
        Self::Text(value)
    }
}

impl From<TokenType> for Param<'_> {
    fn from(value: TokenType) -> Self {
        Self::TokenType(value)
    }
}

impl From<Vec<Candidate>> for Param<'_> {
    fn from(value: Vec<Candidate>) -> Self {
        Self::Candidates(value)
    }
}

pub type Params<'t> = Vec<(&'static str, Param<'t>)>;

/// `params!["kind" => kind, "value" => value]`
macro_rules! params {
    ($($name:literal => $value:expr),* $(,)?) => {
        vec![$(($name, $crate::diagnostic::Param::from($value))),*]
    };
}
pub(crate) use params;

#[derive(Debug, Serialize)]
pub struct Diagnostic<'t> {
    pub severity: Severity,
    pub code: &'static str,
    #[serde(serialize_with = "as_object")]
    pub params: Params<'t>,
    pub loc: SourceRange<'t>,
}

impl<'t> Diagnostic<'t> {
    pub fn new(
        severity: Severity,
        code: &'static str,
        params: Params<'t>,
        loc: SourceRange<'t>,
    ) -> Self {
        Self {
            severity,
            code,
            params,
            loc,
        }
    }
}

fn as_object<S: Serializer>(params: &Params<'_>, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.collect_map(params.iter().map(|(name, value)| (name, value)))
}
