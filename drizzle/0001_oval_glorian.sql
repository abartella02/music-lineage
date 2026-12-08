CREATE TABLE "artist_external_ids" (
	"artist_id" text NOT NULL,
	"provider" text NOT NULL,
	"external_id" text NOT NULL,
	"url" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "artist_external_ids_artist_id_provider_pk" PRIMARY KEY("artist_id","provider")
);
--> statement-breakpoint
CREATE TABLE "wikipedia_checks" (
	"artist_id" text PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"revision_id" text NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"matched" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "artists" ADD COLUMN "status" text DEFAULT 'published' NOT NULL;--> statement-breakpoint
ALTER TABLE "artist_external_ids" ADD CONSTRAINT "artist_external_ids_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wikipedia_checks" ADD CONSTRAINT "wikipedia_checks_artist_id_artists_id_fk" FOREIGN KEY ("artist_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "artist_external_ids_provider_external_idx" ON "artist_external_ids" USING btree ("provider","external_id");--> statement-breakpoint
CREATE INDEX "artist_external_ids_external_idx" ON "artist_external_ids" USING btree ("external_id");--> statement-breakpoint
CREATE INDEX "artists_status_idx" ON "artists" USING btree ("status");