-- Prompt 7 / FR-13: database-level guard against double booking.
-- A professional can never have two overlapping claimed time ranges, whatever the duration.
ALTER TABLE "time_slots"
  ADD CONSTRAINT "time_slots_no_overlap"
  EXCLUDE USING gist ("professional_id" WITH =, tstzrange("starts_at", "ends_at", '[)') WITH &&);--> statement-breakpoint
ALTER TABLE "time_slots" ADD CONSTRAINT "time_slots_valid_range" CHECK ("ends_at" > "starts_at");--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_rating_range" CHECK ("rating" BETWEEN 1 AND 5);--> statement-breakpoint
ALTER TABLE "payment_transactions" ADD CONSTRAINT "payment_amount_non_negative" CHECK ("amount" >= 0);
