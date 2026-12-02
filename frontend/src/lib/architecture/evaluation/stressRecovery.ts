import { createDirectedGraph, reachableFrom, type GraphInput } from "../graph.ts";
import { stressRate } from "./traffic.ts";

// The 10× demo requires a client-facing load balancer to distribute traffic to two servers.
export function stressRecoveryPath(input: GraphInput, requestsPerSecond: number): Set<string> {
  if (requestsPerSecond !== stressRate(10)) return new Set();

  const graph = createDirectedGraph(input);
  const balancers = new Set<string>();
  for (const { source, target } of graph.edges) {
    if (graph.nodes.get(source)?.data.type !== "client") continue;
    const type = graph.nodes.get(target)?.data.type;
    if (type === "server") return new Set();
    if (type !== "load-balancer") continue;
    const servers = [...(graph.outgoing.get(target) ?? [])].filter(
      (id) => graph.nodes.get(id)?.data.type === "server",
    );
    if (servers.length >= 2) balancers.add(target);
  }
  return reachableFrom(graph, balancers);
}
