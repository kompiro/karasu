//! How numbers are written into the SVG (`svg-number.ts`).

fn rounded(value: f64, decimals: usize) -> String {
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

/// Any other number, as it is: a width or an opacity of the author's.
pub fn number(value: f64) -> String {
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
}
