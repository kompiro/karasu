import type { ShapeFileProblem } from "@karasu-tools/core";
import { formatRange } from "../format.js";
import type { DiagnosticRenderers, WarningRenderers } from "../translator.js";

/**
 * Messages about a `.krs.style` sheet: how it is written, and the values it gives.
 */

export type StyleTranslations = {
  "warning.styleConflict.message": (params: { selector: string }) => string;
  "warning.styleConflict.sheetLabel": (params: { index: number }) => string;
  "warning.styleColumnIgnoredNonSystemView.message": (params: {
    nodeId: string;
    viewType: "deploy" | "org";
  }) => string;
  "warning.styleInvalidEnumValue.message": (params: {
    property: string;
    value: string;
    allowed: string[];
  }) => string;
  "warning.styleInvalidHexColor.message": (params: { property: string; value: string }) => string;
  "warning.styleMissingLengthUnit.message": (params: {
    property: string;
    value: string;
    allowedUnits: string[];
  }) => string;
  "warning.styleInvalidLengthUnit.message": (params: {
    property: string;
    value: string;
    unit: string;
    allowedUnits: string[];
  }) => string;
  "warning.styleOutOfRange.message": (params: {
    property: string;
    value: number;
    min?: number;
    max?: number;
  }) => string;
  "warning.styleUnknownProperty.message": (params: { property: string }) => string;
  "warning.styleUnknownIcon.message": (params: { property: string; name: string }) => string;
  "warning.styleShapeFileNotFound.message": (params: { property: string; path: string }) => string;
  "warning.styleShapeFileUnusable.message": (params: {
    property: string;
    source: string;
    reason: ShapeFileProblem;
  }) => string;
  "diagnostic.styleTokenTypeMismatch.message": (params: {
    expected: string;
    got: string;
    value: string;
  }) => string;
  "diagnostic.expectedStylePropertyName.message": (params: { got: string }) => string;
  "diagnostic.expectedSemicolonBetweenProperties.message": (params: { property: string }) => string;
  "diagnostic.unknownEdgeSelectorAttribute.message": (params: { attribute: string }) => string;
  "diagnostic.styleInvalidEnumValue.message": (params: {
    property: string;
    value: string;
    allowed: string[];
  }) => string;
  "diagnostic.styleInvalidHexColor.message": (params: {
    property: string;
    value: string;
  }) => string;
  "diagnostic.styleMissingLengthUnit.message": (params: {
    property: string;
    value: string;
    allowedUnits: string[];
  }) => string;
  "diagnostic.styleInvalidLengthUnit.message": (params: {
    property: string;
    value: string;
    unit: string;
    allowedUnits: string[];
  }) => string;
  "diagnostic.styleOutOfRange.message": (params: {
    property: string;
    value: number;
    min?: number;
    max?: number;
  }) => string;
  "diagnostic.styleUnknownProperty.message": (params: { property: string }) => string;
  "diagnostic.styleUnknownIcon.message": (params: { property: string; name: string }) => string;
  "diagnostic.styleShapeFileNotFound.message": (params: {
    property: string;
    path: string;
  }) => string;
  "diagnostic.styleShapeFileUnusable.message": (params: {
    property: string;
    source: string;
    reason: ShapeFileProblem;
  }) => string;
};

const unusableReasonEn: Record<ShapeFileProblem, string> = {
  "not-svg": 'its root element is not <svg xmlns="http://www.w3.org/2000/svg">',
  "too-large": "it is larger than 64 KiB",
  "other-data": "a data URI must be of type image/svg+xml",
  remote: "only a file of the project can be named, not an address",
  "absolute-path": "the path must be relative to the style sheet",
};

const unusableReasonJa: Record<ShapeFileProblem, string> = {
  "not-svg": 'ルート要素が <svg xmlns="http://www.w3.org/2000/svg"> ではありません',
  "too-large": "64 KiB を超えています",
  "other-data": "データ URI は image/svg+xml だけが使えます",
  remote: "指定できるのはプロジェクトのファイルだけで、URL は使えません",
  "absolute-path": "パスはスタイルシートからの相対で書きます",
};

