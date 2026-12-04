"use client";

import type { ReactNode } from "react";
import { useEffect } from "react";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
};

export default function Dialog({ open, onClose, title, eyebrow, children }: DialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = previous;
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <button
        type="button"
        aria-label="Close dialog"
        onClick={onClose}
        className="absolute inset-0 h-full w-full cursor-default bg-ink/80 backdrop-blur-sm"
        tabIndex={-1}
      />
      <div className="animate-rise relative z-10 max-h-[90vh] w-full max-w-lg overflow-y-auto scrollbar-thin rounded-2xl border border-bone/15 bg-coal shadow-card">
        <div className="flex items-start justify-between gap-4 border-b border-bone/10 px-6 pb-4 pt-5">
          <div>
            {eyebrow ? (
              <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-ember">
                {eyebrow}
              </p>
            ) : null}
            <h2 className="mt-1 font-display text-3xl leading-none text-bone">{title}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full border border-bone/15 px-2.5 py-1 font-mono text-xs text-parchment/70 transition hover:border-bone/40 hover:text-bone"
            aria-label="Close"
          >
            ✕
          </button>
        </div>
        <div className="px-6 py-5">{children}</div>
      </div>
    </div>
  );
}
