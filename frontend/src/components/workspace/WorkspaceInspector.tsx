import type { SimulationStep } from "../../lib/architecture/evaluation/simulationSteps";
import { useEffect, useId, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { BoxSelect, ChevronDown, LoaderCircle, Play } from "lucide-react";

import type { CustomTechnology } from "../../lib/projects/customTechnologies";
import ArchitectPanel from "./ai/ArchitectPanel";
import ComponentGlyph from "./ComponentGlyph";
import ComponentInspector from "./ComponentInspector";
import { COMPONENT_CATALOG, FAMILY_COLORS } from "./componentCatalog";
import { usePanelCollapse } from "./PanelCollapse";
import Panel, { PanelGroup, PanelHealth, PanelRow } from "./panel/Panel";
import RunPanel from "./RunPanel";
import { RunnableAppButton } from "./ExportButton";
import HistoryPanel from "./history/HistoryPanel";
import type { WorkspaceInspectorController } from "./useWorkspaceInspector";
import type { ArchitectureFlowNode } from "./nodes/ArchitectureNode";
import type { useRunSession } from "./useRunSession";
import "./workspace-inspector.css";

type WorkspaceInspectorProps = {
  // Null outside a saved project: no saved versions, and Archie's chat is not kept.
  projectId: string | null;
  nodes: ArchitectureFlowNode[];
  controller: WorkspaceInspectorController;
  onClearSelection: () => void;
  onApply: ComponentProps<typeof ArchitectPanel>["onApply"];
  customTechnologies?: readonly CustomTechnology[];
  guidance: ReactNode;
  // The design check, shown inside Archie's panel (see ArchitectPanel).
  review?: ReactNode;
  reviewDetail?: boolean;
  asked?: { key: number; text: string; failureNodeId?: string; stressRecovery?: boolean } | null;
  runs: Pick<ReturnType<typeof useRunSession>, "traffic" | "view" | "run" | "runAtRate" | "setRequestRate" | "simulation">;
};

export function SimulationControl({ projectId, panelHost, expanded, onToggle, runs, onShowResults, onBeforeRun, onBeforeOpen, live, flowSteps, flowIndex, failedIds }: {
  projectId: string | null;
  onBeforeOpen?: () => void;
  failedIds: ReadonlySet<string>;
  flowSteps: readonly SimulationStep[];
  flowIndex: number;
  // The Run button stays in the header; its panel joins the right panels.
  panelHost: HTMLElement | null;
  expanded: boolean;
  onToggle: () => void;
  runs: WorkspaceInspectorProps["runs"];
  onShowResults: (action: () => void) => void;
  // Tidies the design (Auto align) as a run starts.
  onBeforeRun?: () => void;
  // Live estimates, at the top of the panel.
  live?: ReactNode;
}) {
  const anchor = useRef<HTMLDivElement>(null);
  const runMenuId = useId();
  const [runMenuOpen, setRunMenuOpen] = useState(false);
  const running = runs.view.isRunning;
  const editing = !runs.simulation && runs.view.hasResult;
  const metrics = runs.view.result?.metrics;
  const recoveryPassed = runs.simulation?.recovery && flowSteps.length > 0 && flowIndex === flowSteps.length &&
    metrics && metrics.effectiveRps >= metrics.requestedRps;
  // A run that finished while its panel was closed (another panel took its place) waits here,
  // and the button says so until the panel is opened again.
  const [wasRunning, setWasRunning] = useState(running);
  const [unseen, setUnseen] = useState(false);
  if (running !== wasRunning) {
    setWasRunning(running);
    if (!running && !expanded && runs.view.result && runs.simulation) setUnseen(true);
  }
  if (unseen && (expanded || running || editing)) setUnseen(false);
  // Simulation heads the column, which may be scrolled down to a panel further along it.
  useEffect(() => {
    if (expanded) panelHost?.closest(".ax-widget-stack")?.scrollTo({ top: 0 });
  }, [expanded, running, panelHost]);
  return <div className="ax-simulation-anchor" ref={anchor} onKeyDown={(event) => {
    if (event.key === "Escape" && expanded && !runMenuOpen) {
      event.stopPropagation();
      onToggle();
      anchor.current?.querySelector<HTMLButtonElement>("button")?.focus();
    }
  }}>
    <button type="button" className="ax-run-button" aria-label={unseen ? "Show the new run results" : running ? "Show the simulation in progress" : "Run simulation"}
      aria-controls="ax-run-panel" aria-expanded={expanded} aria-busy={running}
      onClick={() => {
        if (unseen || running) { onToggle(); return; }
        onBeforeRun?.();
        onShowResults(runs.run);
      }}>
      {running ? <LoaderCircle size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
      {unseen ? "Results ready" : "Run"}
    </button>
    {projectId && <button type="button" className="ax-run-options" aria-label="Run options"
      popoverTarget={runMenuId} aria-haspopup="dialog" aria-expanded={runMenuOpen}>
      <ChevronDown size={14} aria-hidden="true" />
    </button>}
    <div id={runMenuId} popover="auto" role="dialog" aria-label="Run options"
      className="ax-project-menu ax-run-menu"
      onToggle={(event) => setRunMenuOpen(event.currentTarget.matches(":popover-open"))}>
      <button type="button" className="ax-project-menu-item" aria-label="Run simulation"
        aria-controls="ax-run-panel" aria-expanded={expanded}
        popoverTarget={runMenuId} popoverTargetAction="hide"
        disabled={runs.view.isRunning} onClick={() => { onBeforeRun?.(); onShowResults(runs.run); }}>
        <Play size={15} aria-hidden="true" />
        Run
      </button>
      {projectId && <RunnableAppButton projectId={projectId} onBeforeOpen={onBeforeOpen} onDone={() => document.getElementById(runMenuId)?.hidePopover()} />}
    </div>
    {panelHost && createPortal(
      <Panel
        fill
        keepVisible={editing}
        id="ax-run-panel"
        icon={<Play size={17} aria-hidden="true" />}
        title="Simulation"
        status={running ? "Running…" : recoveryPassed ? <PanelHealth status="healthy">Passed</PanelHealth>
          : !editing && runs.view.result ? <PanelHealth status={runs.view.result.health.status} /> : undefined}
        revealKey={running}
        hidden={!expanded}
        onClose={() => {
          onToggle();
          anchor.current?.querySelector<HTMLButtonElement>("button")?.focus();
        }}
      >
        <RunPanel view={runs.view} traffic={runs.traffic}
          onRateChange={(rate) => {
            if (running) return;
            if (editing) {
              runs.setRequestRate(rate);
              return;
            }
            onBeforeRun?.();
            onShowResults(() => runs.runAtRate(rate));
          }}
          onRun={() => onShowResults(runs.run)}
          live={live} simulation={runs.simulation} flowSteps={flowSteps} flowIndex={flowIndex} failedIds={failedIds} />
      </Panel>,
      panelHost,
    )}
  </div>;
}

export default function WorkspaceInspector({
  projectId,
  nodes, controller, onClearSelection, onApply, customTechnologies,
  guidance,
  review, reviewDetail, asked,
}: Omit<WorkspaceInspectorProps, "runs">) {
  const { archieOpen, archieRequest, configureRequest, historyOpen, configuring, inspectComponent, closeConfiguration, askArchie, closeArchie, closeHistory } = controller;
  const selectionCollapse = usePanelCollapse();
  const selected = nodes.filter((node) => node.selected);
  const component = selected.length === 1 ? selected[0] : null;
  // A component's panel opens and closes with its configuration.
  const componentCollapse = {
    collapsed: !configuring,
    toggle: () => (configuring ? closeConfiguration() : inspectComponent()),
  };

  return (
    <>
      {component && (
        <Panel
          key={component.id}
          label="Component"
          toolKey="component"
          icon={<ComponentGlyph type={component.data.type} />}
          title={component.data.label}
          status={component.data.label !== COMPONENT_CATALOG[component.data.type].label ? COMPONENT_CATALOG[component.data.type].label : undefined}
          collapse={componentCollapse}
          revealKey={configureRequest}
          transient={!configuring}
          closeLabel="Clear component selection"
          onClose={onClearSelection}
        >
          <ComponentInspector node={component} onAskArchie={askArchie} />
        </Panel>
      )}
      {selected.length > 1 && (
        <Panel
          label="Selected components"
          icon={<BoxSelect size={17} aria-hidden="true" />}
          title={`${selected.length} components`}
          collapse={selectionCollapse}
          closeLabel="Clear component selection"
          onClose={onClearSelection}
        >
          <PanelGroup>
            {selected.map((node) => {
              const { family, label: typeLabel } = COMPONENT_CATALOG[node.data.type];
              return (
                <PanelRow
                  key={node.id}
                  item
                  lead={<ComponentGlyph type={node.data.type} style={{ color: FAMILY_COLORS[family] }} />}
                  label={node.data.label}
                  value={node.data.label !== typeLabel ? typeLabel : undefined}
                />
              );
            })}
          </PanelGroup>
        </Panel>
      )}
      {guidance}
      {historyOpen && projectId !== null && <HistoryPanel projectId={projectId} onClose={closeHistory} onRestore={onApply} />}
      {archieOpen && (
        <ArchitectPanel
          key={projectId}
          projectId={projectId}
          revealKey={archieRequest}
          onClose={closeArchie}
          onApply={onApply}
          customTechnologies={customTechnologies}
          review={review}
          reviewDetail={reviewDetail}
          asked={asked}
        />
      )}
    </>
  );
}