export const styleEn: StyleTranslations = {
  "warning.styleConflict.message": ({ selector }) =>
    `Selector "${selector}" is defined in multiple style files`,
  "warning.styleConflict.sheetLabel": ({ index }) => `Style file ${index + 1}`,
  "warning.styleColumnIgnoredNonSystemView.message": ({ nodeId, viewType }) =>
    `column hint on #${nodeId} is ignored in ${viewType} view (layout hints currently apply only to system view)`,
  "warning.styleInvalidEnumValue.message": ({ property, value, allowed }) =>
    `${property}: "${value}" is not one of ${allowed.join(" / ")} — ignored`,
  "warning.styleInvalidHexColor.message": ({ property, value }) =>
    `${property}: "${value}" is not a valid hex color (expected #RGB / #RGBA / #RRGGBB / #RRGGBBAA) — ignored`,
  "warning.styleMissingLengthUnit.message": ({ property, value, allowedUnits }) =>
    `${property}: "${value}" is missing a unit (expected ${allowedUnits.join(" / ")}) — ignored`,
  "warning.styleInvalidLengthUnit.message": ({ property, value, unit, allowedUnits }) =>
    `${property}: "${value}" uses unit "${unit}" (expected ${allowedUnits.join(" / ")}) — ignored`,
  "warning.styleOutOfRange.message": ({ property, value, min, max }) =>
    `${property}: ${value} is out of range ${formatRange(min, max)} — ignored`,
  "warning.styleUnknownProperty.message": ({ property }) =>
    `unknown style property "${property}" — ignored`,
  "warning.styleUnknownIcon.message": ({ property, name }) =>
    `${property}: url("${name}") names no registered icon — drawn as box`,
  "warning.styleShapeFileNotFound.message": ({ property, path }) =>
    `${property}: SVG file not found: url("${path}"), drawn as box`,
  "warning.styleShapeFileUnusable.message": ({ property, source, reason }) =>
    `${property}: url("${source}") cannot be used: ${unusableReasonEn[reason]}. Drawn as box`,
  "diagnostic.styleTokenTypeMismatch.message": ({ expected, got, value }) =>
    `Expected ${expected} but got ${got} ("${value}")`,
  "diagnostic.expectedStylePropertyName.message": ({ got }) =>
    `Expected property name but got ${got}`,
  "diagnostic.expectedSemicolonBetweenProperties.message": ({ property }) =>
    `Expected ";" after "${property}" but found ","; properties are separated by semicolons`,
  "diagnostic.unknownEdgeSelectorAttribute.message": ({ attribute }) =>
    `Unknown selector attribute "${attribute}"; only "from", "to" and "facets" are supported (e.g. edge[from=Hub], service[facets=pii])`,
  "diagnostic.styleInvalidEnumValue.message": ({ property, value, allowed }) =>
    `Invalid value for "${property}": "${value}". Allowed: ${allowed.join(", ")}`,
  "diagnostic.styleInvalidHexColor.message": ({ property, value }) =>
    `Invalid hex color for "${property}": "${value}" (expected #RGB / #RGBA / #RRGGBB / #RRGGBBAA)`,
  "diagnostic.styleMissingLengthUnit.message": ({ property, value, allowedUnits }) =>
    `Missing unit for "${property}": "${value}". Expected one of: ${allowedUnits.join(", ")}`,
  "diagnostic.styleInvalidLengthUnit.message": ({ property, value, unit, allowedUnits }) =>
    `Invalid unit "${unit}" for "${property}": "${value}". Allowed: ${allowedUnits.join(", ")}`,
  "diagnostic.styleOutOfRange.message": ({ property, value, min, max }) =>
    `Value ${value} for "${property}" is out of range ${formatRange(min, max)}`,
  "diagnostic.styleUnknownProperty.message": ({ property }) =>
    `Unknown style property "${property}"`,
  "diagnostic.styleUnknownIcon.message": ({ property, name }) =>
    `Unknown icon for "${property}": url("${name}") names no registered icon (drawn as box)`,
  "diagnostic.styleShapeFileNotFound.message": ({ property, path }) =>
    `${property}: SVG file not found: url("${path}"), drawn as box`,
  "diagnostic.styleShapeFileUnusable.message": ({ property, source, reason }) =>
    `${property}: url("${source}") cannot be used: ${unusableReasonEn[reason]}. Drawn as box`,
};

