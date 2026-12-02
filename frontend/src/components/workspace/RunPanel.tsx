"use client"

import { type ReactNode } from "react"

import type { SimulationStep } from "../../lib/architecture/evaluation/simulationSteps"
import type { ResultsView } from "../../lib/architecture/evaluation/resultsView"
import type { TrafficProfile } from "../../lib/architecture/evaluation/traffic"
import { PanelGroup } from "./panel/Panel"
import { RunNotices } from "./RunResults"
import StressTestPanel from "./StressTestPanel"

type RunPanelProps = {
  failedIds: ReadonlySet<string>
  flowSteps: readonly SimulationStep[]
  flowIndex: number
  view: ResultsView
  traffic: TrafficProfile
  onRateChange: (rate: number) => void
  onRun: () => void
  // Live estimates, under the run controls.
  live?: ReactNode
  // The run in progress: when it started and how long it takes, for its progress ring.
  simulation?: { startedAt: number; durationMs: number } | null
}

export default function RunPanel(props: RunPanelProps) {
  const { view, traffic } = props

  return (
    <div aria-live="polite" data-run-state={view.runButtonState}>
      <PanelGroup><section className="ax-simulation-steps" aria-label="Simulation steps">
        <h3>Step by step</h3>
        <p>Illustrative path through the connected design</p>
        {props.flowSteps.length ? <ol>{props.flowSteps.map((step, index) => <li key={step.nodeId} data-active={index === props.flowIndex || undefined} data-failed={props.failedIds.has(step.nodeId) || undefined}>
          <span>{index + 1}</span><strong>{step.label}</strong> {props.failedIds.has(step.nodeId) && index <= props.flowIndex ? "is overloaded" : index > props.flowIndex && props.flowIndex >= 0 ? "waiting" : index === 0 ? "starts the request" : "receives the request"}
        </li>)}</ol> : <p>Run the simulation to see the request path.</p>}
      </section></PanelGroup>
      {/* The header's Run button starts each run; the panel only sets the traffic for it. */}
      <StressTestPanel
        traffic={traffic}
        running={view.isRunning}
        onRateChange={props.onRateChange}
      />
      <div>{props.live}</div>
      <RunNotices view={view} onRun={props.onRun} />
    </div>
  )
}
