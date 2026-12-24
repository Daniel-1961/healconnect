CREATE TABLE "organization_closures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_fees" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_type" "session_type" NOT NULL,
	"duration_minutes" integer NOT NULL,
	"price_etb" integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organization_shifts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"professional_id" uuid NOT NULL,
	"weekday" integer NOT NULL,
	"start_time" text NOT NULL,
	"end_time" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "live_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_closures" ADD CONSTRAINT "organization_closures_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_fees" ADD CONSTRAINT "organization_fees_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_shifts" ADD CONSTRAINT "organization_shifts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_shifts" ADD CONSTRAINT "organization_shifts_professional_id_professionals_id_fk" FOREIGN KEY ("professional_id") REFERENCES "public"."professionals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_closures_organization_id_index" ON "organization_closures" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "organization_fees_organization_id_session_type_duration_minutes_index" ON "organization_fees" USING btree ("organization_id","session_type","duration_minutes");--> statement-breakpoint
CREATE INDEX "organization_shifts_organization_id_index" ON "organization_shifts" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organization_shifts_professional_id_index" ON "organization_shifts" USING btree ("professional_id");