# Explore Map — planning notes

Branch: `feat/antd-explore-map` (off `feat/antd-control`)
Status: planning
Last updated: 2026-12-11

## Confirmed decisions

- MVP starts with a **focus-driven neighbourhood**; a persistent, visited world comes later.
- **Node dragging is removed.** Clicking/tapping a card focuses that artist. Drag-panning is
  also off on this branch: with focus recentering, there was nothing outside the current tree
  to pan to. A whole-graph panning-first experiment lives on its own branch.
- Start with **8 ancestors and 8 descendants** per neighbourhood, then “load more”.
- The focus card is **part of the world** and pans with everything else. The map is made of
  many artist cards; the artist currently being centred gets the focused treatment, and
  earlier focus cards remain in the world.
- Layout: **deterministic radial/tree slots + one-shot collision pass** (confirmed).

## Whole-graph panning experiment (`feat/explore-pannable-graph`)

The focus-driven branch above left panning with nowhere to go. This branch flips the model:
the whole published graph is laid out once and panning through it is the main way to travel.

- `scripts/layout-explore-graph.ts` (`npm run graph:layout`) groups the published graph into
  scenes with Louvain. **Influential artists get much bigger cards** (size grows ~sqrt(degree)),
  so a hub has real perimeter; link distance is the sum of the two card radii, which rings a
  hub's ancestors/descendants just outside it. A separation pass removes overlaps, then scene
  boxes are arranged with dark space between them. Output: `src/data/explore-graph-layout.json`
  (each node carries `x`, `y` and a `scale`). The result reads as separate constellations with
  bright hub stars rather than one tangled web of equal cards.
- `src/server/explore-layout.ts` indexes those positions with a spatial grid, so the server can
  page slices of the web on demand. `exploreGraphRegionAction(bounds, detail)` returns cards
  for the viewport bounds when zoomed in, or just the coordinate table and edges for overview
  zoom. The client never paints the entire graph as DOM cards.
- `ExploreMap` renders only a **radius around the camera centre** (cards, dots and edges fade
  out toward the edge of that radius), so you always see one local constellation instead of the
  whole tangled graph. Dragging pans, wheel/buttons zoom, and the minimap shows every
  constellation; clicking/dragging the minimap snaps to the nearest star. Search and drawer
  links move the camera to that artist's fixed position. Clicking a card only inspects it.
- Edges and overview dots render on a canvas; zoomed-in cards render as HTML. Edge drawing is
  sampled and radius-culled so lines stay sparse and legible.
- Details drawer still loads the selected artist's ancestors/descendants through the existing
  bounded neighbourhood API.

## 1. Goal

Turn the Explore page from a recentered radial view into a navigable influence map:
a continuous web of artists that you can **zoom** and **travel through** without losing the
surrounding context, while keeping the ancestor/descendant, spider-web/tree character of the
current page. A later experiment inverts the navigation: lay out the whole graph and make
panning the primary way to move through it.

The map is exploratory, not a puzzle. It should reward wandering, make large neighbourhoods
legible, and never try to render the full 5,000-artist graph at once.

## 2. What exists today

- `src/components/ExploreTree.tsx`
  - fixed-height radial stage; focus card in the centre;
  - up to `NODES_PER_SIDE` ancestors on the left and descendants on the right;
  - nodes can be dragged to adjust the local layout;
  - clicking a node re-centres on that artist via `travel()` / `go()`;
  - search, trail, expandable lists, the `+N more` trigger and the Ant Design shell.
- `src/server/explore.ts`
  - `getExploreView()` returns the focus, up to `MAX_BRANCHES = 30` cards and the true
    ancestor/descendant totals;
  - `getExploreBranches()` returns every neighbour of one artist for the expandable lists;
  - adjacency is cached from the in-memory graph index.
- `src/app/actions.ts`
  - `exploreBranchesAction(id)` returns all neighbours;
  - `resolveArtistAction(query)` powers search.
- `src/lib/engine/explore-types.ts`
  - `ExploreCard`, `ExploreBranch`, `ExploreView`.
