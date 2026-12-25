//! The order of texts for a reader, as the host has it: a table for every language is
//! too large to keep here.

use std::cmp::Ordering;

/// `a.localeCompare(b)` in the host's default locale. Texts that are not the same may be
/// `Equal`: a sort by it needs to be stable, and what comes after `Equal` has to keep the
/// order total, or the sorts of Rust may panic. Do not hold a borrow of the input or the
/// result of a call in `lib.rs` over it.
pub fn locale_compare(a: &str, b: &str) -> Ordering {
    if a == b {
        return Ordering::Equal;
    }
    host_compare(a, b)
}

#[cfg(target_arch = "wasm32")]
fn host_compare(a: &str, b: &str) -> Ordering {
    crate::host_locale_compare(a.as_ptr(), a.len(), b.as_ptr(), b.len()).cmp(&0)
}

/// Outside wasm there is no host. The tests see that small and capital letters are not
/// told apart by their codes, and that two texts may be equal.
#[cfg(not(target_arch = "wasm32"))]
fn host_compare(a: &str, b: &str) -> Ordering {
    a.to_lowercase().cmp(&b.to_lowercase())
}
