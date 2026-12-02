import { evaluateArchitecture } from "../architecture/evaluation/evaluate.ts";
import type { GraphDocument } from "../projects/projectPayload.ts";
import type { Change } from "./changes.ts";
import { prepareSuggestion, snapshot } from "./architectChat.ts";

// A deterministic explanation for the demo's overloaded API, using the real engine for its preview.
// The fix puts a load balancer in front of the API server and adds a second API server beside it,
// set up and connected like the first: the shape the 10x recovery check looks for (a client-facing
// load balancer sharing traffic between two servers).
export function demoFailureSuggestion(graph: GraphDocument, traffic: unknown, nodeId: string) {
  const node = graph.nodes.find(item => item.id === nodeId);
  if (!node || node.data.type !== "server") return { ok: false as const, error: "This demo fix is available for an overloaded API server." };
  const before = evaluateArchitecture({ graph, traffic });
  const measured = before.nodes.find(item => item.nodeId === nodeId);
  if (!measured || measured.utilization < 1) return { ok: false as const, error: "The API server is no longer overloaded. Run the simulation again." };

  const typeOf = (id: string) => graph.nodes.find(item => item.id === id)?.data.type;
  const incoming = graph.edges.filter(edge => edge.target === nodeId).map(edge => edge.source);
  const outgoing = graph.edges.filter(edge => edge.source === nodeId).map(edge => edge.target);
  const settings = Object.fromEntries(
    Object.entries(node.data.properties ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === "number"),
  );

  const changes: Change[] = [];
  let balancer = incoming.find(id => typeOf(id) === "load-balancer");
  if (!balancer) {
    balancer = "new-load-balancer";
    // Two instances, so the balancer itself is not a new single point of failure.
    changes.push({ op: "add_component", ref: balancer, type: "load-balancer", settings: { replicas: 2 } });
    for (const source of incoming) {
      changes.push({ op: "disconnect", from: source, to: nodeId }, { op: "connect", from: source, to: balancer });
    }
    changes.push({ op: "connect", from: balancer, to: nodeId });
  }
  changes.push({
    op: "add_component",
    ref: "new-api-server",
    type: "server",
    label: `${node.data.label} 2`,
    ...(node.data.implementation ? { implementation: node.data.implementation } : {}),
    ...(Object.keys(settings).length > 0 ? { settings } : {}),
  });
  changes.push({ op: "connect", from: balancer, to: "new-api-server" });
  for (const target of outgoing) changes.push({ op: "connect", from: "new-api-server", to: target });

  return prepareSuggestion({
    title: incoming.some(id => typeOf(id) === "load-balancer")
      ? `Add a second ${node.data.label}`
      : `Add a load balancer and a second ${node.data.label}`,
    reason: "A load balancer splits requests between two API servers, so neither one is overloaded. This adds capacity and monthly cost.",
    changes,
  }, graph, traffic, snapshot(before), "demo-api-fix");
}
