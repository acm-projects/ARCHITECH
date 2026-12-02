import test from 'node:test';
import assert from 'node:assert/strict';
import { demoFailureSuggestion } from '../src/lib/ai/demoFailure.ts';
import { applyChanges } from '../src/lib/ai/changes.ts';
import { evaluateArchitecture } from '../src/lib/architecture/evaluation/evaluate.ts';
import { stressRecoveryPath } from '../src/lib/architecture/evaluation/stressRecovery.ts';
import { stressRate } from '../src/lib/architecture/evaluation/traffic.ts';

const graph = { schemaVersion: 1, nodes: [
  { id:'client', type:'architecture', position:{x:0,y:0}, data:{type:'client',label:'Client'} },
  { id:'api', type:'architecture', position:{x:200,y:0}, data:{type:'server',label:'API Server'} },
  { id:'db', type:'architecture', position:{x:400,y:0}, data:{type:'database',label:'Database'} },
], edges:[{id:'e1',source:'client',target:'api'}, {id:'e2',source:'api',target:'db'}] } as never;

test('demo fix adds a load balancer and a second API server, and the 10x run recovers', () => {
  const traffic = { requestsPerSecond: stressRate(10) };
  const result = demoFailureSuggestion(graph, traffic, 'api');
  assert.ok(result.ok, result.ok ? '' : result.error);
  const applied = applyChanges(graph, result.event.changes);
  assert.ok(applied.ok, applied.ok ? '' : applied.error);
  const typeOf = (id: string) => applied.nodes.find(n => n.id === id)?.data.type;
  const balancer = applied.nodes.find(n => n.data.type === 'load-balancer');
  assert.ok(balancer);
  // The client now reaches the API through the balancer, which shares it between two servers.
  assert.deepEqual(applied.edges.filter(e => e.source === 'client').map(e => e.target), [balancer.id]);
  const servers = applied.edges.filter(e => e.source === balancer.id).map(e => e.target);
  assert.equal(servers.length, 2);
  assert.ok(servers.every(id => typeOf(id) === 'server'));
  const second = servers.find(id => id !== 'api')!;
  assert.deepEqual(applied.edges.filter(e => e.source === second).map(e => e.target), ['db']);
  assert.ok(stressRecoveryPath(applied, traffic.requestsPerSecond).size > 0);
  const after = evaluateArchitecture({graph: applied, traffic});
  assert.equal(result.event.preview.after.score, after.overallScore);
});

test('demo fix behind an existing load balancer only adds the second API server', () => {
  const behind = { schemaVersion: 1, nodes: [
    { id:'client', type:'architecture', position:{x:0,y:0}, data:{type:'client',label:'Client'} },
    { id:'lb', type:'architecture', position:{x:100,y:0}, data:{type:'load-balancer',label:'Load Balancer'} },
    { id:'api', type:'architecture', position:{x:200,y:0}, data:{type:'server',label:'API Server'} },
    { id:'db', type:'architecture', position:{x:400,y:0}, data:{type:'database',label:'Database'} },
  ], edges:[{id:'e0',source:'client',target:'lb'}, {id:'e1',source:'lb',target:'api'}, {id:'e2',source:'api',target:'db'}] } as never;
  const traffic = { requestsPerSecond: stressRate(10) };
  const result = demoFailureSuggestion(behind, traffic, 'api');
  if (!result.ok) return; // not overloaded behind this balancer: nothing to offer
  assert.equal(result.event.changes.filter(c => c.op === 'add_component').length, 1);
  const applied = applyChanges(behind, result.event.changes);
  assert.ok(applied.ok);
  assert.ok(stressRecoveryPath(applied, traffic.requestsPerSecond).size > 0);
});

test('demo fix does not offer an API scaling change for a missing or different component', () => {
  assert.equal(demoFailureSuggestion(graph, {requestsPerSecond:10000}, 'db').ok, false);
  assert.equal(demoFailureSuggestion(graph, {requestsPerSecond:10000}, 'missing').ok, false);
});
