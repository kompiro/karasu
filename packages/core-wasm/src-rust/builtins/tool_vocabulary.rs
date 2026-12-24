//! `packages/core/src/builtins/tool-vocabulary.ts`

/// In the order of the TypeScript table: the first of two equally near names wins.
const TOOL_ANNOTATIONS: [&str; 6] = [
    "deprecated",
    "new",
    "experimental",
    "migration_target",
    "planned",
    "draft",
];

/// The tags of the table, then those karasu itself gives.
const TOOL_TAGS: [&str; 26] = [
    "external",
    "index",
    "cache",
    "analytics",
    "async",
    "sync",
    "human",
    "ai",
    "mobile",
    "web",
    "desktop",
    "cli",
    "device",
    "extension",
    "embed",
    "table",
    "queue",
    "api",
    "storage",
    "implicit",
    "cyclic",
    "read",
    "write",
    "inferred",
    "projected",
    "delivers",
];

pub fn is_tool_tag(name: &str) -> bool {
    TOOL_TAGS.contains(&name)
}

pub fn is_tool_annotation(name: &str) -> bool {
    TOOL_ANNOTATIONS.contains(&name)
}

/// The builtin annotation a name that is no builtin is a near-miss of.
pub fn nearest_tool_annotation(name: &str) -> Option<&'static str> {
    if TOOL_ANNOTATIONS.contains(&name) {
        return None;
    }
    let name: Vec<u16> = name.encode_utf16().collect();
    let mut best: Option<(&str, usize)> = None;
    for builtin in TOOL_ANNOTATIONS {
        let budget = if builtin.len() <= 4 { 1 } else { 2 };
        let distance = osa_distance(&name, builtin.as_bytes());
        if distance <= budget && best.is_none_or(|(_, nearest)| distance < nearest) {
            best = Some((builtin, distance));
        }
    }
    best.map(|(builtin, _)| builtin)
}

/// Edits between two names, a swap of neighbours counting as one. `a` is in
/// UTF-16 units, so a character outside the BMP is two edits.
fn osa_distance(a: &[u16], b: &[u8]) -> usize {
    let same = |i: usize, j: usize| a[i] == u16::from(b[j]);
    let mut prev_prev: Vec<usize> = Vec::new();
    let mut prev: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut curr = vec![i];
        for j in 1..=b.len() {
            let replace = prev[j - 1] + usize::from(!same(i - 1, j - 1));
            let mut cost = replace.min(prev[j] + 1).min(curr[j - 1] + 1);
            if i > 1 && j > 1 && same(i - 1, j - 2) && same(i - 2, j - 1) {
                cost = cost.min(prev_prev[j - 2] + 1);
            }
            curr.push(cost);
        }
        prev_prev = std::mem::replace(&mut prev, curr);
    }
    prev[b.len()]
}

#[cfg(test)]
mod tests {
    use super::{TOOL_ANNOTATIONS, TOOL_TAGS, nearest_tool_annotation as nearest};

    #[test]
    fn the_names_are_those_of_the_core() {
        let core = include_str!("../../../core/src/builtins/reference-data.ts");
        let names_in = |table: &str| -> Vec<&str> {
            let table = core
                .split_once(table)
                .unwrap()
                .1
                .split_once("\n  ],")
                .unwrap()
                .0;
            let lines = table.lines().map(str::trim);
            lines
                .filter_map(|line| line.strip_prefix("name: \"")?.strip_suffix("\","))
                .collect()
        };
        assert_eq!(names_in("\n  annotations: ["), TOOL_ANNOTATIONS);
        let core = include_str!("../../../core/src/builtins/tool-vocabulary.ts");
        let list = core.split_once("SYSTEM_ASSIGNED_TAGS: readonly string[] = [");
        let assigned = list.unwrap().1.split_once(']').unwrap().0.split('"');
        let mut tags = names_in("\n  tags: [");
        tags.extend(assigned.skip(1).step_by(2));
        assert_eq!(tags, TOOL_TAGS);
    }

    #[test]
    fn a_short_name_allows_one_edit_and_a_swap_is_one() {
        assert_eq!(nearest("nwe"), Some("new"));
        assert_eq!(nearest("nxx"), None);
        assert_eq!(nearest("depracted"), Some("deprecated"));
        assert_eq!(nearest("new"), None);
    }

    #[test]
    fn a_character_outside_the_bmp_is_two_edits() {
        assert_eq!(nearest("neあ"), Some("new"));
        assert_eq!(nearest("ne𠮷"), None);
        assert_eq!(nearest("draft𠮷"), Some("draft"));
    }
}
