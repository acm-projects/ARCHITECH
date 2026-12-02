"use client";

import { waitFor } from "../../../lib/architecture/evaluation/evaluationService";
import { useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";

import type { Edge } from "@xyflow/react";
import { useOnSelectionChange, useReactFlow, useStore } from "@xyflow/react";
import { ArrowDown, MessageSquarePlus, Send, Square, X } from "lucide-react";

import type { MetricsSnapshot, SuggestionEvent } from "../../../lib/ai/architectChat";
import { demoFailureSuggestion } from "../../../lib/ai/demoFailure";
import { autoAlign } from "../../../lib/architecture/autoLayout";
import { applyChanges, type Change } from "../../../lib/ai/changes";
import {
  availabilityChange,
  capacityChange,
  costChange,
  describeChanges,
  formatAvailability,
  latencyChange,
  scoreChange,
} from "../../../lib/ai/suggestionPreview";
import {
  askArchitect,
  fetchUsage,
  loadConversation,
  saveConversation,
  usageLabel,
  type UsageInfo,
} from "../../../lib/ai/chatClient";
import { buildChatHistory, validateConversation, withoutDemoFailures, type SavedTurn } from "../../../lib/ai/conversation";
import type { CustomTechnology } from "../../../lib/projects/customTechnologies";
import type { ProjectAbout } from "../../../lib/projects/projectAbout";
import { graphFromCanvas, type GraphDocument } from "../../../lib/projects/projectPayload";
import { sanitizeTraffic } from "../../../lib/architecture/evaluation/traffic";
import { DesignTrafficContext } from "../DesignTrafficContext";
import { ArchieEnabledContext } from "../ArchieContext";
import type { ArchitectureFlowNode } from "../nodes/ArchitectureNode";
import Panel, { PanelAction, PanelActions, PanelDelta, PanelGroup, PanelRow, PanelText } from "../panel/Panel";
import { ArchiePortrait } from "./ArchiePanel";
import { ArchieThinking, thinkingTime } from "./ArchieConversation";

// The AI Architect: a chat docked to the right of the canvas. It sends the current design,
// traffic and conversation to POST /api/ai/chat, shows the answer as it streams in, and shows
// each suggested change with its before/after numbers and an Apply button. Applying uses the
// same function the server previewed with, as one undo step.
//
// Focus: whatever is selected on the canvas (Shift+drag a box, or Ctrl/Cmd-click components) is
// sent as the focus, and the answer is about that part only: its components, how they connect,
// and what goes in and out of it.

type AssistantTurn = {
  id: number;
  role: "assistant";
  text: string;
  suggestions: SuggestionEvent[];
  notes: string[];
  error?: string;
  done: boolean;
  // Suggestion id -> "applied", or why it could not be applied.
  applied: Record<string, string>;
  at: number;
  demo?: boolean;
};
type Turn = ({ id: number; role: "user"; text: string; focusCount: number } | AssistantTurn) & {
  // When the turn was asked. Restored turns come first.
  at: number;
  demo?: boolean;
};

const STARTERS = ["What does this system do?", "Why is cache needed?", "How does a request move through this system?"];
// Short enough to read whole in the panel's width.
const FOCUS_STARTERS = ["Explain this part of the system", "What goes in and out of this part?", "Bottleneck or single point of failure?"];

const components = (count: number) => `${count} component${count === 1 ? "" : "s"}`;

// Saved form: finished turns only, without the panel's ids.
function toSaved(turns: readonly Turn[]): SavedTurn[] {
  return turns.flatMap((turn): SavedTurn[] => {
    if (turn.demo) return [];
    if (turn.role === "user") return [{ role: "user", text: turn.text, focusCount: turn.focusCount }];
    if (!turn.done) return [];
    const { text, suggestions, notes, applied, error } = turn;
    return [{ role: "assistant", text, suggestions, notes, applied, ...(error ? { error } : {}) }];
  });
}

function fromSaved(saved: readonly SavedTurn[], nextId: () => number): Turn[] {
  return saved.map((turn) =>
    turn.role === "user"
      ? { id: nextId(), role: "user", text: turn.text, focusCount: turn.focusCount, at: 0 }
      : { id: nextId(), role: "assistant", text: turn.text, suggestions: turn.suggestions, notes: turn.notes, applied: turn.applied, done: true, at: 0, ...(turn.error ? { error: turn.error } : {}) },
  );
}

const SAVE_DELAY_MS = 600;

export function ArchitectToggle({ open, onToggle }: { open: boolean; onToggle: () => void }) {
  const archieEnabled = useContext(ArchieEnabledContext);
  if (open) return null;
  return (
    <button
      type="button"
      className="ax-ai-toggle"
      onClick={onToggle}
      aria-label="Open Archie"
      disabled={!archieEnabled}
      title={!archieEnabled ? "Available after Continue exploring." : undefined}
    >
      <ArchiePortrait />
      Ask Archie
    </button>
  );
}

const money = (value: number) => `$${Math.round(value).toLocaleString("en-US")}`;
const rate = (value: number | null) => (value === null ? "unlimited" : `${Math.round(value).toLocaleString("en-US")} req/s`);

// One number the fix moves: before → after, then how far, so the direction reads without color.
// An unchanged number says nothing about a suggestion and is left out.
function PreviewRow({ label, before, after, format, change, higherIsBetter }: {
  label: string;
  before: number | null;
  after: number | null;
  format: (value: number | null) => string;
  change: string | null;
  higherIsBetter: boolean;
}) {
  if (before === after) return null;
  const better =
    before !== null && after !== null ? (higherIsBetter ? after > before : after < before) : after === null && higherIsBetter;
  return (
    <PanelRow
      label={label}
      value={<>{format(before)} → {format(after)}{change && <> <PanelDelta better={better}>{change}</PanelDelta></>}</>}
    />
  );
}

const SIGN_NAME = { "+": "Add", "−": "Remove", "~": "Change" } as const;

function SuggestionCard({ suggestion, status, onApply, streaming, previewing, onPreview }: {
  suggestion: SuggestionEvent;
  status: string | undefined;
  onApply: () => void;
  // Apply waits until the whole answer has arrived.
  streaming: boolean;
  // Shown on the canvas. Without onPreview (no workspace canvas) there is no preview.
  previewing: boolean;
  onPreview?: () => void;
}) {
  const { getNodes } = useReactFlow<ArchitectureFlowNode, Edge>();
  // Named as the design was when the fix arrived.
  const [lines] = useState(() => describeChanges(suggestion.changes, getNodes()));
  const { before, after }: { before: MetricsSnapshot; after: MetricsSnapshot } = suggestion.preview;
  const cost = costChange(before.monthlyCost, after.monthlyCost);
  const applied = status === "applied";
  return (
    <PanelGroup>
      <p className="axp-fix-title">
        <strong title={suggestion.reason || undefined}>{suggestion.title}</strong>
        {cost && (
          <span title={`${money(before.monthlyCost)} → ${money(after.monthlyCost)} a month`}>
            <PanelDelta better={after.monthlyCost < before.monthlyCost}>{cost}</PanelDelta>
          </span>
        )}
      </p>
      <ul className="axp-fix-changes" aria-label="Changes">
        {lines.map((line, index) => (
          <li key={index} title={line.title}>
            <span className="axp-fix-sign" role="img" aria-label={SIGN_NAME[line.sign]}>{line.sign}</span>
            <span className="axp-fix-change">{line.text}</span>
          </li>
        ))}
      </ul>
      <div aria-label="What this change does to the design">
        <PreviewRow label="Capacity" before={before.capacityRps} after={after.capacityRps} format={rate} change={capacityChange(before.capacityRps, after.capacityRps)} higherIsBetter />
        <PreviewRow label="p95 latency" before={before.p95LatencyMs} after={after.p95LatencyMs} format={(v) => `${v} ms`} change={latencyChange(before.p95LatencyMs, after.p95LatencyMs)} higherIsBetter={false} />
        <PreviewRow label="Availability" before={before.uptimePercent} after={after.uptimePercent} format={(v) => formatAvailability(v ?? 0)} change={availabilityChange(before.uptimePercent, after.uptimePercent)} higherIsBetter />
        <PreviewRow label="Score" before={before.score} after={after.score} format={(v) => String(v)} change={scoreChange(before.score, after.score)} higherIsBetter />
      </div>
      {applied ? (
        <PanelText role="status">Added to your design · undo with Ctrl/Cmd+Z</PanelText>
      ) : (
        <PanelActions>
          <PanelAction variant="primary" onClick={onApply} disabled={streaming}>Apply</PanelAction>
          {onPreview && (
            <PanelAction onClick={onPreview} disabled={streaming} aria-pressed={previewing}>
              {previewing ? "Hide on canvas" : "Show on canvas"}
            </PanelAction>
          )}
        </PanelActions>
      )}
      {status && !applied && <PanelText role="alert" tone="danger">{status}</PanelText>}
    </PanelGroup>
  );
}

// Learn more's answer, in the same voice as Archie's other answers: what is wrong, with the
// design's own numbers, and what the suggested change does to them. The change's reason stays on
// its card, so it is not repeated here.
function failureExplanation(graph: GraphDocument, traffic: unknown, nodeId: string, event: SuggestionEvent): string {
  const name = graph.nodes.find((node) => node.id === nodeId)?.data.label ?? "This component";
  const { before, after } = event.preview;
  const rps = (value: number | null) => (value === null ? "any load" : `${Math.round(value).toLocaleString("en-US")} req/s`);
  const ms = (value: number) => `${Math.round(value).toLocaleString("en-US")} ms`;
  const requested = sanitizeTraffic(traffic).traffic.requestsPerSecond;
  const problem = `${name} is overloaded: ${rps(requested)} arrive, but it can handle about ${rps(before.capacityRps)}, so requests queue up and p95 latency climbs to ${ms(before.p95LatencyMs)}.`;
  const fix = event.id === "demo-load-balancer-fix"
    ? `Put a load balancer in front of it and add a second API server. Together they handle ${rps(after.capacityRps)}, and p95 latency drops to ${ms(after.p95LatencyMs)}.`
    : `${event.title}: capacity goes to ${rps(after.capacityRps)} and p95 latency to ${ms(after.p95LatencyMs)}.`;
  return `${problem} ${fix}`;
}

const NOT_CONFIGURED = "The AI Architect isn't set up on this server yet (it needs an API key).";

// Within this distance of the end, the conversation counts as read to the end and follows new
// messages; further up, it stays put and offers a way back down.
const FOLLOW_SLACK_PX = 32;

export default function ArchitectPanel({
  projectId,
  onClose,
  revealKey,
  onApply,
  customTechnologies,
  project,
  review,
  reviewDetail = false,
  asked = null,
  onPreview,
}: {
  // Shows a fix's changes on the canvas without applying them; null ends the preview.
  // Left out where there is no workspace canvas to show them on.
  onPreview?: (changes: readonly Change[] | null) => void;
  // The design's numbers and an applied fix, above the conversation. While a problem is open
  // it takes the whole panel (`reviewDetail`), and the conversation waits underneath.
  review?: ReactNode;
  reviewDetail?: boolean;
  // A question handed over from elsewhere (a design check finding), asked once per new key.
  asked?: { key: number; text: string; failureNodeId?: string; stressRecovery?: boolean } | null;
  // The conversation is saved with this project and restored when the panel opens.
  // Null outside a saved project (a system breakdown): the conversation lasts as long as the page.
  projectId: string | null;
  onClose: () => void;
  // A new truthy value unfolds the panel: someone just asked Archie about something.
  revealKey?: unknown;
  // Replaces the design in one undo step.
  onApply: (next: { nodes: ArchitectureFlowNode[]; edges: Edge[] }) => void;
  customTechnologies?: readonly CustomTechnology[];
  // The project's name and, for an imported one, its repository: tells Archie what the system is for.
  project?: { title: string; imported?: boolean; about?: ProjectAbout };
}) {
  const { getNodes, getEdges, setNodes } = useReactFlow<ArchitectureFlowNode, Edge>();
  const [focus, setFocus] = useState<string[]>(() => getNodes().filter((node) => node.selected).map((node) => node.id));
  useOnSelectionChange({
    onChange: useCallback(({ nodes }: { nodes: { id: string }[] }) => setFocus(nodes.map((node) => node.id)), []),
  });
  const focusedName = useStore((state) => {
    if (focus.length !== 1) return null;
    const label = state.nodeLookup.get(focus[0])?.data.label;
    return typeof label === "string" && label.trim() ? label : "Component";
  });
  const clearFocus = () => setNodes((all) => all.map((node) => (node.selected ? { ...node, selected: false } : node)));
  const traffic = useContext(DesignTrafficContext);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const abort = useRef<AbortController | null>(null);
  const nextId = useRef(1);
  const list = useRef<HTMLDivElement | null>(null);

  // The conversation follows new messages only while it is read to the end. Scrolled up to read
  // something earlier, it stays put, and "Jump to latest" takes it back down.
  const following = useRef(true);
  const [scrolledUp, setScrolledUp] = useState(false);
  const toEnd = () => {
    following.current = true;
    setScrolledUp(false);
    list.current?.scrollTo({ top: list.current.scrollHeight });
  };
  useEffect(() => {
    if (following.current) list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [turns]);
  // Closing the panel stops an answer in progress. Development mounts a new panel twice (Strict
  // Mode), and a question handed over as the panel opens (Learn more) is already being answered by
  // then, so the stop waits a tick and only happens if the panel really went away.
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      const pending = abort.current;
      setTimeout(() => { if (!mounted.current) pending?.abort(); }, 0);
    };
  }, []);

  // Restore the saved conversation once, then save after each finished answer or applied
  // suggestion (only when something changed).
  const [restored, setRestored] = useState(projectId === null);
  const lastSaved = useRef("[]");
  useEffect(() => {
    if (projectId === null) return;
    const controller = new AbortController();
    void loadConversation(projectId, controller.signal).then((raw) => {
      if (controller.signal.aborted) return;
      const parsed = raw ? validateConversation({ turns: raw }) : null;
      if (parsed?.ok) {
        const saved = withoutDemoFailures(parsed.value);
        lastSaved.current = JSON.stringify(saved);
        setTurns((current) => (current.length === 0 ? fromSaved(saved, () => nextId.current++) : current));
      }
      setRestored(true);
    });
    return () => controller.abort();
  }, [projectId]);
  useEffect(() => {
    if (projectId === null || !restored || busy) return;
    const saved = toSaved(turns);
    const text = JSON.stringify(saved);
    if (text === lastSaved.current) return;
    const timer = setTimeout(() => {
      void saveConversation(projectId, saved).then((ok) => {
        if (ok) lastSaved.current = text;
      });
    }, SAVE_DELAY_MS);
    return () => clearTimeout(timer);
  }, [turns, busy, restored, projectId]);
  const newChat = () => {
    abort.current?.abort();
    setTurns([]);
  };

  // One fix at a time is shown on the canvas. It ends when its card goes (a new conversation),
  // when it is applied, and when the panel closes.
  const [previewKey, setPreviewKey] = useState<string | null>(null);
  const previewed = previewKey === null ? undefined : turns
    .flatMap((turn) => turn.role === "assistant" ? turn.suggestions.map((suggestion) => ({ key: `${turn.id}:${suggestion.id}`, suggestion, applied: turn.applied[suggestion.id] === "applied" })) : [])
    .find((entry) => entry.key === previewKey && !entry.applied)?.suggestion;
  const previewedChanges = previewed?.changes ?? null;
  useEffect(() => {
    onPreview?.(previewedChanges);
  }, [onPreview, previewedChanges]);
  useEffect(() => () => onPreview?.(null), [onPreview]);
  const latestAnswer = [...turns].reverse().find((turn): turn is AssistantTurn => turn.role === "assistant");
  const unavailable = latestAnswer?.error === NOT_CONFIGURED;
  // Questions left today: read when the panel opens, then from each answer's headers.
  const [usage, setUsage] = useState<UsageInfo | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetchUsage(controller.signal).then((value) => {
      if (value && !controller.signal.aborted) setUsage(value);
    });
    return () => controller.abort();
  }, []);

  const updateAssistant = (id: number, change: (turn: AssistantTurn) => AssistantTurn) =>
    setTurns((all) => all.map((turn) => (turn.id === id && turn.role === "assistant" ? change(turn) : turn)));

  const ask = async (question: string) => {
    const text = question.trim();
    if (!text || busy) return;
    const messages = buildChatHistory(turns, text);
    const userId = nextId.current++;
    const answerId = nextId.current++;
    const at = Date.now();
    setTurns((all) => [
      ...all,
      { id: userId, role: "user", text, focusCount: focus.length, at },
      { id: answerId, role: "assistant", text: "", suggestions: [], notes: [], done: false, applied: {}, at },
    ]);
    setDraft("");
    // Asking something brings the conversation back to its end, where the answer arrives.
    toEnd();
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    try {
      await waitFor(thinkingTime(), controller.signal);
      await askArchitect({
        graph: graphFromCanvas(getNodes(), getEdges(), customTechnologies ? [...customTechnologies] : undefined, project?.about),
        traffic,
        messages,
        title: project?.title,
        focus,
        signal: controller.signal,
        onUsage: setUsage,
        onEvent: (event) => {
          if (event.type === "text") updateAssistant(answerId, (turn) => ({ ...turn, text: turn.text + event.text }));
          else if (event.type === "suggestion") updateAssistant(answerId, (turn) => ({ ...turn, suggestions: [...turn.suggestions, event] }));
          else if (event.type === "note") updateAssistant(answerId, (turn) => ({ ...turn, notes: [...turn.notes, event.text] }));
          else if (event.type === "error") updateAssistant(answerId, (turn) => ({ ...turn, error: event.error }));
          else if (event.type === "done") updateAssistant(answerId, (turn) => ({ ...turn, done: true }));
        },
      });
    } catch (error) {
      if (!controller.signal.aborted) {
        updateAssistant(answerId, (turn) => ({ ...turn, error: "Could not reach Archie. Check your connection and try again." }));
      } else {
        updateAssistant(answerId, (turn) => ({ ...turn, notes: [...turn.notes, "Stopped."] }));
      }
      void error;
    } finally {
      updateAssistant(answerId, (turn) => ({ ...turn, done: true }));
      setBusy(false);
      abort.current = null;
    }
  };

  const apply = (turnId: number, suggestion: SuggestionEvent) => {
    const result = applyChanges({ nodes: getNodes(), edges: getEdges() }, suggestion.changes);
    if (!result.ok) {
      updateAssistant(turnId, (turn) => ({
        ...turn,
        applied: { ...turn.applied, [suggestion.id]: `It no longer fits your design: ${result.error}` },
      }));
      return;
    }
    const nodes = suggestion.id === "demo-load-balancer-fix" ? autoAlign(result.nodes, result.edges) : result.nodes;
    setPreviewKey(null);
    onApply({ nodes, edges: result.edges });
    updateAssistant(turnId, (turn) => ({ ...turn, applied: { ...turn.applied, [suggestion.id]: "applied" } }));
  };

  // Returning through the normal button dismisses the temporary failure explanation.
  useEffect(() => {
    if (!asked) setTurns(current => current.some(turn => turn.demo) ? current.filter(turn => !turn.demo) : current);
  }, [asked]);

  // A question handed over from the design check is asked once, when Archie is free.
  const lastAsked = useRef(0);
  useEffect(() => {
    if (!asked || asked.key === lastAsked.current || busy || (!restored && !asked.failureNodeId)) return;
    lastAsked.current = asked.key;
    if (!asked.failureNodeId) { void ask(asked.text); return; }
    // An imported repository is a real system, not the demo: Learn more asks the AI, which knows the
    // repository and the run's numbers, instead of showing the scripted load balancer answer.
    if (project?.imported || project?.about) { void ask(asked.text); return; }
    const graph = graphFromCanvas(getNodes(), getEdges(), customTechnologies ? [...customTechnologies] : undefined);
    const answer = demoFailureSuggestion(graph, traffic, asked.failureNodeId, asked.stressRecovery === true);
    const at = Date.now();
    const answerId = nextId.current++;
    // Archie thinks first, with the same animation as a real answer, so the reply does not
    // arrive the instant Learn more is pressed.
    setTurns(all => [...all,
      { id: nextId.current++, role: "user", text: asked.text, focusCount: 0, at, demo: true },
      { id: answerId, role: "assistant", text: "", suggestions: [], notes: [], applied: {}, done: false, at, demo: true },
    ]);
    toEnd();
    setBusy(true);
    const controller = new AbortController();
    abort.current = controller;
    // The reply then arrives the way a real answer does: streamed in, with the fix card after it.
    const text = answer.ok ? failureExplanation(graph, traffic, asked.failureNodeId, answer.event) : answer.error;
    const words = text.split(/(?<= )/);
    void (async () => {
      await waitFor(thinkingTime(), controller.signal);
      for (let shown = 0; shown < words.length;) {
        shown = Math.min(words.length, shown + 3);
        const partial = words.slice(0, shown).join("");
        updateAssistant(answerId, (turn) => ({ ...turn, text: partial }));
        await waitFor(45, controller.signal);
      }
      updateAssistant(answerId, (turn) => ({ ...turn, suggestions: answer.ok ? [answer.event] : [], done: true }));
    })()
      .catch(() => updateAssistant(answerId, (turn) => ({ ...turn, notes: [...turn.notes, "Stopped."], done: true })))
      .finally(() => {
        setBusy(false);
        if (abort.current === controller) abort.current = null;
        toEnd();
      });
  });

  const scope = focusedName ?? components(focus.length);
  const scoped = focus.length > 0;
  // The scope is named once: on the title of the suggested questions, or, once the conversation
  // has started, on a line above the field. Either carries the way back to the whole design.
  const clearScope = (
    <button type="button" className="axp-icon-btn" aria-label="Clear the selection and ask about the whole design" title="Ask about the whole design" onClick={clearFocus}>
      <X size={13} aria-hidden="true" />
    </button>
  );
  return (
    <Panel
      fill
      toolKey="archie"
      label="Ask Archie"
      icon={<ArchiePortrait />}
      title="Archie"
      revealKey={revealKey}
      actions={turns.length > 0 && (
        <button type="button" className="axp-icon-btn" aria-label="Start a new conversation" title="New chat" onClick={newChat} disabled={busy}>
          <MessageSquarePlus size={15} aria-hidden="true" />
        </button>
      )}
      closeLabel="Close Archie"
      onClose={onClose}
    >
      {review && <div className="axp-review">{!reviewDetail && <div className="axp-review-label">Current design</div>}{review}</div>}
      {unavailable && !reviewDetail && <div className="axp-service-status" role="status"><strong>Archie is unavailable</strong><span>This server needs an API key.</span></div>}
      <div
        className="axp-messages"
        ref={list}
        aria-live="polite"
        hidden={reviewDetail}
        onScroll={(event) => {
          const { scrollTop, scrollHeight, clientHeight } = event.currentTarget;
          const atEnd = scrollHeight - scrollTop - clientHeight <= FOLLOW_SLACK_PX;
          following.current = atEnd;
          setScrolledUp(!atEnd);
        }}
      >
        {turns.length === 0 && (
          <div className="axp-archie-welcome">
            <span className="axp-archie-welcome-face"><ArchiePortrait /></span>
            <div>
              <strong>Explore your design with Archie</strong>
              <p>Ask how your components work together, or choose a question below.</p>
            </div>
          </div>
        )}
        {turns.map((turn) =>
          turn.role === "user" ? (
            <div key={turn.id} className="axp-turn" data-role="user">
              <span className="axp-turn-label">You{turn.focusCount > 0 && ` · ${components(turn.focusCount)}`}</span>
              <p className="axp-message" data-role="user">{turn.text}</p>
            </div>
          ) : (
            <div key={turn.id} className="axp-turn" data-role="assistant">
              <span className="axp-turn-label">Archie</span>
              {turn.text && <p className="axp-message">{turn.text}</p>}
              {!turn.text && !turn.done && !turn.error && <ArchieThinking />}
              {turn.suggestions.map((suggestion) => (
                <SuggestionCard
                  key={suggestion.id}
                  suggestion={suggestion}
                  status={turn.applied[suggestion.id]}
                  streaming={!turn.done}
                  onApply={() => apply(turn.id, suggestion)}
                  previewing={previewed === suggestion}
                  onPreview={onPreview && (() => {
                    const key = `${turn.id}:${suggestion.id}`;
                    setPreviewKey((current) => (current === key ? null : key));
                  })}
                />
              ))}
              {turn.notes.map((note, index) => (
                <p key={index} className="axp-message" data-tone="soft">{note}</p>
              ))}
              {turn.error && <p role="alert" className="axp-message" data-tone="danger">{unavailable && turn.error === NOT_CONFIGURED ? "Not answered · Archie unavailable" : turn.error}</p>}
            </div>
          ),
        )}
        {scrolledUp && (
          <button type="button" className="axp-jump" onClick={toEnd}>
            <ArrowDown size={13} aria-hidden="true" /> Jump to latest
          </button>
        )}
      </div>
      {turns.length === 0 && !reviewDetail && (
        <div className="axp-suggested-questions" role="group" aria-label="Suggested questions">
          {scoped && <div className="axp-suggestion-scope"><span>Ask about {scope}</span>{clearScope}</div>}
          {(scoped ? FOCUS_STARTERS : STARTERS).map((question) => (
            <button key={question} type="button" className="axp-suggestion-button" disabled={busy} onClick={() => void ask(question)}>{question}</button>
          ))}
        </div>
      )}
      {scoped && turns.length > 0 && !reviewDetail && (
        <div className="axp-compose-scope"><PanelGroup title={`About ${scope}`} meta={clearScope} /></div>
      )}
      <form
        className="axp-compose"
        hidden={reviewDetail}
        onSubmit={(event) => {
          event.preventDefault();
          void ask(draft);
        }}
      >
        <textarea
          className="axp-textarea"
          rows={1}
          value={draft}
          disabled={busy}
          maxLength={4_000}
          placeholder={scoped ? `Ask about ${scope}…` : "Ask about the design…"}
          aria-label="Ask Archie"
          title="Enter to send · Shift+Enter for a new line · Shift+drag on the canvas to ask about part of the design"
          onChange={(event) => setDraft(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && !event.shiftKey) {
              event.preventDefault();
              void ask(draft);
            }
          }}
        />
        {busy ? (
          <PanelAction onClick={() => abort.current?.abort()}>
            <Square size={12} aria-hidden="true" /> Stop
          </PanelAction>
        ) : (
          <PanelAction type="submit" variant="primary" disabled={!draft.trim()} title={usage ? usageLabel(usage) : undefined}>
            <Send size={13} aria-hidden="true" /> Send
          </PanelAction>
        )}
      </form>
    </Panel>
  );
}
