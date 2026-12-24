//! The first few of a list in an order, without sorting the rest
//! (`first-in-order.ts`).

use std::cmp::Ordering;

/// What a stable sort of `values` by `cmp` would put first, at most `k`.
pub fn first_in_order<T>(values: &[T], k: usize, cmp: impl Fn(&T, &T) -> Ordering) -> Vec<&T> {
    let mut best: Vec<&T> = Vec::with_capacity(k);
    for value in values {
        // Behind every value it is equal to, which came before it.
        let at = best.partition_point(|&other| cmp(other, value) != Ordering::Greater);
        if at < k {
            best.truncate(k - 1);
            best.insert(at, value);
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::first_in_order;

    #[test]
    fn is_a_stable_sort_cut_off() {
        let values = [(3, 'a'), (1, 'b'), (3, 'c'), (1, 'd'), (2, 'e'), (1, 'f')];
        for k in 0..=values.len() + 1 {
            let mut sorted: Vec<_> = values.iter().collect();
            sorted.sort_by_key(|(n, _)| *n);
            sorted.truncate(k);
            assert_eq!(first_in_order(&values, k, |a, b| a.0.cmp(&b.0)), sorted);
        }
    }
}
