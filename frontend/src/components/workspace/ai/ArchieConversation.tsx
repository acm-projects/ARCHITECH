import { ArchiePortrait } from "./ArchiePanel";
import { ArrowUpRight } from "lucide-react";
import { useState, type ReactNode } from "react";

export function ArchieMessage({ role, children, focusLabel, showSpeaker = true }: {
  role: "user" | "assistant";
  children: ReactNode;
  focusLabel?: string;
  showSpeaker?: boolean;
}) {
  return role === "user" ? (
    <div className="ax-ai-user">
      {focusLabel && <span className="ax-ai-user-focus">{focusLabel}</span>}
      {children}
    </div>
  ) : (
    <div className="ax-ai-assistant">
      <ArchiePortrait />
      <div className="ax-ai-assistant-content">
        {showSpeaker && <span className="ax-ai-speaker">Archie</span>}
        <div className="ax-ai-message-box">{children}</div>
      </div>
    </div>
  );
}

export function ArchieStarters({ questions, onAsk, dismissedQuestions = [] }: {
  questions: readonly string[];
  onAsk: (question: string) => void;
  dismissedQuestions?: readonly string[];
}) {
  const [hiddenQuestions, setHiddenQuestions] = useState(() => new Set(dismissedQuestions));
  const visibleQuestions = questions.filter(question => !hiddenQuestions.has(question));
  if (visibleQuestions.length === 0) return null;

  return (
    <div className="ax-ai-starters">
      {visibleQuestions.map(question => {
        const dismissing = dismissedQuestions.includes(question);
        return (
          <button
            key={question}
            type="button"
            className="ax-ai-starter"
            data-dismissed={dismissing || undefined}
            aria-disabled={dismissing || undefined}
            tabIndex={dismissing ? -1 : undefined}
            onClick={() => { if (!dismissing) onAsk(question); }}
            onAnimationEnd={event => {
              if (event.animationName !== "ax-ai-prompt-dismiss") return;
              // Keep keyboard focus on an available action when its prompt leaves.
              if (document.activeElement === event.currentTarget) {
                const next = event.currentTarget.parentElement?.querySelector<HTMLButtonElement>("button:not([data-dismissed])")
                  ?? event.currentTarget.closest(".ax-ai-panel")?.querySelector<HTMLButtonElement>(".ax-ai-send");
                next?.focus({ preventScroll: true });
              }
              setHiddenQuestions(previous => new Set([...previous, question]));
            }}
          >
            <span>{question}</span>
            <ArrowUpRight size={12} aria-hidden="true" />
          </button>
        );
      })}
    </div>
  );
}

// Archie takes a moment before answering, like the simulation does: long enough to read as
// thought, short enough not to wait on. Random, so it does not feel mechanical.
const THINKING_MS = { min: 1_200, max: 2_200 } as const;
export const thinkingTime = () => Math.round(THINKING_MS.min + Math.random() * (THINKING_MS.max - THINKING_MS.min));

// While Archie works out an answer: his face bobbing and three dots, the state in words for
// screen readers. Still under reduced motion.
export function ArchieThinking() {
  return (
    <div className="axp-thinking" role="status" aria-label="Archie is thinking">
      <span className="axp-thinking-face"><ArchiePortrait /></span>
      <span className="axp-thinking-text">
        Archie is thinking
        <span className="axp-dots" aria-hidden="true"><i /><i /><i /></span>
      </span>
    </div>
  );
}
