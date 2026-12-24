//! The CRUD matrix as an SVG table (`matrix-svg.ts`).

use std::fmt::Display;

use serde::{Deserialize, Serialize};

use super::crud_matrix::{
    CRUD_VERB_ORDER, CrudMatrix, CrudMatrixCell, CrudMatrixColumn, CrudVerb, cell_key, format_cell,
};
use super::layout_types::by_id;
use super::svg_builder::escape_xml;
use super::svg_number::number;

const PADDING: f64 = 12.0;
const CELL_PADDING_X: f64 = 16.0;
const MIN_DATA_COL_WIDTH: f64 = 64.0;
const MIN_LABEL_COL_WIDTH: f64 = 160.0;
const MIN_TOTAL_COL_WIDTH: f64 = 56.0;
const FONT_SIZE: f64 = 13.0;
const FONT: &str = "system-ui, -apple-system, 'Segoe UI', sans-serif";
const CORNER_LABEL: &str = "usecase \\ resource";
const WRITE_FILL: &str = "#FEF3C7";
const UNDECLARED_FILL: &str = "#F3F4F6";
const BORDER: &str = "#D1D5DB";
const HEADER_FILL: &str = "#F9FAFB";
const TOTAL_FILL: &str = "#EFF6FF";

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MatrixCall {
    matrix: CrudMatrix,
    show_totals: bool,
    cell_height: f64,
}

#[derive(Serialize)]
pub struct MatrixAnswer {
    svg: String,
}

impl MatrixCall {
    pub fn run(self) -> MatrixAnswer {
        MatrixAnswer {
            svg: render_matrix_as_svg(&self.matrix, self.show_totals, self.cell_height),
        }
    }
}

/// The width of `text` in the table's font. Tighter than the estimate for the
/// cards, and with other characters counted as wide.
fn estimate_text_width(text: &str) -> f64 {
    let width_of = |ch| {
        if is_wide_char(ch) {
            FONT_SIZE
        } else {
            FONT_SIZE * 0.6
        }
    };
    text.chars().map(width_of).sum::<f64>().ceil()
}

/// CJK, Hangul and full-width forms. An emoji is not among them.
fn is_wide_char(ch: char) -> bool {
    matches!(
        u32::from(ch),
        0x1100..=0x115f
            | 0x2e80..=0x9fff
            | 0xa000..=0xa4cf
            | 0xac00..=0xd7a3
            | 0xf900..=0xfaff
            | 0xfe30..=0xfe4f
            | 0xff00..=0xff60
            | 0xffe0..=0xffe6
            | 0x20000..=0x3ffff
    )
}

fn column_width(min: f64, header: &str) -> f64 {
    min.max(estimate_text_width(header) + CELL_PADDING_X)
}

fn cell_fill(cell: &CrudMatrixCell) -> Option<&'static str> {
    if cell.is_undeclared() {
        Some(UNDECLARED_FILL)
    } else {
        cell.is_write.then_some(WRITE_FILL)
    }
}

fn column_header(column: &CrudMatrixColumn) -> String {
    let external = if column.external { " [external]" } else { "" };
    format!("{}{external}", column.label)
}

fn total_header(verb: CrudVerb) -> String {
    format!("Σ{}", verb.initial())
}

/// A column with a header of its own: a resource, or the row totals of a verb.
struct Column<T> {
    of: T,
    header: String,
    x: f64,
    width: f64,
}

impl<T> Column<T> {
    /// Puts the column at `cursor`, which moves on to its right edge.
    fn at(cursor: &mut f64, of: T, header: String, min_width: f64) -> Self {
        let x = *cursor;
        let width = column_width(min_width, &header);
        *cursor += width;
        Self {
            of,
            header,
            x,
            width,
        }
    }
}

#[derive(Clone, Copy, PartialEq)]
enum Weight {
    Normal,
    Bold,
}

/// The markup of the table so far.
struct Table {
    svg: String,
    cell_height: f64,
}

impl Table {
    fn rect(&mut self, x: f64, y: f64, width: f64, fill: &str) {
        self.svg += &format!(
            r#"<rect x="{}" y="{}" width="{}" height="{}" fill="{fill}" />"#,
            number(x),
            number(y),
            number(width),
            number(self.cell_height)
        );
    }

