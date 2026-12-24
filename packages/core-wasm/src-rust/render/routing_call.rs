//! The routing chain as the host calls it: its arguments and its answer.

use serde::{Deserialize, Serialize};

use super::band_routing::BandRouting;
use super::geometry::{Point, Rect};
use super::layout_edges::{RoutingOptions, run_routing_chain};
use super::layout_types::{ContainerRect, ExpandedFrames, LayoutEdge, LayoutNode, Nodes};
use super::port_frame::{NodePorts, Ports};
use super::shapes::{ShapePortFrame, shape_port_frame};
use crate::ordered_map::OrderedMap;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RoutingCall {
    nodes: Nodes,
    edges: Vec<LayoutEdge>,
    group_frames: Vec<ContainerRect>,
    expanded_frames: Option<ExpandedFrames>,
    grouped: bool,
    ports: Option<OrderedMap<String, PortsArgument>>,
    enclosure: Option<Rect>,
    band: BandRouting,
    /// The boxes of the labels the canvas draws.
    #[serde(default)]
    labels: Vec<Rect>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PortsArgument {
    frame: FrameArgument,
    keep_outs: Vec<Rect>,
}

#[derive(Deserialize)]
#[serde(untagged)]
enum FrameArgument {
    Box(BoxFrame),
    /// The frame of a built-in shape at the size of the card.
    Shape {
        shape: String,
    },
    Sides(ShapePortFrame),
}

#[derive(Deserialize)]
enum BoxFrame {
    #[serde(rename = "bbox")]
    Bbox,
}

/// What the chain changed.
#[derive(Serialize)]
pub struct RoutingAnswer {
    edges: Vec<LayoutEdge>,
    /// The places of the cards by their key.
    nodes: Vec<(String, Point)>,
    outer: Option<Rect>,
    beside: Vec<Rect>,
}

impl RoutingCall {
    pub fn run(self) -> RoutingAnswer {
        let Self {
            mut nodes,
            mut edges,
            mut band,
            labels,
            ..
        } = self;
        let ports = self.ports.map(|ports| ports_of(&nodes, ports));
        let options = RoutingOptions {
            expanded_frames: self.expanded_frames.as_ref(),
            grouped: self.grouped,
            ports: ports.as_ref(),
            enclosure: self.enclosure,
            labels: &|_, _| labels.clone(),
        };
        let frames = &self.group_frames;
        run_routing_chain(&mut nodes, &mut edges, frames, &options, &mut band);
        let place = |(key, node): (String, LayoutNode)| {
            let Rect { x, y, .. } = node.rect;
            (key, Point { x, y })
        };
        RoutingAnswer {
            edges,
            nodes: nodes.into_entries().into_iter().map(place).collect(),
            outer: band.outer.map(|frame| frame.rect),
            beside: band.beside.iter().map(|frame| frame.rect).collect(),
        }
    }
}

fn ports_of(nodes: &Nodes, ports: OrderedMap<String, PortsArgument>) -> Ports {
    let own = |(key, ports): (String, PortsArgument)| {
        let rect = nodes.get(&key)?.rect;
        let frame = match ports.frame {
            FrameArgument::Box(BoxFrame::Bbox) => None,
            FrameArgument::Shape { shape } => shape_port_frame(&shape, rect.width, rect.height),
            FrameArgument::Sides(frame) => Some(frame),
        };
        let keep_outs = ports.keep_outs;
        Some((key, NodePorts { frame, keep_outs }))
    };
    ports.into_entries().into_iter().filter_map(own).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_three_ways_to_give_a_frame() {
        let nodes = r#"[["a",{"id":"a","x":0,"y":0,"width":100,"height":50}]]"#;
        let side = r#"{"spans":[{"from":0,"to":1}],"depth":3}"#;
        let sides = format!(r#"{{"top":{side},"right":{side},"bottom":{side},"left":{side}}}"#);
        for (frame, from_y) in [
            (r#""bbox""#, 0.0),
            (r#"{"shape":"user"}"#, 9.0),
            (&sides, 3.0),
        ] {
            let call = format!(
                r#"{{"nodes":{nodes},"groupFrames":[],"grouped":false,
                "edges":[{{"from":"a","to":"a","fromPoint":{{"x":50,"y":0}},"toPoint":{{"x":50,"y":50}}}}],
                "ports":[["a",{{"frame":{frame},"keepOuts":[]}}]],
                "band":{{"frames":[],"titles":[],"inner":[],"beside":[]}}}}"#
            );
            let answer = serde_json::from_str::<RoutingCall>(&call).unwrap().run();
            assert_eq!(answer.edges[0].from_point.y, from_y, "{frame}");
        }
    }
}
