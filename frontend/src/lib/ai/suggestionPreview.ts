import { COMPONENT_TYPES, implementationById } from "../architecture/componentLibrary.ts";
import { getPropertyDefinition } from "../architecture/componentProperties.ts";
import type { ArchitectureNodeType, NodeProperties } from "../architecture/types.ts";
import { applyChanges, type Change } from "./changes.ts";

// What a suggested fix does, read off its changes: the lines its card lists, the numbers it
// moves, and the components and connections the canvas shows while it is previewed. Built with
// applyChanges, the function Apply uses, so the preview is what Apply does.

type NodeShape = {
  id: string;
  position: { x: number; y: number };
  data: { type: ArchitectureNodeType; label: string; implementation?: string; properties?: NodeProperties };
};
type EdgeShape = { id: string; source: string; target: string };

// ---- The card's change list ----

export type ChangeLine = {
  // "+" adds, "−" removes, "~" changes something that stays.
  sign: "+" | "−" | "~";
  text: string;
  // Every name, when the line shortens a long list.
  title?: string;
};

const TYPE_LABEL = new Map(COMPONENT_TYPES.map((type) => [type.name, type.label]));
// A connection line names this many components at most, then "+N".
const MAX_NAMES = 3;

export function describeChanges(changes: readonly Change[], nodes: readonly Pick<NodeShape, "id" | "data">[]): ChangeLine[] {
  const added = new Map<string, string>();
  const nameOf = (id: string) => added.get(id) ?? nodes.find((node) => node.id === id)?.data.label ?? id;
  const lines: ChangeLine[] = [];
  // Connections from one component share a line: "+ Server 2 → PostgreSQL, Redis, +4".
  const links = new Map<string, ChangeLine & { from: string; to: string[] }>();
  const link = (sign: "+" | "−", from: string, to: string) => {
    const key = `${sign}${from}`;
    const line = links.get(key);
    if (line) line.to.push(nameOf(to));
    else {
      const next = { sign, text: "", from: nameOf(from), to: [nameOf(to)] };
      links.set(key, next);
      lines.push(next);
    }
  };
  for (const change of changes) {
    switch (change.op) {
      case "add_component": {
        const label = change.label ?? TYPE_LABEL.get(change.type) ?? change.type;
        added.set(change.ref, label);
        const technology = change.implementation ? implementationById(change.implementation)?.name : undefined;
        lines.push({ sign: "+", text: technology && technology !== label ? `${label} · ${technology}` : label });
        break;
      }
      case "remove_component":
        lines.push({ sign: "−", text: nameOf(change.node) });
        break;
      case "connect":
        link("+", change.from, change.to);
        break;
      case "disconnect":
        link("−", change.from, change.to);
        break;
      case "set_setting": {
        const node = nodes.find((candidate) => candidate.id === change.node);
        const setting = (node && getPropertyDefinition(node.data.type, change.key, node.data.implementation)?.label.toLowerCase()) ?? change.key;
        lines.push({ sign: "~", text: `${nameOf(change.node)} · ${setting} ${change.value === null ? "back to default" : `→ ${change.value}`}` });
        break;
      }
      case "set_technology":
        lines.push({ sign: "~", text: `${nameOf(change.node)} → ${implementationById(change.implementation)?.name ?? change.implementation}` });
        break;
    }
  }
  return lines.map((line) => {
    if (!("to" in line)) return line;
    const { sign, from, to } = line as ChangeLine & { from: string; to: string[] };
    const long = to.length > MAX_NAMES + 1;
    const shown = long ? [...to.slice(0, MAX_NAMES), `+${to.length - MAX_NAMES}`] : to;
    return { sign, text: `${from} → ${shown.join(", ")}`, ...(long ? { title: `${from} → ${to.join(", ")}` } : {}) };
  });
}

// ---- The numbers it moves ----

const trim = (value: number, digits: number) => String(Number(value.toFixed(digits)));
const signed = (value: number, text: string) => `${value > 0 ? "+" : "−"}${text}`;

