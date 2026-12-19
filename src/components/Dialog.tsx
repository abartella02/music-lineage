"use client";

import type { ReactNode } from "react";
import { Modal } from "antd";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
  width?: number;
};

export default function Dialog({
  open,
  onClose,
  title,
  eyebrow,
  children,
  width = 560,
}: DialogProps) {
  return (
    <Modal
      open={open}
      onCancel={onClose}
      footer={null}
      centered
      width={width}
      destroyOnHidden
      maskClosable
      keyboard
      className="console-modal"
      closeIcon={
        <span className="font-mono text-[9px] uppercase tracking-[0.14em] text-steel/70 transition hover:text-bone">
          ESC ✕
        </span>
      }
      title={
        <div className="pr-10">
          <p className="font-mono text-[8px] uppercase tracking-[0.3em] text-cyan">
            {eyebrow ?? "Lineage / system"}
          </p>
          <h2 className="mt-1 font-display text-2xl uppercase leading-none tracking-[0.08em] text-bone">
            {title}
          </h2>
        </div>
      }
      styles={{
        header: {
          borderBottom: "1px solid #1f2d45",
          marginBottom: 0,
          padding: "14px 20px",
        },
        body: { padding: "18px 20px 20px" },
      }}
    >
      {children}
    </Modal>
  );
}
