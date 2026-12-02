import { ViewportPortal } from "@xyflow/react";

import type { DesignPreview } from "../../lib/ai/suggestionPreview";
import { ARCHITECTURE_NODE_SIZE } from "../../lib/architecture/nodeLayout";
import type { ArchitectureFlowNode } from "./nodes/ArchitectureNode";

// A suggested fix drawn over the canvas before it is applied: the components it adds as dashed
// outlines where Apply would put them, and its new connections as dashed lines. Drawn beside
// React Flow rather than as its nodes, so nothing previewed can be selected, saved or applied.

type Box = { x: number; y: number; width: number; height: number };

// A connection leaves the right side of its source and enters the left side of its target,
// as the canvas's own connections do.
function linkPath(from: Box, to: Box): string {
  const sx = from.x + from.width;
  const sy = from.y + from.height / 2;
  const tx = to.x;
  const ty = to.y + to.height / 2;
  const bend = Math.max(40, Math.abs(tx - sx) / 2);
  return `M ${sx} ${sy} C ${sx + bend} ${sy}, ${tx - bend} ${ty}, ${tx} ${ty}`;
}

export default function SuggestionPreviewLayer({ preview, nodes }: { preview: DesignPreview; nodes: readonly ArchitectureFlowNode[] }) {
  const boxes = new Map<string, Box>();
  for (const node of nodes) {
    boxes.set(node.id, {
      x: node.position.x,
      y: node.position.y,
      width: node.measured?.width ?? ARCHITECTURE_NODE_SIZE.width,
      height: node.measured?.height ?? ARCHITECTURE_NODE_SIZE.height,
    });
  }
  for (const node of preview.addedNodes) boxes.set(node.id, { x: node.x, y: node.y, ...ARCHITECTURE_NODE_SIZE });
  return (
    <ViewportPortal>
      <div className="ax-preview-layer" role="group" aria-label="Previewed change">
        <svg className="ax-preview-links" aria-hidden="true">
          {preview.addedEdges.map((edge) => {
            const from = boxes.get(edge.source);
            const to = boxes.get(edge.target);
            return from && to ? <path key={edge.id} d={linkPath(from, to)} /> : null;
          })}
        </svg>
        {preview.addedNodes.map((node) => (
          <div
            key={node.id}
            className="ax-preview-node"
            style={{ transform: `translate(${node.x}px, ${node.y}px)`, width: ARCHITECTURE_NODE_SIZE.width, height: ARCHITECTURE_NODE_SIZE.height }}
          >
            <span className="ax-preview-sign" aria-hidden="true">+</span>
            <span className="ax-preview-text">
              <strong>{node.label}</strong>
              {node.technology && node.technology !== node.label && <span>{node.technology}</span>}
            </span>
          </div>
        ))}
      </div>
    </ViewportPortal>
  );
}
