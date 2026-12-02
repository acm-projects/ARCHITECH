"use client";

import { X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { projectRoute } from "../../lib/routes";
import { ArchieIcon } from "../auth/OnboardingArchie";
import type { Project } from "../projects/projectStore";
import GitRepositoryPicker from "./GitRepositoryPicker";

type SetupStep = "start" | "git";

// New projects open in the default mode; Learn and Challenge are switched from the workspace header.
export default function NewProjectDialog({
  onDismiss,
  onStart,
  isOpening,
  creationError,
  initialGit = false,
}: {
  onDismiss: () => void;
  onStart: () => void;
  isOpening: boolean;
  creationError: string | null;
  initialGit?: boolean;
}) {
  const router = useRouter();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openingRef = useRef(false);
  const [step, setStep] = useState<SetupStep>(initialGit ? "git" : "start");
  const [isImporting, setIsImporting] = useState(false);
  // The Git step's review of the imported compose file.
  const [reviewing, setReviewing] = useState(false);
  const [isNavigating, startNavigation] = useTransition();
  const busy = isOpening || isImporting || isNavigating;

  useEffect(() => {
    const dialog = dialogRef.current;
    const previousFocus = document.activeElement;
    dialog?.showModal();
    return () => {
      dialog?.close();
      if (previousFocus instanceof HTMLElement) previousFocus.focus();
    };
  }, []);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step, reviewing]);

  const openImported = (project: Project) => {
    if (openingRef.current) return;
    openingRef.current = true;
    startNavigation(() => router.push(projectRoute(project.id)));
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby="new-project-title"
      className="ax-new-project-dialog"
      data-step={step === "git" && reviewing ? "review" : step}
      onCancel={event => {
        event.preventDefault();
        if (!busy) onDismiss();
      }}
      onClick={event => {
        if (event.target !== event.currentTarget || busy) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right ||
            event.clientY < bounds.top || event.clientY > bounds.bottom) onDismiss();
      }}
    >
      <div className="ax-new-project-heading">
        <h2 ref={headingRef} tabIndex={-1} id="new-project-title">
          {step === "git" ? (reviewing ? "Review import" : "Choose a repository") : "New project"}
        </h2>
        <button type="button" aria-label="Close new project" onClick={onDismiss} disabled={busy}>
          <X size={16} aria-hidden="true" />
        </button>
      </div>
      {step === "git" && (
        <GitRepositoryPicker
          onBack={() => { setReviewing(false); setStep("start"); }}
          onReviewChange={setReviewing}
          onBusyChange={setIsImporting}
          onImported={openImported}
        />
      )}
      {step === "start" && (
        <div className="ax-new-project-options" aria-busy={busy}>
          <button type="button" onClick={onStart} disabled={busy}>
            <span className="ax-new-project-icon" data-art="archie"><ArchieIcon src="/onboarding/scratch.svg" size={34} /></span>
            Start new space
          </button>
          <button type="button" onClick={() => setStep("git")} disabled={busy}>
            <span className="ax-new-project-icon" data-art="archie"><ArchieIcon src="/onboarding/github.svg" size={34} /></span>
            Connect with Git
          </button>
        </div>
      )}
      {(isOpening || isNavigating) && <p role="status" className="mt-3 text-xs text-neutral-500">Opening workspace…</p>}
      {creationError && step === "start" && <p role="alert" className="mt-3 text-xs text-red-700">{creationError}</p>}
    </dialog>
  );
}
