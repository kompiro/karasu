//! `@deprecated(until: …)`, `@experimental(until: …)` and `@migration_target(from: …)`
//! (`migration-intent.ts`).

use serde::Serialize;

use crate::lexer::char_classes::is_js_space;
use crate::view::model::KrsNode;

#[derive(Debug, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MigrationIntent {
    #[serde(skip_serializing_if = "Option::is_none")]
    until: Option<Until>,
    #[serde(skip_serializing_if = "Option::is_none")]
    until_annotation: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    from: Option<String>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Until {
    Machine {
        precision: &'static str,
        /// The first day of the period.
        #[serde(rename = "sortKey")]
        sort_key: String,
        raw: String,
    },
    Opaque {
        raw: String,
    },
}

/// The number of a text of `length` digits.
fn digits(text: &str, length: usize) -> Option<u32> {
    let is_number = text.len() == length && text.bytes().all(|byte| byte.is_ascii_digit());
    is_number.then(|| text.parse().ok())?
}

/// TypeScript asks `Date.UTC`, which takes the years before 100 for those of the 20th
/// century: a day in one of them is none.
fn is_real_date(year: u32, month: u32, day: u32) -> bool {
    let is_leap = year.is_multiple_of(4) && (!year.is_multiple_of(100) || year.is_multiple_of(400));
    let days = match month {
        2 if is_leap => 29,
        2 => 28,
        4 | 6 | 9 | 11 => 30,
        1..=12 => 31,
        _ => 0,
    };
    year >= 100 && (1..=days).contains(&day)
}

/// How exactly the text names a time, and the first day of that.
fn period(text: &str) -> Option<(&'static str, String)> {
    let parts: Vec<&str> = text.split('-').collect();
    let year = digits(parts[0], 4)?;
    match parts[1..] {
        [month, day] => {
            let is_real = is_real_date(year, digits(month, 2)?, digits(day, 2)?);
            is_real.then(|| ("date", text.into()))
        }
        [quarter] if quarter.starts_with('Q') => {
            let quarter = digits(&quarter[1..], 1).filter(|own| (1..=4).contains(own))?;
            let month = quarter * 3 - 2;
            Some(("quarter", format!("{}-{month:02}-01", parts[0])))
        }
        [month] => {
            let is_month = (1..=12).contains(&digits(month, 2)?);
            is_month.then(|| ("month", format!("{text}-01")))
        }
        _ => None,
    }
}

fn interpret(raw: &str) -> Until {
    match period(raw.trim_matches(is_js_space)) {
        Some((precision, sort_key)) => Until::Machine {
            precision,
            sort_key,
            raw: raw.into(),
        },
        None => Until::Opaque { raw: raw.into() },
    }
}

/// `None` where no parameter says anything about it.
pub fn migration_intent(node: &KrsNode) -> Option<MigrationIntent> {
    let until = ["deprecated", "experimental"]
        .into_iter()
        .find_map(|own| Some((own, node.annotation_param(own, "until")?)));
    let intent = MigrationIntent {
        until: until.map(|(_, raw)| interpret(raw)),
        until_annotation: until.map(|(annotation, _)| annotation),
        from: node
            .annotation_param("migration_target", "from")
            .map(String::from),
    };
    (intent != MigrationIntent::default()).then_some(intent)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_time_is_known_by_its_first_day_and_anything_else_as_it_is() {
        let key = |raw: &str| period(raw).map(|(precision, key)| format!("{precision} {key}"));
        for (raw, expected) in [
            ("2026-02-28", Some("date 2026-02-28")),
            ("2024-02-29", Some("date 2024-02-29")),
            ("1900-02-29", None),
            ("2026-04-31", None),
            ("0099-01-01", None),
            ("0099-01", Some("month 0099-01-01")),
            ("2026-13", None),
            ("2026-1", None),
            ("2026-Q3", Some("quarter 2026-07-01")),
            ("2026-Q5", None),
            ("2026-Qé", None),
            ("2026", None),
            ("2026-01-01-01", None),
            ("+026-01", None),
            ("", None),
        ] {
            assert_eq!(key(raw).as_deref(), expected, "{raw}");
        }
        assert!(matches!(interpret(" 2026-Q1\n"), Until::Machine { .. }));
    }
}
