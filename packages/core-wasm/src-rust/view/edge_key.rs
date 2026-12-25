//! The keys edges are looked up by (`view/edge-key.ts`).

use std::fmt::Write;

use crate::formatter::quote_id::push_quoted_id;

/// The two ends of an edge. An end that would blur the join is quoted.
pub fn edge_key(from: &str, to: &str) -> String {
    let mut key = String::with_capacity(from.len() + to.len() + 2);
    push_endpoint(&mut key, from);
    key.push_str("->");
    push_endpoint(&mut key, to);
    key
}

/// The two ends and the arrow, where the edge has one.
pub fn edge_style_key(from: &str, to: &str, kind: Option<&str>) -> String {
    let mut key = edge_key(from, to);
    if let Some(kind) = kind {
        // Writing to a string cannot fail.
        let _ = write!(key, "#{kind}");
    }
    key
}

/// The edge itself across two revisions: its ends, its arrow and the label its
/// author gave it.
pub fn edge_diff_key(from: &str, to: &str, kind: Option<&str>, label: &str) -> String {
    let parts = [&edge_key(from, to), kind.unwrap_or_default(), label];
    serde_json::to_string(&parts).unwrap_or_default()
}

fn push_endpoint(key: &mut String, endpoint: &str) {
    if endpoint.contains("->") || endpoint.contains(['"', '\\', '#']) {
        push_quoted_id(key, endpoint);
    } else {
        key.push_str(endpoint);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn quotes_an_end_that_would_blur_the_key() {
        assert_eq!(edge_key("a", "b"), "a->b");
        assert_eq!(edge_key("a", "b->c"), r#"a->"b->c""#);
        assert_eq!(edge_style_key("x", "y#sync", None), r#"x->"y#sync""#);
        assert_eq!(edge_style_key("x", "y", Some("sync")), "x->y#sync");
        assert_eq!(edge_diff_key("a", "b", None, "l"), r#"["a->b","","l"]"#);
    }
}
