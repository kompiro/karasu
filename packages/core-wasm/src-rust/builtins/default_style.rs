//! The built-in theme (`default-style.ts` and `annotation-badge-rules.ts`).

use std::cell::RefCell;
use std::collections::HashMap;
use std::rc::Rc;

use serde::Deserialize;

use crate::parser::style::parse;
use crate::render::palette::Theme;
use crate::style::cascade::{BUILTIN_SHEET_ID, StyleSheet};

// `build.rs` takes them out of `default-style.ts`.
const DARK: &str = include_str!(concat!(env!("OUT_DIR"), "/dark.krs.style"));
const LIGHT: &str = include_str!(concat!(env!("OUT_DIR"), "/light.krs.style"));
const ANNOTATION_RULES: &str = "/* __ANNOTATION_RULES__ */";

/// What the badges of the annotations say. One that is not given is in English.
#[derive(Clone, Debug, Default, PartialEq, Eq, Hash, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct BadgeLabels {
    deprecated: Option<String>,
    new: Option<String>,
    experimental: Option<String>,
    draft: Option<String>,
    planned: Option<String>,
    migration_target: Option<String>,
}

struct Badge {
    annotation: &'static str,
    dark: &'static str,
    light: &'static str,
    icon: &'static str,
    label: &'static str,
    own_label: fn(&BadgeLabels) -> &Option<String>,
}

macro_rules! badge {
    ($annotation:ident, $dark:literal, $light:literal, $icon:literal, $label:literal) => {
        Badge {
            annotation: stringify!($annotation),
            dark: $dark,
            light: $light,
            icon: $icon,
            label: $label,
            own_label: |labels| &labels.$annotation,
        }
    };
}

/// In the order of `REFERENCE_DATA.annotations`: of two on one node the later one wins.
const BADGES: [Badge; 6] = [
    badge!(deprecated, "#EF4444", "#DC2626", "⚠", "Deprecated"),
    badge!(new, "#10B981", "#047857", "✦", "NEW"),
    badge!(experimental, "#F59E0B", "#B45309", "⚗", "Experimental"),
    badge!(
        migration_target,
        "#3B82F6",
        "#2563EB",
        "→",
        "Migration target"
    ),
    badge!(planned, "#94A3B8", "#64748B", "◇", "Planned"),
    badge!(draft, "#A78BFA", "#7C3AED", "✎", "Draft"),
];

fn annotation_rules(theme: Theme, labels: &BadgeLabels) -> String {
    let rules = BADGES.iter().map(|badge| {
        let label = (badge.own_label)(labels).as_deref().unwrap_or(badge.label);
        let label = label.replace('\\', "\\\\").replace('"', "\\\"");
        let color = match theme {
            Theme::Dark => badge.dark,
            Theme::Light => badge.light,
        };
        let opacity = match badge.annotation {
            "deprecated" => "\n  opacity: 0.6;",
            _ => "",
        };
        format!(
            "@{} {{\n  badge-color: {color};\n  badge-icon: \"{}\";\n  badge-label: \"{label}\";{opacity}\n}}",
            badge.annotation, badge.icon
        )
    });
    rules.collect::<Vec<_>>().join("\n\n")
}

/// `buildBuiltinStyleSource()`. The core puts the rules in with `String.replace`, to which
/// `$$`, `$&`, `` $` `` and `$'` in a label mean something.
fn source_of(theme: Theme, labels: &BadgeLabels) -> String {
    let template = match theme {
        Theme::Dark => DARK,
        Theme::Light => LIGHT,
    };
    let Some((before, after)) = template.split_once(ANNOTATION_RULES) else {
        return template.into();
    };
    let rules = annotation_rules(theme, labels);
    let mut source = String::from(before);
    let mut rest = &*rules;
    while let Some((text, pattern)) = rest.split_once('$') {
        source.push_str(text);
        let put = match pattern.chars().next() {
            Some('$') => "$",
            Some('&') => ANNOTATION_RULES,
            Some('`') => before,
            Some('\'') => after,
            _ => {
                source.push('$');
                rest = pattern;
                continue;
            }
        };
        source.push_str(put);
        rest = &pattern[1..];
    }
    source + rest + after
}

