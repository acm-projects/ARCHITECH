import assert from "node:assert/strict";
import test from "node:test";

import type { Change } from "../src/lib/ai/changes.ts";
import {
  availabilityChange,
  capacityChange,
  costChange,
  describeChanges,
  formatAvailability,
  latencyChange,
  previewClassName,
  previewSuggestion,
  scoreChange,
} from "../src/lib/ai/suggestionPreview.ts";
import { suggestionsFromText } from "../src/lib/ai/textSuggestions.ts";

// What a fix's card lists and what "Show on canvas" draws, for the fix Archie offers on Kutt.

const node = (id: string, type: string, label: string, implementation?: string, x = 0) => ({
  id, type: "architecture", position: { x, y: 0 }, data: { type, label, ...(implementation ? { implementation } : {}) },
}) as never as { id: string; position: { x: number; y: number }; data: { type: never; label: string; implementation?: string } };

const kutt = () => {
  const nodes = [
    node("client", "client", "Users"),
    node("server", "server", "Server", "nodejs-express", 240),
    node("postgres", "database", "PostgreSQL", "postgresql", 480),
    node("mysql", "database", "MySQL", "mysql", 480),
    node("sqlite", "database", "SQLite", "sqlite", 480),
    node("redis", "cache", "Redis", "redis", 480),
    node("queue", "queue", "Job queue (Redis)", "bullmq-queue", 480),
    node("auth", "auth", "Passport.js / JWT (in-app)", "passport-jwt", 480),
  ];
  const edges = [
    { id: "client-server", source: "client", target: "server" },
    ...["postgres", "mysql", "sqlite", "redis", "queue", "auth"].map((target) => ({ id: `server-${target}`, source: "server", target })),
  ];
  return { nodes, edges };
};

test("the card lists the Kutt fix one line per change, connections from one component together", () => {
  const design = kutt();
  const [fix] = suggestionsFromText("run a second server", design as never);
  assert.ok(fix);
  const lines = describeChanges(fix.changes, design.nodes);
  assert.deepEqual(lines.map((line) => `${line.sign} ${line.text}`), [
    "+ Server 2 · Node.js (Express)",
    "+ Users → Server 2",
    "+ Server 2 → PostgreSQL, MySQL, SQLite, +3",
  ]);
  // The shortened line keeps every name for its tooltip.
  assert.equal(lines[2].title, "Server 2 → PostgreSQL, MySQL, SQLite, Redis, Job queue (Redis), Passport.js / JWT (in-app)");
  assert.equal(lines[1].title, undefined);
});

test("removals, settings and technology changes read as their own lines", () => {
  const design = kutt();
  const changes: Change[] = [
    { op: "disconnect", from: "server", to: "sqlite" },
    { op: "remove_component", node: "sqlite" },
    { op: "set_setting", node: "postgres", key: "replicas", value: 2 },
    { op: "set_setting", node: "redis", key: "capacity", value: null },
    { op: "set_technology", node: "mysql", implementation: "mariadb" },
  ];
  const text = describeChanges(changes, design.nodes).map((line) => `${line.sign} ${line.text}`);
  assert.equal(text[0], "− Server → SQLite");
  assert.equal(text[1], "− SQLite");
  assert.match(text[2], /^~ PostgreSQL · .*replica.* → 2$/);
  assert.match(text[3], /^~ Redis · .* back to default$/);
  assert.match(text[4], /^~ MySQL → MariaDB/);
});

test("each number says how far it moved, so the direction reads without color", () => {
  assert.equal(capacityChange(2500, 5000), "×2");
  assert.equal(capacityChange(2500, 3000), "+20%");
  assert.equal(capacityChange(2500, 2000), "−20%");
  assert.equal(capacityChange(null, 5000), null);
  assert.equal(capacityChange(2500, 2500), null);
  assert.equal(latencyChange(46, 26.5), "−19.5 ms");
  assert.equal(costChange(297, 339), "+$42/mo");
  assert.equal(costChange(1339, 297), "−$1,042/mo");
  assert.equal(scoreChange(87, 95), "+8");
  assert.equal(availabilityChange(99.89, 99.95), "+0.06 pts");
  // The engine keeps three decimals: 100 there is "more than 99.999", never "always up".
  assert.equal(formatAvailability(100), "> 99.999%");
  assert.equal(formatAvailability(99.89), "99.89%");
  assert.equal(availabilityChange(99.89, 100), null);
});

test("the canvas preview is exactly what Apply does, and nothing when it no longer fits", () => {
  const design = kutt();
  const [fix] = suggestionsFromText("run a second server", design as never);
  const preview = previewSuggestion(design, fix!.changes);
  assert.ok(preview);
  assert.deepEqual(preview.addedNodes.map((added) => [added.id, added.label, added.technology]), [["server-1", "Server 2", "Node.js (Express)"]]);
  // Placed one column right of what feeds it, as Apply places it.
  assert.equal(preview.addedNodes[0].x, 240);
  assert.equal(preview.addedEdges.length, 7);
  assert.ok(preview.addedEdges.every((edge) => edge.source === "server-1" || edge.target === "server-1"));
  assert.equal(preview.removedNodeIds.size + preview.removedEdgeIds.size + preview.changedNodeIds.size, 0);

  const removal = previewSuggestion(design, [
    { op: "remove_component", node: "sqlite" },
    { op: "set_setting", node: "postgres", key: "replicas", value: 2 },
  ]);
  assert.deepEqual([...removal!.removedNodeIds], ["sqlite"]);
  assert.deepEqual([...removal!.removedEdgeIds], ["server-sqlite"]);
  assert.deepEqual([...removal!.changedNodeIds], ["postgres"]);

  assert.equal(previewSuggestion(design, [{ op: "remove_component", node: "gone" }]), null);
});

test("a preview class replaces the last one and leaves the run's classes alone", () => {
  assert.equal(previewClassName("ax-flow-active ax-preview-removed", "changed"), "ax-flow-active ax-preview-changed");
  assert.equal(previewClassName("ax-flow-active ax-preview-changed", undefined), "ax-flow-active");
  assert.equal(previewClassName(undefined, undefined), "");
});
