import type { DiagnosticRenderers } from "../translator.js";

/**
 * Messages about how a `.krs` file is written: a token the parser did not expect,
 * and a block or a property in a place that does not take it.
 */

export type SyntaxTranslations = {
  "diagnostic.tokenTypeMismatch.message": (params: {
    expected: string;
    got: string;
    value: string;
  }) => string;
  "diagnostic.unexpectedTokenRoot.message": (params: {
    tokenType: string;
    value: string;
  }) => string;
  "diagnostic.topLevelDeclaration.message": (params: { construct: "user" | "edge" }) => string;
  "diagnostic.unexpectedTokenInBlock.subResource": (params: {
    tokenType: string;
    value: string;
  }) => string;
  "diagnostic.unexpectedTokenInBlock.generic": (params: {
    tokenType: string;
    value: string;
  }) => string;
  "diagnostic.unexpectedTokenInBlock.deployNode": (params: {
    tokenType: string;
    value: string;
  }) => string;
  "diagnostic.unexpectedTokenInBlock.named": (params: {
    blockKind: string;
    tokenType: string;
    value: string;
  }) => string;
  "diagnostic.expectedBraceOrString.message": (params: { got: string; value: string }) => string;
  "diagnostic.expectedIdentifier.message": (params: { got: string; value: string }) => string;
  "diagnostic.expectedStringAfter.message": (params: { property: string }) => string;
  "diagnostic.propertyNotForNodeKind.role": string;
  "diagnostic.propertyNotForNodeKind.handles": string;
  "diagnostic.propertyNotForNodeKind.delivers": string;
  "diagnostic.propertyNotForNodeKind.operations": string;
  "diagnostic.infraNotInContext.message": (params: {
    infraKind: string;
    parentKind: string;
  }) => string;
  "diagnostic.entityNotInDomain.message": (params: { parentKind: string }) => string;
  "diagnostic.nodeNotInContext.message": (params: {
    childKind: string;
    parentKind: string;
  }) => string;
  "diagnostic.legendNotTopLevel.message": (params: { parentKind: string }) => string;
  "diagnostic.expectedIdOrString.message": (params: { context: string }) => string;
  "diagnostic.expectedNodeId.message": (params: { kind: string }) => string;
  "diagnostic.invalidNodeKind.message": (params: { kind: string }) => string;
  "diagnostic.expectedPropertyValue.message": (params: { propName: string }) => string;
  "diagnostic.expectedIdAfter.message": (params: { property: string }) => string;
  "diagnostic.linkUrlSchemeNotAllowed.message": (params: { url: string; scheme: string }) => string;
  "diagnostic.positionalLabelRemoved.message": (params: { construct: string }) => string;
};

export const syntaxEn: SyntaxTranslations = {
  "diagnostic.tokenTypeMismatch.message": ({ expected, got, value }) =>
    `Expected ${expected} but got ${got} ("${value}")`,
  "diagnostic.unexpectedTokenRoot.message": ({ tokenType, value }) =>
    `Unexpected token: ${tokenType} ("${value}")`,
  "diagnostic.topLevelDeclaration.message": ({ construct }) =>
    `A top-level ${construct} is not allowed — declare it inside a system block`,
  "diagnostic.unexpectedTokenInBlock.subResource": ({ tokenType, value }) =>
    `Unexpected token in sub-resource block: ${tokenType} ("${value}"). Sub-resource nodes (table, queue-item, bucket) cannot contain child declarations.`,
  "diagnostic.unexpectedTokenInBlock.generic": ({ tokenType, value }) =>
    `Unexpected token in block: ${tokenType} ("${value}")`,
  "diagnostic.unexpectedTokenInBlock.deployNode": ({ tokenType, value }) =>
    `Unexpected token in deploy node: ${tokenType} ("${value}")`,
  "diagnostic.unexpectedTokenInBlock.named": ({ blockKind, tokenType, value }) =>
    `Unexpected token in ${blockKind} block: ${tokenType} ("${value}")`,
  "diagnostic.expectedBraceOrString.message": ({ got, value }) =>
    `Expected { or string literal but got ${got} ("${value}")`,
  "diagnostic.expectedIdentifier.message": ({ got, value }) =>
    `Expected identifier but got ${got} ("${value}")`,
  "diagnostic.expectedStringAfter.message": ({ property }) =>
    `Expected string literal after "${property}"`,
  "diagnostic.propertyNotForNodeKind.role": `"role" property is only valid for user nodes`,
  "diagnostic.propertyNotForNodeKind.handles": `"handles" property is only valid for client and service nodes`,
  "diagnostic.propertyNotForNodeKind.delivers": `"delivers" property is only valid for service nodes`,
  "diagnostic.propertyNotForNodeKind.operations": `"operations" property is only valid for resource declarations inside a usecase`,
  "diagnostic.infraNotInContext.message": ({ infraKind, parentKind }) =>
    `"${infraKind}" is only valid as a direct child of system, not inside "${parentKind}"`,
  "diagnostic.entityNotInDomain.message": ({ parentKind }) =>
    `"entity" is only valid as a child of domain, not inside "${parentKind}"`,
  "diagnostic.nodeNotInContext.message": ({ childKind, parentKind }) =>
    `"${childKind}" cannot be placed inside "${parentKind}", so it is left out of the model`,
  "diagnostic.legendNotTopLevel.message": ({ parentKind }) =>
    `legend blocks are only allowed at the top level of a file, not inside "${parentKind}"`,
  "diagnostic.expectedIdOrString.message": ({ context }) =>
    `Expected identifier or string literal after "${context}"`,
  "diagnostic.expectedNodeId.message": ({ kind }) =>
    `Expected identifier or string literal (id) after "${kind}"`,
  "diagnostic.invalidNodeKind.message": ({ kind }) => `Unexpected logical node kind: "${kind}"`,
  "diagnostic.expectedPropertyValue.message": ({ propName }) =>
    `Expected value for property "${propName}"`,
  "diagnostic.expectedIdAfter.message": ({ property }) =>
    `Expected identifier or string literal after "${property}"`,
  "diagnostic.linkUrlSchemeNotAllowed.message": ({ url, scheme }) =>
    scheme
      ? `link URL "${url}" uses a disallowed scheme "${scheme}" (allowed: http, https, mailto); the link is ignored`
      : `link URL "${url}" is not an absolute http / https / mailto URL; the link is ignored`,
  "diagnostic.positionalLabelRemoved.message": ({ construct }) =>
    `"${construct}" does not accept a label after its id; write label "..." inside the block`,
};

