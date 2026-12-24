//! Writes the padding functions for the `padding` feature (see Cargo.toml).
use std::{env, fmt::Write, fs, path::Path};

const FUNCTIONS: usize = 2600;

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    let out = Path::new(&env::var("OUT_DIR").unwrap()).join("padding.rs");
    // xorshift64 with a fixed seed: the same bytes on every build.
    let mut state: u64 = 0x9E37_79B9_7F4A_7C15;
    let mut next = || {
        state ^= state << 13;
        state ^= state >> 7;
        state ^= state << 17;
        state
    };
    let mut code = String::new();
    for i in 0..FUNCTIONS {
        writeln!(code, "fn p{i}(mut x: u64) -> u64 {{").unwrap();
        for _ in 0..6 {
            let (a, b, r) = (next(), next(), next() % 63 + 1);
            writeln!(
                code,
                "    x = (x ^ {a}).wrapping_mul({b}).rotate_left({r});"
            )
            .unwrap();
        }
        writeln!(
            code,
            "    if x & 1 == 0 {{ x ^ (x >> 7) }} else {{ x }}\n}}"
        )
        .unwrap();
    }
    writeln!(code, "static PADDING: [fn(u64) -> u64; {FUNCTIONS}] = [").unwrap();
    for i in 0..FUNCTIONS {
        write!(code, "p{i},").unwrap();
    }
    code.push_str("];\n");
    fs::write(out, code).unwrap();
}
