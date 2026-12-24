//! The `.krs` and `.krs.style` parsers (`packages/core/src/parser/`), one module per
//! TypeScript file.

pub mod annotation_parser;
pub mod block_contents;
pub mod cyclic_dependencies;
pub mod deploy_parser;
pub mod edge_parser;
pub mod finalize_file;
pub mod infra_parser;
pub mod kebab_name;
pub mod legend_parser;
pub mod node_parser;
pub mod node_path;
pub mod org_parser;
pub mod owner_index;
pub mod parse_context;
pub mod parser_keywords;
pub mod physical_ref_validation;
pub mod property_readers;
pub mod reference_validation;
pub mod rejected_construct;
pub mod style;
pub mod style_source_range;
pub mod style_trivia;
pub mod style_value_node;

mod krs;

pub use krs::{ParseResult, TooDeep, parse};
