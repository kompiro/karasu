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

/// The value of a string literal (`unquoteString`). Any other text stays as it is.
pub fn unquote_string(text: &str) -> String {
    let inner = text
        .strip_prefix('"')
        .and_then(|rest| rest.strip_suffix('"'));
    let Some(inner) = inner else {
        return text.into();
    };
    let mut value = String::with_capacity(inner.len());
    let mut chars = inner.chars();
    while let Some(ch) = chars.next() {
        value.push(match ch {
            '\\' => match chars.next() {
                Some('n') => '\n',
                next => next.unwrap_or(ch),
            },
            _ => ch,
        });
    }
    value
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_literal_is_read_back_and_nothing_else_is() {
        for value in ["", "a", "say \"hi\"\n", "\\n", "\\"] {
            let mut literal = String::new();
            push_quoted_string(&mut literal, value);
            assert_eq!(unquote_string(&literal), value);
        }
        for text in ["", "\"", "box", "\"a"] {
            assert_eq!(unquote_string(text), text);
        }
        assert_eq!(unquote_string(r#""\t\""#), "t\\");
    }
}
