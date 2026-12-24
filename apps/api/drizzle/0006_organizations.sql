CREATE TYPE "public"."org_staff_role" AS ENUM('OWNER', 'MANAGER');--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE 'ORG_LICENSE';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE 'ORG_REGISTRATION';--> statement-breakpoint
ALTER TYPE "public"."document_kind" ADD VALUE 'ORG_OTHER';--> statement-breakpoint
CREATE TABLE "organization_staff" (
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" "org_staff_role" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_staff_organization_id_user_id_pk" PRIMARY KEY("organization_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "organization_verification_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"actor_user_id" uuid,
	"decision" "verification_decision" NOT NULL,
	"reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "organizations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"languages" text[] DEFAULT '{}' NOT NULL,
	"phone" text,
	"email" text,
	"owner_professional_id" uuid NOT NULL,
	"status" "professional_status" DEFAULT 'DRAFT' NOT NULL,
	"rejection_reason" text,
	"submitted_at" timestamp with time zone,
	"approved_at" timestamp with time zone,
	"is_live" boolean DEFAULT false NOT NULL,
	"payout_method" "payout_method",
	"payout_account_name" text,
	"payout_account_number_masked" text,
	"payout_account_number_encrypted" text,
	"payout_bank_name" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organizations_slug_unique" UNIQUE("slug"),
	CONSTRAINT "organizations_ownerProfessionalId_unique" UNIQUE("owner_professional_id")
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "owner_organization_id" uuid;--> statement-breakpoint
ALTER TABLE "organization_staff" ADD CONSTRAINT "organization_staff_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_staff" ADD CONSTRAINT "organization_staff_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_verification_records" ADD CONSTRAINT "organization_verification_records_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organization_verification_records" ADD CONSTRAINT "organization_verification_records_actor_user_id_users_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "organizations" ADD CONSTRAINT "organizations_owner_professional_id_professionals_id_fk" FOREIGN KEY ("owner_professional_id") REFERENCES "public"."professionals"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "organization_staff_user_id_index" ON "organization_staff" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "organization_verification_records_organization_id_index" ON "organization_verification_records" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "organizations_status_index" ON "organizations" USING btree ("status");--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_owner_organization_id_organizations_id_fk" FOREIGN KEY ("owner_organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "documents_owner_organization_id_index" ON "documents" USING btree ("owner_organization_id");