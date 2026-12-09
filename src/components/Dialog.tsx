"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import type { ReactNode } from "react";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
};

/**
 * Radix Dialog gives us the behaviour (focus trap, focus return, Escape,
 * outside click, scroll lock, aria wiring) while the visuals stay the same
 * Tailwind shell the rest of the app uses.
 */
export default function Dialog({ open, onClose, title, eyebrow, children }: DialogProps) {
  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-ink/80 backdrop-blur-sm" />
        <DialogPrimitive.Content
          aria-describedby={undefined}
          className="fixed left-1/2 top-1/2 z-50 w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 focus:outline-none sm:w-full"
        >
          <div className="animate-rise max-h-[90vh] overflow-y-auto scrollbar-thin rounded-2xl border border-bone/15 bg-coal shadow-card">
            <div className="flex items-start justify-between gap-4 border-b border-bone/10 px-6 pb-4 pt-5">
              <div>
                {eyebrow ? (
                  <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-ember">
                    {eyebrow}
                  </p>
                ) : null}
                <DialogPrimitive.Title asChild>
                  <h2 className="mt-1 font-display text-3xl leading-none text-bone">{title}</h2>
                </DialogPrimitive.Title>
              </div>
              <DialogPrimitive.Close asChild>
                <button
                  type="button"
                  className="rounded-full border border-bone/15 px-2.5 py-1 font-mono text-xs text-parchment/70 transition hover:border-bone/40 hover:text-bone"
                  aria-label="Close"
                >
                  ✕
                </button>
              </DialogPrimitive.Close>
            </div>
            <div className="px-6 py-5">{children}</div>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
