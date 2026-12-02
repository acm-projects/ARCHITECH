export type SimulationStep = { nodeId: string; edgeId: string | null; label: string };
type FlowStatus = "failed" | "active" | "offline";

// Canvas edits can read back the rendered graph. Replace any previous run's styling.
export function simulationClassName(className?: string, status?: FlowStatus): string {
  const classes = (className ?? "").split(/\s+/).filter(
    (name) => name && name !== "ax-flow-active" && name !== "ax-flow-failed" && name !== "ax-flow-offline",
  );
  if (status) classes.push(`ax-flow-${status}`);
  return classes.join(" ");
}
type FlowNode = { id: string; data: { type: string; label?: string } };
type FlowEdge = { id?: string; source: string; target: string };

// A representative traversal of the directed design, not a record of real requests.
export function simulationSteps(nodes: readonly FlowNode[], edges: readonly FlowEdge[], offlineNodeId?: string): SimulationStep[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const queue = nodes.filter(node => node.data.type === 'client').map(node => ({ nodeId: node.id, edgeId: null as string | null }));
  const seen = new Set<string>();
  const steps: SimulationStep[] = [];
  while (queue.length) {
    const current = queue.shift()!;
    const node = byId.get(current.nodeId);
    if (!node || node.id === offlineNodeId || seen.has(node.id)) continue;
    seen.add(node.id);
    steps.push({ ...current, label: node.data.label ?? node.data.type });
    for (const edge of edges) if (edge.source === node.id && !seen.has(edge.target)) queue.push({ nodeId: edge.target, edgeId: edge.id ?? `${edge.source}:${edge.target}` });
  }
  return steps;
}

// Each component lights up for 1.2 s, and a whole run never takes more than 4 s: a three-part
// design plays in 3.6 s, and bigger designs give each component a shorter turn.
const STEP_MAX_MS = 1_200;
const RUN_MAX_MS = 4_000;

export function stepDuration(stepCount: number): number {
  return stepCount <= 0 ? STEP_MAX_MS : Math.min(STEP_MAX_MS, RUN_MAX_MS / stepCount);
}
export function flowDuration(stepCount: number): number {
  return stepCount * stepDuration(stepCount);
}
// A failing step first plays like a working one, for half its usual time, then turns red.
export function failureRevealMs(index: number, stepCount: number): number {
  const step = stepDuration(stepCount);
  return Math.max(0, index) * step + step / 2;
}
export function flowStepAt(stepCount: number, elapsedMs: number): number {
  return Math.min(stepCount - 1, Math.floor(Math.max(0, elapsedMs) / stepDuration(stepCount)));
}


// A component is overloaded only once the evaluator marks it saturated.
export function failedFlowNodeIds(bottlenecks: readonly { nodeId: string; state: string }[]): Set<string> {
  return new Set(bottlenecks.filter(item => item.state === "saturated").map(item => item.nodeId));
}

// Never advance past the first overloaded component in this traversal.
export function flowIndexWithFailure(steps: readonly { nodeId: string }[], failedIds: ReadonlySet<string>, index: number): number {
  const failure = steps.findIndex(step => failedIds.has(step.nodeId));
  return failure < 0 ? index : Math.min(index, failure);
}

export function flowPlaybackAt(steps: readonly { nodeId: string }[], failedIds: ReadonlySet<string>, elapsedMs: number) {
  const index = flowIndexWithFailure(steps, failedIds, flowStepAt(steps.length, elapsedMs));
  const failed = index >= 0 && failedIds.has(steps[index].nodeId);
  const terminal = index === steps.length - 1 || failed;
  // A run that fails ends the moment the overloaded component turns red, so it is visibly
  // shorter than a run that gets through: failing at the second step takes half the time.
  const end = failed ? failureRevealMs(index, steps.length) : (index + 1) * stepDuration(steps.length);
  return { index, finished: terminal && elapsedMs >= end };
}

export function flowEdgeState(
  edge: { id: string; source: string; target?: string },
  active: { nodeId: string; edgeId: string | null } | undefined,
  failedIds: ReadonlySet<string>,
  visitedIds?: ReadonlySet<string>,
): FlowStatus | undefined {
  if (active && failedIds.has(active.nodeId) && edge.source === active.nodeId) return "failed";
  if (active?.edgeId === edge.id) return "active";
  if (edge.target && visitedIds?.has(edge.source) && visitedIds.has(edge.target)) return "active";
  return undefined;
}
