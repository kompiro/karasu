/**
 * Messages about an edge declaration: how it is written, and which node its
 * ends name. Kept apart from `types.ts` / `en.ts` / `ja.ts` for the same
 * line-budget reason as `first-run.ts`, and joined with it in `catalog-parts.ts`.
 */

/** An edge to write, as the `.krs` takes it, and the block to write it in. */
type EdgePlacement = { hostKind: string; host: string; edge: string };

export type EdgeTranslations = {
  "warning.unresolvedEdgeEndpoint.message": (params: {
    from: string;
    to: string;
    unresolvedId: string;
  }) => string;
  "warning.edgeEndpointNotAtScope.message": (params: {
    from: string;
    to: string;
    endpointId: string;
    endpointKind: string;
    /** empty when the endpoint has no containing node */
    ownerId: string;
    ownerKind: string;
    scopeId: string;
    scopeKind: string;
  }) => string;
  /** The variant for a source written as a path (#4062). */
  "warning.edgeEndpointNotAtScope.pathSourceMessage": (params: {
    from: string;
    to: string;
  }) => string;
  /** Where to write the edge once its source is an id. */
  "warning.edgeEndpointNotAtScope.pathSourceHint": (params: EdgePlacement) => string;
  /** The block the edge starts at, and the edge as it is drawn from there (#4052). */
  "warning.edgeEndpointNotAtScope.anchorHint": (params: EdgePlacement) => string;
  "warning.edgeEndpointNotAtScope.qualifyHint": (params: { target: string }) => string;
  /**
   * The qualified variant (#2577): the path resolves, but it does not spell a
   * whole path from a top-level `system`. The fix re-spells the path rather
   * than moving the edge.
   */
  "warning.edgeEndpointNotAtScope.descendHint": (params: {
    endpointId: string;
    /** the full paths the reference does match, elsewhere in the model */
    candidates: string[];
  }) => string;
  /** The nearest block that can hold the edge, and the target to write there (#4038). */
  "warning.edgeEndpointNotAtScope.placeHint": (params: EdgePlacement) => string;
  "warning.edgeEndpointNotAtScope.apartHint": string;
  "warning.edgeTargetAmbiguous.message": (params: {
    path: string;
    candidates: Array<{ kind: string; path: string }>;
  }) => string;
  "diagnostic.edgeSourceMismatch.message": (params: { from: string; parentId: string }) => string;
  "diagnostic.duplicateEdgeId.message": (params: { authorId: string }) => string;
  "diagnostic.duplicateEdgeLabel.message": (params: { label: string }) => string;
  "diagnostic.twoWayEdge.message": (params: { written: string; arrow: string }) => string;
  "diagnostic.labelOnLaterLine.edge": string;
  "diagnostic.labelOnLaterLine.link": string;
  "diagnostic.ambiguousEdgeBase.message": (params: { base: string }) => string;
};

export const edgesEn: EdgeTranslations = {
  "warning.unresolvedEdgeEndpoint.message": ({ from, to, unresolvedId }) =>
    `Edge "${from} → ${to}" references unknown node "${unresolvedId}"; the edge is dropped (the resolved endpoint is kept)`,
  "warning.edgeEndpointNotAtScope.message": ({
    from,
    to,
    endpointId,
    endpointKind,
    ownerId,
    ownerKind,
    scopeId,
    scopeKind,
  }) =>
    `Edge "${from} → ${to}" is declared in ${scopeKind} "${scopeId}", but "${endpointId}" is a ${endpointKind}${
      ownerId === "" ? "" : ` inside ${ownerKind} "${ownerId}"`
    } — not at that scope, so the edge renders on no view`,
  "warning.edgeEndpointNotAtScope.pathSourceMessage": ({ from, to }) =>
    `Edge "${from} → ${to}" has the path "${from}" as its source. A source is the id of one block, not a path, so the edge renders on no view`,
  "warning.edgeEndpointNotAtScope.pathSourceHint": ({ hostKind, host, edge }) =>
    `Write \`${edge}\` in the block of ${hostKind} "${host}"`,
  "warning.edgeEndpointNotAtScope.anchorHint": ({ hostKind, host, edge }) =>
    `Declare the edge in the block it starts at: write \`${edge}\` in the block of ${hostKind} "${host}"`,
  "warning.edgeEndpointNotAtScope.qualifyHint": ({ target }) =>
    `Write the target as \`${target}\` so the relation renders in the entity view`,
  "warning.edgeEndpointNotAtScope.descendHint": ({ endpointId, candidates }) =>
    `No view draws this edge with its target written as "${endpointId}". Write the target as ${candidates.join(" or ")}`,
  "warning.edgeEndpointNotAtScope.placeHint": ({ hostKind, host, edge }) =>
    `No view draws this edge where it is declared. Write \`${edge}\` in the block of ${hostKind} "${host}" instead`,
  "warning.edgeEndpointNotAtScope.apartHint":
    "No view draws this edge. Connect two blocks that one view shows together, such as two domains or two services of the same system",
  "warning.edgeTargetAmbiguous.message": ({ path, candidates }) =>
    `Edge target "${path}" matches multiple nodes of different kind or depth: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}. Qualify with a longer path to name one`,
  "diagnostic.edgeSourceMismatch.message": ({ from, parentId }) =>
    `Edge source "${from}" must match the enclosing block id "${parentId}"`,
  "diagnostic.duplicateEdgeId.message": ({ authorId }) =>
    `Duplicate edge id "#${authorId}"; edge ids must be unique within a system`,
  "diagnostic.duplicateEdgeLabel.message": ({ label }) =>
    `This edge already has a positional label, so the block's label "${label}" is a second one; keep either the positional form or the block property, not both`,
  "diagnostic.twoWayEdge.message": ({ written, arrow }) =>
    `"${written}" is not an edge arrow: an edge points one way. Write "${arrow}", and a second edge from the other end if it also points back. Between two entities, write one edge, from the entity that holds the reference`,
  "diagnostic.labelOnLaterLine.edge":
    "This label starts on a later line than the edge's target; an edge's label sits on the line of its target",
  "diagnostic.labelOnLaterLine.link":
    "This label starts on a later line than the link's URL; a link's label sits on the line of its URL",
  "diagnostic.ambiguousEdgeBase.message": ({ base }) =>
    `Multiple edges share the base edge#${base} with no #<id> to disambiguate; per-edge style selectors will not match any of them`,
};

