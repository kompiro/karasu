//! Finds the width for the rows that gives the smallest canvas of a readable shape
//! (`aspect-search.ts`).

/// The shapes a screen shows whole, by width over height.
const CANVAS_ASPECTS: std::ops::RangeInclusive<f64> = 9.0 / 16.0..=16.0 / 9.0;
const MAX_BUDGET_MULTIPLE: f64 = 6.0;
const BUDGET_STEPS: u32 = 8;

/// The widths to try, each a little wider than the one before.
fn candidate_width_budgets(floor: f64) -> impl Iterator<Item = f64> {
    let ratio = MAX_BUDGET_MULTIPLE.powf(1.0 / f64::from(BUDGET_STEPS - 1));
    (0..BUDGET_STEPS).map(move |step| (floor * ratio.powf(f64::from(step))).round())
}

/// The size of a canvas, and whether a wider budget would give the same one.
pub struct CanvasSize {
    pub width: f64,
    pub height: f64,
    pub exhausted: bool,
}

/// What `place` makes of the best width, and that width. Among canvases of a
/// readable shape the smallest is the best, and the narrower of equals; without
/// one it is the nearest to a square.
pub fn search_width_budget<T>(
    floor: f64,
    mut place: impl FnMut(f64) -> T,
    size: impl Fn(&T) -> CanvasSize,
) -> (T, f64) {
    let mut budget = floor;
    let mut result = place(budget);
    let mut best: Option<(T, f64)> = None;
    let mut fallback: Option<(T, f64)> = None;
    // The area of the best, and how far the fallback is from a square.
    let (mut area, mut squareness) = (f64::INFINITY, f64::INFINITY);
    let mut wider = candidate_width_budgets(floor).skip(1);
    loop {
        let canvas = size(&result);
        let has_area = canvas.width > 0.0 && canvas.height > 0.0;
        let aspect = canvas.width / canvas.height;
        if has_area && CANVAS_ASPECTS.contains(&aspect) {
            let own = canvas.width * canvas.height;
            if own < area - 1e-9 {
                area = own;
                best = Some((result, budget));
            }
        } else {
            let own = if has_area {
                aspect.ln().abs()
            } else {
                f64::INFINITY
            };
            if fallback.is_none() || own < squareness {
                squareness = own;
                fallback = Some((result, budget));
            }
        }
        let Some(next) = wider.next().filter(|_| !canvas.exhausted) else {
            break;
        };
        budget = next;
        result = place(budget);
    }
    best.or(fallback).expect("the first canvas is one of them")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn search(canvases: &[(f64, f64)]) -> usize {
        let mut next = 0;
        let place = |_| {
            next += 1;
            next - 1
        };
        let size = |&at: &usize| CanvasSize {
            width: canvases[at].0,
            height: canvases[at].1,
            exhausted: at + 1 == canvases.len(),
        };
        search_width_budget(1200.0, place, size).0
    }

    #[test]
    fn the_smallest_readable_canvas_wins_and_else_the_squarest() {
        assert_eq!(search(&[(10.0, 100.0), (30.0, 30.0), (30.0, 29.0)]), 2);
        assert_eq!(search(&[(30.0, 30.0), (30.0, 30.0)]), 0);
        assert_eq!(search(&[(10.0, 100.0), (100.0, 20.0)]), 1);
        assert_eq!(search(&[(0.0, 0.0)]), 0);
    }

    #[test]
    fn the_widths_go_up_to_six_times_the_floor() {
        let budgets: Vec<f64> = candidate_width_budgets(1200.0).collect();
        assert_eq!((budgets.len(), budgets[0], budgets[7]), (8, 1200.0, 7200.0));
        assert!(budgets.windows(2).all(|pair| pair[0] < pair[1]));
    }
}
