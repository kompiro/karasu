//! A map that keeps the order its keys were first set in, as a JavaScript `Map` does.

use std::collections::HashMap;
use std::hash::Hash;

use serde::{Serialize, Serializer};

#[derive(Debug)]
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
    pub fn get_mut(&mut self, key: &K) -> Option<&mut V> {
        self.at.get(key).map(|&at| &mut self.entries[at].1)
    }

    /// Replacing a value keeps the key's place.
    pub fn set(&mut self, key: K, value: V) {
        match self.at.get(&key) {
            Some(&at) => self.entries[at].1 = value,
            None => {
                self.at.insert(key.clone(), self.entries.len());
                self.entries.push((key, value));
            }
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

    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }

    pub fn into_entries(self) -> Vec<(K, V)> {
        self.entries
    }
}

/// Written as `[[key, value], ...]`, which `new Map(...)` reads.
impl<K: Serialize, V: Serialize> Serialize for OrderedMap<K, V> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        self.entries.serialize(serializer)
    }
}
