// A style sheet for the Rust: `StyleSheet` of `cascade.rs` (#4257).

/** What `StyleRule` has of a rule. */
const ruleOf = ({ selector, specificity, sheetId, properties, valueNodes }) => ({
  ...{ selector, specificity, sheetId, properties, valueNodes },
});

export const styleSheetOf = ({ rules }) => ({ rules: rules.map(ruleOf) });
