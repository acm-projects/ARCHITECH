import { evaluateArchitecture } from "../architecture/evaluation/evaluate.ts";
import { REPLICAS_MAX } from "../architecture/evaluation/capabilities.ts";
import type { GraphDocument } from "../projects/projectPayload.ts";
import { prepareSuggestion, snapshot } from "./architectChat.ts";

// A deterministic explanation for the demo's overloaded API, using the real engine for its preview.
export function demoFailureSuggestion(graph: GraphDocument, traffic: unknown, nodeId: string) {
  const node = graph.nodes.find(item => item.id === nodeId);
  if (!node || node.data.type !== "server") return { ok: false as const, error: "This demo fix is available for an overloaded API server." };
  const before = evaluateArchitecture({ graph, traffic });
  const measured = before.nodes.find(item => item.nodeId === nodeId);
  if (!measured || measured.utilization < 1) return { ok: false as const, error: "The API server is no longer overloaded. Run the simulation again." };
  const replicas = Math.min(REPLICAS_MAX, Math.ceil(measured.instances * measured.utilization / 0.7));
  if (replicas <= measured.instances) return { ok: false as const, error: "The API server cannot be scaled further with this setting." };
  return prepareSuggestion({
    title: `Scale ${node.data.label} to ${replicas} replicas`,
    reason: "More API instances share the request load. This increases capacity and monthly cost.",
    changes: [{ op: "set_setting", node: nodeId, key: "replicas", value: replicas }],
  }, graph, traffic, snapshot(before), "demo-api-fix");
}
