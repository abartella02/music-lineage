# Lineage

A daily music-influence chain puzzle. Two artists sit at opposite corners; you connect them by adding artists whose work shaped — or was shaped by — someone already on the board.

> Metallica ← Black Sabbath ← The Beatles

Built with **Next.js 16**, **React 19**, **TypeScript**, **Tailwind CSS**, and **Postgres** (via Drizzle ORM). The influence graph lives in Postgres; the app loads it on the server and sends the client only the board it has placed.

The playable graph currently holds **5,000 artists and 42,000+ published influence edges**, seeded from the curated rock/metal set plus a reconciled candidate import.

## Run it

Postgres runs in Docker. The repo includes a compose file; any Postgres 17 instance works.

```bash
# start the database (Docker Desktop, or Docker inside WSL)
docker compose up -d

cp .env.example .env.local

npm install
npm run db:setup   # migrations + the curated 85-artist baseline
npm run dev        # http://localhost:3000
```

`db:setup` gives you the small curated puzzle set. To load the full 5,000-artist graph, follow [Expanding the graph](#expanding-the-graph).

Other scripts:

```bash
npm run build        # production build
npm run db:generate  # generate a migration from src/db/schema.ts
npm run db:migrate   # apply pending migrations
npm run db:seed      # rebuild from src/data/*.json (destructive)
npm run db:export    # write a private snapshot to exports/ (gitignored)
npm run db:studio    # browse the tables in Drizzle Studio
npm run check:data   # validate the curated src/data snapshots
npm run check:db     # validate the live graph, identities and puzzles
```

## How the game works

- Each puzzle has a **start** and a **target** artist.
- Any artist in the catalog can be played. If they have a documented influence edge to **any** artist already on the board (endpoints included), a line is drawn between them.
- An unlinked guess is still placed on the board, unattached, and still counts as a move.
- Links are **undirected for play** — "influenced" and "influenced by" both count — but every line on the board is an arrow pointing from the influencer to the influenced.
- The board **branches**: a guess only has to touch the existing graph, not the most recent name.
- Placed names **float** in a live force layout and can be dragged to rearrange the web; the start and target stay pinned to opposite sides.
- The puzzle is solved as soon as a path exists between the two endpoints.
- `par` is the number of intermediate artists on the shortest known path.
- Three hints per puzzle. A hint always names an artist on a real path toward the target.
- Guess resolution, hints, practice pairs and the give-up route all run as **server actions**. The browser never receives the full graph — only the artists it has placed, the edges between them, and (after a give-up) the shortest route.
- Daily board progress is stored in `localStorage`; **solves and streaks are recorded server-side** against an anonymous player id in an HttpOnly cookie, so clearing the browser does not reset a streak.
- Practice mode generates random pairs with at least three links between them.
- **Explore** (`/explore`) is a pannable influence map: drag the canvas to pan, scroll to zoom, and click a card to focus it. Focusing loads an 8+8 ancestor/descendant neighbourhood while previously loaded cards stay in the world; a trail rewinds the journey and the details drawer shows the focused artist's metadata. Like the game, the page only receives bounded neighbourhoods, never the full graph.

## Data

**Postgres is the source of truth at runtime.** Two inputs feed it:

| Input | Purpose | Committed? |
| --- | --- | --- |
| `src/data/*.json` | The curated 85-artist baseline used by `db:seed` and `check:data` | yes |
| `imports/influence_data.csv` | AllMusic-derived candidate graph (2021 ICM Problem D) | no, gitignored |

The bulk import is used **only for candidate discovery**. It is never bundled into the app and never written to the curated snapshots. `db:export` writes the live graph to `exports/` for private backup; that directory is gitignored.

```
src/data/artists.json     # id, name, aliases, genres, era, origin
src/data/influences.json  # { from, to, note? } — "from influenced to"
src/data/puzzles.json     # { start, target } pairs, cycled by date
```

Tables (`src/db/schema.ts`):

```
artists               id, name, era, origin, fame, obscurity, status, image_url, image_page, image_width
artist_aliases        alias + normalized form, one row per alias
artist_external_ids   allmusic | musicbrainz | wikidata | wikipedia keys
genres                normalized genre names
artist_genres         join table with display order
influences            from, to, note, confidence, obscurity, status
sources               citation: url, title, quote, revision id
influence_sources     evidence attached to an edge
wikipedia_checks      cached article scans, one row per artist
wikipedia_section_scans  cached wikitext section scans, one row per artist
band_members          band + member pairs from Wikidata P463/P527
players               anonymous player id, created/last seen
player_days           one row per player per UTC day, for active counts
daily_solves          first solve of each daily puzzle per player (streaks)
puzzles               cycle index, endpoints, frozen par + solution path
```

Direction matters: an `influences` row reads "from influenced to", so `from` is the influencer. Validation is undirected.

Era, genres and origin are populated by the import and the curated baseline; `graph:enrich` fills them from Wikidata for artists the import never listed (mostly Wikipedia discoveries).

### Status and confidence

Artists are `published`, `candidate` or `hidden`. Imports land as candidates; `graph:publish` promotes the connected, deduplicated core and hides duplicate names.

Edges are `draft` or `published`, with confidence:

- `documented` — hand-curated edges.
- `dataset` — imported from the AllMusic-derived candidate set; published only after the publish step.
- `verified` — a Wikipedia article independently states the relationship; the edge carries its own citation row.
- `inferred` — derived from band membership (see below), never stated as such anywhere; carries the member's evidence plus a membership citation.

`graph:verify` scans an artist's Wikipedia article once and can attach evidence to many edges, so verification is resumable and cheap relative to checking pairs one at a time.

### Band inheritance

An artist who shaped **Freddie Mercury** most likely shaped **Queen** too, even though no source says "X influenced Queen". `graph:members` reads Wikidata membership (`P463` on people, `P527` on groups) into `band_members`, and `graph:inherit` copies each member's **incoming** influences onto their band as `inferred` edges:

```
X → Freddie Mercury   becomes   X → Queen   (note: "Member inheritance: Freddie Mercury")
```

The rule is deliberately one-directional and narrow:

- Only a member's own influences are carried **to the band**; a member's influence on others says nothing about the band.
- Influences that came from **inside the same band** are skipped (that chemistry is already represented).
- Pairs the band is already connected to, in either direction, are left alone.
- At most 30 inherited edges per band, ordered by the influencer's fame, to keep prolific line-ups from flooding the graph.

Every inherited edge copies the evidence rows of the member edge and adds a Wikidata membership citation, so it is never uncited. Current build: 546 memberships across 377 bands produced 3,626 inferred edges.

### Players and privacy

There are no accounts. `src/proxy.ts` issues an opaque UUID in an HttpOnly, SameSite=Lax cookie (`lineage_player`) on the first visit.

- `players` and `player_days` record activity so `stats:players` can report total players and daily active counts.
- `daily_solves` stores the **first solve of each puzzle per player** — that is where streaks come from. The server records it when a daily board is completed and `getDailySetup` returns the player's stats, so the client never computes them.
- No email, account or IP address is stored. The id is random and only links a browser to its own results.

`npm run stats:players` prints totals, the last seven days of activity and today's solve distribution.

### Wikipedia section discovery

`graph:verify` only confirms edges that already exist. `graph:discover` goes the other way: it reads each artist's article and mines the sections where editors actually state influence, then creates new edges (and the artists they mention) from what it finds.

- **`Influences` / `Musical style and influences` / `Musical development`** — names here influenced the article's artist, so the edge is written `mentioned → artist`.
- **`Legacy` / `Impact` / `Influence on…`** — names here were influenced by the artist, so the edge is written `artist → mentioned`.

Direction comes from the heading, not from sentence guesswork, and a link only counts when it follows an influence cue in the same sentence ("was influenced by", "influences include", "cited X as an influence") or sits in a bullet list inside the section. That keeps reviewers and publications named earlier in a sentence from becoming "influences". The plural distinction matters: **Influences** is what shaped the artist, a bare **Influence** heading is what the artist shaped, and legacy sections that list covers or tribute albums are skipped.

Every mentioned page is followed to Wikidata and kept only if it has a MusicBrainz artist id, so critics, labels and album articles are dropped. New artists land as `candidate` and new edges as `draft` with a Wikipedia citation (URL pinned to the revision, heading and quote). A cue-bearing sentence upgrades the edge to `verified`; list-only matches stay `dataset`. Nothing reaches the game until `graph:publish`.

```bash
npm run graph:discover -- --limit=200          # resumable, degree-ordered
npm run graph:discover -- --limit=50 --dry-run # print edges, write nothing
npm run graph:discover -- --limit=200 --refresh # rescan already-scanned articles
npm run graph:discover -- --audit              # re-check discovered artists' Wikidata types
npm run graph:discover -- --audit --delete     # remove off-type artists and their edges
npm run graph:discover -- --artist=frank-zappa # re-scan one article by artist id
```

Scanned articles are recorded in `wikipedia_section_scans`, so a later run picks up where the last one stopped. Run `graph:publish` and `graph:score` afterwards as usual. Article text is fetched live and only quoted in citation rows, so nothing from Wikipedia is vendored into the repo; keep the attribution in `sources` if you redistribute the database.

### Obscurity

Every artist carries an `obscurity` score from 0 (household name) to 1 (effectively unknown). It is not a quality judgment — it is a fairness dial for a game that expects players to recognise names.

`graph:score` derives it from three signals:

- **Wikidata sitelinks (`fame`)** — the main signal. How many language Wikipedias have an article is a decent proxy for cultural footprint.
- **Graph degree** — a small weight, so heavily documented but little-translated artists are not written off.
- **Identity coverage** — an artist with no Wikidata item is capped at 0.85 because there is no evidence anyone outside the source dataset knows them.

The score is stored in the database and refreshed by `graph:publish` automatically. Practice endpoints default to `obscurity <= 0.55` (about 4,000 artists), and practice mode offers five difficulty buckets so you can choose how far into the catalogue to play: household (0–0.15), niche (0.15–0.4), deep cut (0.4–0.6), underground (0.6–0.8) and impossible (0.8–1.0). Near-miss suggestions prefer better-known names, and hint paths favour famous intermediates. Obscure artists remain guessable — the score only shapes what the game offers you, not what you may type.

### Expanding the graph

Download the 2021 ICM Problem D `influence_data.csv` into `imports/` (it is gitignored), then:

```bash
npm run graph:import                      # candidates + AllMusic identity keys
npm run graph:resolve -- --provider=names --limit=6000
npm run graph:resolve -- --provider=wikipedia   # fallback for missing Wikidata labels
npm run graph:publish                     # promote 5,000 connected artists
npm run graph:score                       # refresh obscurity scores
npm run graph:images                      # fetch portraits from Wikidata P18
npm run graph:enrich                      # fill missing era, genres and origin from Wikidata
npm run graph:enrich -- --top             # strengthen household/niche era + genres in place
npm run graph:clean-pop-rock              # drop the broad Pop/Rock bucket from non-rock pop artists
npm run graph:verify -- --limit=200       # optional: add Wikipedia citations
npm run graph:discover -- --limit=200     # optional: mine influence/legacy sections
npm run check:db
npm run stats:players                     # player totals, daily actives and solves
```

- `graph:import` matches curated artists by normalized name (using the active year to break ties), keeps an AllMusic id for every imported artist, and inserts edges as drafts.
- `graph:resolve` batch-resolves exact English labels through Wikidata, storing QIDs, MusicBrainz ids, English Wikipedia titles and sitelink counts (`fame`). If a label is missing, `--provider=wikipedia` looks names up as article titles instead, and `--provider=musicbrainz` is the slow exact-name fallback.
- `graph:publish` selects the giant connected component, keeps one artist per normalized name, publishes the core and its edges, and repairs any puzzle pair that the larger graph made adjacent. Artists already published keep a 2,000-point head start, so the playable set turns over gradually; a famous act known only from Wikipedia discovery still replaces a much more obscure published artist.
- `graph:score` recomputes the artist-level obscurity score used to keep practice pairs and suggestions guessable. `graph:publish` runs it automatically.
- `graph:images` reads the Wikidata P18 claim, asks Commons for the real file width, retries soft files through the English Wikipedia page image, and keeps the sharpest version it finds (served as an 800px thumbnail). Low-resolution portraits are kept on purpose — a slightly blurry photo reads better than a monogram — and `image_width` records the delivered size so soft files can be filtered again later.
- `graph:enrich` fills what the AllMusic import cannot: era from P2031/P2032 (work period) or P569/P570 (born/died) and P571/P576 (founded/dissolved), genres from P136, and origin from P495/P27. It only touches missing fields unless `--refresh` is passed, so curated and imported values stay authoritative. `--top` refreshes household and niche artists in place (obscurity below 0.4): active-year eras, origin, and up to seven canonical genres, keeping existing genres and cleaning legacy names such as `R&B;`.
- `graph:clean-pop-rock` removes the broad AllMusic `Pop/Rock` bucket from artists who have a pop genre but no specific rock-family genre (rock, punk, metal, hardcore, grunge, emo, thrash, core), then sorts the remaining pop/urban genres so `Pop` leads. True rock and punk artists keep the bucket. Current pass: 364 artists.
- `graph:verify` reads Wikipedia articles, stores per-edge citations with revision ids and quotes, and upgrades `dataset` edges to `verified`.
- `graph:discover` mines Wikipedia influence and legacy sections for new artists and edges, inserting them as candidates and drafts with citations. See [Wikipedia section discovery](#wikipedia-section-discovery).

Every step is idempotent and resumable. Identity resolution is cached in `artist_external_ids`; article scans are cached in `wikipedia_checks` and `wikipedia_section_scans`.

### Add an artist to the curated baseline

Append to `artists.json` and re-seed:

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

Append to `influences.json`. `from` is the influencer; `to` is the artist who was influenced.

```json
{ "from": "blue-oyster-cult", "to": "metallica", "note": "Optional context shown when the node is selected" }
```

Then `npm run db:seed`. `npm run check:data` verifies the curated snapshot:

- unique artist ids and valid edge endpoints;
- no self-loops or duplicate directed edges;
- the graph is fully connected;
- every puzzle references real artists, is not a duplicate, and has a real path.

`npm run check:db` runs the same class of checks against the live database instead: published artists and edges, name collisions, components, citation coverage, identity coverage, and puzzle par.

### Daily rotation

`src/lib/engine/graph.ts` maps the UTC date to a cycle index:

```ts
const DEFAULT_EPOCH_UTC = Date.UTC(2026, 11, 4); // puzzle #1
```

Change the epoch to set launch day. Puzzles cycle through the list in order. `graph:publish` recomputes each stored path against the expanded graph and replaces any pair that became directly linked.

## Project layout

```
src/app/page.tsx              server component: picks today's puzzle, sends a minimal board
src/app/explore/page.tsx      server component: one focused artist plus its branches
src/app/actions.ts            server actions: guess, hint, restore, route, practice, stats
src/proxy.ts                  issues the anonymous player cookie
src/app/layout.tsx            metadata and global shell
src/components/Game.tsx       game state, input, persistence
src/components/ExploreTree.tsx graph explorer: radial layout, focus card, trail
src/components/ChainGraph.tsx influence web: force layout, arrows, drag, node detail
src/components/WinDialog.tsx  result, share text, countdown
src/components/HowToPlay.tsx  rules
src/components/Dialog.tsx     shared modal shell
src/lib/engine/types.ts       domain types, dependency-free
src/lib/engine/graph.ts       name matching, edges, BFS, hints, daily rotation
src/lib/engine/explore-types.ts  client-safe explorer shapes
src/lib/storage.ts            localStorage and stats
src/server/graph.ts           server-only cached graph snapshot + index
src/server/game.ts            server-side rules: boards, guesses, hints, practice
src/server/players.ts         anonymous player id, activity and authoritative stats
src/server/explore.ts         focused artist + neighbours for the explorer page
src/db/schema.ts              Drizzle schema
src/db/queries.ts             graph projection queries
src/db/index.ts               lazy connection pool
scripts/seed.ts               curated JSON -> Postgres
scripts/export.ts             Postgres -> private exports/
scripts/import-graph.ts       ICM/AllMusic candidates -> Postgres
scripts/resolve-identities.ts Wikidata / MusicBrainz identity resolution
scripts/fetch-images.ts       Wikidata P18 portraits -> artists.image_url
scripts/enrich-artists.ts     Wikidata era, genres and origin for missing fields
scripts/fetch-members.ts      Wikidata band membership -> band_members
scripts/inherit-influences.ts member influences -> inferred band edges
scripts/publish-graph.ts      select and publish the playable core
scripts/verify-edges.ts       Wikipedia evidence -> verified edges
scripts/check-data.mjs        curated snapshot validator
scripts/check-db.ts           live database integrity report
scripts/player-stats.ts       anonymous player totals, daily actives and solves
scripts/lib/                  CSV parsing, text repair, batching helpers
drizzle/                      generated SQL migrations
```

`src/lib/engine` is pure TypeScript with no framework or database imports, so the same code can later run inside a standalone service. `src/server` is marked `server-only` so it cannot leak into a client bundle. The client component receives DTOs (`BoardState`, `Artist`, `PathStep`), never `GraphData`.

## Known limits / next steps

- **The imported edges are dataset-confidence, not individually verified.** The publish gate keeps the graph connected and deduplicated, and `graph:verify` upgrades edges that Wikipedia supports. Run it broadly before treating the expanded graph as fully sourced.
- **The board is client-owned, the record is not.** A saved board lives in `localStorage`, but solves and streaks are stored server-side against an anonymous cookie. Clearing the browser resets the board, not the streak; there are no accounts yet, so stats cannot follow a player across devices.
- **Wikipedia mining is cue-based, so it is not perfect.** `graph:discover` trusts a link that follows "was influenced by"/"influenced"/"inspired" or sits in a bullet list inside an influence or legacy section. Most matches are right, but a sentence can cite a cover version or a comparison rather than an influence, and legacy list items occasionally name a tribute act. Every discovered edge carries the sentence it came from, so questionable rows are auditable in `sources`; the draft status keeps them out of the game until `graph:publish` promotes the connected core.
- **Non-music mentions are filtered out.** Politicians, writers and film-makers appear in influence prose and some carry MusicBrainz ids for spoken-word releases. Discovery requires a MusicBrainz artist id plus a Wikidata occupation profile that is at least a quarter musical, and bands need a group instance-of. That keeps Ronald Reagan and Oscar Wilde out at the cost of a few edge cases (musicians whose Wikidata occupations are dominated by acting or writing).
- **The daily list is still 44 curated pairs.** The expanded graph is used for guessing, hints, practice and route-finding; generating a larger daily rotation from the 5,000-artist graph is the next content step.
- **Obscurity is a proxy, not a truth.** It leans on Wikidata sitelinks; an artist with a missing Wikidata item looks obscure even if they are famous (74 currently do), and regional stars can score low. The game uses it only to choose defaults you can ignore.
- **Identity resolution favours precision over recall.** Ambiguous duplicate names are left unresolved or hidden rather than guessed.
- Ideas: accounts and cross-device streaks, a stats screen with distribution, a share image, "only artists from this decade" variants, and a submissions flow for new edges.

## License

MIT (add your name and year before publishing).
