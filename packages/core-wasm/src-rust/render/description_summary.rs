//! The one line of a description a card shows (`description-summary.ts`).

use super::text_measure::elide;
use crate::lexer::char_classes::is_js_space;

const MAX_LENGTH: usize = 50;

/// The first line of `markdown` without its markup, cut to 50 characters.
pub fn summarize_description(markdown: &str) -> String {
    let first_line = markdown.split('\n').next().unwrap_or_default();
    let plain = strip_markdown(first_line);
    elide(plain.trim_matches(is_js_space), MAX_LENGTH)
}

/// The rules in their order. Each reads what the one before it left.
fn strip_markdown(text: &str) -> String {
    let rules: [Rule; 8] = [
        heading,
        |chars, at| link(chars, at.checked_add(1).filter(|_| chars[at] == '!')?),
        link,
        emphasis,
        |chars, at| fenced(chars, at, &['~', '~']),
        inline_code,
        bullet,
        numbered,
    ];
    let mut chars: Vec<char> = text.chars().collect();
    for rule in rules {
        chars = replace(&chars, rule);
    }
    chars.into_iter().collect()
}

/// Where markup that starts at a position ends, and what is kept of it.
struct Markup {
    kept: std::ops::Range<usize>,
    end: usize,
}

type Rule = fn(&[char], usize) -> Option<Markup>;

fn replace(chars: &[char], rule: Rule) -> Vec<char> {
    let mut out = Vec::with_capacity(chars.len());
    let mut at = 0;
    while at < chars.len() {
        if let Some(Markup { kept, end }) = rule(chars, at) {
            out.extend_from_slice(&chars[kept]);
            at = end;
        } else {
            out.push(chars[at]);
            at += 1;
        }
    }
    out
}

fn is_line_end(ch: char) -> bool {
    matches!(ch, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

/// How many characters from `at` on pass `test`.
fn count(chars: &[char], at: usize, test: impl Fn(char) -> bool) -> usize {
    let rest = chars.get(at..).unwrap_or_default();
    rest.iter().take_while(|&&ch| test(ch)).count()
}

/// The rules for markup at the start of a line ask this first: inside a line they
/// would count a run of spaces again from each of its positions.
fn starts_line(chars: &[char], at: usize) -> bool {
    at == 0 || is_line_end(chars[at - 1])
}

/// Markup that is dropped together with the space after `marker_end`, which it needs.
fn marker_with_space(chars: &[char], marker_end: usize) -> Option<Markup> {
    let spaces = count(chars, marker_end, is_js_space);
    let end = marker_end + spaces;
    (spaces > 0).then_some(Markup {
        kept: end..end,
        end,
    })
}

fn heading(chars: &[char], at: usize) -> Option<Markup> {
    if !starts_line(chars, at) {
        return None;
    }
    let level = count(chars, at, |ch| ch == '#');
    (1..=6)
        .contains(&level)
        .then(|| marker_with_space(chars, at + level))?
}

fn bullet(chars: &[char], at: usize) -> Option<Markup> {
    if !starts_line(chars, at) {
        return None;
    }
    let marker = at + count(chars, at, is_js_space);
    matches!(chars.get(marker), Some('-' | '*')).then(|| marker_with_space(chars, marker + 1))?
}

fn numbered(chars: &[char], at: usize) -> Option<Markup> {
    if !starts_line(chars, at) {
        return None;
    }
    let number = at + count(chars, at, is_js_space);
    let digits = count(chars, number, |ch| ch.is_ascii_digit());
    let dot = number + digits;
    (digits > 0 && chars.get(dot) == Some(&'.')).then(|| marker_with_space(chars, dot + 1))?
}

/// `[text](url)` from its bracket on.
fn link(chars: &[char], at: usize) -> Option<Markup> {
    if chars.get(at) != Some(&'[') {
        return None;
    }
    let text = at + 1;
    let close = text + count(chars, text, |ch| ch != ']');
    if chars.get(close + 1) != Some(&'(') {
        return None;
    }
    let end = close + 2 + count(chars, close + 2, |ch| ch != ')');
    chars.get(end).map(|_| Markup {
        kept: text..close,
        end: end + 1,
    })
}

/// Two markers count before one does.
fn emphasis(chars: &[char], at: usize) -> Option<Markup> {
    let marker = [chars[at]; 2];
    if !matches!(marker[0], '*' | '_') {
        return None;
    }
    fenced(chars, at, &marker).or_else(|| fenced(chars, at, &marker[..1]))
}

/// At least one character between two times `marker`, all on one line.
fn fenced(chars: &[char], at: usize, marker: &[char]) -> Option<Markup> {
    if !chars[at..].starts_with(marker) {
        return None;
    }
    let text = at + marker.len();
    let line = count(chars, text, |ch| !is_line_end(ch));
    let mut closes = text + 1..=text + line;
    let close = closes.find(|&end| chars[end..].starts_with(marker))?;
    Some(Markup {
        kept: text..close,
        end: close + marker.len(),
    })
}

fn inline_code(chars: &[char], at: usize) -> Option<Markup> {
    if chars[at] != '`' {
        return None;
    }
    let text = at + 1;
    let close = text + count(chars, text, |ch| ch != '`');
    (close > text && close < chars.len()).then_some(Markup {
        kept: text..close,
        end: close + 1,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_the_markup_of_the_first_line() {
        for (markdown, summary) in [
            ("## Title\nmore", "Title"),
            ("####### seven", "####### seven"),
            ("![alt](a.png) and [text](url)", "alt and text"),
            ("**bold** and *it* and __b__", "bold and it and b"),
            ("**a*", "*a"),
            ("~~old~~ `code` ``", "old code ``"),
            ("  - item", "item"),
            ("12. item", "item"),
            ("a - b", "a - b"),
            ("[open](never", "[open](never"),
            // Lines end at more than `\n`, and the space before a marker may hold ends.
            ("a\r  - b", "a\rb"),
            ("a \r\r\u{2028} 1. b", "a \rb"),
            ("- \r- b", "b"),
            ("a\r## b", "a\rb"),
            ("", ""),
        ] {
            assert_eq!(summarize_description(markdown), summary, "{markdown}");
        }
    }

    /// Counted again from each position, this run would take minutes.
    #[test]
    fn reads_a_long_run_of_spaces_once() {
        let markdown = format!("a{}- b", " ".repeat(500_000));
        let summary = format!("a{}…", " ".repeat(49));
        assert_eq!(summarize_description(&markdown), summary);
    }

    #[test]
    fn cuts_by_character() {
        assert_eq!(
            summarize_description(&"鴉".repeat(51)),
            "鴉".repeat(50) + "…"
        );
        assert_eq!(summarize_description(&"🐦".repeat(50)), "🐦".repeat(50));
    }
}
