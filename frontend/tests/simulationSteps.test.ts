import test from 'node:test';
import assert from 'node:assert/strict';
import { failureRevealMs, flowEdgeState, flowIndexWithFailure, flowPlaybackAt, flowStepAt, simulationClassName, simulationSteps } from '../src/lib/architecture/evaluation/simulationSteps.ts';

test('an API failure preserves the green incoming path and leaves the database unvisited', () => {
  const nodes = [
    { id: "client", data: { type: "client" } },
    { id: "api", data: { type: "server" } },
    { id: "db", data: { type: "database" } },
  ];
  const incoming = { id: "incoming", source: "client", target: "api" };
  const outgoing = { id: "outgoing", source: "api", target: "db" };
  const steps = simulationSteps(nodes, [incoming, outgoing]);
  const failed = new Set(["api", "db"]);
  const index = flowIndexWithFailure(steps, failed, 2);
  const visited = new Set(steps.slice(0, index + 1).map(step => step.nodeId));
  assert.deepEqual([...visited], ["client", "api"]);
  assert.equal(flowEdgeState(incoming, steps[index], failed, visited), "active");
  assert.equal(flowEdgeState(outgoing, steps[index], failed, visited), "failed");
});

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

test('each simulation node is shown for 1.2 seconds', async () => {
  const { flowStepAt, flowDuration } = await import('../src/lib/architecture/evaluation/simulationSteps.ts');
  assert.equal(flowDuration(3), 3600);
  assert.equal(flowStepAt(3, 0), 0);
  assert.equal(flowStepAt(3, 1199), 0);
  assert.equal(flowStepAt(3, 1200), 1);
  assert.equal(flowStepAt(3, 2399), 1);
  assert.equal(flowStepAt(3, 2400), 2);
  assert.equal(flowStepAt(3, 3599), 2);
  // Five components share the 4 s cap.
  assert.equal(flowDuration(5), 4000);
  assert.equal(flowDuration(8), 4000);
  assert.equal(flowDuration(1), 1200);
});

test('playback finishes after the last step, or as soon as a failing step turns red', async () => {
  const { flowPlaybackAt } = await import('../src/lib/architecture/evaluation/simulationSteps.ts');
  const steps = [{ nodeId: "client" }, { nodeId: "api" }, { nodeId: "db" }];
  assert.deepEqual(flowPlaybackAt(steps, new Set(), 3599), { index: 2, finished: false });
  assert.deepEqual(flowPlaybackAt(steps, new Set(), 3600), { index: 2, finished: true });
  assert.deepEqual(flowPlaybackAt(steps, new Set(["api"]), 1799), { index: 1, finished: false });
  // Failing at the second step ends when it turns red: half of a full 3.6 s run.
  assert.deepEqual(flowPlaybackAt(steps, new Set(["api"]), 1800), { index: 1, finished: true });
  assert.deepEqual(flowPlaybackAt(steps, new Set(["api"]), 9000), { index: 1, finished: true });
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

test('a failing step plays for half its usual time, turns red, and the run ends there', () => {
  // The second step shows from 1.2 s to 2.4 s, so its overload appears at 1.8 s.
  assert.equal(failureRevealMs(0, 3), 600);
  assert.equal(failureRevealMs(1, 3), 1800);
  assert.equal(failureRevealMs(2, 3), 3000);
  assert.equal(flowStepAt(4, failureRevealMs(1, 4)), 1);
  const steps = [{ nodeId: "client" }, { nodeId: "api" }, { nodeId: "db" }];
  assert.deepEqual(flowPlaybackAt(steps, new Set(["api"]), failureRevealMs(1, 3) - 1), { index: 1, finished: false });
  assert.deepEqual(flowPlaybackAt(steps, new Set(["api"]), failureRevealMs(1, 3)), { index: 1, finished: true });
});

test('failover playback skips the offline API and reaches the shared database through the surviving API', () => {
  const nodes = [
    { id: "client", data: { type: "client" } },
    { id: "lb", data: { type: "load-balancer" } },
    { id: "api1", data: { type: "server" } },
    { id: "api2", data: { type: "server" } },
    { id: "db", data: { type: "database" } },
  ];
  const edges = [
    { id: "client-lb", source: "client", target: "lb" },
    { id: "lb-api1", source: "lb", target: "api1" },
    { id: "lb-api2", source: "lb", target: "api2" },
    { id: "api1-db", source: "api1", target: "db" },
    { id: "api2-db", source: "api2", target: "db" },
  ];
  const steps = simulationSteps(nodes, edges, "api1");
  assert.deepEqual(steps.map(step => [step.nodeId, step.edgeId]), [
    ["client", null], ["lb", "client-lb"], ["api2", "lb-api2"], ["db", "api2-db"],
  ]);
  const visited = new Set(steps.map(step => step.nodeId));
  assert.equal(flowEdgeState(edges[1], undefined, new Set(), visited), undefined);
  assert.equal(flowEdgeState(edges[3], undefined, new Set(), visited), undefined);
  assert.equal(flowEdgeState(edges[4], undefined, new Set(), visited), "active");
});
