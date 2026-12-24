//! How wide a text is drawn, estimated without a font: the measuring part of
//! `rendering-constants.ts` and the fitting of `svg-builder.ts`.

/// The width of a character at the base font size.
pub const CHAR_WIDTH: f64 = 9.0;
pub const NODE_PADDING_X: f64 = 40.0;
pub const NODE_PADDING_Y: f64 = 24.0;
pub const LINE_HEIGHT: f64 = 18.0;
/// The description's character width by the label's.
pub const DESCRIPTION_FONT_RATIO: f64 = 0.85;
pub const META_FONT_RATIO: f64 = 0.7;
pub const META_GLYPH_GAP: f64 = 3.0;
/// The glyph box of a chip is this much larger than its font, which is 9 px.
const META_GLYPH_SIZE: f64 = 13.0;
/// How far a description may widen its card.
pub const DESC_MAX_CONTENT_WIDTH: f64 = 260.0;
pub const DESC_MAX_LINES: usize = 2;
const TEAM_CHIP_MAX_CHARS: usize = 15;

/// The width of the characters of a font.
#[derive(Clone, Copy, Debug)]
pub struct CharWidth {
    /// Also the room an ellipsis is given.
    base: f64,
    cjk: f64,
}

impl From<f64> for CharWidth {
    fn from(base: f64) -> Self {
        Self::new(base, base * 1.5)
    }
}

impl CharWidth {
    pub const fn new(base: f64, cjk: f64) -> Self {
        Self { base, cjk }
    }

    pub fn scaled(self, by: f64) -> Self {
        Self::new(self.base * by, self.cjk * by)
    }

    /// A character beyond the BMP counts as CJK: TypeScript reads its first surrogate.
    fn of(self, ch: char) -> f64 {
        if u32::from(ch) > 0x2e80 {
            self.cjk
        } else {
            self.base * 0.8
        }
    }
}

pub fn estimate_text_width(text: &str, width: impl Into<CharWidth>) -> f64 {
    let width = width.into();
    text.chars().map(|ch| width.of(ch)).sum()
}

/// The width of a glyph with a text beside it, in the small font of a card's
/// last row.
pub fn meta_chip_width(text: &str) -> f64 {
    META_GLYPH_SIZE + META_GLYPH_GAP + estimate_text_width(text, CHAR_WIDTH * META_FONT_RATIO)
}

/// `text`, or its first `max` characters and an ellipsis.
pub fn elide(text: &str, max: usize) -> String {
    match text.char_indices().nth(max) {
        Some((end, _)) => format!("{}…", &text[..end]),
        None => text.to_string(),
    }
}

/// The team's name as the owner chip shows it.
pub fn team_chip_text(team_label: &str) -> String {
    elide(team_label, TEAM_CHIP_MAX_CHARS)
}

/// `text`, cut to fit within `max_width` together with its ellipsis. The room of
/// the ellipsis is taken off even where the text would fit without one.
pub fn truncate_to_width(text: &str, max_width: f64, char_width: impl Into<CharWidth>) -> String {
    let char_width = char_width.into();
    let budget = max_width - char_width.base;
    let mut width = 0.0;
    for (at, ch) in text.char_indices() {
        width += char_width.of(ch);
        if width > budget {
            return format!("{}…", &text[..at]);
        }
    }
    text.to_string()
}

/// The lines `text` takes within `max_width`, at most `max_lines`. A line breaks
/// at its last space, and anywhere where it has none. The last line ends with an
/// ellipsis when text is left.
pub fn wrap_to_width(
    text: &str,
    max_width: f64,
    char_width: impl Into<CharWidth>,
    max_lines: usize,
) -> Vec<String> {
    let char_width = char_width.into();
    let chars: Vec<char> = text.chars().collect();
    let width_of = |ch: char| char_width.of(ch);
    let mut lines: Vec<String> = Vec::new();
    let mut start = 0;
    let mut width = 0.0;
    let mut last_space = None;
    for (i, &ch) in chars.iter().enumerate() {
        if width + width_of(ch) <= max_width {
            if ch == ' ' {
                last_space = Some(i);
            }
            width += width_of(ch);
            continue;
        }
        if lines.len() + 1 == max_lines {
            let mut end = i;
            while end > start && width > max_width - char_width.base {
                end -= 1;
                width -= width_of(chars[end]);
            }
            let kept: String = chars[start..end].iter().collect();
            lines.push(kept + "…");
            return lines;
        }
        // The space at a break is dropped, also when it is what does not fit.
        let (end, next) = match last_space {
            _ if ch == ' ' => (i, i + 1),
            Some(space) if space > start => (space, space + 1),
            _ => (i, i),
        };
        lines.push(chars[start..end].iter().collect());
        start = next;
        let carried = chars.get(next..=i).unwrap_or_default();
        width = carried.iter().map(|&ch| width_of(ch)).sum();
        last_space = carried
            .iter()
            .rposition(|&ch| ch == ' ')
            .map(|at| next + at);
    }
    if start < chars.len() || lines.is_empty() {
        lines.push(chars[start..].iter().collect());
    }
    lines
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_cjk_and_emoji_wider_than_latin() {
        assert_eq!(estimate_text_width("ab", 10.0), 16.0);
        assert_eq!(estimate_text_width("鴉🐦", 10.0), 30.0);
    }

    #[test]
    fn breaks_at_a_space_and_drops_it() {
        // 8 px a character.
        assert_eq!(wrap_to_width("aaa bbb", 40.0, 10.0, 2), ["aaa", "bbb"]);
        assert_eq!(wrap_to_width("aaaa bbb", 32.0, 10.0, 2), ["aaaa", "bbb"]);
        assert_eq!(wrap_to_width("aaaabbb", 32.0, 10.0, 2), ["aaaa", "bbb"]);
    }

    #[test]
    fn the_last_line_keeps_room_for_the_ellipsis() {
        assert_eq!(wrap_to_width("aaa bbbbbbb", 40.0, 10.0, 2), ["aaa", "bbb…"]);
        assert_eq!(wrap_to_width("", 40.0, 10.0, 2), [""]);
    }

    #[test]
    fn a_font_may_have_its_own_width_for_cjk() {
        let width = CharWidth::new(10.0, 12.0);
        assert_eq!(estimate_text_width("a鴉", width.scaled(2.0)), 40.0);
        assert_eq!(wrap_to_width("鴉鴉鴉", 24.0, width, 2), ["鴉鴉", "鴉"]);
        assert_eq!(wrap_to_width("鴉鴉鴉", 24.0, 10.0, 2), ["鴉", "…"]);
    }

    #[test]
    fn truncating_reserves_the_ellipsis() {
        assert_eq!(truncate_to_width("aaaa", 42.0, 10.0), "aaaa");
        assert_eq!(truncate_to_width("aaaa", 41.0, 10.0), "aaa…");
    }
}
