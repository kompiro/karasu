//! The wasm side of the core port (#4257). Phase 1 holds only the calling
//! convention and a probe, so every host can be checked before any porting.
//!
//! Strings cross the boundary as UTF-8 in linear memory: the host calls
//! `alloc`, writes the input, calls an entry point, and reads the result at
//! `result_ptr` / `result_len`. The result stays valid until the next call.

use std::cell::RefCell;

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

/// Reports the input's length in UTF-8 bytes, UTF-16 units and characters.
/// The three differ for an emoji, so a host that garbles the text is seen.
#[unsafe(no_mangle)]
pub extern "C" fn probe() {
    let json = INPUT.with_borrow(|input| describe(&String::from_utf8_lossy(input)));
    RESULT.with_borrow_mut(|result| *result = json.into_bytes());
}

/// Runs one padding function, so the padding cannot be optimized away.
#[cfg(feature = "padding")]
#[unsafe(no_mangle)]
pub extern "C" fn touch_padding(n: u64) -> u64 {
    padding::touch(n)
}

fn describe(text: &str) -> String {
    format!(
        r#"{{"bytes":{},"utf16":{},"chars":{}}}"#,
        text.len(),
        text.encode_utf16().count(),
        text.chars().count()
    )
}

#[cfg(test)]
mod tests {
    use super::describe;

    #[test]
    fn counts_an_emoji_in_each_unit() {
        assert_eq!(describe("a鴉🐦"), r#"{"bytes":8,"utf16":4,"chars":3}"#);
    }
}