export const styleJa: StyleTranslations = {
  "warning.styleConflict.message": ({ selector }) =>
    `セレクタ "${selector}" が複数のスタイルファイルで定義されています`,
  "warning.styleConflict.sheetLabel": ({ index }) => `スタイルファイル ${index + 1}`,
  "warning.styleColumnIgnoredNonSystemView.message": ({ nodeId, viewType }) =>
    `#${nodeId} の column ヒントは ${viewType} ビューでは無視されます（layout hints は現状 system view のみ対応）`,
  "warning.styleInvalidEnumValue.message": ({ property, value, allowed }) =>
    `${property}: "${value}" は ${allowed.join(" / ")} のいずれでもないため無視されました`,
  "warning.styleInvalidHexColor.message": ({ property, value }) =>
    `${property}: "${value}" は有効な hex color ではないため無視されました（#RGB / #RGBA / #RRGGBB / #RRGGBBAA を期待）`,
  "warning.styleMissingLengthUnit.message": ({ property, value, allowedUnits }) =>
    `${property}: "${value}" に単位がないため無視されました（${allowedUnits.join(" / ")} を期待）`,
  "warning.styleInvalidLengthUnit.message": ({ property, value, unit, allowedUnits }) =>
    `${property}: "${value}" の単位 "${unit}" は無効です（${allowedUnits.join(" / ")} を期待）— 無視されました`,
  "warning.styleOutOfRange.message": ({ property, value, min, max }) =>
    `${property}: ${value} は範囲外 ${formatRange(min, max)} のため無視されました`,
  "warning.styleUnknownProperty.message": ({ property }) =>
    `未知のスタイルプロパティ "${property}" — 無視されました`,
  "warning.styleUnknownIcon.message": ({ property, name }) =>
    `${property}: url("${name}") はどの登録済みアイコンにも一致しません — box で描画されます`,
  "warning.styleShapeFileNotFound.message": ({ property, path }) =>
    `${property}: SVG ファイルが見つかりません: url("${path}")。box で描画されます`,
  "warning.styleShapeFileUnusable.message": ({ property, source, reason }) =>
    `${property}: url("${source}") は使えません（${unusableReasonJa[reason]}）。box で描画されます`,
  "diagnostic.styleTokenTypeMismatch.message": ({ expected, got, value }) =>
    `${expected} を期待しましたが ${got} ("${value}") が見つかりました`,
  "diagnostic.expectedStylePropertyName.message": ({ got }) =>
    `プロパティ名を期待しましたが ${got} が見つかりました`,
  "diagnostic.expectedSemicolonBetweenProperties.message": ({ property }) =>
    `"${property}" の後に ";" を期待しましたが "," が見つかりました。プロパティはセミコロンで区切ってください`,
  "diagnostic.unknownEdgeSelectorAttribute.message": ({ attribute }) =>
    `セレクタの属性 "${attribute}" は不明です。"from" / "to" / "facets" のみ指定できます（例: edge[from=Hub]、service[facets=pii]）`,
  "diagnostic.styleInvalidEnumValue.message": ({ property, value, allowed }) =>
    `"${property}" の値 "${value}" は無効です。有効な値: ${allowed.join(", ")}`,
  "diagnostic.styleInvalidHexColor.message": ({ property, value }) =>
    `"${property}" の hex color "${value}" は無効です（#RGB / #RGBA / #RRGGBB / #RRGGBBAA を期待）`,
  "diagnostic.styleMissingLengthUnit.message": ({ property, value, allowedUnits }) =>
    `"${property}" の値 "${value}" に単位がありません。期待する単位: ${allowedUnits.join(", ")}`,
  "diagnostic.styleInvalidLengthUnit.message": ({ property, value, unit, allowedUnits }) =>
    `"${property}" の値 "${value}" の単位 "${unit}" は無効です。許容: ${allowedUnits.join(", ")}`,
  "diagnostic.styleOutOfRange.message": ({ property, value, min, max }) =>
    `"${property}" の値 ${value} は範囲外です ${formatRange(min, max)}`,
  "diagnostic.styleUnknownProperty.message": ({ property }) =>
    `未知のスタイルプロパティ "${property}"`,
  "diagnostic.styleUnknownIcon.message": ({ property, name }) =>
    `"${property}" のアイコン url("${name}") はどの登録済みアイコンにも一致しません（box で描画されます）`,
  "diagnostic.styleShapeFileNotFound.message": ({ property, path }) =>
    `${property}: SVG ファイルが見つかりません: url("${path}")。box で描画されます`,
  "diagnostic.styleShapeFileUnusable.message": ({ property, source, reason }) =>
    `${property}: url("${source}") は使えません（${unusableReasonJa[reason]}）。box で描画されます`,
};

