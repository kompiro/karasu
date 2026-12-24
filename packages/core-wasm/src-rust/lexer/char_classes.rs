//! Which characters separate, start and continue a word. Both lexers use these
//! tests, so a name reads the same in a `.krs` file and in a style selector.
//!
//! ASCII is answered by range before a table is searched: most source is ASCII.

use super::unicode_tables::{JOINER_SCRIPTS, JS_SPACE, LETTER, MARK, NUMBER, WHITE_SPACE};

const ZWNJ: char = '\u{200C}';
const ZWJ: char = '\u{200D}';

fn within(table: &[(u32, u32)], ch: char) -> bool {
    let c = u32::from(ch);
    let after = table.partition_point(|&(first, _)| first <= c);
    after > 0 && c <= table[after - 1].1
}

/// Every character with the `White_Space` property, and the byte order mark.
pub fn is_whitespace(ch: char) -> bool {
    if ch.is_ascii() {
        return matches!(ch, ' ' | '\t'..='\r');
    }
    ch == '\u{FEFF}' || within(WHITE_SPACE, ch)
}

/// What `\s` matches and `String#trim` removes in JavaScript. Unlike
/// [`is_whitespace`] it leaves U+0085 out.
pub fn is_js_space(ch: char) -> bool {
    if ch.is_ascii() {
        return matches!(ch, ' ' | '\t'..='\r');
    }
    within(JS_SPACE, ch)
}

/// Any numeric character (`\p{N}`), not only `0` to `9`.
pub fn is_digit(ch: char) -> bool {
    if ch.is_ascii() {
        return ch.is_ascii_digit();
    }
    within(NUMBER, ch)
}

pub fn is_ident_start(ch: char) -> bool {
    if ch.is_ascii() {
        return ch.is_ascii_alphabetic() || ch == '_';
    }
    within(LETTER, ch)
}

/// A combining mark continues a word but cannot start one.
pub fn is_ident_part(ch: char) -> bool {
    if ch.is_ascii() {
        return ch.is_ascii_alphanumeric() || ch == '_';
    }
    is_letter_or_mark(ch) || within(NUMBER, ch)
}

fn is_letter_or_mark(ch: char) -> bool {
    within(LETTER, ch) || within(MARK, ch)
}

/// A combining mark (`\p{M}`), which is drawn on the character before it.
pub fn is_mark(ch: char) -> bool {
    !ch.is_ascii() && within(MARK, ch)
}

/// The character at the start of `rest` if it continues a word whose last
/// character is `prev`.
///
/// Most characters decide alone. ZWNJ and ZWJ continue a word only between a
/// letter or mark of a script they change the drawing of and another letter or
/// mark; elsewhere they are invisible and would make two ids look the same.
pub fn word_part(rest: &str, prev: Option<char>) -> Option<char> {
    let mut chars = rest.chars();
    let ch = chars.next()?;
    if is_ident_part(ch) {
        return Some(ch);
    }
    let joins = matches!(ch, ZWNJ | ZWJ)
        && prev.is_some_and(|prev| is_letter_or_mark(prev) && within(JOINER_SCRIPTS, prev))
        && chars.next().is_some_and(is_letter_or_mark);
    joins.then_some(ch)
}

/// Whether the lexers read `value` as one word. True for keywords too.
pub fn is_bare_word(value: &str) -> bool {
    if !value.chars().next().is_some_and(is_ident_start) {
        return false;
    }
    let mut prev = None;
    value.char_indices().all(|(at, ch)| {
        let part = word_part(&value[at..], prev);
        prev = Some(ch);
        part.is_some()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn next_line_is_whitespace_but_javascript_does_not_trim_it() {
        assert!(is_whitespace('\u{85}'));
        assert!(!is_js_space('\u{85}'));
        for ch in ['\u{FEFF}', '\u{3000}', '\u{2028}', '\u{B}'] {
            assert!(is_whitespace(ch) && is_js_space(ch), "{ch:?}");
        }
    }

    #[test]
    fn ascii_ranges_agree_with_the_tables() {
        for ch in '\0'..='\x7f' {
            assert_eq!(is_whitespace(ch), within(WHITE_SPACE, ch), "{ch:?}");
            assert_eq!(is_js_space(ch), within(JS_SPACE, ch), "{ch:?}");
            assert_eq!(is_digit(ch), within(NUMBER, ch), "{ch:?}");
            assert_eq!(is_ident_start(ch), ch == '_' || within(LETTER, ch));
            assert_eq!(
                is_ident_part(ch),
                ch == '_' || is_letter_or_mark(ch) || within(NUMBER, ch)
            );
        }
    }

    #[test]
    fn a_mark_continues_a_word_but_does_not_start_one() {
        assert!(is_bare_word("cafe\u{301}"));
        assert!(!is_bare_word("\u{301}cafe"));
    }

    #[test]
    fn a_letter_outside_the_bmp_is_one_character() {
        assert!(is_bare_word("𠮷野家"));
        assert!(!is_bare_word("a😀"));
    }

    #[test]
    fn a_joiner_needs_a_joining_script_before_it_and_a_letter_after_it() {
        assert!(is_bare_word("می\u{200C}خواهم"));
        assert!(is_bare_word("क\u{94D}\u{200D}ष"));
        // Only the character before decides the script.
        assert!(is_bare_word("م\u{200C}A"));
        assert!(!is_bare_word("A\u{200C}م"));
        assert!(!is_bare_word("م\u{200C}"));
        assert!(!is_bare_word("م\u{200C}\u{200C}م"));
        // An Arabic digit is of the script, but neither a letter nor a mark.
        assert!(!is_bare_word("م\u{661}\u{200C}م"));
        assert!(!is_bare_word("م\u{200C}\u{661}"));
    }

    #[test]
    fn a_word_is_not_empty_and_does_not_start_with_a_digit() {
        assert!(!is_bare_word(""));
        assert!(!is_bare_word("2026"));
        assert!(is_bare_word("_2026"));
        assert!(is_bare_word("system"));
    }
}
