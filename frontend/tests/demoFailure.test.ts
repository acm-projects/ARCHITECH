import test from 'node:test';
import assert from 'node:assert/strict';
import { demoFailureSuggestion } from '../src/lib/ai/demoFailure.ts';
import { applyChanges } from '../src/lib/ai/changes.ts';
import { evaluateArchitecture } from '../src/lib/architecture/evaluation/evaluate.ts';

const graph = { schemaVersion: 1, nodes: [
  { id:'client', type:'architecture', position:{x:0,y:0}, data:{type:'client',label:'Client'} },
  { id:'api', type:'architecture', position:{x:200,y:0}, data:{type:'server',label:'API Server'} },
  { id:'db', type:'architecture', position:{x:400,y:0}, data:{type:'database',label:'Database'} },
], edges:[{id:'e1',source:'client',target:'api'}, {id:'e2',source:'api',target:'db'}] } as never;

test('demo fix uses actual evaluation and scales the overloaded API when applied', () => {
  const traffic = { requestsPerSecond: 10000 };
  const result = demoFailureSuggestion(graph, traffic, 'api');
  assert.ok(result.ok, result.ok ? '' : result.error);
  const applied = applyChanges(graph, result.event.changes);
  assert.ok(applied.ok);
  const before = evaluateArchitecture({graph, traffic});
  const after = evaluateArchitecture({graph: applied, traffic});
  assert.ok(after.nodes.find(n => n.nodeId === 'api')!.utilization < before.nodes.find(n => n.nodeId === 'api')!.utilization);
  assert.equal(result.event.preview.after.score, after.overallScore);
});

test('demo fix does not offer an API scaling change for a missing or different component', () => {
  assert.equal(demoFailureSuggestion(graph, {requestsPerSecond:10000}, 'db').ok, false);
  assert.equal(demoFailureSuggestion(graph, {requestsPerSecond:10000}, 'missing').ok, false);
});