export const edgesJa: EdgeTranslations = {
  "warning.unresolvedEdgeEndpoint.message": ({ from, to, unresolvedId }) =>
    `エッジ "${from} → ${to}" が未定義のノード "${unresolvedId}" を参照しています。このエッジは描画されません（解決できた側のノードは保持されます）`,
  "warning.edgeEndpointNotAtScope.message": ({
    from,
    to,
    endpointId,
    endpointKind,
    ownerId,
    ownerKind,
    scopeId,
    scopeKind,
  }) =>
    `エッジ "${from} → ${to}" は ${scopeKind} "${scopeId}" の中で宣言されていますが、"${endpointId}" は${
      ownerId === "" ? "" : ` ${ownerKind} "${ownerId}" 配下の`
    } ${endpointKind} です。このスコープの peer ではないため、このエッジはどのビューにも描画されません`,
  "warning.edgeEndpointNotAtScope.pathSourceMessage": ({ from, to }) =>
    `エッジ "${from} → ${to}" は source が path（"${from}"）で書かれています。source に書けるのは 1 つのブロックの id だけで、path は書けません。そのため、このエッジはどのビューにも描画されません`,
  "warning.edgeEndpointNotAtScope.pathSourceHint": ({ hostKind, host, edge }) =>
    `${hostKind} "${host}" のブロックの中に \`${edge}\` と書いてください`,
  "warning.edgeEndpointNotAtScope.anchorHint": ({ hostKind, host, edge }) =>
    `エッジは source のブロックに書いてください。${hostKind} "${host}" のブロックの中に \`${edge}\` と書きます`,
  "warning.edgeEndpointNotAtScope.qualifyHint": ({ target }) =>
    `参照先を \`${target}\` と書くと、entity ビューに描画されます`,
  "warning.edgeEndpointNotAtScope.descendHint": ({ endpointId, candidates }) =>
    `参照先を "${endpointId}" と書いたエッジを描画するビューはありません。参照先を ${candidates.join(" または ")} と書いてください`,
  "warning.edgeEndpointNotAtScope.placeHint": ({ hostKind, host, edge }) =>
    `ここで宣言したエッジを描画するビューはありません。代わりに ${hostKind} "${host}" のブロックの中に \`${edge}\` と書いてください`,
  "warning.edgeEndpointNotAtScope.apartHint":
    "このエッジを描画するビューはありません。同じ system の domain 同士や service 同士のように、1 つのビューに並ぶブロックをつないでください",
  "warning.edgeTargetAmbiguous.message": ({ path, candidates }) =>
    `エッジの参照先 "${path}" は kind または深さの異なる複数のノードに一致します: ${candidates
      .map((c) => `${c.path} (${c.kind})`)
      .join(", ")}。より長い path で修飾して 1 つに絞ってください`,
  "diagnostic.edgeSourceMismatch.message": ({ from, parentId }) =>
    `エッジ source "${from}" は所属するブロック id "${parentId}" と一致する必要があります`,
  "diagnostic.duplicateEdgeId.message": ({ authorId }) =>
    `エッジ id "#${authorId}" が重複しています。エッジ id は system 内で一意である必要があります`,
  "diagnostic.duplicateEdgeLabel.message": ({ label }) =>
    `このエッジには位置引数の label が既にあるため、block の label "${label}" は 2 つ目の label です。位置引数形か block プロパティのどちらか一方だけを書いてください`,
  "diagnostic.twoWayEdge.message": ({ written, arrow }) =>
    `"${written}" はエッジの矢印ではありません。エッジの向きは 1 つです。"${arrow}" と書き、逆向きの関係もあるなら反対側からもう 1 本のエッジを書いてください。entity 同士なら、参照を持つ側の entity から 1 本だけ書いてください`,
  "diagnostic.labelOnLaterLine.edge":
    "このラベルは、エッジの接続先より後の行にあります。エッジのラベルは接続先と同じ行に書きます",
  "diagnostic.labelOnLaterLine.link":
    "このラベルは、リンクの URL より後の行にあります。リンクのラベルは URL と同じ行に書きます",
  "diagnostic.ambiguousEdgeBase.message": ({ base }) =>
    `複数のエッジが base edge#${base} を共有しており、識別する #<id> がありません。これらのエッジは per-edge style selector では一致しません`,
};