- The graph has ~5,000 artists and ~48,000 published edges. Some artists have hundreds of
  neighbours, so all-at-once rendering is not an option.

### MVP shell landed

- `src/components/ExploreMap.tsx` replaces `ExploreTree` on `/explore`.
- `getExploreNeighborhood()` returns the focus, 8 ancestors, 8 descendants and the full
  per-side totals; `exploreNeighborhoodAction()` powers focus changes.
- The shell has wheel zoom, click-to-focus, a persistent world with multiple visited/focus
  cards, a breadcrumb trail, a details drawer, search and FloatButton zoom/recenter controls.
- Node dragging is gone, and drag-panning was removed because the focus-driven tree left
  nothing off-screen to explore.
- Deliberately still open: pinch zoom, viewport culling/pruning, camera state in the URL,
  full/paged branch lists in the drawer, search suggestions, and the mobile bottom sheet.

## 3. Product principles

1. **Map first.** On this branch, clicking a card is how you travel; zoom and recenter frame
   the tree.
2. **Keep context.** Expanding a node should add to the visible web, not erase it.
3. **Small loads.** Fetch a bounded neighbourhood at a time; never ship the whole graph.
4. **Readable at a glance.** Cards and labels stay legible; edges stay quiet until hovered.
5. **Never punish a big artist.** High-degree artists get paged, sampled or grouped.
6. **Works on touch.** Pinch zoom, tap to focus.
7. **Deliberate transitions.** Camera moves and new-node reveals should feel steady; the old
   tree dissolves rather than snapping away.
8. **Accessible by keyboard.** Pan, zoom, focus and drawer navigation must all be reachable.

## 4. Recommended experience

### MVP (phase 1)

- A full-bleed, world-space canvas with the current focus near the centre.
- Drag anywhere on the background to pan; wheel or pinch to zoom around the pointer.
- Click/tap an artist card to focus it. Cards are not draggable; dragging always pans.
- Focusing a node:
  - keeps the existing world visible;
  - animates the camera to the node;
  - loads its ancestor/descendant neighbourhood (8 per side initially);
  - places new cards in free space around it;
  - adds its edges to the existing web.
- Focus cards live in the world and pan with it; previous focus cards remain visible.
- Search jumps to an artist and moves the camera to that focus.
- A compact trail shows the visited foci and can jump back.
- A drawer holds the focused/selected artist details and the full ancestor/descendant lists.
- Ant Design `FloatButton` controls for zoom in, zoom out and recenter.
- URL keeps at least `?artist=...`.

### Later

- Viewport-based prefetch of nearby nodes.
- Camera state in the URL (`x`, `y`, `z`) for shareable views.
- A minimap for large worlds.
- Canvas/WebGL edge and node rendering if the loaded world grows beyond the DOM budget.
- Full-graph tiles if we ever want to browse the entire graph without a focus.

## 5. Interaction model

| Action | Desktop | Touch |
|---|---|---|
| Zoom | wheel / trackpad pinch | two-finger pinch |
| Focus an artist | click a card | tap a card |
| Open details | click/focus a card; drawer on demand | tap a card; bottom sheet |
| Return | breadcrumb / Back | breadcrumb / Back |
| Recenter | FloatButton | FloatButton |

Rules:

- There is no drag-panning on this branch; the camera moves only on focus, zoom or recenter.
- Clicking a card focuses that artist.
- Clamp zoom to a sensible range (proposal: `0.55`–`2.5`).
- Pan/zoom use CSS transforms on a world wrapper, updated imperatively per animation frame,
  not React state per pointer move.
- Camera moves are short (`~220ms`) with an ease-out; reduced-motion users get an instant jump.

## 6. Layout model

Use **world coordinates** for nodes and edges. The camera is `{ x, y, zoom }`.

- Initial focus at `(0, 0)`.
- Ancestors are placed in columns/arcs to the left; descendants to the right.
- Keep the existing direction language: arrows point influencer → influenced.
- Load 8 per side initially; “load more” extends that side.
- Use a deterministic radial/tree placement for new neighbours:
  - vertical spread based on rank (fame/degree) and available space;
  - collisions resolved with a small separation pass;
  - avoid overlapping other cards, not just the focus.
