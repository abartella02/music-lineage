"use client";

import type { ReactNode } from "react";
import {
  Dialog as MuiDialog,
  DialogContent,
  DialogTitle,
  IconButton,
  Typography,
} from "@mui/material";

type DialogProps = {
  open: boolean;
  onClose: () => void;
  title: string;
  eyebrow?: string;
  children: ReactNode;
};

/**
 * MUI Dialog owns the structure: title bar, close button, divider, scrollable
 * content, backdrop and focus management. Only the palette and type come from
 * the theme, so the shell looks like Material rather than the old card.
 */
export default function Dialog({ open, onClose, title, eyebrow, children }: DialogProps) {
  return (
    <MuiDialog open={open} onClose={onClose} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ pr: 7, pb: 1.5 }}>
        {eyebrow ? (
          <Typography
            variant="overline"
            sx={{
              display: "block",
              color: "primary.main",
              letterSpacing: "0.28em",
              lineHeight: 1.8,
            }}
          >
            {eyebrow}
          </Typography>
        ) : null}
        <Typography variant="h4" component="span" sx={{ display: "block", lineHeight: 1 }}>
          {title}
        </Typography>
        <IconButton
          aria-label="Close"
          onClick={onClose}
          size="small"
          sx={{
            position: "absolute",
            right: 12,
            top: 12,
            border: "1px solid",
            borderColor: "divider",
          }}
        >
          ✕
        </IconButton>
      </DialogTitle>
      <DialogContent dividers>{children}</DialogContent>
    </MuiDialog>
  );
}
