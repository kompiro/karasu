//! The `.krs` model (`packages/core/src/types/ast.ts` and the files split out of it).
//!
//! Names borrow from the tokens, so a parse copies hardly any text. A field the
//! TypeScript object may lack, or holds as `undefined`, is left out of the JSON.

use std::borrow::Cow;
use std::cell::{Cell, OnceCell};

use serde::{Serialize, Serializer};

use crate::spec::operations::ResourceOperation;
use crate::tokens::SourceLocation;

/// A name that is usually a slice of the source, and is owned only when it was
/// put together from several tokens (`legacy-system`, `OrderDB.Orders`).
pub type Text<'t> = Cow<'t, str>;

/// A reference as path segments, as the author wrote it.
pub type NodeIdPath<'t> = Vec<&'t str>;

#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize)]
pub struct SourceRange<'t> {
    pub start: SourceLocation,
    pub end: SourceLocation,
    /// The document, when the parse was handed its path.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub file: Option<&'t str>,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum NodeKind {
    System,
    Service,
    Domain,
    Usecase,
    Entity,
    Resource,
    User,
    Client,
    Database,
    Queue,
    Storage,
    Table,
    QueueItem,
    Bucket,
}

impl NodeKind {
    pub fn name(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Service => "service",
            Self::Domain => "domain",
            Self::Usecase => "usecase",
            Self::Entity => "entity",
            Self::Resource => "resource",
            Self::User => "user",
            Self::Client => "client",
            Self::Database => "database",
            Self::Queue => "queue",
            Self::Storage => "storage",
            Self::Table => "table",
            Self::QueueItem => "queue-item",
            Self::Bucket => "bucket",
        }
    }

    /// `INFRA_KIND_SET`
    pub fn is_infra(self) -> bool {
        matches!(self, Self::Database | Self::Queue | Self::Storage)
    }

    /// `REALIZES_TARGET_KIND_SET`
    pub fn is_realizes_target(self) -> bool {
        self.is_infra() || matches!(self, Self::Service | Self::Domain | Self::Client)
    }
}

#[derive(Debug, Serialize)]
pub struct LinkEntry<'t> {
    pub url: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub loc: SourceRange<'t>,
}

/// A reference and where it was written (`HandlesTarget`, `RealizesTarget`, `ImportEntry`).
#[derive(Debug, Serialize)]
pub struct PathTarget<'t> {
    pub path: NodeIdPath<'t>,
    pub loc: SourceRange<'t>,
}

/// `<Infra>.<Leaf>`
#[derive(Clone, Copy, Debug, Serialize)]
pub struct ChildRef<'t> {
    pub parent: &'t str,
    pub child: &'t str,
}

/// The parameters of each annotation, in the order they were first written.
#[derive(Debug, Default)]
pub struct AnnotationParams<'t>(pub Vec<(Text<'t>, Vec<(&'t str, &'t str)>)>);

impl AnnotationParams<'_> {
    fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

impl Serialize for AnnotationParams<'_> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        struct Record<'a>(&'a [(&'a str, &'a str)]);
        impl Serialize for Record<'_> {
            fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
                serializer.collect_map(self.0.iter().copied())
            }
        }
        serializer.collect_map(self.0.iter().map(|(name, slot)| (name, Record(slot))))
    }
}

#[derive(Debug, Default, Serialize)]
pub struct CommonProperties<'t> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<&'t str>,
    pub links: Vec<LinkEntry<'t>>,
}

/// The properties of every node kind. The parser fills only those the kind has.
#[derive(Debug, Default, Serialize)]
pub struct NodeProperties<'t> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<&'t str>,
    pub links: Vec<LinkEntry<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub role: Option<&'t str>,
    /// A client always has this list and the next, empty or not.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub resources: Option<Vec<ClientResource<'t>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub capabilities: Option<Vec<ClientCapability<'t>>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub handles: Vec<PathTarget<'t>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub delivers: Vec<&'t str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub operations: Vec<ResourceOperation<'t>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ClientResource<'t> {
    pub storage_kind: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub id: Option<&'t str>,
    pub name: &'t str,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Serialize)]
