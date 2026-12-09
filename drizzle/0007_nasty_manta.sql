CREATE TABLE "daily_solves" (
	"player_id" text NOT NULL,
	"puzzle_number" integer NOT NULL,
	"moves" integer NOT NULL,
	"par" integer NOT NULL,
	"hints" integer DEFAULT 0 NOT NULL,
	"solved_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "daily_solves_player_id_puzzle_number_pk" PRIMARY KEY("player_id","puzzle_number")
);
--> statement-breakpoint
CREATE TABLE "player_days" (
	"player_id" text NOT NULL,
	"day" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "player_days_player_id_day_pk" PRIMARY KEY("player_id","day")
);
--> statement-breakpoint
CREATE TABLE "players" (
	"id" text PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "daily_solves" ADD CONSTRAINT "daily_solves_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "player_days" ADD CONSTRAINT "player_days_player_id_players_id_fk" FOREIGN KEY ("player_id") REFERENCES "public"."players"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "daily_solves_number_idx" ON "daily_solves" USING btree ("puzzle_number");--> statement-breakpoint
CREATE INDEX "player_days_day_idx" ON "player_days" USING btree ("day");