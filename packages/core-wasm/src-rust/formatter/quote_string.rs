//! `quoteString` of `packages/core/src/formatter/quote-string.ts`.

/// Appends `value` as a string literal. Only what the lexers decode is escaped.
pub fn push_quoted_string(out: &mut String, value: &str) {
    out.push('"');
    for ch in value.chars() {
        match ch {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            _ => out.push(ch),
        }
    }
    out.push('"');
}
