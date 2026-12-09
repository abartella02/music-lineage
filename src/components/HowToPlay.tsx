"use client";

import {
  Badge,
  Body1,
  Caption1,
  Card,
  Divider,
  Subtitle2,
  makeStyles,
  tokens,
} from "@fluentui/react-components";
import Dialog from "./Dialog";

type HowToPlayProps = {
  open: boolean;
  onClose: () => void;
};

const steps = [
  {
    title: "Read the two names",
    body: "Every daily puzzle drops you between two artists who seem worlds apart. Your job is to build a bridge of influence between them.",
  },
  {
    title: "Add an artist",
    body: "Type any artist you know. If they have a real influence link — in either direction — to someone already on the board, the line draws itself. If not, the name still lands on the board, unattached, and still counts as a move.",
  },
  {
    title: "Close the chain",
    body: "When your additions connect the two starting artists, the puzzle is solved. Fewer moves is better; par is the shortest route we know of.",
  },
];

const useStyles = makeStyles({
  intro: {
    color: tokens.colorNeutralForeground2,
    lineHeight: 1.65,
    margin: 0,
  },
  stepNumber: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    width: "28px",
    height: "28px",
    flexShrink: 0,
    borderRadius: "999px",
    border: "1px solid #c7dcff",
    backgroundColor: "#eff6ff",
    color: "#1557c0",
    fontFamily: "var(--font-mono)",
    fontSize: "11px",
  },
  example: {
    backgroundColor: tokens.colorNeutralBackground2,
    border: `1px solid ${tokens.colorNeutralStroke3}`,
    boxShadow: "none",
  },
  exampleRow: {
    display: "flex",
    flexWrap: "wrap",
    alignItems: "center",
    gap: "8px",
  },
  arrow: {
    color: tokens.colorBrandForeground1,
    fontFamily: "var(--font-mono)",
  },
  note: {
    color: tokens.colorNeutralForeground3,
    lineHeight: 1.6,
  },
  rule: {
    color: tokens.colorNeutralForeground2,
    lineHeight: 1.65,
  },
  label: {
    color: "#1557c0",
    fontFamily: "var(--font-mono)",
    fontSize: "10px",
    letterSpacing: "0.16em",
    textTransform: "uppercase",
  },
  footer: {
    color: tokens.colorNeutralForeground3,
    lineHeight: 1.6,
    fontSize: "11px",
  },
});

export default function HowToPlay({ open, onClose }: HowToPlayProps) {
  const styles = useStyles();

  return (
    <Dialog open={open} onClose={onClose} eyebrow="The rules" title="How to play">
      <div className="space-y-6">
        <Body1 className={styles.intro}>
          <span className="font-semibold text-ink">Lineage</span> is a daily chain puzzle
          about musical influence. You do not need to spell anything cleverly — you need to
          know who borrowed from whom.
        </Body1>

        <div className="space-y-4">
          {steps.map((step, index) => (
            <div key={step.title} className="flex gap-3.5">
              <span className={styles.stepNumber}>{index + 1}</span>
              <div>
                <Subtitle2 className="text-ink">{step.title}</Subtitle2>
                <Caption1 as="p" className={`mt-1 block ${styles.note}`}>
                  {step.body}
                </Caption1>
              </div>
            </div>
          ))}
        </div>

        <Card className={styles.example}>
          <Caption1 className={`mb-3 block ${styles.label}`}>Example</Caption1>
          <div className={styles.exampleRow}>
            <Badge appearance="outline" shape="rounded" size="medium">
              Metallica
            </Badge>
            <span className={styles.arrow}>→</span>
            <Badge appearance="tint" color="brand" shape="rounded" size="medium">
              Black Sabbath
            </Badge>
            <span className={styles.arrow}>→</span>
            <Badge appearance="outline" shape="rounded" size="medium">
              The Beatles
            </Badge>
          </div>
          <Caption1 as="p" className={`mt-3 block ${styles.note}`}>
            Sabbath were inspired by the Beatles, and Sabbath inspired Metallica. One name
            is enough to connect the two corners.
          </Caption1>
        </Card>

        <Divider appearance="subtle" />

        <div className="space-y-3">
          <Body1 as="p" className={styles.rule}>
            <span className={styles.label}>Direction</span> — a link counts whichever way
            the influence flowed. Each arrow points from the influencer to the artist they
            shaped.
          </Body1>
          <Body1 as="p" className={styles.rule}>
            <span className={styles.label}>Board</span> — drag any placed name to rearrange
            the web. The two ends stay pinned to their sides.
          </Body1>
          <Body1 as="p" className={styles.rule}>
            <span className={styles.label}>Hints</span> — three per puzzle. A hint points to
            a real next step, not necessarily the shortest one.
          </Body1>
          <Body1 as="p" className={styles.rule}>
            <span className={styles.label}>Practice</span> — unlimited random pairs, no
            streak, no waiting for midnight. Pick a difficulty from{" "}
            <span className="text-graphite">household</span> down to{" "}
            <span className="text-graphite">impossible</span>; deeper buckets draw from
            artists far fewer people could name.
          </Body1>
        </div>

        <Divider appearance="subtle" />

        <Caption1 as="p" className={`block ${styles.footer}`}>
          Links come from published interviews, liner notes, and music histories — a small
          curated core plus a larger dataset of documented influence claims. The graph is
          deliberately opinionated; if a connection feels missing, it probably is.
        </Caption1>
      </div>
    </Dialog>
  );
}