    fn line(&mut self, from: (f64, f64), to: (f64, f64)) {
        let [x1, y1, x2, y2] = [from.0, from.1, to.0, to.1].map(number);
        self.svg +=
            &format!(r#"<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="{BORDER}" />"#);
    }

    fn text(&mut self, value: &str, x: f64, row_y: f64, anchor: &str, weight: Weight) {
        let weight = match weight {
            Weight::Bold => r#" font-weight="bold""#,
            Weight::Normal => "",
        };
        self.svg += &format!(
            r##"<text x="{}" y="{}" text-anchor="{anchor}" font-size="13"{weight} fill="#111827">{}</text>"##,
            number(x),
            number(row_y + self.cell_height / 2.0 + 4.0),
            escape_xml(value)
        );
    }

    /// The text of the leading column, in the row at `row_y`.
    fn row_label(&mut self, value: &str, row_y: f64, weight: Weight) {
        self.text(value, PADDING + 8.0, row_y, "start", weight);
    }

    fn centered<T>(&mut self, value: &str, column: &Column<T>, row_y: f64, weight: Weight) {
        let x = column.x + column.width / 2.0;
        self.text(value, x, row_y, "middle", weight);
    }

    fn header<T>(&mut self, column: &Column<T>, bottom: f64) {
        self.line((column.x, PADDING), (column.x, bottom));
        self.centered(&column.header, column, PADDING, Weight::Bold);
    }

    fn total<T>(&mut self, count: impl Display, column: &Column<T>, row_y: f64) {
        self.rect(column.x, row_y, column.width, TOTAL_FILL);
        self.centered(&count.to_string(), column, row_y, Weight::Normal);
    }
}

pub fn render_matrix_as_svg(matrix: &CrudMatrix, show_totals: bool, cell_height: f64) -> String {
    let verbs: &[CrudVerb] = if show_totals { &CRUD_VERB_ORDER } else { &[] };

    let row_labels = matrix.rows.iter().map(|row| row.label.as_str());
    let label_width = row_labels
        .chain([CORNER_LABEL])
        .fold(MIN_LABEL_COL_WIDTH, column_width);
    let mut right = PADDING + label_width;
    let resources = matrix.columns.iter().map(|column| {
        let header = column_header(column);
        Column::at(&mut right, column, header, MIN_DATA_COL_WIDTH)
    });
    let resources: Vec<_> = resources.collect();
    let totals = verbs
        .iter()
        .map(|&verb| Column::at(&mut right, verb, total_header(verb), MIN_TOTAL_COL_WIDTH));
    let totals: Vec<_> = totals.collect();

    let grid_width = right - PADDING;
    let row_count = 1 + matrix.rows.len() + verbs.len();
    let grid_height = row_count as f64 * cell_height;
    let bottom = PADDING + grid_height;
    let width = grid_width + PADDING * 2.0;
    let height = grid_height + PADDING * 2.0;

    let notes = notes_of(matrix);
    let first_note_y = bottom + 18.0;
    // Only the canvas grows by the notes: the white background ends above them.
    let canvas_height = if notes.is_empty() {
        height
    } else {
        first_note_y + notes.len() as f64 * 16.0 + PADDING
    };

    let [w, h, canvas_h] = [width, height, canvas_height].map(number);
    let mut table = Table {
        svg: format!(
            r##"<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {canvas_h}" width="{w}" height="{canvas_h}" font-family="{FONT}"><rect x="0" y="0" width="{w}" height="{h}" fill="#FFFFFF" />"##
        ),
        cell_height,
    };

    table.rect(PADDING, PADDING, grid_width, HEADER_FILL);
    table.row_label(CORNER_LABEL, PADDING, Weight::Bold);
    for column in &resources {
        table.header(column, bottom);
    }
    for column in &totals {
        table.header(column, bottom);
    }

    let mut y = PADDING + cell_height;
    for row in &matrix.rows {
        table.line((PADDING, y), (right, y));
        table.row_label(&row.label, y, Weight::Normal);
        for column in &resources {
            let key = cell_key(&row.usecase_id, &column.of.resource_id);
            if let Some(cell) = matrix.cells.get(&key) {
                draw_cell(&mut table, cell, column, y);
            }
        }
        let tally = matrix.row_totals.get(&row.usecase_id);
        let tally = tally.copied().unwrap_or_default();
        for column in &totals {
            table.total(tally.of(column.of), column, y);
        }
        y += cell_height;
    }

    for &verb in verbs {
        table.line((PADDING, y), (right, y));
        table.rect(PADDING, y, label_width, TOTAL_FILL);
        table.row_label(&total_header(verb), y, Weight::Bold);
        for column in &resources {
            let tally = matrix.column_totals.get(&column.of.resource_id);
            let tally = tally.copied().unwrap_or_default();
            table.total(tally.of(verb), column, y);
        }
        // Nothing is counted where the totals of the rows and the columns meet.
        for column in &totals {
            table.rect(column.x, y, column.width, TOTAL_FILL);
        }
        y += cell_height;
    }

    let mut svg = table.svg;
    let [x, w, h] = [PADDING, grid_width, grid_height].map(number);
    svg += &format!(
        r#"<rect x="{x}" y="{x}" width="{w}" height="{h}" fill="none" stroke="{BORDER}" />"#
    );
    let mut footer = String::new();
    for (at, note) in notes.iter().enumerate() {
        footer += &format!(
            r##"<text x="{x}" y="{}" font-size="12" fill="#6B7280">{}</text>"##,
            number(first_note_y + at as f64 * 16.0),
            escape_xml(note)
        );
    }
    push_replacement(&mut svg, &footer);
    svg + SVG_END
}

fn draw_cell<T>(table: &mut Table, cell: &CrudMatrixCell, column: &Column<T>, y: f64) {
    if let Some(fill) = cell_fill(cell) {
        table.rect(column.x, y, column.width, fill);
    }
    let label = format_cell(cell);
    if !label.is_empty() {
        let weight = if cell.is_write {
            Weight::Bold
        } else {
            Weight::Normal
        };
        table.centered(&label, column, y, weight);
    }
}

const SVG_END: &str = "</svg>";

/// Appends `footer` as TypeScript does, which puts it before the end tag with
/// `String.replace`. That reads `$$`, `$&`, `` $` `` and `$'` in the new text as
/// patterns, so an unknown verb with a `$` can come out as something else.
fn push_replacement(svg: &mut String, footer: &str) {
    let table_end = svg.len();
    let mut rest = footer;
    while let Some(at) = rest.find('$') {
        svg.push_str(&rest[..at]);
        let pattern = &rest[at + 1..];
        let read = match pattern.as_bytes().first() {
            Some(b'$') => {
                svg.push('$');
                1
            }
            Some(b'&') => {
                svg.push_str(SVG_END);
                1
            }
            Some(b'`') => {
                svg.extend_from_within(..table_end);
                1
            }
            // What follows the end tag: nothing.
            Some(b'\'') => 1,
            _ => {
                svg.push('$');
                0
            }
        };
        rest = &pattern[read..];
    }
    svg.push_str(rest);
}

fn notes_of(matrix: &CrudMatrix) -> Vec<String> {
    let mut notes = Vec::new();
    if matrix.omitted.rows > 0 {
        notes.push(format!("omitted {} empty row(s)", matrix.omitted.rows));
    }
    if matrix.omitted.columns > 0 {
        let columns = matrix.omitted.columns;
        notes.push(format!("omitted {columns} empty column(s)"));
    }
    let unknown = collect_unknown_verbs(matrix);
    if !unknown.is_empty() {
        notes.push(format!("unrecognized verbs (?): {}", unknown.join(", ")));
    }
    notes
}

fn collect_unknown_verbs(matrix: &CrudMatrix) -> Vec<&str> {
    let cells = matrix.cells.values();
    let mut verbs: Vec<_> = cells
        .flat_map(|cell| cell.unknown_verbs.iter().map(String::as_str))
        .collect();
    verbs.sort_by(|a, b| by_id(a, b));
    verbs.dedup();
    verbs
}

#[cfg(test)]
mod tests {
    use super::*;

