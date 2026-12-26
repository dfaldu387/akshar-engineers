CREATE SCHEMA "platform";
--> statement-breakpoint
CREATE TABLE "platform"."billing_contact" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"name" varchar(120),
	"phone" varchar(60),
	"email" varchar(254),
	"instructions" varchar(1000),
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "billing_contact_single_chk" CHECK ("platform"."billing_contact"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE "platform"."companies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"schema_name" varchar(63) NOT NULL,
	"name" varchar(120) NOT NULL,
	"address" varchar(500),
	"phone" varchar(60),
	"email" varchar(254),
	"website" varchar(120),
	"gstin" varchar(15),
	"state_code" varchar(2) NOT NULL,
	"logo_url" varchar(300),
	"show_form_numbers" boolean DEFAULT false NOT NULL,
	"notes" text,
	"status" varchar(16) DEFAULT 'active' NOT NULL,
	"suspended_reason" varchar(300),
	"plan_id" uuid,
	"ends_on" date,
	"grace_days" integer DEFAULT 7 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "companies_schema_name_unique" UNIQUE("schema_name"),
	CONSTRAINT "companies_status_chk" CHECK ("platform"."companies"."status" in ('active', 'suspended')),
	CONSTRAINT "companies_grace_chk" CHECK ("platform"."companies"."grace_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "platform"."logins" (
	"email" varchar(254) PRIMARY KEY NOT NULL,
	"schema_name" varchar(63) NOT NULL,
	"is_active" boolean NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform"."activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid,
	"company_id" uuid,
	"action" varchar(500) NOT NULL,
	"ip_address" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform"."admins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"password_hash" text NOT NULL,
	"full_name" varchar(120) NOT NULL,
	"last_login_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admins_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "platform"."login_attempts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" varchar(254) NOT NULL,
	"success" boolean NOT NULL,
	"ip_address" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform"."sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" varchar(64),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sessions_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "platform"."plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(80) NOT NULL,
	"description" varchar(300),
	"price" numeric(12, 2) NOT NULL,
	"months" integer NOT NULL,
	"max_users" integer,
	"features" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "plans_values_chk" CHECK ("platform"."plans"."price" >= 0 and "platform"."plans"."months" > 0 and ("platform"."plans"."max_users" is null or "platform"."plans"."max_users" > 0))
);
--> statement-breakpoint
CREATE TABLE "platform"."subscription_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"company_id" uuid NOT NULL,
	"kind" varchar(10) NOT NULL,
	"plan_name" varchar(80),
	"amount" numeric(12, 2),
	"paid_on" date,
	"method" varchar(20),
	"reference" varchar(120),
	"period_from" date,
	"period_to" date,
	"note" varchar(500),
	"previous_plan_id" uuid,
	"previous_ends_on" date,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" varchar(300),
	CONSTRAINT "subscription_records_kind_chk" CHECK ("platform"."subscription_records"."kind" in ('payment', 'change'))
);
--> statement-breakpoint
ALTER TABLE "platform"."companies" ADD CONSTRAINT "companies_plan_id_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "platform"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."activity" ADD CONSTRAINT "activity_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "platform"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."activity" ADD CONSTRAINT "activity_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."sessions" ADD CONSTRAINT "sessions_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "platform"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."subscription_records" ADD CONSTRAINT "subscription_records_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "platform"."companies"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."subscription_records" ADD CONSTRAINT "subscription_records_previous_plan_id_plans_id_fk" FOREIGN KEY ("previous_plan_id") REFERENCES "platform"."plans"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."subscription_records" ADD CONSTRAINT "subscription_records_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "companies_name_uidx" ON "platform"."companies" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "logins_schema_idx" ON "platform"."logins" USING btree ("schema_name");--> statement-breakpoint
CREATE INDEX "activity_company_idx" ON "platform"."activity" USING btree ("company_id","created_at");--> statement-breakpoint
CREATE INDEX "login_attempts_email_idx" ON "platform"."login_attempts" USING btree ("email","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "plans_name_uidx" ON "platform"."plans" USING btree (lower("name"));--> statement-breakpoint
CREATE INDEX "subscription_records_company_idx" ON "platform"."subscription_records" USING btree ("company_id","created_at");