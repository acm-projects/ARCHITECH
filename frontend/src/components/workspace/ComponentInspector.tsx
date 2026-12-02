import type { Edge } from "@xyflow/react";
import { useReactFlow } from "@xyflow/react";

import { buildPropertyViews } from "../../lib/architecture/componentConfigView";
import { ACTS_AS_LABELS, ACTS_AS_TYPES, actsAsOf } from "../../lib/architecture/customComponents";
import { commitPropertyDraft, resetComponentProperty, setCustomRole } from "../../lib/architecture/propertyEditing";
import { ConfigureCard } from "./NodeContextUi";
import { PanelField, PanelText } from "./panel/Panel";
import { TechnologyList } from "./TechnologyPicker";
import type { ArchitectureFlowNode } from "./nodes/ArchitectureNode";

// A component's settings, then every technology it can run on.
export default function ComponentInspector({ node }: { node: ArchitectureFlowNode }) {
  const { getNodes, setNodes, updateNodeData } = useReactFlow<ArchitectureFlowNode, Edge>();
  const { id, data } = node;

  // Reuse the canvas edits so validation, history, and autosave stay together.
  const setProperty = (key: string, text: string) => {
    const result = commitPropertyDraft(getNodes(), id, key, text);
    if (!result.ok) return { message: result.message };
    if (result.changed) setNodes(result.nodes);
    return null;
  };
  const resetProperty = (key: string) => {
    const result = resetComponentProperty(getNodes(), id, key);
    if (result.ok && result.changed) setNodes(result.nodes);
  };

  return (
    <>
      <ConfigureCard
        type={data.type}
        name={data.label}
        onRename={(label) => updateNodeData(id, { label })}
        properties={buildPropertyViews(data.type, data.properties ?? {}, {}, data.implementation)}
        onSetProperty={setProperty}
        onResetProperty={resetProperty}
        technology={
          data.type === "custom" ? (
            <CustomRoleChooser
              value={actsAsOf(data.properties)}
              onChange={(actsAs) => {
                const result = setCustomRole(getNodes(), id, actsAs);
                if (result.ok && result.changed) setNodes(result.nodes);
              }}
            />
          ) : undefined
        }
      />
      {data.type !== "custom" && (
        <TechnologyList nodeId={id} type={data.type} implementation={data.implementation} />
      )}
    </>
  );
}

// What a custom component behaves like. Once chosen it is measured in live metrics and Run
// Design with that role's numbers, which its settings below can then change.
function CustomRoleChooser({ value, onChange }: { value: string | null; onChange: (actsAs: string | null) => void }) {
  return (
    <>
      <PanelField
        label="Acts like"
        htmlFor="ax-custom-role"
        title={value ? "Measured like this kind of component." : undefined}
        control={
          <select
            id="ax-custom-role"
            className="axp-input axp-input-end"
            value={value ?? ""}
            onChange={(event) => onChange(event.target.value === "" ? null : event.target.value)}
          >
            <option value="">Not measured</option>
            {ACTS_AS_TYPES.map((type) => (
              <option key={type} value={type}>{ACTS_AS_LABELS[type]}</option>
            ))}
          </select>
        }
      />
      {!value && <PanelText>Choose what it behaves like to include it in live metrics and Run.</PanelText>}
    </>
  );
}
