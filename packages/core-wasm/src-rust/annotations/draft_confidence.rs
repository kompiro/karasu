//! `@draft(confidence: …)` (`draft-confidence.ts`).

use serde::Serialize;

use crate::lexer::char_classes::is_js_space;
use crate::view::model::KrsNode;

const LEVELS: [&str; 3] = ["low", "medium", "high"];

#[derive(Debug, PartialEq, Serialize)]
pub struct DraftState {
    #[serde(skip_serializing_if = "Option::is_none")]
    confidence: Option<Confidence>,
}

#[derive(Debug, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
enum Confidence {
    Machine {
        level: &'static str,
        rank: usize,
        raw: String,
    },
    Opaque {
        raw: String,
    },
}

fn interpret(raw: &str) -> Confidence {
    let level = raw.trim_matches(is_js_space).to_lowercase();
    match LEVELS.iter().position(|own| *own == level) {
        Some(rank) => Confidence::Machine {
            level: LEVELS[rank],
            rank,
            raw: raw.into(),
        },
        None => Confidence::Opaque { raw: raw.into() },
    }
}

pub fn draft_state(node: &KrsNode) -> Option<DraftState> {
    let is_draft = node.annotations.iter().any(|own| own == "draft");
    is_draft.then(|| DraftState {
        confidence: node.annotation_param("draft", "confidence").map(interpret),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_level_is_read_past_its_case_and_the_space_around_it() {
        let json = |raw| serde_json::to_string(&interpret(raw)).unwrap();
        assert_eq!(
            json("\u{feff} High "),
            "{\"kind\":\"machine\",\"level\":\"high\",\"rank\":2,\"raw\":\"\u{feff} High \"}"
        );
        assert_eq!(json("so so"), r#"{"kind":"opaque","raw":"so so"}"#);
    }
}
