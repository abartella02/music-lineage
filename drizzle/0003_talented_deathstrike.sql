CREATE TABLE "wikipedia_section_scans" (
	"artist_id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"revision_id" text NOT NULL,
	"sections" integer DEFAULT 0 NOT NULL,
	"links" integer DEFAULT 0 NOT NULL,
	"edges" integer DEFAULT 0 NOT NULL,
	"discovered_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wikipedia_section_scans" ADD CONSTRAINT "wikipedia_section_scans_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sources_url_quote_idx" ON "sources" USING btree ("url","quote");