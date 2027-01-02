import { quoteString } from "../formatter/quote-string.js";
import { parseAllDocuments } from "yaml";
import { YAML_OPTIONS } from "./yaml-options.js";
import { reserveIds } from "./identifier.js";
import { parseMapFile, resolveRealizes, realizesLines } from "./realizes.js";
import type { Translator, TranslatorContext } from "./translator.js";

const WORKLOAD_KINDS = new Set(["Deployment", "StatefulSet", "DaemonSet", "Job", "CronJob"]);

interface K8sMetadata {
  name?: string;
  namespace?: string;
  labels?: Record<string, string>;
  annotations?: Record<string, string>;
}

interface K8sSpec {
  schedule?: string;
  jobTemplate?: {
    spec?: {
      template?: {
        spec?: {
          containers?: Array<{ name?: string; image?: string }>;
        };
      };
    };
  };
  template?: {
    spec?: {
      containers?: Array<{ name?: string; image?: string }>;
    };
  };
}

interface K8sResource {
  kind?: string;
  metadata?: K8sMetadata;
  spec?: K8sSpec;
}

function getKrsKind(k8sKind: string): "oci" | "job" {
  return k8sKind === "Job" || k8sKind === "CronJob" ? "job" : "oci";
}

function getPrimaryImage(resource: K8sResource): string | undefined {
  const spec = resource.spec;
  if (!spec) return undefined;

  // CronJob wraps template in jobTemplate
  const containers =
    spec.jobTemplate?.spec?.template?.spec?.containers ?? spec.template?.spec?.containers;

  return containers?.[0]?.image;
}

export class K8sTranslator implements Translator {
  async translate(input: string, context: TranslatorContext): Promise<string> {
    // A k8s YAML file may contain multiple documents separated by ---
    const docs = parseAllDocuments(input, YAML_OPTIONS)
      .map((d) => d.toJS() as K8sResource)
      .filter((d): d is K8sResource => !!d && typeof d === "object");

    const workloads = docs.filter((d) => d.kind && WORKLOAD_KINDS.has(d.kind));
    if (workloads.length === 0) {
      return "";
    }

    // One `deploy` per namespace, in the order they first appear: a name is
    // unique only inside its namespace (#4432).
    // One without a name has no unit, so it asks for no `deploy` of its own.
    const named = workloads.filter((w) => w.metadata?.name);
    const byNamespace = new Map<string, K8sResource[]>();
    for (const workload of named.length > 0 ? named : workloads.slice(0, 1)) {
      const namespace = workload.metadata?.namespace ?? "default";
      const group = byNamespace.get(namespace);
      if (group) group.push(workload);
      else byNamespace.set(namespace, [workload]);
    }

    const mapFile = parseMapFile(context.mapFile);
    return [...byNamespace]
      .map(([namespace, group]) => emitDeploy(namespace, group, mapFile, context))
      .join("\n");
  }
}

function emitDeploy(
  namespace: string,
  workloads: readonly K8sResource[],
  mapFile: ReturnType<typeof parseMapFile>,
  context: TranslatorContext,
): string {
  const named = workloads.flatMap((resource) => {
    const name = resource.metadata?.name;
    return name ? [{ resource, name }] : [];
  });
  // Workloads of different kinds can share a name (a Deployment and a CronJob
  // `api`), but units of one `deploy` cannot share an id.
  const ids = reserveIds(
    named.map(({ name }) => name),
    new Set(),
    (id, renamedTo) =>
      context.onWarning?.({ code: "workload-id-renamed", params: { namespace, id, renamedTo } }),
  );

  const lines: string[] = [`deploy ${quoteString(namespace)} {`];
  named.forEach(({ resource, name }, i) => {
    const labels = resource.metadata?.labels ?? {};
    const annotation = labels["karasu/realizes"];
    const realizesResult = resolveRealizes(name, annotation, mapFile);
    const image = getPrimaryImage(resource);
    const krsKind = getKrsKind(resource.kind!);

    lines.push(`  ${krsKind} ${quoteString(ids[i])} {`);
    if (image) lines.push(`    image ${quoteString(image)}`);
    if (resource.kind === "CronJob" && resource.spec?.schedule) {
      lines.push(`    schedule ${quoteString(resource.spec.schedule)}`);
    }
    lines.push(...realizesLines(ids[i], realizesResult, context.onWarning));
    lines.push(`  }`);
  });

  lines.push(`}`);
  return lines.join("\n") + "\n";
}