// The engine keeps availability to three decimals: 100 there means "more than 99.999", never
// "never down", since no component is up all the time.
export const formatAvailability = (percent: number) => (percent >= 100 ? "> 99.999%" : `${trim(percent, 3)}%`);

// How far a number moved, in words a reader can compare: "×2" for capacity that doubles,
// "−20 ms", "+$42/mo". Null when it did not move or cannot be compared.
export function capacityChange(before: number | null, after: number | null): string | null {
  if (before === after || before === null || after === null || before <= 0) return null;
  const ratio = after / before;
  if (ratio >= 1.5) return `×${trim(ratio, 1)}`;
  return signed(after - before, `${Math.round(Math.abs((ratio - 1) * 100))}%`);
}
export const latencyChange = (before: number, after: number) => (before === after ? null : signed(after - before, `${trim(Math.abs(after - before), 1)} ms`));
export const costChange = (before: number, after: number) => (before === after ? null : signed(after - before, `$${Math.round(Math.abs(after - before)).toLocaleString("en-US")}/mo`));
export const scoreChange = (before: number, after: number) => (before === after ? null : signed(after - before, String(Math.abs(after - before))));
export function availabilityChange(before: number, after: number): string | null {
  // Past 99.999 the size of the difference is not known; "99.89% → > 99.999%" already says it.
  if (before === after || after >= 100 || before >= 100) return null;
  return signed(after - before, `${trim(Math.abs(after - before), 3)} pts`);
}

// ---- The canvas preview ----

export type DesignPreview = {
  // Components the fix adds, where Apply puts them.
  addedNodes: { id: string; label: string; technology?: string; x: number; y: number }[];
  // New connections, between any two components, existing or added.
  addedEdges: { id: string; source: string; target: string }[];
  removedNodeIds: ReadonlySet<string>;
  removedEdgeIds: ReadonlySet<string>;
  // Components that stay but get a new setting or technology.
  changedNodeIds: ReadonlySet<string>;
};

// Null when the changes no longer fit the design (Apply would refuse them too).
export function previewSuggestion<N extends NodeShape, E extends EdgeShape>(
  design: { nodes: readonly N[]; edges: readonly E[] },
  changes: readonly Change[],
): DesignPreview | null {
  const result = applyChanges(design, changes);
  if (!result.ok) return null;
  const before = new Set(design.nodes.map((node) => node.id));
  const after = new Set(result.nodes.map((node) => node.id));
  const linkKey = (edge: { source: string; target: string }) => `${edge.source}->${edge.target}`;
  const beforeLinks = new Set(design.edges.map(linkKey));
  const afterLinks = new Set(result.edges.map(linkKey));
  const changed = new Set<string>();
  for (const change of changes) {
    if ((change.op === "set_setting" || change.op === "set_technology") && before.has(change.node) && after.has(change.node)) changed.add(change.node);
  }
  return {
    addedNodes: result.nodes
      .filter((node) => !before.has(node.id))
      .map((node) => {
        const technology = node.data.implementation ? implementationById(node.data.implementation)?.name : undefined;
        return { id: node.id, label: node.data.label, ...(technology ? { technology } : {}), x: node.position.x, y: node.position.y };
      }),
    addedEdges: result.edges.filter((edge) => !beforeLinks.has(linkKey(edge))).map((edge) => ({ id: edge.id, source: edge.source, target: edge.target })),
    removedNodeIds: new Set(design.nodes.filter((node) => !after.has(node.id)).map((node) => node.id)),
    removedEdgeIds: new Set(design.edges.filter((edge) => !afterLinks.has(linkKey(edge))).map((edge) => edge.id)),
    changedNodeIds: changed,
  };
}

// The class a previewed component or connection carries, replacing any earlier preview class
// (the canvas reads its nodes back with their classes).
const PREVIEW_CLASSES = ["ax-preview-removed", "ax-preview-changed"];
export function previewClassName(className: string | undefined, state: "removed" | "changed" | undefined): string {
  const classes = (className ?? "").split(/\s+/).filter((name) => name && !PREVIEW_CLASSES.includes(name));
  if (state) classes.push(`ax-preview-${state}`);
  return classes.join(" ");
}