thread_local! {
    static SHEETS: RefCell<HashMap<(Theme, BadgeLabels), Rc<StyleSheet>>> = RefCell::default();
}

/// `getBuiltinStyleSheet()`: parsed once for each theme and set of labels. No label breaks
/// it: the quotes in either part of a template come in pairs.
pub fn builtin_style_sheet(theme: Theme, labels: &BadgeLabels) -> Rc<StyleSheet> {
    let key = (theme, labels.clone());
    if let Some(sheet) = SHEETS.with_borrow(|sheets| sheets.get(&key).cloned()) {
        return sheet;
    }
    let sheet = parse(&source_of(theme, labels), None, |parsed| {
        Rc::new(StyleSheet::shipped(parsed, BUILTIN_SHEET_ID))
    });
    SHEETS.with_borrow_mut(|sheets| sheets.insert(key, Rc::clone(&sheet)));
    sheet
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with_new(label: &str) -> BadgeLabels {
        BadgeLabels {
            new: Some(label.into()),
            ..BadgeLabels::default()
        }
    }

    #[test]
    fn the_badges_are_those_of_the_core() {
        let core = include_str!("../../../core/src/builtins/reference-data.ts");
        let table = core.split_once("\n  annotations: [").unwrap().1;
        let table = table.split_once("\n  ],").unwrap().0;
        let of_core = table.split("name: \"").skip(1).map(|entry| {
            let quoted = |start: &str| {
                let rest = entry.split_once(start).unwrap().1;
                rest.split_once('"').unwrap().0
            };
            let name = entry.split_once('"').unwrap().0;
            let badge = [quoted("color: { dark: \""), quoted(", light: \"")];
            let shown = [quoted("icon: \""), quoted("label: { en: \"")];
            (name, badge, shown)
        });
        let own = BADGES.iter();
        let own = own.map(|b| (b.annotation, [b.dark, b.light], [b.icon, b.label]));
        assert!(of_core.eq(own));

        let rules = include_str!("../../../core/src/builtins/annotation-badge-rules.ts");
        assert!(rules.contains(r#"a.name === "deprecated" ? "\n  opacity: 0.6;" : "";"#));
    }

    #[test]
    fn both_themes_parse_with_any_label_and_differ() {
        let labels = BadgeLabels::default();
        let [dark, light] = [Theme::Dark, Theme::Light].map(|theme| source_of(theme, &labels));
        assert!(dark.contains("badge-color: #EF4444;") && light.contains("badge-color: #DC2626;"));
        for theme in [Theme::Dark, Theme::Light] {
            let sheet = builtin_style_sheet(theme, &labels);
            assert!(Rc::ptr_eq(&sheet, &builtin_style_sheet(theme, &labels)));
            for label in ["NEW", "\"", "$&", "$`", "$'"] {
                parse(&source_of(theme, &with_new(label)), None, |parsed| {
                    assert!(parsed.diagnostics.is_empty(), "{label}");
                });
            }
        }
    }

    #[test]
    fn a_label_is_put_in_as_the_core_does() {
        let line = |label: &str| {
            let source = source_of(Theme::Dark, &with_new(label));
            let rule = source.split_once("@new {").unwrap().1;
            rule.lines().nth(3).unwrap().trim().to_string()
        };
        assert_eq!(line(r#"a "b" \"#), r#"badge-label: "a \"b\" \\";"#);
        assert_eq!(line("$$5 $1 $"), r#"badge-label: "$5 $1 $";"#);
        assert_eq!(line("$&"), format!("badge-label: \"{ANNOTATION_RULES}\";"));
    }
}
