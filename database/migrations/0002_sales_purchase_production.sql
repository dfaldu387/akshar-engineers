CREATE TABLE "dispatches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"line_id" uuid NOT NULL,
	"work_order_id" uuid,
	"dispatched_on" date NOT NULL,
	"qty" integer NOT NULL,
	"weight_kg" numeric(12, 3),
	"invoice_no" varchar(60),
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "dispatches_work_order_id_unique" UNIQUE("work_order_id"),
	CONSTRAINT "dispatches_qty_chk" CHECK ("dispatches"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "goods_receipt_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receipt_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"po_line_id" uuid NOT NULL,
	"batch_no" varchar(60),
	"heat_no" varchar(60),
	"qty_nos" integer,
	"challan_kg" numeric(12, 3),
	"qty_kg" numeric(12, 3)
);
--> statement-breakpoint
CREATE TABLE "goods_receipts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"grn_no" varchar(30) NOT NULL,
	"grn_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"challan_no" varchar(60),
	"challan_date" date,
	"invoice_no" varchar(60),
	"note" text,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "goods_receipts_grn_no_unique" UNIQUE("grn_no")
);
--> statement-breakpoint
CREATE TABLE "machine_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"machine_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"setup" varchar(40),
	"qty" integer NOT NULL,
	"cycle_time_sec" integer NOT NULL,
	"start_at" timestamp NOT NULL,
	"setting_min" integer DEFAULT 0 NOT NULL,
	"downtime_min" integer DEFAULT 0 NOT NULL,
	"remarks" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "machines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" varchar(20) NOT NULL,
	"process" varchar(10) NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "machines_code_unique" UNIQUE("code")
);
--> statement-breakpoint
CREATE TABLE "parties" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(10) NOT NULL,
	"code" varchar(40),
	"name" varchar(200) NOT NULL,
	"contact_person" varchar(120),
	"phone" varchar(40),
	"email" varchar(254),
	"gstin" varchar(15),
	"state_code" varchar(2) NOT NULL,
	"address" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "parties_kind_chk" CHECK ("parties"."kind" in ('customer', 'supplier'))
);
--> statement-breakpoint
CREATE TABLE "production_logs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"log_date" date NOT NULL,
	"machine_id" uuid NOT NULL,
	"work_order_id" uuid NOT NULL,
	"operator_name" varchar(80) NOT NULL,
	"setup" varchar(40),
	"cycle_time_sec" integer NOT NULL,
	"start_time" time NOT NULL,
	"end_time" time NOT NULL,
	"actual_qty" integer NOT NULL,
	"rejected_qty" integer NOT NULL,
	"setter_name" varchar(80),
	"setting_min" integer DEFAULT 0 NOT NULL,
	"downtime_min" integer DEFAULT 0 NOT NULL,
	"downtime_reason" varchar(200),
	"remark" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "production_logs_qty_chk" CHECK ("production_logs"."rejected_qty" <= "production_logs"."actual_qty")
);
--> statement-breakpoint
CREATE TABLE "purchase_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"item_code" varchar(60),
	"description" varchar(200) NOT NULL,
	"size" varchar(80),
	"metal" varchar(40) NOT NULL,
	"wo_no" varchar(30),
	"delivery_date" date,
	"qty_nos" integer,
	"qty_kg" numeric(12, 3),
	"rate_basis" varchar(3) NOT NULL,
	"rate" numeric(14, 3) NOT NULL,
	CONSTRAINT "purchase_order_lines_qty_chk" CHECK (("purchase_order_lines"."rate_basis" = 'kg' and "purchase_order_lines"."qty_kg" > 0) or ("purchase_order_lines"."rate_basis" = 'nos' and "purchase_order_lines"."qty_nos" > 0))
);
--> statement-breakpoint
CREATE TABLE "purchase_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"po_no" varchar(30) NOT NULL,
	"order_date" date NOT NULL,
	"supplier_id" uuid NOT NULL,
	"order_mode" varchar(10) DEFAULT 'po' NOT NULL,
	"reference" varchar(120),
	"hsn_code" varchar(20),
	"transport" varchar(120),
	"payment_terms" varchar(120),
	"delivery_period" varchar(120),
	"terms" text,
	"gst_rate" numeric(14, 3) NOT NULL,
	"state_code" varchar(2) NOT NULL,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "purchase_orders_po_no_unique" UNIQUE("po_no")
);
--> statement-breakpoint
CREATE TABLE "sales_order_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"part_code" varchar(60),
	"part_name" varchar(200) NOT NULL,
	"size" varchar(80),
	"metal" varchar(40) NOT NULL,
	"qty" integer NOT NULL,
	"rate" numeric(14, 3) NOT NULL,
	"unit_weight" numeric(12, 3),
	"delivery_date" date,
	CONSTRAINT "sales_order_lines_qty_chk" CHECK ("sales_order_lines"."qty" > 0)
);
--> statement-breakpoint
CREATE TABLE "sales_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_no" varchar(30) NOT NULL,
	"order_date" date NOT NULL,
	"customer_id" uuid NOT NULL,
	"po_no" varchar(60),
	"po_date" date,
	"delivery_terms" varchar(200),
	"gst_rate" numeric(14, 3) NOT NULL,
	"state_code" varchar(2) NOT NULL,
	"remarks" text,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_orders_order_no_unique" UNIQUE("order_no")
);
--> statement-breakpoint
ALTER TABLE "work_order_stages" ADD COLUMN "rejections" jsonb;--> statement-breakpoint
ALTER TABLE "work_orders" ADD COLUMN "category" varchar(10) DEFAULT 'other' NOT NULL;--> statement-breakpoint
ALTER TABLE "work_orders" ADD COLUMN "sales_order_line_id" uuid;--> statement-breakpoint
ALTER TABLE "dispatches" ADD CONSTRAINT "dispatches_line_id_sales_order_lines_id_fk" FOREIGN KEY ("line_id") REFERENCES "public"."sales_order_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispatches" ADD CONSTRAINT "dispatches_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispatches" ADD CONSTRAINT "dispatches_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_receipt_id_goods_receipts_id_fk" FOREIGN KEY ("receipt_id") REFERENCES "public"."goods_receipts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipt_lines" ADD CONSTRAINT "goods_receipt_lines_po_line_id_purchase_order_lines_id_fk" FOREIGN KEY ("po_line_id") REFERENCES "public"."purchase_order_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_supplier_id_parties_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goods_receipts" ADD CONSTRAINT "goods_receipts_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_plans" ADD CONSTRAINT "machine_plans_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_plans" ADD CONSTRAINT "machine_plans_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_logs" ADD CONSTRAINT "production_logs_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_logs" ADD CONSTRAINT "production_logs_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "production_logs" ADD CONSTRAINT "production_logs_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_order_id_purchase_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."purchase_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplier_id_parties_id_fk" FOREIGN KEY ("supplier_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_order_lines" ADD CONSTRAINT "sales_order_lines_order_id_sales_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."sales_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_customer_id_parties_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sales_orders" ADD CONSTRAINT "sales_orders_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "dispatches_line_idx" ON "dispatches" USING btree ("line_id");--> statement-breakpoint
CREATE INDEX "goods_receipt_lines_receipt_idx" ON "goods_receipt_lines" USING btree ("receipt_id","sequence");--> statement-breakpoint
CREATE INDEX "goods_receipt_lines_po_line_idx" ON "goods_receipt_lines" USING btree ("po_line_id");--> statement-breakpoint
CREATE INDEX "goods_receipts_date_idx" ON "goods_receipts" USING btree ("grn_date");--> statement-breakpoint
CREATE INDEX "machine_plans_machine_idx" ON "machine_plans" USING btree ("machine_id","start_at");--> statement-breakpoint
CREATE UNIQUE INDEX "parties_code_uidx" ON "parties" USING btree ("kind",lower("code"));--> statement-breakpoint
CREATE UNIQUE INDEX "parties_name_uidx" ON "parties" USING btree ("kind",lower("name"));--> statement-breakpoint
CREATE INDEX "production_logs_date_idx" ON "production_logs" USING btree ("log_date");--> statement-breakpoint
CREATE INDEX "production_logs_machine_idx" ON "production_logs" USING btree ("machine_id","log_date");--> statement-breakpoint
CREATE INDEX "production_logs_work_order_idx" ON "production_logs" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "purchase_order_lines_order_idx" ON "purchase_order_lines" USING btree ("order_id","sequence");--> statement-breakpoint
CREATE INDEX "purchase_orders_date_idx" ON "purchase_orders" USING btree ("order_date");--> statement-breakpoint
CREATE INDEX "purchase_orders_supplier_idx" ON "purchase_orders" USING btree ("supplier_id");--> statement-breakpoint
CREATE INDEX "sales_order_lines_order_idx" ON "sales_order_lines" USING btree ("order_id","sequence");--> statement-breakpoint
CREATE INDEX "sales_orders_date_idx" ON "sales_orders" USING btree ("order_date");--> statement-breakpoint
CREATE INDEX "sales_orders_customer_idx" ON "sales_orders" USING btree ("customer_id");--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_sales_order_line_id_sales_order_lines_id_fk" FOREIGN KEY ("sales_order_line_id") REFERENCES "public"."sales_order_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "work_orders_sales_line_idx" ON "work_orders" USING btree ("sales_order_line_id");--> statement-breakpoint
UPDATE "work_orders" SET "category" = CASE WHEN "part_name" ILIKE '%ball%' THEN 'ball' WHEN "part_name" ILIKE '%stem%' THEN 'stem' ELSE 'other' END;
