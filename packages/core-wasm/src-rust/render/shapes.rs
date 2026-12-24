//! The built-in shapes (`shapes.ts`): how each is drawn, the room it has for text,
//! and where an edge may meet it.

use serde::Deserialize;

use super::geometry::{Axis, Point, Rect, by_value, point_pairs};
use super::port_frame::{Side, Span};
use super::resolved_styles::NodeStyle;
use super::svg_builder::Element;
use super::svg_number::coordinate;
use super::text_measure::NODE_PADDING_Y;

/// How far inside its box an outline is, at a position along a side from 0 to 1.
#[derive(Clone, Copy, Debug, PartialEq, Deserialize)]
#[serde(from = "f64")]
pub enum Depth {
    Flat(f64),
    /// An arc that touches the box in the middle and is this deep at the ends.
    Rim(f64),
    /// An arc that is this deep at the ends and twice as deep in the middle.
    Dent(f64),
    Cloud {
        side: Side,
        width: f64,
        height: f64,
    },
}

impl From<f64> for Depth {
    fn from(depth: f64) -> Self {
        Self::Flat(depth)
    }
}

impl Depth {
    pub fn at(self, along: f64) -> f64 {
        match self {
            Self::Flat(depth) => depth,
            Self::Rim(radius) => ellipse_depth(radius, along),
            Self::Dent(radius) => radius + (radius - ellipse_depth(radius, along)),
            Self::Cloud {
                side,
                width,
                height,
            } => cloud_depth(side, along, width, height),
        }
    }
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct ShapePortSide {
    /// The parts of the side the outline covers.
    pub spans: Vec<Span>,
    pub depth: Depth,
}

#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct ShapePortFrame {
    pub top: ShapePortSide,
    pub right: ShapePortSide,
    pub bottom: ShapePortSide,
    pub left: ShapePortSide,
}

impl ShapePortFrame {
    pub fn side(&self, side: Side) -> &ShapePortSide {
        match side {
            Side::Top => &self.top,
            Side::Right => &self.right,
            Side::Bottom => &self.bottom,
            Side::Left => &self.left,
        }
    }
}

/// The port frame of a built-in shape at a size; `None` for a shape without
/// one, whose outline is its box.
pub fn shape_port_frame(shape: &str, width: f64, height: f64) -> Option<ShapePortFrame> {
    match shape {
        "user" => Some(user_port_frame(width, height)),
        "cylinder" => Some(cylinder_port_frame(height)),
        "queue" => Some(queue_port_frame(width)),
        "hexagon" => Some(hexagon_port_frame()),
        "cloud" => Some(cloud_port_frame(width, height)),
        _ => None,
    }
}

/// How far from each side of its box a shape has room for text.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct ShapeInsets {
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
    pub left: f64,
}

/// The insets of a built-in shape at a size; `None` for a shape that is its box,
/// and for an icon.
pub fn shape_content_inset(shape: &str, width: f64, height: f64) -> Option<ShapeInsets> {
    let insets = |top, right, bottom, left| ShapeInsets {
        top,
        right,
        bottom,
        left,
    };
    Some(match shape {
        "user" => insets(user_medallion(height) + NODE_PADDING_Y, 0.0, 0.0, 0.0),
        "cylinder" => {
            let radius = (height * 0.12).min(15.0);
            insets(radius * 2.0 + 8.0, 0.0, radius + 4.0, 0.0)
        }
        "queue" => {
            let caps = (width * 0.1).min(15.0) * 2.0;
            insets(0.0, caps, 0.0, caps)
        }
        "hexagon" => insets(0.0, width * 0.2, 0.0, width * 0.2),
        "cloud" => insets(height * 0.26, width * 0.16, height * 0.2, width * 0.2),
        _ => return None,
    })
}

fn side(from: f64, to: f64, depth: Depth) -> ShapePortSide {
    ShapePortSide {
        spans: vec![Span { from, to }],
        depth,
    }
}

const NO_DEPTH: Depth = Depth::Flat(0.0);

/// `part` as a fraction of a side, 0 on a side without length.
fn fraction(part: f64, side: f64) -> f64 {
    if side > 0.0 { part / side } else { 0.0 }
}

