CREATE TABLE "sponsor_ledger" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sponsor_id" uuid NOT NULL,
	"amount_etb" integer NOT NULL,
	"kind" text NOT NULL,
	"booking_id" uuid,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "sponsor_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "discount_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sponsor_ledger" ADD CONSTRAINT "sponsor_ledger_sponsor_id_sponsors_id_fk" FOREIGN KEY ("sponsor_id") REFERENCES "public"."sponsors"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sponsor_ledger_sponsor_id_created_at_index" ON "sponsor_ledger" USING btree ("sponsor_id","created_at");--> statement-breakpoint
-- Money and counters can never go below zero (Prompt 20)
ALTER TABLE "sponsors" ADD CONSTRAINT "sponsors_balance_not_negative" CHECK ("balance_etb" >= 0);--> statement-breakpoint
ALTER TABLE "sponsorship_applications" ADD CONSTRAINT "sponsorship_sessions_used_not_negative" CHECK ("sessions_used" >= 0);--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_used_not_negative" CHECK ("used_count" >= 0);--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_has_one_kind" CHECK (("percent_off" IS NULL) <> ("amount_off_etb" IS NULL));--> statement-breakpoint
ALTER TABLE "discount_codes" ADD CONSTRAINT "discount_percent_range" CHECK ("percent_off" IS NULL OR ("percent_off" BETWEEN 1 AND 100));--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_amounts_not_negative" CHECK ("sponsor_amount" >= 0 AND "discount_amount" >= 0 AND "price" >= 0);
