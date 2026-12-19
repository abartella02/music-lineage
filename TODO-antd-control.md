# Ant Design control room — review notes

Branch: `feat/antd-control`
Worktree: `C:\Shared\music-lineage-antd`
Live: `http://localhost:3002`

## Item list

- [x] **Fixed bottom input** — keep it.
- [x] **Top status / hints** — keep Puzzle and Moves; remove Status and Hints.
  - Revised to **Puzzle · Moves · Shortest · Streak** (shortest solve today + personal streak).
  - Approved and committed.
- [x] **`src` / `tgt` labels** — remove or replace the terminal codes on the board nodes.
  - Removed from the terminal nodes; endpoints now show only the artist name. Approved and committed.
- [x] **Numbered nodes** — remove `N01`-style numbering from placed artists.
  - Removed all visible node numbering; nodes show only the artist name. Approved and committed.
- [x] **Font** — keep it.
- [x] **Useless labelling** — remove “Node map / drag mids” and similar furniture.
  - Removed the whole strip above the canvas, including the `N · E` counter. Approved and committed.
- [x] **“Return to link”** — remove it from the bottom entry section.
  - Removed; only the input/query label remains. Approved and committed.
- [x] **`3 N · 0 E`** — clarify or remove the node/edge counter.
  - Removed along with the node-map strip in item 6. Moot.
- [x] **Inspector spacing** — remove the unnecessary newline / extra bottom space.
  - Removed the minimum height; the panel now sizes to its content. Approved and committed.
- [x] **Practice “Pair PX”** — replace the meaningless pair value.
  - Mobile now reads **MODE / PRACTICE**; desktop rail reads **PRACTICE** instead of `PRAC`. Approved and committed.
- [x] **Difficulty buttons** — keep their appearance.
- [x] **Explore hero tilt** — remove the tilt animation; use a very subtle response when hovering the card or one of its ancestors/descendants.
  - Removed the tilt/glare; the hero now lifts 2px and picks up a cyan border when hovered. Approved and committed.
- [ ] **Explore panning (future)** — long-term goal: drag/pan through the web like a map, with a spider-web/tree feel. Do not implement yet.
- [x] **“Show all [number]” accuracy** — the number is too low for artists with many descendants/ancestors.
  - Explore now carries true ancestor/descendant totals; the section headers and Show all buttons use 59/667 for The Beatles instead of the capped preview. Approved and committed.
- [x] **Hints favor one endpoint** — requesting a hint only seems to give hints about the target artist, not the source artist. It should hint whichever endpoint currently has fewer user-attached nodes.
  - Counts the board component attached to each endpoint and extends the smaller side; verified start-side then target-side hints. Approved and committed.
- [x] **Desktop Hint/Give up sizing** — Hint and Give up should be equal width, about half the New pair button, with a small gap so the pair plus gap fills the same width as New pair.
  - Implemented with a two-column grid; approved and committed.
- [x] **Give up outline** — the “Give up” button needs an outline.
  - Switched to the default outlined button; it matches Hint at 116px and the same border. Approved and committed.
- [x] **Composer caret alignment** — the input/search box caret is not vertically centered with the text; it sits a little too far down.
  - Moved type/line-height onto the inner AntD input; both the game composer and explore search now use the mono line box and a cyan caret. Approved and committed.
- [x] **Verbosity / redundant info** — the page is too verbose. Meaningless labels everywhere, redundant and useless info. Examples:
  - “Training simulation”
  - Difficulty label under Practice — the difficulty selector is literally right there.
  - “Operator” box — what do “operator” and “local” mean? What does “best” mean?
  - “Node map / drag mids” and `2N 0E`
  - “Telemetry” should just say “Stats”.
  - “Live” in the telemetry box is unneeded.
  - Hints and hints remaining are displayed twice — once in the selector, once in the telemetry box.
  - Mode is displayed twice — once in the selector, once in the telemetry box.
  - “Practice” is shown twice — once in the selector, once in the “Board / link matrix” box.
  - Removed the Training/Daily eyebrow, the Difficulty labels, the Operator box, the Live tag, the duplicate Hints/Mode rows, and the practice suffix on the board header. Approved and committed.
- [x] **Inspector transition** — add a transition when switching between the default message (“Add an artist …”) and the artist details that appear when hovering over one of the nodes.
  - Added a 150ms fade + 4px slide with a snappy easing curve; verified on hover. Approved and committed.
- [x] **Endpoint labels** — “SRC / ORIGIN” should just say “Origin”; “TGT / DESTINATION” should just say “Destination”.
  - Rail now reads Origin and Destination; the SRC/TGT prefixes are gone. Approved and committed.
