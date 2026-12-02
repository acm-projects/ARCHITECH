"use client";

import { useContext, useState, type CSSProperties } from "react";
import { Check } from "lucide-react";

import type { Edge } from "@xyflow/react";
import { useReactFlow } from "@xyflow/react";

import { roleOf } from "../../lib/architecture/analysis";
import { setNodeImplementation } from "../../lib/architecture/implementationEditing";
import {
  compareTechnologiesForNode,
  currentImplementationId,
  formatInstances,
  formatLatency,
  formatMonthlyCost,
  formatRate,
  type TechnologyComparison,
  type TechnologyEstimate,
} from "../../lib/architecture/implementationStats";
import { DesignTrafficContext } from "./DesignTrafficContext";
import ComponentGlyph from "./ComponentGlyph";
import { COMPONENT_CATALOG, FAMILY_COLORS } from "./componentCatalog";
import { PanelGroup, PanelText } from "./panel/Panel";
import type { ArchitectureFlowNode, ArchitectureNodeType } from "./nodes/ArchitectureNode";

// Choosing the technology (implementation) behind a component, with numbers calculated for the
// system being built: instances needed, monthly cost (instances + storage for the data) and
// latency, all from the evaluation engine (lib/architecture/implementationStats.ts).
//   - TechnologyList: a component's panel. Every technology with its numbers, in a short
//     scrolling list; a click chooses one.

// ---- Shared text ----

function capacityUnit(type: ArchitectureNodeType): string {
  return roleOf(type) === "database" ? "ops/s" : "req/s";
}

// "5,500 ops/s · 22 ms · $85 each": the technology's own numbers, per instance.
function perInstanceLine(type: ArchitectureNodeType, estimate: TechnologyEstimate): string {
  const { capacityPerInstance, latencyMs, monthlyCostPerInstance } = estimate.implementation;
  return [
    capacityPerInstance === null ? null : `${formatRate(capacityPerInstance)} ${capacityUnit(type)}`,
    formatLatency(latencyMs),
    monthlyCostPerInstance > 0 ? `$${monthlyCostPerInstance} each` : "free",
  ]
    .filter(Boolean)
    .join(" · ");
}

// "3 instances · $260/mo · 22 ms", or why it cannot keep up: the numbers for this system.
function sizedLine(type: ArchitectureNodeType, estimate: TechnologyEstimate): string {
  if (!estimate.enough) {
    return roleOf(type) === "database"
      ? "Can't keep up — too many writes for one primary"
      : `Can't keep up even at ${formatInstances(estimate)}`;
  }
  const instances = formatInstances(estimate);
  return [instances, formatMonthlyCost(estimate.monthlyCost), formatLatency(estimate.latencyMs)]
    .filter(Boolean)
    .join(" · ");
}

function basisLine(comparison: TechnologyComparison, datasetGb: number, storage: boolean): string {
  const data = storage ? ` and ${formatRate(datasetGb)} GB of data` : "";
  return comparison.basis === "design"
    ? `For the ${formatRate(comparison.demandRps)} req/s reaching it in your design${data}`
    : `Estimated for ${formatRate(comparison.demandRps)} req/s${data} — connect it for numbers from your design`;
}

function tradeoffs(estimate: TechnologyEstimate): string {
  const { strengths, tradeoffs: costs } = estimate.implementation;
  return [...strengths.map((s) => `+ ${s}`), ...costs.map((t) => `− ${t}`)].join("\n");
}

const usesStorage = (type: ArchitectureNodeType) => {
  const role = roleOf(type);
  return role === "database" || role === "storage";
};

// ---- A component's panel ----

type TechnologyProps = {
  nodeId: string;
  type: ArchitectureNodeType;
  implementation: string | undefined;
};

// Every technology for a component, as the toolbox once listed them: name, its own numbers per
// instance and what it takes in this design. The list scrolls in a short box so the panel stays
// compact. Clicking a technology switches the component to it.
export function TechnologyList({ nodeId, type, implementation }: TechnologyProps) {
  const traffic = useContext(DesignTrafficContext);
  const { getNodes, getEdges, setNodes } = useReactFlow<ArchitectureFlowNode, Edge>();
  const [error, setError] = useState<string | null>(null);

  // Measured in the design as it is now. The panel is open only while this component is
  // selected and re-renders when its data changes, so this is the graph on screen.
  const comparison = compareTechnologiesForNode({ nodes: getNodes(), edges: getEdges() }, traffic, nodeId);
  if (!comparison || type === "custom") return null;

  const current = currentImplementationId(type, implementation);
  const choose = (id: string) => {
    const result = setNodeImplementation(getNodes(), nodeId, id);
    if (!result.ok) return setError(result.message);
    setError(null);
    if (result.changed) setNodes(result.nodes);
  };

  return (
    <PanelGroup title="Technology">
      <p className="ax-tech-basis">{basisLine(comparison, traffic.datasetGb, usesStorage(type))}</p>
      <div className="ax-tech-scroll" style={{ "--ax-family": FAMILY_COLORS[COMPONENT_CATALOG[type].family] } as CSSProperties}>
        <ul role="radiogroup" aria-label="Technology">
          {comparison.options.map((estimate) => {
            const { implementation: option } = estimate;
            const checked = option.id === current;
            return (
              <li key={option.id}>
                <button
                  type="button"
                  role="radio"
                  aria-checked={checked}
                  title={`${option.description}\n${tradeoffs(estimate)}`}
                  onClick={() => choose(option.id)}
                  className="ax-tech-option"
                >
                  <span className="ax-tech-head">
                    <ComponentGlyph type={type} className="ax-item-glyph" />
                    <span className="ax-tech-name">{option.name}</span>
                    {option.isDefault && <span className="ax-tech-tag">default</span>}
                    {checked && <Check size={13} className="ax-tech-check" aria-hidden="true" />}
                  </span>
                  <span className="ax-tech-meta">{perInstanceLine(type, estimate)}</span>
                  <span className="ax-tech-meta ax-tech-sized" data-short={!estimate.enough || undefined}>
                    {sizedLine(type, estimate)}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>
      {error && <PanelText role="alert" tone="danger">{error}</PanelText>}
    </PanelGroup>
  );
}
