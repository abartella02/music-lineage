# Lineage

A daily music-influence chain puzzle. Two artists sit at opposite corners; you connect them by adding artists whose work shaped — or was shaped by — someone already on the board.

> Metallica ← Black Sabbath ← The Beatles

Built with **Next.js 16**, **React 19**, **TypeScript**, and **Tailwind CSS**. No database and no external API: the influence graph ships with the app.

## Run it

```bash
npm install
npm run dev        # http://localhost:3000
npm run build      # production build
npm run check:data # validate the graph and puzzle list
```

## How the game works

- Each puzzle has a **start** and a **target** artist.
- Any artist in the catalog can be played. If they have a documented influence edge to **any** artist already on the board (endpoints included), a line is drawn between them.
- An unlinked guess is still placed on the board, in the **not connected** band, and still counts as a move.
- Links are **undirected for play** — "influenced" and "influenced by" both count — but every line on the board is an arrow pointing from the influencer to the influenced.
- The board **branches**: a guess only has to touch the existing graph, not the most recent name.
- The puzzle is solved as soon as a path exists between the two endpoints.
- `par` is the number of intermediate artists on the shortest known path.
- Three hints per puzzle. A hint always names an artist on a real path toward the target.
- Daily progress, streaks, and results are stored in `localStorage`.
- Practice mode generates random pairs with at least three links between them.

## Data

```
src/data/artists.json     # id, name, aliases, genres, era, origin
src/data/influences.json  # { from, to, note? } — "from influenced to"
src/data/puzzles.json     # { start, target } pairs, cycled by date
```

### Add an artist

Append an entry to `artists.json`:

```json
{
  "id": "blue-oyster-cult",
  "name": "Blue Öyster Cult",
  "genres": ["Hard Rock", "Heavy Metal"],
  "era": "1960s–present",
  "origin": "US",
  "aliases": ["BOC"]
}
```

Use a lowercase, hyphenated `id`. Add aliases for common spellings and abbreviations — matching is accent-insensitive, ignores punctuation, and strips a leading "The".

### Add an influence edge

Append to `influences.json`. Direction matters for display; validation is undirected.

```json
{ "from": "blue-oyster-cult", "to": "metallica", "note": "Optional context shown when the node is selected" }
```

Run `npm run check:data` afterwards. It verifies:

- unique artist ids and valid edge endpoints;
- no self-loops or duplicate directed edges;
- the graph is fully connected;
- every puzzle references real artists, is not a duplicate, and has a real path.

### Daily rotation

`src/lib/graph.ts` maps the UTC date to an index in `puzzles.json`:

```ts
const EPOCH_UTC = Date.UTC(2026, 11, 4); // puzzle #1
```

Change the epoch to set launch day. Puzzles cycle through the list in order. `npm run check:data` warns if a pair is closer than two links.

## Project layout

```
src/app/page.tsx              server component, picks today's puzzle
src/app/layout.tsx            metadata and global shell
src/components/Game.tsx       game state, input, persistence
src/components/ChainGraph.tsx influence web: layered layout, arrows, node detail
src/components/WinDialog.tsx  result, share text, countdown
src/components/HowToPlay.tsx  rules
src/components/Dialog.tsx     shared modal shell
src/lib/graph.ts              name matching, edges, BFS, hints, daily rotation
src/lib/storage.ts            localStorage and stats
scripts/check-data.mjs        graph + puzzle validator
```

## Known limits / next steps

- **85 artists, 165 edges.** The graph is intentionally rock/metal-first. Expanding genres means adding nodes and edges; the engine is genre-agnostic.
- **Data is bundled client-side.** A determined player can read the graph from the JS bundle. Moving validation to a route handler would make the daily answer harder to inspect, at the cost of a round trip per guess.
- **Curation is opinionated.** Edges are drawn from widely reported interviews, liner notes, and music histories. Add notes for contested links.
- Ideas: accounts and cross-device streaks, a stats screen with distribution, a share image, "only artists from this decade" variants, and a submissions flow for new edges.

## License

MIT (add your name and year before publishing).
