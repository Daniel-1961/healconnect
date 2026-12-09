ALTER TYPE "public"."refund_status" ADD VALUE 'FAILED';--> statement-breakpoint
ALTER TABLE "refund_requests" ADD COLUMN "failure_reason" text;