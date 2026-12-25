//! One value for each bare id of a map by path (`bareIdView()` of `parser/node-path.ts`).

use std::collections::HashMap;

use crate::ordered_map::OrderedMap;
use crate::parser::node_path::node_path_ref_id;
use crate::render::layout_types::by_id;

/// For each id, which `id_of` tells of a value, the place in `by_path` of the one whose
/// path the ranking has first. The paths it does not have come after those, by their text.
pub fn bare_id_view<'n, V>(
    by_path: &'n OrderedMap<String, V>,
    id_of: impl Fn(&'n V) -> &'n str,
    ranking: Option<&OrderedMap<String, Vec<Vec<String>>>>,
) -> Vec<usize> {
    let entries = by_path.entries();
    let mut of_id: OrderedMap<&str, Vec<usize>> = OrderedMap::default();
    for (at, (_, value)) in entries.iter().enumerate() {
        of_id.or_default(id_of(value)).push(at);
    }
    let of_id = of_id.into_entries().into_iter();
    let first = of_id.filter_map(|(id, same)| match same[..] {
        [only] => Some(only),
        _ => {
            let ranked = ranking.and_then(|ranking| ranking.get(id));
            let mut ranks: HashMap<String, usize> = HashMap::new();
            for (rank, path) in ranked.into_iter().flatten().enumerate() {
                ranks.entry(node_path_ref_id(path)).or_insert(rank);
            }
            let rank_of = |key: &str| ranks.get(key).copied().unwrap_or(usize::MAX);
            same.into_iter().min_by(|&a, &b| {
                let [a, b] = [a, b].map(|at| &*entries[at].0);
                rank_of(a).cmp(&rank_of(b)).then_with(|| by_id(a, b))
            })
        }
    });
    first.collect()
}