/// The sagitta of half an ellipse: 0 in the middle, `radius` at the ends.
fn ellipse_depth(radius: f64, along: f64) -> f64 {
    let u = 2.0 * along - 1.0;
    radius - radius * (1.0 - u * u).max(0.0).sqrt()
}

const USER_MEDALLION_RADIUS: f64 = 13.0;
const USER_CARD_RADIUS: f64 = 8.0;

/// The radius of the medallion, which is smaller on a low card.
fn user_medallion(height: f64) -> f64 {
    USER_MEDALLION_RADIUS.min(height * 0.18)
}

/// The medallion sits across the card's top border, a radius below the box.
fn user_port_frame(width: f64, height: f64) -> ShapePortFrame {
    let medallion = user_medallion(height);
    let half = fraction(medallion, width);
    let corner_x = fraction(USER_CARD_RADIUS, width);
    let corner_y = fraction(USER_CARD_RADIUS, height);
    let upright = side(
        fraction(medallion, height) + corner_y,
        1.0 - corner_y,
        NO_DEPTH,
    );
    ShapePortFrame {
        top: ShapePortSide {
            spans: vec![
                Span {
                    from: corner_x,
                    to: corner_x.max(0.5 - half),
                },
                Span {
                    from: (1.0 - corner_x).min(0.5 + half),
                    to: 1.0 - corner_x,
                },
            ],
            depth: Depth::Flat(medallion),
        },
        right: upright.clone(),
        bottom: side(corner_x, 1.0 - corner_x, NO_DEPTH),
        left: upright,
    }
}

fn cylinder_port_frame(height: f64) -> ShapePortFrame {
    let radius = (height * 0.12).min(15.0);
    let rim = fraction(radius, height);
    ShapePortFrame {
        top: side(0.0, 1.0, Depth::Rim(radius)),
        bottom: side(0.0, 1.0, Depth::Rim(radius)),
        right: side(rim, 1.0 - rim, NO_DEPTH),
        left: side(rim, 1.0 - rim, NO_DEPTH),
    }
}

/// The right end bulges out, the left one into the body.
fn queue_port_frame(width: f64) -> ShapePortFrame {
    let radius = (width * 0.1).min(15.0);
    let cap = fraction(radius, width);
    ShapePortFrame {
        top: side(cap, 1.0 - cap, NO_DEPTH),
        bottom: side(cap, 1.0 - cap, NO_DEPTH),
        right: side(0.0, 1.0, Depth::Rim(radius)),
        left: side(0.0, 1.0, Depth::Dent(radius)),
    }
}

fn hexagon_port_frame() -> ShapePortFrame {
    ShapePortFrame {
        top: side(0.2, 0.8, NO_DEPTH),
        bottom: side(0.2, 0.8, NO_DEPTH),
        // A single corner.
        right: side(0.5, 0.5, NO_DEPTH),
        left: side(0.5, 0.5, NO_DEPTH),
    }
}

fn cloud_port_frame(width: f64, height: f64) -> ShapePortFrame {
    let depth = |side| Depth::Cloud {
        side,
        width,
        height,
    };
    ShapePortFrame {
        top: side(0.25, 0.75, depth(Side::Top)),
        bottom: side(0.25, 0.75, depth(Side::Bottom)),
        right: side(0.3, 0.7, depth(Side::Right)),
        left: side(0.3, 0.7, depth(Side::Left)),
    }
}

const fn at(x: f64, y: f64) -> Point {
    Point { x, y }
}

/// The blob in fractions of its box: a start, and cubic curves by their two
/// control points and end.
const CLOUD_START: Point = at(0.15, 0.65);
const CLOUD_CURVES: [[Point; 3]; 4] = [
    [at(-0.05, 0.9), at(0.05, 1.0), at(0.5, 0.85)],
    [at(0.65, 1.0), at(1.05, 0.8), at(0.9, 0.5)],
    [at(1.05, 0.25), at(0.75, 0.0), at(0.5, 0.15)],
    [at(0.35, 0.05), at(-0.05, 0.35), at(0.15, 0.65)],
];
/// How many segments stand for one curve.
const CLOUD_STEPS: u32 = 24;

