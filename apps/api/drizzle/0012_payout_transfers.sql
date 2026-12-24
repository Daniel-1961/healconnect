ALTER TYPE "public"."payout_status" ADD VALUE 'PROCESSING';--> statement-breakpoint
ALTER TYPE "public"."payout_status" ADD VALUE 'FAILED';--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "payout_bank_code" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "payout_account_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "bank_code" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "fee_percent" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "fee_amount" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "automatic" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "provider_reference" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "failure_reason" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "sent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "payout_method" "payout_method";--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "payout_account_name" text;--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "payout_account_number_masked" text;--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "payout_account_number_encrypted" text;--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "payout_bank_name" text;--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "payout_bank_code" text;--> statement-breakpoint
ALTER TABLE "professionals" ADD COLUMN "payout_account_changed_at" timestamp with time zone;