import { evaluateArchitecture } from "../architecture/evaluation/evaluate.ts";
import { REPLICAS_MAX } from "../architecture/evaluation/capabilities.ts";
import { stressDemoIngress } from "../architecture/evaluation/stressRecovery.ts";
import { sanitizeTraffic } from "../architecture/evaluation/traffic.ts";
import { createDirectedGraph, reachableFrom } from "../architecture/graph.ts";
import type { GraphDocument } from "../projects/projectPayload.ts";
import { prepareSuggestion, snapshot } from "./architectChat.ts";
import type { Change } from "./changes.ts";

// A deterministic explanation for the demo's overloaded API, using the real engine for its preview.
export function demoFailureSuggestion(graph: GraphDocument, traffic: unknown, nodeId: string, stressRecovery = true) {
  const node = graph.nodes.find(item => item.id === nodeId);
  if (!node || node.data.type !== "server") return { ok: false as const, error: "This demo fix is available for an overloaded API server." };
  const ingress = stressRecovery ? stressDemoIngress(graph, sanitizeTraffic(traffic).traffic.requestsPerSecond) : undefined;
  const demo = ingress?.unbalancedServers.has(nodeId) === true;
  const evaluationOptions = { stressRecovery: demo };
  const before = evaluateArchitecture({ graph, traffic }, evaluationOptions);
  const measured = before.nodes.find(item => item.nodeId === nodeId);
  if (!measured || measured.utilization < 1) return { ok: false as const, error: "The API server is no longer overloaded. Run the simulation again." };
  if (demo) {
    const clients = new Set(graph.nodes.filter(item => item.data.type === "client").map(item => item.id));
    const sources = new Set(graph.edges.filter(edge => edge.target === nodeId && clients.has(edge.source)).map(edge => edge.source));
    const topology = createDirectedGraph(graph);
    const directDatabase = [...(topology.outgoing.get(nodeId) ?? [])]
      .find(id => topology.nodes.get(id)?.data.type === "database");
    const existingDatabase = directDatabase ?? [...reachableFrom(topology, [nodeId])]
      .find(id => topology.nodes.get(id)?.data.type === "database");
    const database = existingDatabase ?? "new-database";
    const existingBalancer = ingress?.partialBalancers.get(nodeId);
    const balancer = existingBalancer ?? "new-load-balancer";
    const server = "new-api-server";
    const changes: Change[] = [];
    if (!existingBalancer) changes.push({ op: "add_component", ref: balancer, type: "load-balancer" });
    changes.push({ op: "add_component", ref: server, type: "server", label: "API Server 2", implementation: node.data.implementation });
    if (!existingDatabase) changes.push({ op: "add_component", ref: database, type: "database" });
    for (const from of sources) {
      changes.push({ op: "disconnect", from, to: nodeId }, { op: "connect", from, to: balancer });
    }
    changes.push(
      { op: "connect", from: balancer, to: nodeId },
      { op: "connect", from: balancer, to: server },
      { op: "connect", from: server, to: database },
    );
    if (!directDatabase) changes.push({ op: "connect", from: nodeId, to: database });
    return prepareSuggestion({
      title: existingBalancer ? "Add a second API server" : "Add a load balancer and a second API server",
      reason: "Route client traffic through a load balancer to two API servers that use the same database. Run again to verify the fix at 10×.",
      changes,
    }, graph, traffic, snapshot(before), "demo-load-balancer-fix", undefined, evaluationOptions);
  }
  const replicas = Math.min(REPLICAS_MAX, Math.ceil(measured.instances * measured.utilization / 0.7));
  if (replicas <= measured.instances) return { ok: false as const, error: "The API server cannot be scaled further with this setting." };
  return prepareSuggestion({
    title: `Scale ${node.data.label} to ${replicas} replicas`,
    reason: "More API instances share the request load. This increases capacity and monthly cost.",
    changes: [{ op: "set_setting", node: nodeId, key: "replicas", value: replicas }],
  }, graph, traffic, snapshot(before), "demo-api-fix");
}