fn cloud_outline(width: f64, height: f64) -> Vec<Point> {
    let scaled = |p: Point| at(p.x * width, p.y * height);
    let mut from = scaled(CLOUD_START);
    let mut points = vec![from];
    for curve in CLOUD_CURVES {
        let [p1, p2, p3] = curve.map(scaled);
        for step in 1..=CLOUD_STEPS {
            let t = f64::from(step) / f64::from(CLOUD_STEPS);
            let m = 1.0 - t;
            let on = |axis| {
                m * m * m * from.on(axis)
                    + 3.0 * m * m * t * p1.on(axis)
                    + 3.0 * m * t * t * p2.on(axis)
                    + t * t * t * p3.on(axis)
            };
            points.push(at(on(Axis::X), on(Axis::Y)));
        }
        from = p3;
    }
    points
}

/// How far a ray from the side's border runs until it meets the blob.
fn cloud_depth(side: Side, along: f64, width: f64, height: f64) -> f64 {
    let axis = side.axis();
    let (length, across) = match axis {
        Axis::X => (width, height),
        Axis::Y => (height, width),
    };
    let ray = along * length;
    let hits = point_pairs(&cloud_outline(width, height))
        .filter_map(|(a, b)| {
            if a.on(axis) == b.on(axis) {
                return None;
            }
            let t = (ray - a.on(axis)) / (b.on(axis) - a.on(axis));
            let (from, to) = (a.on(axis.other()), b.on(axis.other()));
            (0.0..=1.0).contains(&t).then_some(from + t * (to - from))
        })
        .collect::<Vec<_>>();
    let depth = match side {
        Side::Top | Side::Left => hits.into_iter().min_by(|&a, &b| by_value(a, b)),
        Side::Bottom | Side::Right => hits
            .into_iter()
            .max_by(|&a, &b| by_value(a, b))
            .map(|hit| across - hit),
    };
    depth.unwrap_or(0.0).max(0.0)
}

/// `shape`, filled and with the border of a card's style.
fn outlined(shape: Element, style: &NodeStyle) -> String {
    let dashes = match style.border_style.as_str() {
        "dashed" => Some("8 4"),
        "dotted" => Some("2 2"),
        _ => None,
    };
    shape
        .attr("fill", &style.background_color)
        .attr("stroke", &style.border_color)
        .attr("stroke-width", style.border_width)
        .attr("stroke-dasharray", dashes)
        .empty()
}

fn rounded_rect(area: Rect, radius: f64) -> Element {
    Element::new("rect")
        .at("x", area.x)
        .at("y", area.y)
        .at("width", area.width)
        .at("height", area.height)
        .at("rx", radius)
        .at("ry", radius)
}

/// The shape of a card in `area`: a box for a name that is no built-in shape.
pub fn render_shape(shape: &str, area: Rect, style: &NodeStyle) -> Vec<String> {
    let Rect { x, y, width, .. } = area;
    match shape {
        "user" => render_user(area, style),
        "cylinder" => render_cylinder(area, style),
        "queue" => render_queue(area, style),
        "hexagon" => {
            let middle = area.centre().y;
            let (left, right) = (x + width * 0.2, area.right() - width * 0.2);
            let corners = [
                (left, y),
                (right, y),
                (area.right(), middle),
                (right, area.bottom()),
                (left, area.bottom()),
                (x, middle),
            ];
            let corners = corners.map(|(x, y)| format!("{},{}", coordinate(x), coordinate(y)));
            let polygon = Element::new("polygon").attr("points", corners.join(" "));
            vec![outlined(polygon, style)]
        }
        "cloud" => {
            let point = |p: Point| {
                let (x, y) = (x + p.x * width, y + p.y * area.height);
                format!("{} {}", coordinate(x), coordinate(y))
            };
            let curves = CLOUD_CURVES.map(|curve| format!("C{}", curve.map(point).join(", ")));
            let path = format!("M{} {} Z", point(CLOUD_START), curves.join(" "));
            vec![outlined(Element::new("path").attr("d", path), style)]
        }
        _ => vec![outlined(rounded_rect(area, style.border_radius), style)],
    }
}

