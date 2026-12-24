//! Writes SVG elements (`el` of `svg-builder.ts`). Every attribute and text goes
//! through [`escape_xml`] here, so that no caller can forget it.

use std::borrow::Cow;

use super::svg_number::{coordinate, number};

/// Moves a text from its baseline to its middle, as an offset: not every program
/// that draws SVG knows `dominant-baseline`.
pub const DY_CENTER: &str = "0.35em";
/// The same to the top of the text.
pub const DY_HANGING: &str = "0.73em";

/// `'` stays: attributes are written in double quotes only.
pub fn escape_xml(text: &str) -> String {
    let mut out = String::with_capacity(text.len());
    push_escaped(&mut out, text);
    out
}

fn push_escaped(out: &mut String, text: &str) {
    let mut rest = text;
    while let Some(at) = rest.find(['&', '<', '>', '"']) {
        let (plain, special) = rest.split_at(at);
        out.push_str(plain);
        out.push_str(match special.as_bytes()[0] {
            b'&' => "&amp;",
            b'<' => "&lt;",
            b'>' => "&gt;",
            _ => "&quot;",
        });
        rest = &special[1..];
    }
    out.push_str(rest);
}

/// The value of an attribute; without one the attribute is left out.
pub trait AttrValue {
    fn text(&self) -> Option<Cow<'_, str>>;
}

impl AttrValue for str {
    fn text(&self) -> Option<Cow<'_, str>> {
        Some(self.into())
    }
}

impl AttrValue for String {
    fn text(&self) -> Option<Cow<'_, str>> {
        Some(self.into())
    }
}

impl AttrValue for f64 {
    fn text(&self) -> Option<Cow<'_, str>> {
        Some(number(*self).into())
    }
}

impl AttrValue for usize {
    fn text(&self) -> Option<Cow<'_, str>> {
        Some(self.to_string().into())
    }
}

impl<T: AttrValue + ?Sized> AttrValue for &T {
    fn text(&self) -> Option<Cow<'_, str>> {
        (*self).text()
    }
}

impl<T: AttrValue> AttrValue for Option<T> {
    fn text(&self) -> Option<Cow<'_, str>> {
        self.as_ref()?.text()
    }
}

/// An element whose attributes are being written. Its content ends it.
#[must_use]
pub struct Element {
    tag: &'static str,
    markup: String,
}

impl Element {
    pub fn new(tag: &'static str) -> Self {
        Self {
            tag,
            markup: format!("<{tag}"),
        }
    }

    pub fn attr(mut self, name: &str, value: impl AttrValue) -> Self {
        if let Some(value) = value.text() {
            self.markup.push(' ');
            self.markup.push_str(name);
            self.markup.push_str("=\"");
            push_escaped(&mut self.markup, &value);
            self.markup.push('"');
        }
        self
    }

    /// An attribute that holds a coordinate or a length.
    pub fn at(self, name: &str, value: f64) -> Self {
        self.attr(name, coordinate(value))
    }

    pub fn empty(mut self) -> String {
        self.markup.push_str("/>");
        self.markup
    }

    pub fn text(mut self, text: &str) -> String {
        self.markup.push('>');
        push_escaped(&mut self.markup, text);
        self.close()
    }

    /// Takes `markup` as it is.
    pub fn holding(mut self, markup: &str) -> String {
        self.markup.push('>');
        self.markup.push_str(markup);
        self.close()
    }

    /// Takes finished elements as its children, each on a line.
    pub fn around(mut self, children: &[String]) -> String {
        let Some((first, others)) = children.split_first() else {
            return self.empty();
        };
        let length: usize = children.iter().map(|child| child.len() + 1).sum();
        self.markup.reserve(length + self.tag.len() + 4);
        self.markup.push('>');
        self.markup.push_str(first);
        for child in others {
            self.markup.push('\n');
            self.markup.push_str(child);
        }
        self.close()
    }

    fn close(mut self) -> String {
        self.markup.push_str("</");
        self.markup.push_str(self.tag);
        self.markup.push('>');
        self.markup
    }
}

/// `px` lengths in font sizes.
pub fn px(size: f64) -> String {
    format!("{}px", number(size))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn texts_and_attributes_are_escaped() {
        let element = Element::new("text").attr("fill", r#"a"b<c>&'"#);
        assert_eq!(
            element.text(r#"</text>&amp;""#),
            r#"<text fill="a&quot;b&lt;c&gt;&amp;'">&lt;/text&gt;&amp;amp;&quot;</text>"#
        );
        assert_eq!(escape_xml("鴉<🐦"), "鴉&lt;🐦");
    }

    #[test]
    fn an_attribute_without_a_value_is_left_out_and_an_empty_one_is_not() {
        let element = Element::new("g")
            .attr("a", None::<&str>)
            .attr("b", "")
            .attr("c", Some(3_usize))
            .at("d", 1.005_1);
        assert_eq!(element.empty(), r#"<g b="" c="3" d="1.01"/>"#);
    }

    #[test]
    fn children_are_on_lines_and_none_closes_the_element() {
        let children = ["<a/>", "<b/>"].map(String::from);
        assert_eq!(Element::new("g").around(&children), "<g><a/>\n<b/></g>");
        assert_eq!(Element::new("g").around(&[]), "<g/>");
        assert_eq!(Element::new("text").text(""), "<text></text>");
    }
}
