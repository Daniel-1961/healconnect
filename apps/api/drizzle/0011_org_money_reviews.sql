ALTER TYPE "public"."ledger_type" ADD VALUE 'SUBSCRIPTION';--> statement-breakpoint
ALTER TABLE "earning_entries" ALTER COLUMN "professional_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ALTER COLUMN "professional_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "earning_entries" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "earning_entries" ADD COLUMN "invoice_id" uuid;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "rating_avg" double precision DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "rating_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "reviews" ADD COLUMN "organization_id" uuid;--> statement-breakpoint
ALTER TABLE "earning_entries" ADD CONSTRAINT "earning_entries_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "earning_entries" ADD CONSTRAINT "earning_entries_invoice_id_subscription_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."subscription_invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "earning_entries_organization_id_created_at_index" ON "earning_entries" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "earning_entries_invoice_id_index" ON "earning_entries" USING btree ("invoice_id");--> statement-breakpoint
CREATE INDEX "payouts_organization_id_index" ON "payouts" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "earning_entries" ADD CONSTRAINT "earning_entries_one_owner" CHECK (num_nonnulls("earning_entries"."professional_id", "earning_entries"."organization_id") = 1);--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_one_payee" CHECK (num_nonnulls("payouts"."professional_id", "payouts"."organization_id") = 1);