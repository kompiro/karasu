import { quoteId } from "./quote-id.js";

/** The `operations` line of a usecase's `resource`: `operations read, list:read`. */
export function operationsLine(
  ops: readonly { verb: string; decoratedAs?: readonly string[] }[],
  indent: string,
): string {
  const items = ops.map((op) =>
    op.decoratedAs && op.decoratedAs.length > 0
      ? `${quoteId(op.verb)}:${op.decoratedAs.join(",")}`
      : quoteId(op.verb),
  );
  return `${indent}operations ${items.join(", ")}`;
}
