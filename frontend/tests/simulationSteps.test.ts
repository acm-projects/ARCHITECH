import test from 'node:test';
import assert from 'node:assert/strict';
import { failureRevealMs, flowStepAt, simulationClassName, simulationSteps } from '../src/lib/architecture/evaluation/simulationSteps.ts';

test('the current run replaces flow colors carried over from canvas edits', () => {
  assert.equal(simulationClassName('custom ax-flow-failed', 'active'), 'custom ax-flow-active');
  assert.equal(simulationClassName('ax-flow-active custom ax-flow-failed'), 'custom');
  assert.equal(simulationClassName('ax-flow-active', 'failed'), 'ax-flow-failed');
});

test('simulation follows reachable directed connections without repeating cycles or disconnected components', () => {
  const nodes = [{id:'client', data:{type:'client', label:'Client'}}, {id:'api', data:{type:'server', label:'API Server'}}, {id:'db', data:{type:'database', label:'Database'}}, {id:'other', data:{type:'cache', label:'Cache'}}];
  const edges = [{id:'a',source:'client',target:'api'}, {id:'b',source:'api',target:'db'}, {id:'c',source:'db',target:'api'}];
  assert.deepEqual(simulationSteps(nodes, edges).map(s => [s.nodeId,s.edgeId]), [['client',null],['api','a'],['db','b']]);
});

test('starts at the client, then shows the first connection for two seconds and later ones for three', async () => {
  const { flowStepAt, flowDuration } = await import('../src/lib/architecture/evaluation/simulationSteps.ts');
  assert.equal(flowDuration(3), 6000);
  assert.equal(flowStepAt(3, 0), 0);
  assert.equal(flowStepAt(3, 999), 0);
  assert.equal(flowStepAt(3, 1000), 1);
  assert.equal(flowStepAt(3, 2999), 1);
  assert.equal(flowStepAt(3, 3000), 2);
  assert.equal(flowStepAt(3, 5999), 2);
  assert.equal(flowDuration(4), 9000);
  assert.equal(flowDuration(1), 1000);
});

test('only saturated components are marked as failed, not healthy or near-capacity components', async () => {
  const { failedFlowNodeIds } = await import('../src/lib/architecture/evaluation/simulationSteps.ts');
  assert.deepEqual([...failedFlowNodeIds([{ nodeId: 'api', state: 'saturated' }, { nodeId: 'cache', state: 'near-capacity' }])], ['api']);
  assert.deepEqual([...failedFlowNodeIds([])], []);
});

test('the flow stops at the first overloaded component and never advances downstream', async () => {
  const { flowIndexWithFailure } = await import('../src/lib/architecture/evaluation/simulationSteps.ts');
  const steps = [{nodeId:'client'}, {nodeId:'api'}, {nodeId:'db'}, {nodeId:'cache'}];
  assert.equal(flowIndexWithFailure(steps, new Set(['api']), 0), 0);
  assert.equal(flowIndexWithFailure(steps, new Set(['api']), 3), 1);
  assert.equal(flowIndexWithFailure(steps, new Set(['db','api']), 3), 1);
  assert.equal(flowIndexWithFailure(steps, new Set(), 3), 3);
});

test('only outgoing connections from the active overloaded component are marked failed', async () => {
  const { flowEdgeState } = await import('../src/lib/architecture/evaluation/simulationSteps.ts');
  const failed = new Set(['api']);
  const step = {nodeId:'api',edgeId:'incoming'};
  assert.equal(flowEdgeState({id:'to-db',source:'api'}, step, failed), 'failed');
  assert.equal(flowEdgeState({id:'to-cache',source:'api'}, step, failed), 'failed');
  assert.equal(flowEdgeState({id:'incoming',source:'client'}, step, failed), 'active');
  assert.equal(flowEdgeState({id:'other',source:'db'}, step, failed), undefined);
});

test('a failing step plays for half its usual time before it turns red', () => {
  // The second step normally shows from 1s to 3s, so its overload appears at 2s.
  assert.equal(failureRevealMs(1), 2000);
  assert.equal(flowStepAt(4, failureRevealMs(1)), 1);
  // Later steps show for 3s each.
  assert.equal(failureRevealMs(2), 4500);
  assert.equal(failureRevealMs(0), 500);
});
