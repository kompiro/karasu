/** What a deploy container's frame says about the logical node it realizes. */
export interface RealizedNode {
  /**
   * The bare id of the node a deploy container realizes (#2818), carried from
   * `DeployContainer.nodeId` and so set only when that id names this
   * container's nodes and nothing else. The renderer emits it as
   * `data-realized-node-id`, which is what a viewer matches a node id against:
   * the container's own `id` is its identity and can be spelled in a way the
   * node id space has no word for (a qualified path, a quoted segment), so a
   * consumer must not decode it back into a node id. Deploy-only — the system
   * view's expanded frame keeps its own node in `ContainerRect.nodeId`, and the two
   * never share a field because the container renderer is shared.
   */
  realizedNodeId?: string;
  /**
   * The full path of the one node a deploy container realizes (#2935), from
   * `DeployContainer.nodePath`. Emitted as `data-realized-node-path`, spelled
   * like that node's `data-node-path`. Apart from `ContainerRect.path`, which names the
   * node a frame *is* and takes its style.
   */
  realizedNodePath?: readonly string[];
  /**
   * `DeployContainer.describedBy`: the node a deploy container's frame takes its
   * style from, as it takes its label from it (#4505). `null` on a deploy container
   * no node describes, which has the default style. Unset on every other frame, which
   * takes its style by `ContainerRect.path` or `id`.
   */
  describedBy?: readonly string[] | null;
}