pub struct ClientCapability<'t> {
    pub name: Text<'t>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<&'t str>,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KrsNode<'t> {
    pub kind: NodeKind,
    pub id: Text<'t>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub tags: Vec<Text<'t>>,
    pub annotations: Vec<Text<'t>>,
    #[serde(skip_serializing_if = "AnnotationParams::is_empty")]
    pub annotation_params: AnnotationParams<'t>,
    pub children: Vec<KrsNode<'t>>,
    pub edges: Vec<KrsEdge<'t>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub boundaries: Vec<BoundaryBlock<'t>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub facets: Vec<&'t str>,
    pub loc: SourceRange<'t>,
    pub properties: NodeProperties<'t>,
    /// Entity only.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub table_ref: Option<ChildRef<'t>>,
    /// Resource only, as is `author_id`.
    #[serde(rename = "ref", skip_serializing_if = "Option::is_none")]
    pub reference: Option<ChildRef<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author_id: Option<&'t str>,
}

impl<'t> KrsNode<'t> {
    /// A node with nothing but its name.
    pub fn new(kind: NodeKind, id: Text<'t>, loc: SourceRange<'t>) -> Self {
        Self {
            kind,
            id,
            label: None,
            tags: Vec::new(),
            annotations: Vec::new(),
            annotation_params: AnnotationParams::default(),
            children: Vec::new(),
            edges: Vec::new(),
            boundaries: Vec::new(),
            facets: Vec::new(),
            loc,
            properties: NodeProperties::default(),
            table_ref: None,
            reference: None,
            author_id: None,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum EdgeKind {
    Sync,
    Async,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KrsEdge<'t> {
    pub from: &'t str,
    pub to: Text<'t>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub to_path: Option<NodeIdPath<'t>>,
    /// Written by `resolver::edge_target` once the whole file is read.
    #[serde(
        skip_serializing_if = "is_unset",
        serialize_with = "serialize_once_cell"
    )]
    pub target: OnceCell<Vec<Text<'t>>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub kind: EdgeKind,
    pub tags: Vec<Text<'t>>,
    /// Written by `parser::cyclic_dependencies` after `target`.
    #[serde(skip_serializing_if = "is_false")]
    pub cyclic: Cell<bool>,
    pub loc: SourceRange<'t>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub author_id: Option<&'t str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<&'t str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub links: Vec<LinkEntry<'t>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub facets: Vec<&'t str>,
}

fn is_unset<T>(cell: &OnceCell<T>) -> bool {
    cell.get().is_none()
}

fn is_false(cell: &Cell<bool>) -> bool {
    !cell.get()
}

fn serialize_once_cell<T: Serialize, S: Serializer>(
    cell: &OnceCell<T>,
    serializer: S,
) -> Result<S::Ok, S::Error> {
    cell.get().serialize(serializer)
}

#[derive(Debug, Serialize)]
pub struct BoundaryBlock<'t> {
    pub kind: &'static str,
    pub id: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub properties: CommonProperties<'t>,
    pub contains: Vec<NodeIdPath<'t>>,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Serialize)]
pub struct FacetBlock<'t> {
    pub kind: &'static str,
    pub id: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub properties: CommonProperties<'t>,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Serialize)]
pub struct OrganizationBlock<'t> {
    pub id: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub properties: CommonProperties<'t>,
    pub teams: Vec<TeamNode<'t>>,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Default, Serialize)]
pub struct TeamProperties<'t> {
    #[serde(flatten)]
    pub common: CommonProperties<'t>,
    pub owns: Vec<NodeIdPath<'t>>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TeamNode<'t> {
    pub kind: &'static str,
    pub id: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub annotations: Vec<Text<'t>>,
    #[serde(skip_serializing_if = "AnnotationParams::is_empty")]
    pub annotation_params: AnnotationParams<'t>,
    pub properties: TeamProperties<'t>,
    pub children: Vec<OrgNode<'t>>,
    pub loc: SourceRange<'t>,
}

impl<'t> OrganizationBlock<'t> {
    /// Every team, each before the teams in it.
    pub fn all_teams(&self) -> Vec<&TeamNode<'t>> {
        fn add<'a, 't>(team: &'a TeamNode<'t>, all: &mut Vec<&'a TeamNode<'t>>) {
            all.push(team);
            for child in &team.children {
                if let OrgNode::Team(team) = child {
                    add(team, all);
                }
            }
        }
        let mut all = Vec::new();
        self.teams.iter().for_each(|team| add(team, &mut all));
        all
    }
}