- When focusing a node:
  - keep its world position;
  - centre it in the viewport without zooming past the width of an 8-card column;
  - place new ancestors further left, descendants further right;
  - keep the previously focused card visible and slide it into its new ancestor or
    descendant slot;
  - fade the rest of the previous tree out, then prune it once the dissolve finishes;
  - fade the new cards and edges in over the same window.
- Every artist card lives in the world and pans with it. The centred card gets the focused
  treatment; earlier focus cards remain in the world as normal cards.
- Maintain a **node budget** (proposal: 250 loaded nodes / 600 edges in phase 1–2).
  - When exceeded, fade and prune nodes farthest from the camera or older than the
    last N focuses.

### Layout approach (#5)

Two options:

- **Deterministic radial/tree slots** — ancestors fan left, descendants fan right, each new
  card gets a predictable free slot. Stable and easy to read; no motion once placed.
- **Constrained force layout** — cards repel each other and edges pull connected cards
  together, with soft directional constraints. More organic, but positions can drift when
  new cards load and it costs more CPU.

**Recommendation:** deterministic radial/tree slots plus a **one-shot collision/separation
pass**. That keeps the current ancestor-left/descendant-right structure and the spider-web
look, while avoiding the jitter and continuous cost of a force simulation.

## 7. Data and loading

Add a paged, directional neighbourhood API rather than reusing the `30`-item view cap.

Proposed server functions:

```ts
type ExploreNeighborhoodRequest = {
  artistId: string;
  ancestorLimit?: number;
  descendantLimit?: number;
  ancestorOffset?: number;
  descendantOffset?: number;
};

type ExploreNeighborhood = {
  focus: ExploreCard;
  ancestors: ExploreBranch[];
  descendants: ExploreBranch[];
  ancestorTotal: number;
  descendantTotal: number;
};
```

- `getExploreNeighborhood()` — bounded cards for the map.
- `getExploreBranches()` — existing full-neighbour list, reused by the drawer/list view.
- `getExploreBranchesPage()` — optional pagination for very high-degree artists.
- Keep the in-memory adjacency cache; sorting by fame/degree is cheap.
- Client cache keyed by artist id; revisiting a focus does not refetch.
- Prefetch the neighbourhood of a hovered node only after a short delay (phase 2).
- Detached misses do not exist on Explore; every branch is a real edge.

Confirmed: **8 cards per side** initially, with “load more” and the drawer carrying the full list.

## 8. Rendering and performance

Recommended phase 1 renderer:

- One transformed world wrapper.
- SVG layer for edges and arrow markers.
- HTML cards for nodes (accessible, easy to theme with Ant Design).
- Viewport culling: only render cards/edges whose world bounds intersect the camera.
- Memoized node/edge components; stable keys; no per-frame React updates.
- Pan/zoom via `transform: translate3d(...) scale(...)` on the world wrapper.
- `requestAnimationFrame` for camera animation; pointer events update refs.
- Lazy images (`loading="lazy"`, low-res thumbnails).
- `startTransition` for focus changes that add many nodes.
- Node budget and edge budget; degrade to simplified dots if needed.
- If the DOM world grows beyond ~500 nodes, evaluate Canvas/WebGL for edges and non-focus
  nodes while keeping the focus card as HTML.

## 9. Ant Design composition

Keep the console visual language from `feat/antd-control`.

Proposed component tree:

```text
ExploreMapPage
  ExploreMapProvider        (nodes, edges, focus, camera, trail, loading)
    ExploreMapToolbar       (search, relation filter, zoom/recenter)
    ExploreMapCanvas        (pan/zoom surface)
      EdgeLayer             (SVG)
      NodeLayer             (culled cards)
    ExploreMapDrawer        (selected artist, full lists, actions)
    ExploreTrail            (breadcrumb)
```

Ant Design pieces:

