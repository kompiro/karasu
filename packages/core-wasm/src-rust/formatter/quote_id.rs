//! `quotedIdLiteral` of `packages/core/src/formatter/quote-id.ts`.

/// Appends `id` as a `.krs` string literal.
pub fn push_quoted_id(out: &mut String, id: &str) {
    out.push('"');
    for ch in id.chars() {
        if matches!(ch, '"' | '\\') {
            out.push('\\');
        }
        out.push(ch);
    }
    out.push('"');
}
