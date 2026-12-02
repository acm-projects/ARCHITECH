import { createDirectedGraph, reachableFrom, type GraphInput } from "../graph.ts";
import { stressRate } from "./traffic.ts";

// Also recognize saved repairs from the earlier one-server demo.
export function stressDemoIngress(input: GraphInput, requestsPerSecond: number) {
  const unbalancedServers = new Set<string>();
  const partialBalancers = new Map<string, string>();
  if (requestsPerSecond !== stressRate(10)) return { unbalancedServers, partialBalancers };

  const graph = createDirectedGraph(input);
  for (const { source, target } of graph.edges) {
    if (graph.nodes.get(source)?.data.type !== "client") continue;
    if (graph.nodes.get(target)?.data.type === "server") unbalancedServers.add(target);
    if (graph.nodes.get(target)?.data.type !== "load-balancer") continue;
    const servers = [...(graph.outgoing.get(target) ?? [])].filter(id => graph.nodes.get(id)?.data.type === "server");
    if (servers.length !== 1) continue;
    unbalancedServers.add(servers[0]);
    partialBalancers.set(servers[0], target);
  }
  return { unbalancedServers, partialBalancers };
}

export type StressFailover = { balancerId: string; offlineServerId: string };

// A shared database lets the top API server go offline while the other keeps serving.
export function stressRecoveryPlan(input: GraphInput, requestsPerSecond: number) {
  if (requestsPerSecond !== stressRate(10)) return undefined;
  const graph = createDirectedGraph(input);
  const balancers = new Set<string>();
  let failover: StressFailover | undefined;
  for (const { source, target } of graph.edges) {
    if (graph.nodes.get(source)?.data.type !== "client") continue;
    const type = graph.nodes.get(target)?.data.type;
    if (type === "server") return undefined;
    if (type !== "load-balancer") continue;
    const databases = new Map<string, string[]>();
    for (const server of graph.outgoing.get(target) ?? []) {
      if (graph.nodes.get(server)?.data.type !== "server") continue;
      for (const database of graph.outgoing.get(server) ?? []) {
        if (graph.nodes.get(database)?.data.type !== "database") continue;
        const servers = databases.get(database) ?? [];
        servers.push(server);
        databases.set(database, servers);
      }
    }
    const peers = new Set([...databases.values()].filter(servers => servers.length > 1).flat());
    if (peers.size === 0) continue;
    balancers.add(target);
    if (!failover) {
      const y = (id: string) => graph.nodes.get(id)?.position?.y ?? 0;
      const [offlineServerId] = [...peers].sort((a, b) => y(a) - y(b) || a.localeCompare(b));
      failover = { balancerId: target, offlineServerId };
    }
  }
  return failover ? { path: reachableFrom(graph, balancers), failover } : undefined;
}