export const syntaxJa: SyntaxTranslations = {
  "diagnostic.tokenTypeMismatch.message": ({ expected, got, value }) =>
    `${expected} を期待しましたが ${got} ("${value}") が見つかりました`,
  "diagnostic.unexpectedTokenRoot.message": ({ tokenType, value }) =>
    `予期しないトークン: ${tokenType} ("${value}")`,
  "diagnostic.topLevelDeclaration.message": ({ construct }) =>
    `トップレベルの ${construct} は許可されていません — system ブロックの内側で宣言してください`,
  "diagnostic.unexpectedTokenInBlock.subResource": ({ tokenType, value }) =>
    `sub-resource ブロック内で予期しないトークン: ${tokenType} ("${value}")。sub-resource ノード（table, queue-item, bucket）は子宣言を含められません。`,
  "diagnostic.unexpectedTokenInBlock.generic": ({ tokenType, value }) =>
    `ブロック内で予期しないトークン: ${tokenType} ("${value}")`,
  "diagnostic.unexpectedTokenInBlock.deployNode": ({ tokenType, value }) =>
    `deploy ノード内で予期しないトークン: ${tokenType} ("${value}")`,
  "diagnostic.unexpectedTokenInBlock.named": ({ blockKind, tokenType, value }) =>
    `${blockKind} ブロック内で予期しないトークン: ${tokenType} ("${value}")`,
  "diagnostic.expectedBraceOrString.message": ({ got, value }) =>
    `{ または文字列リテラルを期待しましたが ${got} ("${value}") が見つかりました`,
  "diagnostic.expectedIdentifier.message": ({ got, value }) =>
    `識別子を期待しましたが ${got} ("${value}") が見つかりました`,
  "diagnostic.expectedStringAfter.message": ({ property }) =>
    `"${property}" の後に文字列リテラルを期待しました`,
  "diagnostic.propertyNotForNodeKind.role": `"role" プロパティは user ノードでのみ有効です`,
  "diagnostic.propertyNotForNodeKind.handles": `"handles" プロパティは client / service ノードでのみ有効です`,
  "diagnostic.propertyNotForNodeKind.delivers": `"delivers" プロパティは service ノードでのみ有効です`,
  "diagnostic.propertyNotForNodeKind.operations": `"operations" プロパティは usecase 内の resource 宣言でのみ有効です`,
  "diagnostic.infraNotInContext.message": ({ infraKind, parentKind }) =>
    `"${infraKind}" は system の直接の子としてのみ有効です。"${parentKind}" の内側には配置できません`,
  "diagnostic.entityNotInDomain.message": ({ parentKind }) =>
    `"entity" は domain の子としてのみ有効です。"${parentKind}" の内側には配置できません`,
  "diagnostic.nodeNotInContext.message": ({ childKind, parentKind }) =>
    `"${childKind}" は "${parentKind}" の中に置けないため、モデルから除かれます`,
  "diagnostic.legendNotTopLevel.message": ({ parentKind }) =>
    `legend ブロックはファイルのトップレベルにのみ書けます。"${parentKind}" の内側には配置できません`,
  "diagnostic.expectedIdOrString.message": ({ context }) =>
    `"${context}" の後に識別子または文字列リテラルを期待しました`,
  "diagnostic.expectedNodeId.message": ({ kind }) =>
    `"${kind}" の後に識別子または文字列リテラル (id) を期待しました`,
  "diagnostic.invalidNodeKind.message": ({ kind }) => `未知の論理ノード種別: "${kind}"`,
  "diagnostic.expectedPropertyValue.message": ({ propName }) =>
    `プロパティ "${propName}" の値を期待しました`,
  "diagnostic.expectedIdAfter.message": ({ property }) =>
    `"${property}" の後に識別子または文字列リテラルを期待しました`,
  "diagnostic.linkUrlSchemeNotAllowed.message": ({ url, scheme }) =>
    scheme
      ? `link URL "${url}" は許可されていないスキーム "${scheme}" を使用しています（許可: http, https, mailto）。このリンクは無視されます`
      : `link URL "${url}" は http / https / mailto の絶対 URL ではありません。このリンクは無視されます`,
  "diagnostic.positionalLabelRemoved.message": ({ construct }) =>
    `"${construct}" は id の直後にラベルを置けません。ブロック内に label "..." を書いてください`,
};

