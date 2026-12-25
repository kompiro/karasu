//! The sheet of the icon mode, and the variants of a kind (`icon-theme.ts`).

use std::fmt::Write;
use std::rc::Rc;

use crate::parser::style::parse;
use crate::render::layout_constants::DisplayMode;
use crate::style::cascade::{ICON_THEME_SHEET_ID, StyleSheet};

/// Kind, tag and icon, in the order of `ICON_RULES`.
const ICON_RULES: [(&str, Option<&str>, &str); 31] = [
    ("service", None, "service"),
    ("client", None, "client"),
    ("user", None, "user-card"),
    ("domain", None, "domain"),
    ("usecase", None, "usecase"),
    ("resource", None, "resource"),
    ("database", None, "database"),
    ("queue", None, "queue-node"),
    ("storage", None, "cloud-node"),
    ("resource", Some("table"), "table"),
    ("resource", Some("queue"), "queue-card"),
    ("resource", Some("api"), "api"),
    ("resource", Some("storage"), "cloud-card"),
    ("client", Some("mobile"), "client-mobile"),
    ("client", Some("web"), "client-web"),
    ("client", Some("desktop"), "client-desktop"),
    ("client", Some("cli"), "client-cli"),
    ("client", Some("device"), "client-device"),
    ("client", Some("extension"), "client-extension"),
    ("client", Some("embed"), "client-embed"),
    ("team", None, "team"),
    ("member", None, "member"),
    ("oci", None, "oci"),
    ("lambda", None, "lambda"),
    ("jar", None, "jar"),
    ("war", None, "war"),
    ("function", None, "function"),
    ("assets", None, "assets"),
    ("job", None, "job"),
    ("artifact", None, "artifact"),
    ("store", None, "database"),
];

/// Whether a node of this kind looks different with the tag. The first of several such
/// tags decides.
pub fn is_variant(kind: &str, tag: &str) -> bool {
    let mut rules = ICON_RULES.iter();
    rules.any(|(own, variant, _)| *own == kind && *variant == Some(tag))
}

thread_local! {
    static ICON_THEME: Rc<StyleSheet> = parse(&source(), None, |parsed| {
        Rc::new(StyleSheet::shipped(parsed, ICON_THEME_SHEET_ID))
    });
}

fn source() -> String {
    let mut source = String::new();
    for (kind, tag, icon) in ICON_RULES {
        let tag = tag.map(|tag| format!("[{tag}]")).unwrap_or_default();
        // Writing to a string cannot fail.
        let _ = writeln!(source, "{kind}{tag} {{ shape: url(\"{icon}\"); }}");
    }
    source
}

/// The sheet of the mode, which goes after all others (`withDisplayModeSheet()`).
pub fn display_mode_sheet(mode: DisplayMode) -> Option<Rc<StyleSheet>> {
    match mode {
        DisplayMode::Shape => None,
        DisplayMode::Icon => Some(ICON_THEME.with(Rc::clone)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_rules_are_those_of_the_core() {
        let core = include_str!("../../../core/src/builtins/icon-theme.ts");
        let table = core.split_once("ICON_RULES: readonly IconRule[] = [");
        let table = table.unwrap().1.split_once("\n];").unwrap().0;
        let entries = table.lines().filter(|line| line.contains("kind: \""));
        let of_core = entries.map(|line| {
            let field = |name: &str| {
                let rest = line.split_once(&format!("{name}: \""))?.1;
                rest.split_once('"').map(|(value, _)| value)
            };
            (field("kind").unwrap(), field("tag"), field("icon").unwrap())
        });
        assert!(of_core.eq(ICON_RULES));
        parse(&source(), None, |parsed| {
            assert!(parsed.diagnostics.is_empty());
            assert_eq!(parsed.rule_sets.len(), ICON_RULES.len());
        });
    }

    #[test]
    fn a_tag_is_a_variant_of_its_own_kind_alone() {
        assert!(is_variant("resource", "queue") && is_variant("client", "web"));
        assert!(!is_variant("database", "queue") && !is_variant("client", "human"));
    }
}
