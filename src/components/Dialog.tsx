"use client";

import { Modal, ModalBody, ModalContent, ModalHeader } from "@heroui/react";
import type { ReactNode } from "react";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
};

export default function Dialog({ open, onClose, title, eyebrow, children }: DialogProps) {
  return (
    <Modal
      isOpen={open}
      onClose={onClose}
      placement="center"
      backdrop="blur"
      scrollBehavior="inside"
      size="lg"
      classNames={{
        base: "arena-shell overflow-hidden rounded-[26px] border border-white/10 bg-[#0e0b1f] text-fog",
        backdrop: "bg-[#05040c]/80 backdrop-blur-md",
        wrapper: "z-[60] p-3 sm:p-6",
        header:
          "relative flex-col items-start gap-0 border-b border-white/10 px-5 pb-4 pt-5 pr-12 sm:px-7",
        body: "scrollbar-thin px-5 py-5 sm:px-7",
        closeButton:
          "top-4 right-4 z-10 rounded-full border border-white/15 bg-white/5 text-fog/70 transition hover:border-magenta/50 hover:bg-magenta/10 hover:text-magenta",
      }}
    >
      <ModalContent>
        <ModalHeader>
          <span
            aria-hidden="true"
            className="absolute inset-x-6 top-0 h-px bg-gradient-to-r from-transparent via-magenta to-transparent"
          />
          {eyebrow ? (
            <p className="neon-label text-magenta">{eyebrow}</p>
          ) : null}
          <h2 className="display-pop mt-2 text-3xl uppercase tracking-tight text-fog sm:text-4xl">
            {title}
          </h2>
        </ModalHeader>
        <ModalBody>{children}</ModalBody>
      </ModalContent>
    </Modal>
  );
}