export const syntaxDiagnostics = {
  "token-type-mismatch": (params, t) => t("diagnostic.tokenTypeMismatch.message", params),
  "unexpected-token-root": (params, t) => t("diagnostic.unexpectedTokenRoot.message", params),
  "top-level-declaration": (params, t) => t("diagnostic.topLevelDeclaration.message", params),
  "unexpected-token-in-block": (params, t) => {
    const { blockKind, tokenType, value } = params;
    if (blockKind === "sub-resource") {
      return t("diagnostic.unexpectedTokenInBlock.subResource", { tokenType, value });
    }
    if (blockKind === "") {
      return t("diagnostic.unexpectedTokenInBlock.generic", { tokenType, value });
    }
    if (blockKind === "deploy node") {
      return t("diagnostic.unexpectedTokenInBlock.deployNode", { tokenType, value });
    }
    return t("diagnostic.unexpectedTokenInBlock.named", { blockKind, tokenType, value });
  },
  "expected-brace-or-string": (params, t) => t("diagnostic.expectedBraceOrString.message", params),
  "expected-identifier": (params, t) => t("diagnostic.expectedIdentifier.message", params),
  "expected-string-after": (params, t) => t("diagnostic.expectedStringAfter.message", params),
  "property-not-for-node-kind": (params, t) => {
    switch (params.property) {
      case "role":
        return t("diagnostic.propertyNotForNodeKind.role");
      case "handles":
        return t("diagnostic.propertyNotForNodeKind.handles");
      case "delivers":
        return t("diagnostic.propertyNotForNodeKind.delivers");
      case "operations":
        return t("diagnostic.propertyNotForNodeKind.operations");
      default: {
        const exhaustive: never = params.property;
        throw new Error(`unhandled property-not-for-node-kind variant: ${String(exhaustive)}`);
      }
    }
  },
  "infra-not-in-context": (params, t) => t("diagnostic.infraNotInContext.message", params),
  "entity-not-in-domain": (params, t) => t("diagnostic.entityNotInDomain.message", params),
  "node-not-in-context": (params, t) => t("diagnostic.nodeNotInContext.message", params),
  "legend-not-top-level": (params, t) => t("diagnostic.legendNotTopLevel.message", params),
  "expected-id-or-string": (params, t) => t("diagnostic.expectedIdOrString.message", params),
  "expected-node-id": (params, t) => t("diagnostic.expectedNodeId.message", params),
  "invalid-node-kind": (params, t) => t("diagnostic.invalidNodeKind.message", params),
  "expected-property-value": (params, t) => t("diagnostic.expectedPropertyValue.message", params),
  "expected-id-after": (params, t) => t("diagnostic.expectedIdAfter.message", params),
  "link-url-scheme-not-allowed": (params, t) =>
    t("diagnostic.linkUrlSchemeNotAllowed.message", params),
  "positional-label-removed": (params, t) => t("diagnostic.positionalLabelRemoved.message", params),
} satisfies DiagnosticRenderers<SyntaxTranslations>;