    fn matrix_with_unknown(verbs: &[&str]) -> CrudMatrix {
        let cell = CrudMatrixCell {
            has_unknown: true,
            unknown_verbs: verbs.iter().map(ToString::to_string).collect(),
            declared: true,
            ..Default::default()
        };
        CrudMatrix {
            cells: [(cell_key("u", "r"), cell)].into_iter().collect(),
            ..Default::default()
        }
    }

    fn footer_of(verb: &str) -> String {
        let svg = render_matrix_as_svg(&matrix_with_unknown(&[verb]), true, 28.0);
        svg.split_once("(?): ").unwrap().1.to_string()
    }

    #[test]
    fn an_emoji_is_narrow_and_a_kanji_wide() {
        // 7.8 each for the first three.
        assert_eq!(estimate_text_width("ab🐦"), 24.0);
        assert_eq!(estimate_text_width("鴉𠮷"), 26.0);
    }

    #[test]
    fn notes_grow_the_canvas_but_not_the_background() {
        let plain = render_matrix_as_svg(&CrudMatrix::default(), true, 28.0);
        assert!(plain.contains(r#"viewBox="0 0 408 164" width="408" height="164""#));
        let noted = render_matrix_as_svg(&matrix_with_unknown(&["x"]), true, 28.0);
        assert!(noted.contains(r#"viewBox="0 0 408 198" width="408" height="198""#));
        assert!(noted.contains(r#"<rect x="0" y="0" width="408" height="164""#));
    }

    #[test]
    fn unknown_verbs_are_listed_once_and_by_utf16_unit() {
        let matrix = matrix_with_unknown(&["\u{ff21}", "b", "🐦", "b"]);
        assert_eq!(collect_unknown_verbs(&matrix), ["b", "🐦", "\u{ff21}"]);
    }

    #[test]
    fn a_dollar_in_a_note_is_read_as_a_replacement_pattern() {
        assert_eq!(footer_of("a$1$"), "a$1$</text></svg>");
        assert_eq!(footer_of("$$'"), "$'</text></svg>");
        assert_eq!(footer_of("a$'b"), "ab</text></svg>");
        // The `&` of the escaped `<`.
        assert_eq!(footer_of("$<"), "</svg>lt;</text></svg>");
        assert!(footer_of("$`").starts_with("<svg xmlns="));
    }
}