- `Layout`, `Card`, `Input`, `Button`, `Segmented`, `Drawer`, `Breadcrumb`, `Tag`, `Badge`,
  `Tooltip`, `FloatButton.Group`, `Spin`, `Empty`, `Alert`, `List`.
- `Segmented` for `All / Ancestors / Descendants` filtering.
- `FloatButton` for `+`, `-`, and recenter.
- `Drawer` for the full neighbour list and details; no giant overlay card in the middle.
- `message`/`Alert` for load failures.

## 10. URL and state

- Phase 1: `?artist=<focus>` only; camera lives in client state.
- Phase 2: add `x`, `y`, `z` (debounced on pan/zoom end) so a view can be shared.
- Keep the trail in client state; optionally persist it in session storage.
- On a direct URL load, centre the focus and load its first neighbourhood.

## 11. Accessibility and mobile

- Keyboard: arrow keys pan, `+`/`-` zoom, `Tab` cycles nodes, `Enter` focuses, `Escape`
  closes the drawer.
- Announce focus changes with `aria-live`.
- `prefers-reduced-motion`: no camera animation; instant focus changes.
- Mobile: hide the minimap; use a bottom sheet/Drawer; one-finger pan and pinch zoom;
  node dragging is disabled everywhere; keep cards compact.
- Ensure edges have accessible summaries; nodes keep clear `aria-label`s.

## 12. Phased plan

### Phase 0 — planning and spike (this branch)

- Commit this plan.
- Spike a throwaway pan/zoom shell on the existing radial data.
- Measure frame time with 100–250 cards and 300–600 edges.
- Decide the node/edge budgets and the initial layout.

### Phase 1 — pannable neighbourhood (MVP)

- World camera, pan and zoom.
- Focus-on-click with a short camera animation.
- Bounded neighbourhood fetch + client cache.
- Node placement and collision pass.
- AntD toolbar, zoom/recenter, trail, drawer.
- Desktop and touch gestures.
- URL focus; no camera URL yet.

### Phase 2 — persistent map

- Keep visited neighbourhoods in the world.
- Load more per side; paged high-degree artists.
- Viewport culling and node/edge budgets.
- Camera state in the URL.
- Hover prefetch.

### Phase 3 — scale and polish

- Minimap.
- Simplified dot rendering for far-away nodes.
- Canvas/WebGL renderer if budgets demand it.
- Full-graph tile browsing as a separate mode.
- Accessibility audit, analytics, empty/loading/error states.

## 13. Decisions and open questions

Resolved:

- MVP: **pannable neighbourhood**; persistent world follows in phase 2.
- Node dragging: **removed**; dragging pans the map.
- Density: **8 cards per side**, then “load more”.
- Focus cards: **world objects**; multiple focus cards coexist and pan with the graph.
- Layout: **deterministic radial/tree slots + one-shot collision pass** (confirmed).

Still open:

1. Show ancestors and descendants together, or default to one relation at a time with a
   filter?
2. Should the details panel be a Drawer on desktop and a bottom sheet on mobile?
3. How aggressively should we prefetch neighbours on hover?
4. When the persistent world lands, how many previous focuses should stay loaded before
   pruning?

## 14. Risks and mitigations

- **High-degree artists** (hundreds of neighbours) — cap per side, page the drawer, never
  render all at once.
- **DOM performance** — cull, memoize, cap the world, move to Canvas if needed.
- **Gesture conflicts** — background pan vs pinch vs card click; define hit areas and use
  pointer capture carefully.
- **Loss of context on focus** — persist visited nodes in the world (phase 2) and animate
  the camera rather than replacing the graph.
- **URL/state drift** — keep the focus in the URL from day one; add camera state only after
  the interaction settles.
- **Layout sprawl** — enforce budgets and prune far-away nodes.

## 15. Success criteria

- Panning feels direct and smooth with 150+ loaded cards.
- A user can move from The Beatles to a second- or third-degree artist without losing the
  previous context.
- High-degree artists remain readable and load in bounded time.
- Mobile pan/zoom and tap-to-focus work without accidental drags.
- Keyboard users can traverse the same paths.
- The page still feels like the Ant Design console, not a generic graph demo.
