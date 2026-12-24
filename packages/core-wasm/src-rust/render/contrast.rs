//! The contrast of two colours by WCAG 2 (`contrast.ts`).

use crate::lexer::char_classes::is_js_space;

/// The channels of a `#RRGGBB` colour; `None` for a colour in any other form.
fn parse_hex(color: &str) -> Option<[u8; 3]> {
    let digits = color.trim_matches(is_js_space).strip_prefix('#')?;
    // A sign would be read as part of a number.
    if digits.len() != 6 || !digits.bytes().all(|digit| digit.is_ascii_hexdigit()) {
        return None;
    }
    let [_, r, g, b] = u32::from_str_radix(digits, 16).ok()?.to_be_bytes();
    Some([r, g, b])
}

fn relative_luminance(color: &str) -> Option<f64> {
    let [r, g, b] = parse_hex(color)?.map(|channel| {
        let c = f64::from(channel) / 255.0;
        if c <= 0.04045 {
            c / 12.92
        } else {
            ((c + 0.055) / 1.055).powf(2.4)
        }
    });
    Some(0.2126 * r + 0.7152 * g + 0.0722 * b)
}

/// From 1 to 21; `None` where one of the colours is not `#RRGGBB`.
pub fn contrast_ratio(a: &str, b: &str) -> Option<f64> {
    let (a, b) = (relative_luminance(a)?, relative_luminance(b)?);
    Some((a.max(b) + 0.05) / (a.min(b) + 0.05))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn black_on_white_has_the_most_contrast() {
        let ratio = contrast_ratio("#000000", " #ffFFff ").unwrap();
        assert!((ratio - 21.0).abs() < 1e-9);
        for other in ["#fff", "white", "#+12345", "#ffffff80"] {
            assert_eq!(contrast_ratio("#000000", other), None, "{other}");
        }
    }
}
