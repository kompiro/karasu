//! The wasm side of the core port (#4257). This file is the calling convention;
//! the modules mirror `packages/core/src`.
//!
//! Strings cross the boundary as UTF-8 in linear memory: the host calls
//! `alloc`, writes the input, calls an entry point, and reads the result at
//! `result_ptr` / `result_len`. The result stays valid until the next call.

pub mod answers;
pub mod lexer;
pub mod tokens;

use std::cell::RefCell;

use serde::Serialize;

#[cfg(feature = "padding")]
mod padding {
    include!(concat!(env!("OUT_DIR"), "/padding.rs"));

    pub fn touch(n: u64) -> u64 {
        PADDING[(n as usize) % PADDING.len()](n)
    }
}

thread_local! {
    static INPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// Makes room for `len` bytes of input and returns where to write them.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(len: usize) -> *mut u8 {
    INPUT.with_borrow_mut(|input| {
        input.clear();
        input.resize(len, 0);
        input.as_mut_ptr()
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn result_ptr() -> *const u8 {
    RESULT.with_borrow(|result| result.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn result_len() -> usize {
    RESULT.with_borrow(Vec::len)
}

/// Exports `$name`, which answers the input with what `$answer` returns.
macro_rules! entry_point {
    ($(#[$doc:meta])* $name:ident, $answer:path) => {
        $(#[$doc])*
        #[unsafe(no_mangle)]
        pub extern "C" fn $name() {
            INPUT.with_borrow(|input| respond(&$answer(&String::from_utf8_lossy(input))));
        }
    };
}

/// Leaves the value as JSON for the host. Serializing fails only for a map with
/// keys that are not strings; the host then reads an empty text and throws.
fn respond(value: &impl Serialize) {
    let json = serde_json::to_vec(value).unwrap_or_default();
    RESULT.with_borrow_mut(|result| *result = json);
}

entry_point!(
    /// The three lengths differ for an emoji, so a host that garbles the text is seen.
    probe,
    answers::probe
);
entry_point!(
    /// The character tests and the keyword table, for the comparison.
    char_classes,
    answers::char_classes
);
entry_point!(
    /// The `.krs` tokens, without and with comments.
    krs_tokens,
    answers::krs_tokens
);

/// Runs one padding function, so the padding cannot be optimized away.
#[cfg(feature = "padding")]
#[unsafe(no_mangle)]
pub extern "C" fn touch_padding(n: u64) -> u64 {
    padding::touch(n)
}
