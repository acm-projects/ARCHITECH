import test from 'node:test';
import assert from 'node:assert/strict';
import { demoFailureSuggestion } from '../src/lib/ai/demoFailure.ts';
import { applyChanges } from '../src/lib/ai/changes.ts';
import { evaluateArchitecture } from '../src/lib/architecture/evaluation/evaluate.ts';

const graph: import("../src/lib/projects/projectPayload.ts").GraphDocument = { schemaVersion: 1, nodes: [
  { id:'client', type:'architecture', position:{x:0,y:0}, data:{type:'client',label:'Client'} },
  { id:'api', type:'architecture', position:{x:200,y:0}, data:{type:'server',label:'API Server'} },
  { id:'db', type:'architecture', position:{x:400,y:0}, data:{type:'database',label:'Database'} },
], edges:[{id:'e1',source:'client',target:'api'}, {id:'e2',source:'api',target:'db'}] };

test('Archie adds a load balancer and a second API server sharing the existing database', () => {
  const traffic = { requestsPerSecond: 10000 };
  const result = demoFailureSuggestion(graph, traffic, 'api');
  assert.ok(result.ok, result.ok ? '' : result.error);
  const applied = applyChanges(graph, result.event.changes);
  assert.ok(applied.ok);
  const balancer = applied.nodes.find(node => node.data.type === "load-balancer");
  assert.ok(balancer);
  const servers = applied.nodes.filter(node => node.data.type === "server");
  assert.equal(servers.length, 2);
  assert.deepEqual(applied.nodes.filter(node => node.data.type === "database").map(node => node.id), ["db"]);
  assert.ok(applied.edges.some(edge => edge.source === "client" && edge.target === balancer.id));
  for (const server of servers) {
    assert.ok(applied.edges.some(edge => edge.source === balancer.id && edge.target === server.id));
    assert.ok(applied.edges.some(edge => edge.source === server.id && edge.target === "db"));
    assert.ok(!applied.edges.some(edge => edge.source === "client" && edge.target === server.id));
  }
  const after = evaluateArchitecture({graph: applied, traffic}, {stressRecovery: true});
  assert.equal(after.metrics.effectiveRps, 10000);
  assert.deepEqual(after.bottlenecks, []);
  assert.equal(result.event.preview.after.score, after.overallScore);
});

test('demo fix does not offer an API scaling change for a missing or different component', () => {
  assert.equal(demoFailureSuggestion(graph, {requestsPerSecond:10000}, 'db').ok, false);
  assert.equal(demoFailureSuggestion(graph, {requestsPerSecond:10000}, 'missing').ok, false);
});

test('Archie completes a saved one-server repair without adding a second load balancer', () => {
  const partial: typeof graph = {
    ...graph,
    nodes: [...graph.nodes, {
      id: "lb", type: "architecture", position: { x: 100, y: 0 },
      data: { type: "load-balancer", label: "Load Balancer" },
    }],
    edges: [
      { id: "client-lb", source: "client", target: "lb" },
      { id: "lb-api", source: "lb", target: "api" },
      graph.edges[1]!,
    ],
  };
  const result = demoFailureSuggestion(partial, { requestsPerSecond: 10000 }, "api");
  if (!result.ok) assert.fail(result.error);
  const applied = applyChanges(partial, result.event.changes);
  assert.ok(applied.ok);
  assert.equal(applied.nodes.filter(node => node.data.type === "load-balancer").length, 1);
  assert.equal(applied.nodes.filter(node => node.data.type === "server").length, 2);
  const after = evaluateArchitecture({ graph: applied, traffic: { requestsPerSecond: 10000 } }, { stressRecovery: true });
  assert.equal(after.metrics.effectiveRps, 10000);
});
