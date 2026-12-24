//! How numbers are written into the SVG (`svg-number.ts`).

/// From here on every number is whole.
const WHOLE: f64 = 9_007_199_254_740_992.0;

fn rounded(value: f64, decimals: usize) -> String {
    if value.abs() >= WHOLE {
        return number(value);
    }
    let text = format!("{value:.decimals$}");
    match text.trim_end_matches('0').trim_end_matches('.') {
        "-0" => "0".into(),
        short => short.into(),
    }
}

/// A coordinate or a length: two decimals, which is finer than a screen shows.
pub fn coordinate(value: f64) -> String {
    rounded(value, 2)
}

/// A factor coordinates are multiplied with, so it takes more decimals than they do.
pub fn scale(value: f64) -> String {
    rounded(value, 4)
}

/// Any other number, as it is: a width or an opacity of the author's. Written as
/// `String` of JavaScript does, which has an exponent below 1e-6 and from 1e21 on.
pub fn number(value: f64) -> String {
    let size = value.abs();
    if size.is_infinite() {
        return if value > 0.0 { "Infinity" } else { "-Infinity" }.into();
    }
    if size >= 1e21 {
        return format!("{value:e}").replace('e', "e+");
    }
    if size > 0.0 && size < 1e-6 {
        return format!("{value:e}");
    }
    // Adding zero turns `-0` into `0`.
    (value + 0.0).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_coordinate_has_two_decimals_at_most() {
        let written = [100.0, 0.5, 103.333_33, 1.999, -0.001, -7.25].map(coordinate);
        assert_eq!(written, ["100", "0.5", "103.33", "2", "0", "-7.25"]);
        assert_eq!(scale(13.0 / 24.0), "0.5417");
    }

    #[test]
    fn other_numbers_keep_their_decimals() {
        assert_eq!([1.0, 0.125, -0.0].map(number), ["1", "0.125", "0"]);
    }

    #[test]
    fn very_small_and_very_large_numbers_have_an_exponent() {
        for (value, written) in [
            (1e-6, "0.000001"),
            (9.99e-7, "9.99e-7"),
            (-1.5e-7, "-1.5e-7"),
            (5e-324, "5e-324"),
            (123_456_789_012_345_680_000.0, "123456789012345680000"),
            (1e21, "1e+21"),
            (-1.25e30, "-1.25e+30"),
            (f64::INFINITY, "Infinity"),
        ] {
            assert_eq!(number(value), written);
        }
        // 2^60: the digits of `String`, not all those of the number.
        assert_eq!(
            coordinate(1_152_921_504_606_846_976.0),
            "1152921504606847000"
        );
        assert_eq!([1e21, 1e-7].map(coordinate), ["1e+21", "0"]);
    }
}
