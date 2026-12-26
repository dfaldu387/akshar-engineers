CREATE TABLE "platform"."subscription_invoices" (
	"record_id" uuid PRIMARY KEY NOT NULL,
	"invoice_no" varchar(16) NOT NULL,
	"invoice_date" date NOT NULL,
	"total" numeric(12, 2) NOT NULL,
	"seller_name" varchar(120) NOT NULL,
	"seller_address" varchar(500) NOT NULL,
	"seller_phone" varchar(60),
	"seller_email" varchar(254),
	"seller_gstin" varchar(15),
	"bill_name" varchar(120) NOT NULL,
	"bill_address" varchar(500),
	"bill_gstin" varchar(15),
	"bill_state_code" varchar(2) NOT NULL,
	"gst_rate" numeric(5, 2) NOT NULL,
	"sac_code" varchar(8),
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_invoices_invoice_no_unique" UNIQUE("invoice_no")
);
--> statement-breakpoint
ALTER TABLE "platform"."billing_contact" ADD COLUMN "business_name" varchar(120);--> statement-breakpoint
ALTER TABLE "platform"."billing_contact" ADD COLUMN "address" varchar(500);--> statement-breakpoint
ALTER TABLE "platform"."billing_contact" ADD COLUMN "gstin" varchar(15);--> statement-breakpoint
ALTER TABLE "platform"."billing_contact" ADD COLUMN "gst_rate" numeric(5, 2);--> statement-breakpoint
ALTER TABLE "platform"."billing_contact" ADD COLUMN "sac_code" varchar(8);--> statement-breakpoint
ALTER TABLE "platform"."subscription_invoices" ADD CONSTRAINT "subscription_invoices_record_id_subscription_records_id_fk" FOREIGN KEY ("record_id") REFERENCES "platform"."subscription_records"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform"."subscription_invoices" ADD CONSTRAINT "subscription_invoices_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "platform"."admins"("id") ON DELETE set null ON UPDATE no action;