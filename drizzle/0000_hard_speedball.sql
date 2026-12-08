CREATE TABLE "artist_aliases" (
	"artist_id" text NOT NULL,
	"alias" text NOT NULL,
	"normalized" text NOT NULL,
	CONSTRAINT "artist_aliases_artist_id_normalized_pk" PRIMARY KEY("artist_id","normalized")
);
--> statement-breakpoint
CREATE TABLE "artist_genres" (
	"artist_id" text NOT NULL,
	"genre_id" text NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "artist_genres_artist_id_genre_id_pk" PRIMARY KEY("artist_id","genre_id")
);
--> statement-breakpoint
CREATE TABLE "artists" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"era" text DEFAULT '' NOT NULL,
	"origin" text DEFAULT '' NOT NULL,
	"fame" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "genres" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	CONSTRAINT "genres_name_unique" UNIQUE("name")
);
--> statement-breakpoint
CREATE TABLE "influence_sources" (
	"influence_id" integer NOT NULL,
	"source_id" integer NOT NULL,
	CONSTRAINT "influence_sources_influence_id_source_id_pk" PRIMARY KEY("influence_id","source_id")
);
--> statement-breakpoint
CREATE TABLE "influences" (
	"id" serial PRIMARY KEY NOT NULL,
	"from_artist_id" text NOT NULL,
	"to_artist_id" text NOT NULL,
	"note" text,
	"confidence" text DEFAULT 'documented' NOT NULL,
	"obscurity" text DEFAULT 'playable' NOT NULL,
	"status" text DEFAULT 'published' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "puzzles" (
	"cycle_index" integer PRIMARY KEY NOT NULL,
	"start_artist_id" text NOT NULL,
	"target_artist_id" text NOT NULL,
	"par" integer NOT NULL,
	"solution_path" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sources" (
	"id" serial PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"url" text NOT NULL,
	"title" text,
	"quote" text,
	"revision_id" text,
	"retrieved_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artist_aliases" ADD CONSTRAINT "artist_aliases_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artist_genres" ADD CONSTRAINT "artist_genres_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "artist_genres" ADD CONSTRAINT "artist_genres_genre_id_genres_id_fk" FOREIGN KEY ("genre_id") REFERENCES "public"."genres"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influence_sources" ADD CONSTRAINT "influence_sources_influence_id_influences_id_fk" FOREIGN KEY ("influence_id") REFERENCES "public"."influences"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influence_sources" ADD CONSTRAINT "influence_sources_source_id_sources_id_fk" FOREIGN KEY ("source_id") REFERENCES "public"."sources"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influences" ADD CONSTRAINT "influences_from_artist_id_artists_id_fk" FOREIGN KEY ("from_artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "influences" ADD CONSTRAINT "influences_to_artist_id_artists_id_fk" FOREIGN KEY ("to_artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzles" ADD CONSTRAINT "puzzles_start_artist_id_artists_id_fk" FOREIGN KEY ("start_artist_id") REFERENCES "public"."artists"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "puzzles" ADD CONSTRAINT "puzzles_target_artist_id_artists_id_fk" FOREIGN KEY ("target_artist_id") REFERENCES "public"."artists"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "artist_aliases_normalized_idx" ON "artist_aliases" USING btree ("normalized");--> statement-breakpoint
CREATE INDEX "artists_name_idx" ON "artists" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "influences_from_to_idx" ON "influences" USING btree ("from_artist_id","to_artist_id");--> statement-breakpoint
CREATE INDEX "influences_from_idx" ON "influences" USING btree ("from_artist_id");--> statement-breakpoint
CREATE INDEX "influences_to_idx" ON "influences" USING btree ("to_artist_id");--> statement-breakpoint
CREATE INDEX "influences_status_idx" ON "influences" USING btree ("status");