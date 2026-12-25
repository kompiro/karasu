//! The wasm side of the core port (#4257). This file is the calling convention;
//! the modules mirror `packages/core/src`.
//!
//! Strings cross the boundary as UTF-8 in linear memory: the host calls
//! `alloc`, writes the input, calls an entry point, and reads the result at
//! `result_ptr` / `result_len`. The result stays valid until the next call.
//! An entry point with two strings reads them from one input, back to back, and
//! takes the length of the first.
//!
//! While `parse_krs` runs it calls the host's `is_safe_link_url`. No borrow of
//! `INPUT` or `RESULT` is held then, so the host may call in again. The same goes for
//! `locale_compare`, which `locale.rs` calls for the sorts of the views.

pub mod annotations;
pub mod answers;
pub mod ast;
pub mod builtins;
pub mod bundle;
pub mod compile;
pub mod diagnostic;
pub mod diff;
pub mod formatter;
pub mod group_key;
pub mod lexer;
pub mod locale;
pub mod ordered_map;
pub mod parser;
pub mod render;
pub mod resolver;
pub mod spec;
pub mod style;
pub mod style_ast;
pub mod tokens;
pub mod view;

use std::cell::RefCell;

use answers::KrsParse;
use serde::Serialize;

#[cfg(feature = "padding")]
mod padding {
    include!(concat!(env!("OUT_DIR"), "/padding.rs"));

