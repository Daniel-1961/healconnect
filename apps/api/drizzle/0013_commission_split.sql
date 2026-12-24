ALTER TABLE "bookings" ADD COLUMN "package_value" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "commission_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "payee_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "earning_entries" ADD COLUMN "gross_amount" integer;--> statement-breakpoint
ALTER TABLE "earning_entries" ADD COLUMN "commission_amount" integer;--> statement-breakpoint
-- Existing bookings: the split of the full fee at the commission fixed when they were made
UPDATE "bookings" SET
  "commission_amount" = round(("price" + "sponsor_amount" + "discount_amount") * "commission_percent" / 100.0)::int,
  "payee_amount" = ("price" + "sponsor_amount" + "discount_amount")
    - round(("price" + "sponsor_amount" + "discount_amount") * "commission_percent" / 100.0)::int;--> statement-breakpoint
-- Existing session lines: the fee they were for, and the commission kept on it
UPDATE "earning_entries" e SET
  "gross_amount" = b."price" + b."sponsor_amount" + b."discount_amount",
  "commission_amount" = b."price" + b."sponsor_amount" + b."discount_amount" - e."amount"
FROM "bookings" b
WHERE b."id" = e."booking_id" AND e."type" = 'SESSION_EARNING';--> statement-breakpoint
-- Existing refund reversals: the same part of the fee and of the commission
UPDATE "earning_entries" r SET
  "gross_amount" = round(s."gross_amount" * r."amount" / s."amount"::numeric)::int,
  "commission_amount" = round(s."gross_amount" * r."amount" / s."amount"::numeric)::int - r."amount"
FROM "earning_entries" s
WHERE r."type" = 'REFUND_REVERSAL' AND s."type" = 'SESSION_EARNING' AND s."booking_id" = r."booking_id"
  AND s."amount" <> 0 AND s."gross_amount" IS NOT NULL;
