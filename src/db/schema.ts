import {
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  real,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

/**
 * System of record for the influence graph.
 *
 * Direction convention: an `influences` row reads "from influenced to",
 * so `fromArtistId` is the influencer. The game treats links as undirected,
 * but the data always keeps the real direction.
 */

export const artists = pgTable(
  "artists",
  {
    id: text("id").primaryKey(),
    name: text("name").notNull(),
    era: text("era").notNull().default(""),
    origin: text("origin").notNull().default(""),
    /** Rough public prominence, used to keep puzzle pairs guessable. */
    fame: integer("fame").notNull().default(0),
    /**
     * 0 = household name, 1 = effectively unknown.
     *
     * Derived from Wikidata sitelinks, graph degree and identity coverage by
     * `graph:score`. Used to keep practice endpoints and hints guessable; it is
     * not a judgment about quality.
     */
    obscurity: real("obscurity").notNull().default(0.5),
    /**
     * published | candidate | hidden
     *
     * Curated artists start published. Bulk imports land as candidates and the
     * publish step promotes the playable core, so an interrupted import never
     * leaks half a graph into the game.
     */
    status: text("status").notNull().default("published"),
    /**
     * Portrait from Wikidata (P18), served as a Wikimedia Commons thumbnail.
     * Null when the item has no image; the card falls back to a monogram.
     */
    imageUrl: text("image_url"),
    /** Commons file page, for attribution. */
    imagePage: text("image_page"),
    /** Width of the delivered thumbnail, used to drop visibly pixelated files. */
    imageWidth: integer("image_width"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index("artists_name_idx").on(table.name),
    index("artists_status_idx").on(table.status),
  ],
);

/**
 * External identity keys. Every imported artist keeps the dataset id it came
 * from, and resolution adds MusicBrainz, Wikidata and Wikipedia ids. These are
 * reconciliation keys only: they are never sent to the browser.
 */
export const artistExternalIds = pgTable(
  "artist_external_ids",
  {
    artistId: text("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    /** allmusic | musicbrainz | wikidata | wikipedia */
    provider: text("provider").notNull(),
    externalId: text("external_id").notNull(),
    url: text("url"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.artistId, table.provider] }),
    uniqueIndex("artist_external_ids_provider_external_idx").on(
      table.provider,
      table.externalId,
    ),
    index("artist_external_ids_external_idx").on(table.externalId),
  ],
);

/**
 * Evidence lookups. One row per Wikipedia article we have inspected; edges that
 * matched a sentence in that article get a `sources` row and are upgraded from
 * dataset confidence to verified.
 */
export const wikipediaChecks = pgTable("wikipedia_checks", {
  artistId: text("artist_id")
    .primaryKey()
    .references(() => artists.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  revisionId: text("revision_id").notNull(),
  bytes: integer("bytes").notNull().default(0),
  matched: integer("matched").notNull().default(0),
  checkedAt: timestamp("checked_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Progress marker for section-level discovery (`graph:discover`). Separate from
 * the verification checks because discovery fetches wikitext and mines
 * "Influences"/"Legacy" sections for artists that are not on the board yet.
 */
export const wikipediaSectionScans = pgTable("wikipedia_section_scans", {
  artistId: text("artist_id")
    .primaryKey()
    .references(() => artists.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  revisionId: text("revision_id").notNull(),
  sections: integer("sections").notNull().default(0),
  links: integer("links").notNull().default(0),
  edges: integer("edges").notNull().default(0),
  discoveredAt: timestamp("discovered_at", { withTimezone: true }).notNull().defaultNow(),
});

export const artistAliases = pgTable(
  "artist_aliases",
  {
    artistId: text("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    alias: text("alias").notNull(),
    normalized: text("normalized").notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.artistId, table.normalized] }),
    index("artist_aliases_normalized_idx").on(table.normalized),
  ],
);

/**
 * Band membership from Wikidata (P463 on the person, P527 on the group).
 *
 * Used only to carry a member's own influences over to their band — the artist
 * who shaped Freddie Mercury most likely shaped Queen too. The reverse is never
 * assumed, and influences that came from inside the band are ignored.
 */
export const bandMembers = pgTable(
  "band_members",
  {
    bandId: text("band_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    memberId: text("member_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    /** Wikidata item the membership was read from. */
    sourceUrl: text("source_url"),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.bandId, table.memberId] }),
    index("band_members_member_idx").on(table.memberId),
  ],
);

export const genres = pgTable("genres", {
  id: text("id").primaryKey(),
  name: text("name").notNull().unique(),
});

export const artistGenres = pgTable(
  "artist_genres",
  {
    artistId: text("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    genreId: text("genre_id")
      .notNull()
      .references(() => genres.id, { onDelete: "cascade" }),
    position: integer("position").notNull().default(0),
  },
  (table) => [primaryKey({ columns: [table.artistId, table.genreId] })],
);

export const influences = pgTable(
  "influences",
  {
    id: serial("id").primaryKey(),
    fromArtistId: text("from_artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    toArtistId: text("to_artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    note: text("note"),
    /** documented | editorial | inferred */
    confidence: text("confidence").notNull().default("documented"),
    /** playable | atmospheric */
    obscurity: text("obscurity").notNull().default("playable"),
    /** draft | published | retired */
    status: text("status").notNull().default("published"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("influences_from_to_idx").on(table.fromArtistId, table.toArtistId),
    index("influences_from_idx").on(table.fromArtistId),
    index("influences_to_idx").on(table.toArtistId),
    index("influences_status_idx").on(table.status),
  ],
);

/** Evidence behind an edge. One edge can carry several sources. */
export const sources = pgTable(
  "sources",
  {
    id: serial("id").primaryKey(),
    /** wikipedia | editorial | interview | dataset */
    kind: text("kind").notNull(),
    url: text("url").notNull(),
    title: text("title"),
    quote: text("quote"),
    revisionId: text("revision_id"),
    retrievedAt: timestamp("retrieved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [index("sources_url_quote_idx").on(table.url, table.quote)],
);

export const influenceSources = pgTable(
  "influence_sources",
  {
    influenceId: integer("influence_id")
      .notNull()
      .references(() => influences.id, { onDelete: "cascade" }),
    sourceId: integer("source_id")
      .notNull()
      .references(() => sources.id, { onDelete: "cascade" }),
  },
  (table) => [primaryKey({ columns: [table.influenceId, table.sourceId] })],
);

/**
 * Anonymous players. The browser receives an opaque id in an HttpOnly cookie;
 * no account, email or IP address is stored. Used only for streaks and
 * aggregate "how many people played" counts.
 */
export const players = pgTable("players", {
  id: text("id").primaryKey(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
});

/** One row per player per UTC day they interacted, for daily active counts. */
export const playerDays = pgTable(
  "player_days",
  {
    playerId: text("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    /** UTC day, YYYY-MM-DD. */
    day: text("day").notNull(),
    firstSeenAt: timestamp("first_seen_at", { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.playerId, table.day] }),
    index("player_days_day_idx").on(table.day),
  ],
);

/** First solve of each daily puzzle per player: the source for streaks. */
export const dailySolves = pgTable(
  "daily_solves",
  {
    playerId: text("player_id")
      .notNull()
      .references(() => players.id, { onDelete: "cascade" }),
    puzzleNumber: integer("puzzle_number").notNull(),
    moves: integer("moves").notNull(),
    par: integer("par").notNull(),
    hints: integer("hints").notNull().default(0),
    solvedAt: timestamp("solved_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.playerId, table.puzzleNumber] }),
    index("daily_solves_number_idx").on(table.puzzleNumber),
  ],
);

/**
 * Puzzles are identified by their position in the daily rotation rather than
 * by the date they run: the daily number is derived from the date, so the same
 * cycle repeats without rewriting rows.
 */
export const puzzles = pgTable("puzzles", {
  cycleIndex: integer("cycle_index").primaryKey(),
  startArtistId: text("start_artist_id")
    .notNull()
    .references(() => artists.id, { onDelete: "restrict" }),
  targetArtistId: text("target_artist_id")
    .notNull()
    .references(() => artists.id, { onDelete: "restrict" }),
  /** Moves in the shortest published path. */
  par: integer("par").notNull(),
  /** Frozen shortest path at generation time. */
  solutionPath: jsonb("solution_path").$type<string[]>().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});
