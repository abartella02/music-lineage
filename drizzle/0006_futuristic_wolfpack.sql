CREATE TABLE "band_members" (
	"band_id" text NOT NULL,
	"member_id" text NOT NULL,
	"source_url" text,
	"fetched_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "band_members_band_id_member_id_pk" PRIMARY KEY("band_id","member_id")
);
--> statement-breakpoint
ALTER TABLE "band_members" ADD CONSTRAINT "band_members_band_id_artists_id_fk" FOREIGN KEY ("band_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "band_members" ADD CONSTRAINT "band_members_member_id_artists_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."artists"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "band_members_member_idx" ON "band_members" USING btree ("member_id");