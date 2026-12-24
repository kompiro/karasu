//! The built-in icons, taken from the files the TypeScript core is generated from
//! (`packages/core/icons`), so a changed drawing changes both.

macro_rules! icon {
    ($name:literal, $file:literal) => {
        (
            $name,
            $file,
            include_str!(concat!("../../../core/icons/", $file)),
        )
    };
}

/// Name, file and content, in the order of `icons.json`.
pub const BUILTIN_ICONS: &[(&str, &str, &str)] = &[
    icon!("service", "service.svg"),
    icon!("client", "client.svg"),
    icon!("client-mobile", "client-mobile.svg"),
    icon!("client-web", "client-web.svg"),
    icon!("client-desktop", "client-desktop.svg"),
    icon!("client-cli", "client-cli.svg"),
    icon!("client-device", "client-device.svg"),
    icon!("client-extension", "client-extension.svg"),
    icon!("client-embed", "client-embed.svg"),
    icon!("user-card", "user.svg"),
    icon!("domain", "domain.svg"),
    icon!("resource", "resource.svg"),
    icon!("team", "team.svg"),
    icon!("member", "member.svg"),
    icon!("database", "database.svg"),
    icon!("queue-node", "queue.svg"),
    icon!("queue-card", "queue-card.svg"),
    icon!("cloud-node", "cloud.svg"),
    icon!("cloud-card", "cloud-card.svg"),
    icon!("usecase", "usecase.svg"),
    icon!("table", "table.svg"),
    icon!("api", "api.svg"),
    icon!("oci", "oci.svg"),
    icon!("lambda", "lambda.svg"),
    icon!("jar", "jar.svg"),
    icon!("war", "war.svg"),
    icon!("function", "function.svg"),
    icon!("assets", "assets.svg"),
    icon!("job", "job.svg"),
    icon!("artifact", "artifact.svg"),
];

#[cfg(test)]
mod tests {
    use super::BUILTIN_ICONS;
    use serde_json::Value;

    #[test]
    fn the_table_is_the_manifest() {
        let manifest = include_str!("../../../core/icons/icons.json");
        let manifest: Value = serde_json::from_str(manifest).unwrap();
        let icons = manifest["icons"].as_array().unwrap().iter();
        let listed: Vec<_> = icons
            .map(|icon| {
                (
                    icon["name"].as_str().unwrap(),
                    icon["file"].as_str().unwrap(),
                )
            })
            .collect();
        let own: Vec<_> = BUILTIN_ICONS.iter().map(|icon| (icon.0, icon.1)).collect();
        assert_eq!(own, listed);
    }
}
