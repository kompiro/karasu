import { quoteString, emitDescription } from "../formatter/quote-string.js";
import { parse as parseYaml } from "yaml";
import type { Translator, TranslatorContext } from "./translator.js";
import { canonicalId, finishId, pascalWords, reserveId } from "./identifier.js";

// ─── OpenAPI types (minimal subset) ──────────────────────────────────────────

interface OpenApiOperation {
  operationId?: string;
  tags?: string[];
  summary?: string;
}

interface OpenApiPathItem {
  get?: OpenApiOperation;
  post?: OpenApiOperation;
  put?: OpenApiOperation;
  patch?: OpenApiOperation;
  delete?: OpenApiOperation;
  head?: OpenApiOperation;
  options?: OpenApiOperation;
  trace?: OpenApiOperation;
}

interface OpenApiDoc {
  openapi?: string;
  swagger?: string;
  info?: { title?: string };
  paths?: Record<string, OpenApiPathItem>;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

const HTTP_METHODS = ["get", "post", "put", "patch", "delete", "head", "options", "trace"] as const;
type HttpMethod = (typeof HTTP_METHODS)[number];

const PREFIX_SEGMENTS = new Set(["api"]);
const VERSION_SEGMENT = /^v\d+$/i;

/**
 * Derive a usecase identifier when operationId is absent.
 * e.g. GET /orders/{id}/cancel → GetOrdersIdCancel
 */
function deriveUsecaseId(method: string, path: string): string {
  const methodPart = method.charAt(0).toUpperCase() + method.slice(1).toLowerCase();
  const pathPart = path
    .split("/")
    .filter(Boolean)
    .map((seg) => pascalWords(seg))
    .join("");
  // `method` is one of HTTP_METHODS, so the id starts with a letter.
  return finishId(`${methodPart}${pathPart}`) ?? methodPart;
}

/**
 * Derive the service name from info.title, else from the input name. A name
 * with nothing usable in it (`title: "}}"`) falls through to the next one.
 */
function deriveServiceName(title: string | undefined, inputName: string | undefined): string {
  return canonicalId(title) ?? canonicalId(inputName) ?? "Service";
}

/**
 * Infer the resource name from an OpenAPI path.
 * Drops parameter segments, skips leading "api" or version segments,
 * and returns the first remaining segment. Returns null when nothing is left.
 */
function inferResource(path: string): string | null {
  const segments = path
    .split("/")
    .map((seg) => seg.trim())
    .filter((seg) => seg.length > 0 && !(seg.startsWith("{") && seg.endsWith("}")));

  for (const seg of segments) {
    if (PREFIX_SEGMENTS.has(seg.toLowerCase()) || VERSION_SEGMENT.test(seg)) continue;
    return seg;
  }
  return null;
}

interface CollectedOperation {
  method: string;
  path: string;
  operation: OpenApiOperation;
}

function collectOperations(paths: Record<string, OpenApiPathItem>): CollectedOperation[] {
  const collected: CollectedOperation[] = [];
  for (const [path, pathItem] of Object.entries(paths)) {
    if (!pathItem || typeof pathItem !== "object") continue;
    for (const method of HTTP_METHODS) {
      const operation = pathItem[method as HttpMethod];
      if (!operation) continue;
      collected.push({ method, path, operation });
    }
  }
  return collected;
}

/**
 * Ids of the usecases emitted into one domain. Two operations whose names
 * canonicalize to the same id (`getX` and `get_x`) are different usecases, so
 * the later one gets a numeric suffix and a warning, as wrangler does for
 * bindings: a sibling declared twice is rejected by the parser (KRS016).
 */
interface UsecaseIds {
  used: Set<string>;
  onWarning?: (message: string) => void;
}

function reserveUsecaseId(candidate: string, ids: UsecaseIds): string {
  return reserveId(candidate, ids.used, (from, to) =>
    ids.onWarning?.(`Two usecases map to the id "${from}"; renamed one to "${to}".`),
  );
}

function emitOperationUsecase(op: CollectedOperation, ids: UsecaseIds): string {
  const candidate = canonicalId(op.operation.operationId) ?? deriveUsecaseId(op.method, op.path);
  const usecaseId = reserveUsecaseId(candidate, ids);
  const label = `${op.method.toUpperCase()} ${op.path}`;
  return `  usecase ${usecaseId} { label ${quoteString(label)} }`;
}

interface ResourceGroup {
  /** First-seen casing of the resource segment, used for the label. */
  displayName: string;
  /** The resource part of the group's ids (`OrderItems`), from displayName. */
  words: string;
  ops: CollectedOperation[];
}

/** Format the resource segment for the label, replacing separators with spaces. */
function formatResourceLabel(resource: string): string {
  return resource.replace(/[-_]+/g, " ");
}

/**
 * Map an HTTP method + path shape to the verb string we emit for resource
 * bindings. GET on a parameter-less collection path becomes `list`; GET on
 * `/orders/{id}` stays as `get`. This lets `list:read` and `get:read` line up
 * with how authors typically distinguish list vs read-by-id usecases.
 */
function verbForOperation(op: CollectedOperation): string {
  if (op.method === "get") {
    return op.path.includes("{") ? "get" : "list";
  }
  return op.method;
}

const HTTP_VERB_TO_CRUD: Record<string, string> = {
  get: "read",
  list: "read",
  post: "create",
  put: "update",
  patch: "update",
  delete: "delete",
};

function decorate(verb: string): string {
  const crud = HTTP_VERB_TO_CRUD[verb];
  if (crud === undefined) return verb;
  // `delete` is already a recognized CRUD verb — bare form is sufficient.
  if (verb === crud) return verb;
  return `${verb}:${crud}`;
}

function buildOperationsLine(ops: CollectedOperation[], decorated: boolean): string {
  const seen = new Set<string>();
  const verbs: string[] = [];
  for (const op of ops) {
    const verb = verbForOperation(op);
    if (seen.has(verb)) continue;
    seen.add(verb);
    verbs.push(verb);
  }
  const rendered = decorated ? verbs.map(decorate) : verbs;
  return rendered.join(", ");
}

function emitResourceUsecases(
  operations: CollectedOperation[],
  options: { emitBindings: boolean; emitCrudDecoration: boolean },
  ids: UsecaseIds,
): string[] {
  // Resources that would get the same id share one group (ADR-643): paths
  // differing only in case (`/Orders` vs `/orders`, keyed lowercased) and
  // paths whose names canonicalize alike (`/order-items` vs `/order_items`,
  // `/x}` vs `/x`, keyed by the id's words).
  const groups: ResourceGroup[] = [];
  const byName = new Map<string, ResourceGroup>();
  const byWords = new Map<string, ResourceGroup>();
  const ungrouped: CollectedOperation[] = [];

  for (const op of operations) {
    const resource = inferResource(op.path);
    if (resource === null) {
      ungrouped.push(op);
      continue;
    }
    const nameKey = resource.toLowerCase();
    const words = pascalWords(resource);
    const byNameGroup = byName.get(nameKey);
    const byWordsGroup = byWords.get(words);
    let group = byNameGroup ?? byWordsGroup;
    if (group === undefined) {
      group = { displayName: resource, words, ops: [] };
      groups.push(group);
    } else if (
      byNameGroup !== undefined &&
      byWordsGroup !== undefined &&
      byNameGroup !== byWordsGroup
    ) {
      // This path links two groups (`/ORDER-ITEMS` shares its name with
      // `/order-items` and its words with `/ORDER_ITEMS`): one group, whatever
      // the order the paths come in, named by the path seen first.
      const [kept, merged] =
        groups.indexOf(byNameGroup) < groups.indexOf(byWordsGroup)
          ? [byNameGroup, byWordsGroup]
          : [byWordsGroup, byNameGroup];
      kept.ops.push(...merged.ops);
      groups.splice(groups.indexOf(merged), 1);
      for (const map of [byName, byWords]) {
        for (const [key, g] of map) if (g === merged) map.set(key, kept);
      }
      group = kept;
    }
    group.ops.push(op);
    byName.set(nameKey, group);
    if (!byWords.has(words)) byWords.set(words, group);
  }
  // A merge appends the ops it brings, so restore the spec's order.
  for (const group of groups) {
    group.ops.sort((a, b) => operations.indexOf(a) - operations.indexOf(b));
  }

  const lines: string[] = [];
  for (const { displayName, words, ops } of groups) {
    const id = reserveUsecaseId(`Manage${words}`, ids);
    const labelText = `manage ${formatResourceLabel(displayName)}`;
    lines.push(`  usecase ${id} {`);
    lines.push(`    label ${quoteString(labelText)}`);
    // `summary` is free-form prose from the spec, so it can contain `"""` or a
    // newline — either of which would break a raw `"""` block. Build the body
    // and let emitDescription pick a representable form (#2087).
    const descriptionBody = [
      "Operations:",
      ...ops.map((op) => {
        const summary = op.operation.summary?.trim();
        const head = `${op.method.toUpperCase()} ${op.path}`;
        return `- ${summary ? `${head} — ${summary}` : head}`;
      }),
    ].join("\n");
    lines.push(...emitDescription(descriptionBody, "    ").split("\n"));
    if (options.emitBindings) {
      // `ManageX2` (a suffixed id) gives `X2Resource`. The words can start
      // with a digit (`/2fa` → `Manage2fa`), so the id is finished again.
      const resourceId = finishId(`${id.slice("Manage".length)}Resource`) ?? "Resource";
      const opsLine = buildOperationsLine(ops, options.emitCrudDecoration);
      lines.push(`    resource ${resourceId} {`);
      lines.push(`      operations ${opsLine}`);
      lines.push(`    }`);
    }
    lines.push(`  }`);
  }
  for (const op of ungrouped) {
    lines.push(emitOperationUsecase(op, ids));
  }
  return lines;
}

// ─── Translator ───────────────────────────────────────────────────────────────

export class OpenApiTranslator implements Translator {
  async translate(input: string, context: TranslatorContext): Promise<string> {
    let doc: OpenApiDoc;
    try {
      const parsed = parseYaml(input) as OpenApiDoc;
      if (!parsed || typeof parsed !== "object") {
        throw new Error("invalid YAML structure");
      }
      doc = parsed;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      throw new Error(`Failed to parse OpenAPI file: ${reason}`, { cause: err });
    }

    // An explicit `service` is checked by translateInfraConfig, not rewritten.
    const serviceName = context.service ?? deriveServiceName(doc.info?.title, context.inputName);

    const paths = doc.paths ?? {};
    const operations = collectOperations(paths);
    const granularity = context.granularity ?? "resource";

    const emitCrudDecoration = context.emitCrudDecoration ?? false;
    const emitBindings = emitCrudDecoration || (context.emitBindings ?? false);
    const ids: UsecaseIds = { used: new Set(), onWarning: context.onWarning };
    const bodyLines =
      granularity === "operation"
        ? operations.map((op) => emitOperationUsecase(op, ids))
        : emitResourceUsecases(operations, { emitBindings, emitCrudDecoration }, ids);

    // A usecase directly under a service is rejected (`node-not-in-context`,
    // an error from `.krs language v2.0`, #2924), so the operations go in one
    // provisional domain, the same scaffold `translate --from db` emits.
    // A spec with no operations has nothing to scaffold, so no domain either.
    const domainLines =
      bodyLines.length === 0
        ? []
        : [
            `  domain ${serviceName}Api {`,
            "    // TODO: provisional domain from `translate --from openapi`.",
            "    // Rename it, or split the usecases into the domains they belong to.",
            ...bodyLines.map((line) => (line === "" ? line : `  ${line}`)),
            "  }",
          ];
    const lines: string[] = [`service ${serviceName} {`, ...domainLines, "}", ""];
    return lines.join("\n");
  }
}
