"use client";

import type { ReactNode } from "react";
import { Modal } from "@mantine/core";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
};

/**
 * Mantine Modal provides the behaviour (focus trap, focus return, Escape,
 * outside click, scroll lock, aria) and the shell; the palette and type still
 * come from the Lineage theme and Tailwind classes.
 */
export default function Dialog({ open, onClose, title, eyebrow, children }: DialogProps) {
  return (
    <Modal
      opened={open}
      onClose={onClose}
      centered
      size={512}
      radius="lg"
      padding={0}
      overlayProps={{ backgroundOpacity: 0.82, blur: 4 }}
      closeButtonProps={{
        "aria-label": "Close",
        className:
          "rounded-full border border-bone/15 text-parchment/70 transition hover:border-bone/40 hover:text-bone",
      }}
      title={
        <div>
          {eyebrow ? (
            <p className="font-mono text-[10px] uppercase tracking-[0.28em] text-ember">
              {eyebrow}
            </p>
          ) : null}
          <span className="mt-1 block font-display text-3xl leading-none text-bone">{title}</span>
        </div>
      }
      classNames={{
        content: "border border-bone/15 bg-coal shadow-card",
        header: "border-b border-bone/10 px-6 pb-4 pt-5",
        body: "px-6 py-5",
      }}
    >
      {children}
    </Modal>
  );
}
