//! Which construct a comment belongs to (`packages/core/src/parser/style-trivia.ts`).

use crate::tokens::{Trivia, TriviaKind};

/// Takes the comments that follow a construct on `line`, where it ended. The
/// rest stays with the token after them.
pub fn split_same_line_trivia<'t>(trivia: &mut Vec<Trivia<'t>>, line: u32) -> Vec<Trivia<'t>> {
    let on_line = |t: &Trivia<'_>| t.kind != TriviaKind::BlankLine && t.loc.start.line == line;
    let count = trivia.iter().take_while(|t| on_line(t)).count();
    trivia.drain(..count).collect()
}
