export type SimulationStep = { nodeId: string; edgeId: string | null; label: string };
type FlowStatus = "failed" | "active";

// Canvas edits can read back the rendered graph. Replace any previous run's styling.
export function simulationClassName(className?: string, status?: FlowStatus): string {
  const classes = (className ?? "").split(/\s+/).filter(
    (name) => name && name !== "ax-flow-active" && name !== "ax-flow-failed",
  );
  if (status) classes.push(`ax-flow-${status}`);
  return classes.join(" ");
}
type FlowNode = { id: string; data: { type: string; label?: string } };
type FlowEdge = { id?: string; source: string; target: string };

// A representative traversal of the directed design, not a record of real requests.
export function simulationSteps(nodes: readonly FlowNode[], edges: readonly FlowEdge[]): SimulationStep[] {
  const byId = new Map(nodes.map(node => [node.id, node]));
  const queue = nodes.filter(node => node.data.type === 'client').map(node => ({ nodeId: node.id, edgeId: null as string | null }));
  const seen = new Set<string>();
  const steps: SimulationStep[] = [];
  while (queue.length) {
    const current = queue.shift()!;
    const node = byId.get(current.nodeId);
    if (!node || seen.has(node.id)) continue;
    seen.add(node.id);
    steps.push({ ...current, label: node.data.label ?? node.data.type });
    for (const edge of edges) if (edge.source === node.id && !seen.has(edge.target)) queue.push({ nodeId: edge.target, edgeId: edge.id ?? `${edge.source}:${edge.target}` });
  }
  return steps;
}

// Show the client for one second, the first connection for two, and later connections for three.
export function flowDuration(stepCount: number): number {
  return 1000 + (stepCount > 1 ? 2000 : 0) + Math.max(0, stepCount - 2) * 3000;
}
// When a step starts, and how long it shows, on the same clock as flowStepAt.
function stepStartMs(index: number): number {
  if (index <= 0) return 0;
  if (index === 1) return 1000;
  return 3000 + (index - 2) * 3000;
}
function stepLengthMs(index: number): number {
  return index <= 0 ? 1000 : index === 1 ? 2000 : 3000;
}
// A failing step first plays like a working one, for half its usual time, then turns red.
export function failureRevealMs(index: number): number {
  return stepStartMs(index) + stepLengthMs(index) / 2;
}
export function flowStepAt(stepCount: number, elapsedMs: number): number {
  if (stepCount === 0) return -1;
  if (stepCount === 1) return 0;
  if (elapsedMs < 1000) return 0;
  if (elapsedMs < 3000) return 1;
  return Math.min(stepCount - 1, 2 + Math.floor((elapsedMs - 3000) / 3000));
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

export function flowEdgeState(edge: { id: string; source: string }, active: { nodeId: string; edgeId: string | null } | undefined, failedIds: ReadonlySet<string>): FlowStatus | undefined {
  if (active && failedIds.has(active.nodeId) && edge.source === active.nodeId) return "failed";
  if (active?.edgeId === edge.id) return "active";
  return undefined;
}