export const styleWarnings = {
  "style-conflict": (params, t) => ({
    message: t("warning.styleConflict.message", { selector: params.selector }),
    details: params.sheetIndices.map((index) => t("warning.styleConflict.sheetLabel", { index })),
  }),
  "style-column-ignored-non-system-view": (params, t) => ({
    message: t("warning.styleColumnIgnoredNonSystemView.message", {
      nodeId: params.nodeId,
      viewType: params.viewType,
    }),
    details: [],
  }),
  "style-invalid-enum-value": (params, t) => ({
    message: t("warning.styleInvalidEnumValue.message", params),
    details: [],
  }),
  "style-invalid-hex-color": (params, t) => ({
    message: t("warning.styleInvalidHexColor.message", params),
    details: [],
  }),
  "style-missing-length-unit": (params, t) => ({
    message: t("warning.styleMissingLengthUnit.message", params),
    details: [],
  }),
  "style-invalid-length-unit": (params, t) => ({
    message: t("warning.styleInvalidLengthUnit.message", params),
    details: [],
  }),
  "style-out-of-range": (params, t) => ({
    message: t("warning.styleOutOfRange.message", params),
    details: [],
  }),
  "style-unknown-property": (params, t) => ({
    message: t("warning.styleUnknownProperty.message", params),
    details: [],
  }),
  "style-unknown-icon": (params, t) => ({
    message: t("warning.styleUnknownIcon.message", params),
    details: [],
  }),
  "style-shape-file-not-found": (params, t) => ({
    message: t("warning.styleShapeFileNotFound.message", params),
    details: [],
  }),
  "style-shape-file-unusable": (params, t) => ({
    message: t("warning.styleShapeFileUnusable.message", params),
    details: [],
  }),
} satisfies WarningRenderers<StyleTranslations>;

export const styleDiagnostics = {
  "style-token-type-mismatch": (params, t) =>
    t("diagnostic.styleTokenTypeMismatch.message", params),
  "expected-style-property-name": (params, t) =>
    t("diagnostic.expectedStylePropertyName.message", params),
  "expected-semicolon-between-properties": (params, t) =>
    t("diagnostic.expectedSemicolonBetweenProperties.message", params),
  "unknown-edge-selector-attribute": (params, t) =>
    t("diagnostic.unknownEdgeSelectorAttribute.message", params),
  "style-invalid-enum-value": (params, t) => t("diagnostic.styleInvalidEnumValue.message", params),
  "style-invalid-hex-color": (params, t) => t("diagnostic.styleInvalidHexColor.message", params),
  "style-missing-length-unit": (params, t) =>
    t("diagnostic.styleMissingLengthUnit.message", params),
  "style-invalid-length-unit": (params, t) =>
    t("diagnostic.styleInvalidLengthUnit.message", params),
  "style-out-of-range": (params, t) => t("diagnostic.styleOutOfRange.message", params),
  "style-unknown-property": (params, t) => t("diagnostic.styleUnknownProperty.message", params),
  "style-unknown-icon": (params, t) => t("diagnostic.styleUnknownIcon.message", params),
  "style-shape-file-not-found": (params, t) =>
    t("diagnostic.styleShapeFileNotFound.message", params),
  "style-shape-file-unusable": (params, t) =>
    t("diagnostic.styleShapeFileUnusable.message", params),
} satisfies DiagnosticRenderers<StyleTranslations>;
