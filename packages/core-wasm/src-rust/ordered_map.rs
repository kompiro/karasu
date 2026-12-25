//! A map and a set in the order of insertion, as JavaScript has them.

use std::borrow::Borrow;
use std::collections::{HashMap, HashSet};
use std::hash::Hash;

use serde::{Deserialize, Deserializer, Serialize, Serializer};

/// Keeps the order its keys were first set in.
#[derive(Clone, Debug)]
pub struct OrderedMap<K, V> {
    entries: Vec<(K, V)>,
    at: HashMap<K, usize>,
}

impl<K, V> Default for OrderedMap<K, V> {
    fn default() -> Self {
        Self {
            entries: Vec::new(),
            at: HashMap::new(),
        }
    }
}

impl<K: Clone + Eq + Hash, V> OrderedMap<K, V> {
    pub fn get_mut<Q: Eq + Hash + ?Sized>(&mut self, key: &Q) -> Option<&mut V>
    where
        K: Borrow<Q>,
    {
        self.at.get(key).map(|&at| &mut self.entries[at].1)
    }

    pub fn get<Q: Eq + Hash + ?Sized>(&self, key: &Q) -> Option<&V>
    where
        K: Borrow<Q>,
    {
        self.at.get(key).map(|&at| &self.entries[at].1)
    }

    pub fn get_key_value<Q: Eq + Hash + ?Sized>(&self, key: &Q) -> Option<(&K, &V)>
    where
        K: Borrow<Q>,
    {
        let (key, value) = &self.entries[*self.at.get(key)?];
        Some((key, value))
    }

    pub fn entries(&self) -> &[(K, V)] {
        &self.entries
    }

    pub fn values(&self) -> impl Iterator<Item = &V> {
        self.entries.iter().map(|(_, value)| value)
    }

    pub fn values_mut(&mut self) -> impl Iterator<Item = &mut V> {
        self.entries.iter_mut().map(|(_, value)| value)
    }

    /// Replacing a value keeps the key's place.
    pub fn set(&mut self, key: K, value: V) {
        self.replace(key, value);
    }

    /// [`Self::set`], answering the value that was there.
    pub fn replace(&mut self, key: K, value: V) -> Option<V> {
        match self.at.get(&key) {
            Some(&at) => Some(std::mem::replace(&mut self.entries[at].1, value)),
            None => {
                self.at.insert(key.clone(), self.entries.len());
                self.entries.push((key, value));
                None
            }
        }
    }

    pub fn len(&self) -> usize {
        self.entries.len()
    }

    /// Drops the keys after the first `len`.
    pub fn truncate(&mut self, len: usize) {
        for (key, _) in self.entries.drain(len.min(self.entries.len())..) {
            self.at.remove(&key);
        }
    }

    /// The value of `key`, which is set to the default first when there is none.
    pub fn or_default(&mut self, key: K) -> &mut V
    where
        V: Default,
    {
        let at = *self.at.entry(key).or_insert_with_key(|key| {
            self.entries.push((key.clone(), V::default()));
            self.entries.len() - 1
        });
        &mut self.entries[at].1
    }

    pub fn contains_key<Q: Eq + Hash + ?Sized>(&self, key: &Q) -> bool
    where
        K: Borrow<Q>,
    {
        self.at.contains_key(key)
    }

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn into_entries(self) -> Vec<(K, V)> {
        self.entries
    }
}

/// A set that keeps the order its items were first added in, as a JavaScript
/// `Set` does. Written as an array.
#[derive(Debug, Serialize)]
#[serde(transparent)]
pub struct OrderedSet<T> {
    items: Vec<T>,
    #[serde(skip)]
    known: HashSet<T>,
}

impl<T> Default for OrderedSet<T> {
    fn default() -> Self {
        Self {
            items: Vec::new(),
            known: HashSet::new(),
        }
    }
}

impl<T: Copy + Eq + Hash> OrderedSet<T> {
    pub fn items(&self) -> &[T] {
        &self.items
    }
}

impl<T: Copy + Eq + Hash> Extend<T> for OrderedSet<T> {
    fn extend<I: IntoIterator<Item = T>>(&mut self, items: I) {
        let known = &mut self.known;
        self.items
            .extend(items.into_iter().filter(|&item| known.insert(item)));
    }
}

/// Written as `[[key, value], ...]`, which `new Map(...)` reads.
impl<K: Serialize, V: Serialize> Serialize for OrderedMap<K, V> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.entries.serialize(serializer)
    }
}

impl<K: Clone + Eq + Hash, V> FromIterator<(K, V)> for OrderedMap<K, V> {
    fn from_iter<I: IntoIterator<Item = (K, V)>>(entries: I) -> Self {
        let mut map = Self::default();
        for (key, value) in entries {
            map.set(key, value);
        }
        map
    }
}

/// Read from `[[key, value], ...]`, which `[...map]` gives.
impl<'de, K, V> Deserialize<'de> for OrderedMap<K, V>
where
    K: Clone + Eq + Hash + Deserialize<'de>,
    V: Deserialize<'de>,
{
    fn deserialize<D: Deserializer<'de>>(deserializer: D) -> Result<Self, D::Error> {
        Ok(Vec::<(K, V)>::deserialize(deserializer)?
            .into_iter()
            .collect())
    }
}

#[cfg(test)]
mod tests {
    use super::OrderedMap;

    #[test]
    fn reads_pairs_and_keeps_the_place_of_a_replaced_value() {
        let read: OrderedMap<String, u8> =
            serde_json::from_str(r#"[["b",1],["a",2],["b",3]]"#).unwrap();
        assert_eq!(read.get("b"), Some(&3));
        assert_eq!(read.entries(), [("b".into(), 3), ("a".into(), 2)]);
    }

    #[test]
    fn a_dropped_key_is_new_again() {
        let mut map: OrderedMap<&str, u8> = [("a", 1), ("b", 2), ("c", 3)].into_iter().collect();
        map.truncate(1);
        map.truncate(9);
        assert_eq!((map.len(), map.get("b")), (1, None));
        assert_eq!((map.replace("c", 4), map.replace("a", 5)), (None, Some(1)));
        assert_eq!(map.entries(), [("a", 5), ("c", 4)]);
    }
}