#[derive(Debug, Serialize)]
#[serde(untagged)]
pub enum OrgNode<'t> {
    Team(TeamNode<'t>),
    Member(MemberNode<'t>),
}

#[derive(Debug, Default, Serialize)]
pub struct MemberProperties<'t> {
    #[serde(flatten)]
    pub common: CommonProperties<'t>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slack: Option<&'t str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub github: Option<&'t str>,
}

#[derive(Debug, Serialize)]
pub struct MemberNode<'t> {
    pub kind: &'static str,
    pub id: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub properties: MemberProperties<'t>,
    /// Always empty.
    pub children: [(); 0],
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Default, Serialize)]
pub struct DeployNodeProperties<'t> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub runtime: Option<&'t str>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub realizes: Vec<PathTarget<'t>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub schedule: Option<&'t str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image: Option<&'t str>,
    #[serde(rename = "type", skip_serializing_if = "Option::is_none")]
    pub kind: Option<&'t str>,
}

#[derive(Debug, Serialize)]
pub struct DeployNode<'t> {
    pub kind: &'t str,
    pub id: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub properties: DeployNodeProperties<'t>,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Serialize)]
pub struct DeployBlock<'t> {
    pub id: &'t str,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub label: Option<&'t str>,
    pub nodes: Vec<DeployNode<'t>>,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Serialize)]
pub struct ImportDeclaration<'t> {
    pub ids: Vec<PathTarget<'t>>,
    pub path: &'t str,
    pub loc: SourceRange<'t>,
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LegendRefTarget<'t> {
    Annotation { name: Text<'t> },
    Tag { name: Text<'t> },
    Selector { selector: Text<'t> },
}

#[derive(Debug, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum LegendEntry<'t> {
    Swatch {
        color: &'t str,
        label: &'t str,
        loc: SourceRange<'t>,
    },
    Ref {
        target: LegendRefTarget<'t>,
        label: &'t str,
        loc: SourceRange<'t>,
    },
}

#[derive(Debug, Serialize)]
pub struct LegendBlock<'t> {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scope: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub title: Option<&'t str>,
    pub entries: Vec<LegendEntry<'t>>,
    pub loc: SourceRange<'t>,
}

/// The declarations of a file. Its indexes are `parser::finalize_file::Indexes`.
#[derive(Debug, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct KrsFile<'t> {
    pub style_imports: Vec<&'t str>,
    pub node_imports: Vec<ImportDeclaration<'t>>,
    pub systems: Vec<KrsNode<'t>>,
    pub services: Vec<KrsNode<'t>>,
    pub clients: Vec<KrsNode<'t>>,
    pub domains: Vec<KrsNode<'t>>,
    pub databases: Vec<KrsNode<'t>>,
    pub queues: Vec<KrsNode<'t>>,
    pub storages: Vec<KrsNode<'t>>,
    pub deploys: Vec<DeployBlock<'t>>,
    pub organizations: Vec<OrganizationBlock<'t>>,
    pub boundaries: Vec<BoundaryBlock<'t>>,
    pub facets: Vec<FacetBlock<'t>>,
    pub legends: Vec<LegendBlock<'t>>,
}
