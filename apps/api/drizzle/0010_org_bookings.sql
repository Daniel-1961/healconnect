CREATE TYPE "public"."org_assignment" AS ENUM('PROVISIONAL', 'CONFIRMED');--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "assignment_status" "org_assignment";--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "assign_deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "bookings" ADD COLUMN "assigned_by" uuid;--> statement-breakpoint
ALTER TABLE "bookings" ADD CONSTRAINT "bookings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bookings_organization_id_starts_at_index" ON "bookings" USING btree ("organization_id","starts_at");--> statement-breakpoint
CREATE INDEX "bookings_assignment_status_assign_deadline_index" ON "bookings" USING btree ("assignment_status","assign_deadline");