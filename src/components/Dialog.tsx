"use client";

import { useEffect, type ReactNode } from "react";
import {
  Button,
  Dialog as FluentDialog,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  tokens,
} from "@fluentui/react-components";
import { Dismiss24Regular } from "@fluentui/react-icons";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
};

const useStyles = makeStyles({
  surface: {
    width: "calc(100vw - 32px)",
    maxWidth: "560px",
    maxHeight: "min(90vh, 900px)",
    padding: 0,
    overflow: "hidden",
    borderRadius: "22px",
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    backgroundColor: tokens.colorNeutralBackground1,
    boxShadow: "0 24px 80px rgba(31, 35, 40, 0.18)",
  },
  body: {
    padding: 0,
    gap: 0,
    maxHeight: "min(90vh, 900px)",
    overflowY: "auto",
  },
  header: {
    display: "flex",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: "16px",
    padding: "22px 24px 16px",
    borderBottom: `1px solid ${tokens.colorNeutralStroke3}`,
    backgroundImage:
      "radial-gradient(120% 140% at 0% 0%, rgba(31,111,235,0.07), transparent 55%), radial-gradient(90% 120% at 100% 0%, rgba(124,111,214,0.06), transparent 58%)",
  },
  titleBlock: {
    margin: 0,
    display: "flex",
    flexDirection: "column",
    gap: "6px",
    minWidth: 0,
  },
  eyebrow: {
    fontFamily: "var(--font-mono)",
    fontSize: "10px",
    letterSpacing: "0.22em",
    textTransform: "uppercase",
    color: "#1557c0",
  },
  title: {
    fontFamily: "var(--font-display)",
    fontSize: "clamp(26px, 5vw, 32px)",
    lineHeight: 1.02,
    letterSpacing: "-0.015em",
    color: tokens.colorNeutralForeground1,
  },
  close: {
    flexShrink: 0,
    color: tokens.colorNeutralForeground3,
  },
  content: {
    padding: "20px 24px 24px",
  },
});

export default function Dialog({ open, onClose, title, eyebrow, children }: DialogProps) {
  const styles = useStyles();

  // Fluent handles focus trapping and Escape; keep the page itself still too.
  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  return (
    <FluentDialog
      open={open}
      onOpenChange={(_, data) => {
        if (!data.open) onClose();
      }}
    >
      <DialogSurface className={styles.surface} aria-label={title}>
        <DialogBody className={styles.body}>
          <div className={styles.header}>
            <DialogTitle className={styles.titleBlock}>
              {eyebrow ? <span className={styles.eyebrow}>{eyebrow}</span> : null}
              <span className={styles.title}>{title}</span>
            </DialogTitle>
            <Button
              appearance="subtle"
              aria-label="Close dialog"
              icon={<Dismiss24Regular />}
              className={styles.close}
              onClick={onClose}
            />
          </div>
          <DialogContent className={styles.content}>{children}</DialogContent>
        </DialogBody>
      </DialogSurface>
    </FluentDialog>
  );
}