/// A card with a medallion across its top border. The person on it has the colour
/// of the text.
fn render_user(area: Rect, style: &NodeStyle) -> Vec<String> {
    let radius = user_medallion(area.height);
    let scale = radius / USER_MEDALLION_RADIUS;
    let (cx, cy) = (area.centre().x, area.y + radius);
    let card = Rect {
        y: cy,
        height: area.height - radius,
        ..area
    };
    let circle = |cy: f64, radius: f64| {
        Element::new("circle")
            .at("cx", cx)
            .at("cy", cy)
            .at("r", radius)
    };
    let shoulders = format!(
        "M{} {} a{} {} 0 0 1 {} 0 Z",
        coordinate(cx - 6.0 * scale),
        coordinate(cy + 8.5 * scale),
        coordinate(6.0 * scale),
        coordinate(6.5 * scale),
        coordinate(12.0 * scale),
    );
    vec![
        outlined(rounded_rect(card, USER_CARD_RADIUS), style),
        outlined(circle(cy, radius), style),
        circle(cy - 3.5 * scale, 3.4 * scale)
            .attr("fill", &style.color)
            .empty(),
        Element::new("path")
            .attr("d", shoulders)
            .attr("fill", &style.color)
            .empty(),
    ]
}

fn ellipse(centre: Point, rx: f64, ry: f64) -> Element {
    Element::new("ellipse")
        .at("cx", centre.x)
        .at("cy", centre.y)
        .at("rx", rx)
        .at("ry", ry)
}

fn render_cylinder(area: Rect, style: &NodeStyle) -> Vec<String> {
    let radius = (area.height * 0.12).min(15.0);
    let [left, right] = [area.x, area.right()].map(coordinate);
    let [top, bottom] = [area.y + radius, area.bottom() - radius].map(coordinate);
    let arc = [area.width / 2.0, radius].map(coordinate).join(" ");
    let body = format!(
        "M{left} {top} L{left} {bottom} A{arc} 0 0 0 {right} {bottom} \
         L{right} {top} A{arc} 0 0 1 {left} {top}"
    );
    let rim = at(area.centre().x, area.y + radius);
    vec![
        outlined(Element::new("path").attr("d", body), style),
        outlined(ellipse(rim, area.width / 2.0, radius), style),
    ]
}

fn render_queue(area: Rect, style: &NodeStyle) -> Vec<String> {
    let radius = (area.width * 0.1).min(15.0);
    let [left, right] = [area.x + radius, area.right() - radius].map(coordinate);
    let [top, bottom] = [area.y, area.bottom()].map(coordinate);
    let arc = [radius, area.height / 2.0].map(coordinate).join(" ");
    let body = format!(
        "M{left} {top} L{right} {top} A{arc} 0 0 1 {right} {bottom} \
         L{left} {bottom} A{arc} 0 0 0 {left} {top}"
    );
    let end = at(area.right() - radius, area.centre().y);
    vec![
        outlined(Element::new("path").attr("d", body), style),
        outlined(ellipse(end, radius, area.height / 2.0), style),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arcs_touch_the_box_in_the_middle_or_dent_it() {
        let queue = shape_port_frame("queue", 200.0, 60.0).unwrap();
        assert_eq!(queue.right.depth.at(0.5), 0.0);
        assert_eq!(queue.right.depth.at(0.0), 15.0);
        assert_eq!(queue.left.depth.at(0.5), 30.0);
        assert!(shape_port_frame("box", 200.0, 60.0).is_none());
    }

    #[test]
    fn the_cloud_is_inside_its_box_on_every_side() {
        let cloud = shape_port_frame("cloud", 200.0, 100.0).unwrap();
        for side in [Side::Top, Side::Bottom, Side::Left, Side::Right] {
            let depth = cloud.side(side).depth.at(0.5);
            assert!(depth > 0.0 && depth < 40.0, "{side:?}: {depth}");
        }
        // The curve starts and ends exactly here.
        assert!((cloud.top.depth.at(0.5) - 15.0).abs() < 1e-9);
    }
}