    pub fn touch(n: u64) -> u64 {
        PADDING[(n as usize) % PADDING.len()](n)
    }
}

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Makes room for `len` bytes of input and returns where to write them.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|input| {
        input.clear();
        input.resize(len, 0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn result_ptr() -> *const u8 {
    RESULT.with_borrow(|result| result.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn result_len() -> usize {
    RESULT.with_borrow(Vec::len)
}

/// Exports `$name`, which answers the input with what `$answer` returns.
macro_rules! entry_point {
    ($(#[$doc:meta])* $name:ident, $answer:path) => {
        $(#[$doc])*
        #[unsafe(no_mangle)]
        pub extern "C" fn $name() {
            let input = INPUT.take();
            respond(&$answer(&String::from_utf8_lossy(&input)));
        }
    };
}

/// Leaves the value as JSON for the host. Serializing fails only for a map with
/// keys that are not strings; the host then reads an empty text and throws.
fn respond(value: &impl Serialize) {
    let json = serde_json::to_vec(value).unwrap_or_default();
    RESULT.with_borrow_mut(|result| *result = json);
}

entry_point!(
    /// The three lengths differ for an emoji, so a host that garbles the text is seen.
    probe,
    answers::probe
);
entry_point!(
    /// The character tests and the keyword table, for the comparison.
    char_classes,
    answers::char_classes
);
entry_point!(
    /// The `.krs` tokens, without and with comments.
    krs_tokens,
    answers::krs_tokens
);
entry_point!(
    /// The `.krs.style` tokens.
    style_tokens,
    lexer::style::tokenize
);
entry_point!(
    /// The hops, junctions and trunk bands of the edges, given as JSON.
    crossing_marks,
    answers::crossing_marks
);
entry_point!(
    /// Where the edge labels go, for the arguments given as JSON.
    resolve_label_placements,
    answers::label_placements
);
entry_point!(
    /// The routes of the edges, for the arguments given as JSON.
    run_routing_chain,
    answers::routing
);
entry_point!(
    /// The drawing of a view, for the arguments of `render()` given as JSON.
    render_view,
    answers::render
);
entry_point!(
    /// The drawing of a deploy view, for the arguments of `renderDeploy()` given as JSON.
    render_deploy,
    answers::deploy
);
entry_point!(
    /// The drawing of a CRUD matrix, given with its options as JSON.
    render_matrix_as_svg,
    answers::matrix
);
entry_point!(
    /// The cards of an organization, for the arguments given as JSON.
    render_org_view,
    answers::org
);
entry_point!(
    /// The teams as trees, for the arguments given as JSON.
    render_org_tree_view,
    answers::org_tree
);
entry_point!(
    /// The dependencies between the teams, for the arguments given as JSON.
    render_team_graph,
    answers::team_graph
);
entry_point!(
    /// The pages of a model, given with their paths as JSON, for the comparison.
    system_pages,
    answers::system_pages
);
entry_point!(
    /// The entities of each domain of a model, for the comparison.
    entity_pages,
    answers::entity_pages
);
entry_point!(
    /// The organizations and teams of a model, for the comparison.
    org_pages,
    answers::org_pages
);
entry_point!(
    /// The deploy blocks of a model, for the comparison.
    deploy_pages,
    answers::deploy_pages
);
entry_point!(
    /// The tables of a model, given with their options as JSON, for the comparison.
    tables,
    answers::tables
);
entry_point!(
    /// The styles of a model, given with the sheets as JSON, for the comparison.
    resolved_styles,
    answers::styles
);
entry_point!(
    /// What `compile()` works out of a model, given with the author's sheets and the
    /// options as JSON.
    compile_model,
    answers::compile
);
entry_point!(
    /// The pages of a model in one SVG, given with the author's sheets and the options as
    /// JSON.
    bundle_model,
    answers::bundle
);
entry_point!(
    /// The drawings of two models compared, given with the author's sheets and the options
    /// as JSON.
    diff_models,
    answers::diff
);

#[cfg(target_arch = "wasm32")]
#[link(wasm_import_module = "host")]
unsafe extern "C" {
    /// Whether the URL of `len` bytes at `url` may be opened (`link-url.ts`).
    #[link_name = "is_safe_link_url"]
    safe fn host_is_safe_link_url(url: *const u8, len: usize) -> bool;

    /// `a.localeCompare(b)`. Call it through `locale.rs`.
    #[link_name = "locale_compare"]
    safe fn host_locale_compare(a: *const u8, a_len: usize, b: *const u8, b_len: usize) -> i32;
}

/// Outside wasm there is no host to ask, and no link is safe.
#[cfg(not(target_arch = "wasm32"))]
fn host_is_safe_link_url(_url: *const u8, _len: usize) -> bool {
    false
}

/// Hands `parse` the input of a parser: the source, `source_len` bytes long, and
/// the file's path when `has_file_path`.
fn with_source_and_path(
    source_len: usize,
    has_file_path: bool,
    parse: impl FnOnce(&str, Option<&str>),
) {
    let input = INPUT.take();
    let (source, file_path) = input.split_at(source_len.min(input.len()));
    let file_path = has_file_path.then(|| String::from_utf8_lossy(file_path));
    parse(&String::from_utf8_lossy(source), file_path.as_deref());
}

/// The `.krs` parse.
#[unsafe(no_mangle)]
pub extern "C" fn parse_krs(source_len: usize, has_file_path: bool) {
    with_source_and_path(source_len, has_file_path, |source, file_path| {
        let parsed = parser::parse(
            source,
            file_path,
            |url| host_is_safe_link_url(url.as_ptr(), url.len()),
            |result| respond(&KrsParse::Parsed(result)),
        );
        if let Err(too_deep) = parsed {
            respond(&KrsParse::TooDeep(too_deep));
        }
    });
}

/// The `.krs.style` parse.
#[unsafe(no_mangle)]
pub extern "C" fn parse_style(source_len: usize, has_file_path: bool) {
    with_source_and_path(source_len, has_file_path, |source, file_path| {
        parser::style::parse(source, file_path, |parsed| respond(parsed));
    });
}

/// Runs one padding function, so the padding cannot be optimized away.
#[cfg(feature = "padding")]
#[unsafe(no_mangle)]
pub extern "C" fn touch_padding(n: u64) -> u64 {
    padding::touch(n)
}
