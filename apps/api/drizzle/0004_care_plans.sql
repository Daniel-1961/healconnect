CREATE TYPE "public"."care_plan_item_status" AS ENUM('PENDING', 'DONE', 'MISSED', 'CANCELLED');--> statement-breakpoint
CREATE TYPE "public"."care_plan_item_type" AS ENUM('SESSION', 'ASSESSMENT', 'ASSIGNMENT');--> statement-breakpoint
CREATE TYPE "public"."care_plan_status" AS ENUM('NO_FOLLOW_UP', 'PROPOSED', 'CHANGES_REQUESTED', 'ACTIVE', 'DECLINED', 'EXPIRED', 'COMPLETED', 'ENDED');--> statement-breakpoint
CREATE TABLE "care_plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"plan_id" uuid NOT NULL,
	"type" "care_plan_item_type" NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"session_type" "session_type",
	"tool" text,
	"article_id" uuid,
	"task_encrypted" text,
	"status" "care_plan_item_status" DEFAULT 'PENDING' NOT NULL,
	"booking_id" uuid,
	"score" integer,
	"band" text,
	"flagged" boolean DEFAULT false NOT NULL,
	"reminded_at" timestamp with time zone,
	"nudged_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "care_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"client_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	"family_member_id" uuid,
	"source_booking_id" uuid NOT NULL,
	"status" "care_plan_status" NOT NULL,
	"message_encrypted" text,
	"goals_encrypted" text,
	"client_comment_encrypted" text,
	"proposed_at" timestamp with time zone,
	"expires_at" timestamp with time zone,
	"reminders_sent" integer DEFAULT 0 NOT NULL,
	"responded_at" timestamp with time zone,
	"consent_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "care_plans_sourceBookingId_unique" UNIQUE("source_booking_id")
);
--> statement-breakpoint
ALTER TABLE "care_plan_items" ADD CONSTRAINT "care_plan_items_plan_id_care_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."care_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_plan_items" ADD CONSTRAINT "care_plan_items_article_id_content_articles_id_fk" FOREIGN KEY ("article_id") REFERENCES "public"."content_articles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_plan_items" ADD CONSTRAINT "care_plan_items_booking_id_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_plans" ADD CONSTRAINT "care_plans_client_id_clients_id_fk" FOREIGN KEY ("client_id") REFERENCES "public"."clients"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_plans" ADD CONSTRAINT "care_plans_professional_id_professionals_id_fk" FOREIGN KEY ("professional_id") REFERENCES "public"."professionals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_plans" ADD CONSTRAINT "care_plans_family_member_id_family_members_id_fk" FOREIGN KEY ("family_member_id") REFERENCES "public"."family_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "care_plans" ADD CONSTRAINT "care_plans_source_booking_id_bookings_id_fk" FOREIGN KEY ("source_booking_id") REFERENCES "public"."bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "care_plan_items_plan_id_index" ON "care_plan_items" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "care_plan_items_status_due_at_index" ON "care_plan_items" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "care_plans_professional_id_status_index" ON "care_plans" USING btree ("professional_id","status");--> statement-breakpoint
CREATE INDEX "care_plans_client_id_status_index" ON "care_plans" USING btree ("client_id","status");--> statement-breakpoint
CREATE INDEX "care_plans_status_expires_at_index" ON "care_plans" USING btree ("status","expires_at");