CREATE TABLE "material_issue_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"issue_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"lot_id" uuid NOT NULL,
	"qty_kg" numeric(12, 3),
	"qty_nos" integer
);
--> statement-breakpoint
CREATE TABLE "material_issues" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"issue_no" varchar(30) NOT NULL,
	"kind" varchar(6) NOT NULL,
	"issued_on" date NOT NULL,
	"work_order_id" uuid NOT NULL,
	"issued_to" varchar(80),
	"note" text,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "material_issues_issue_no_unique" UNIQUE("issue_no"),
	CONSTRAINT "material_issues_kind_chk" CHECK ("material_issues"."kind" in ('issue', 'return'))
);
--> statement-breakpoint
CREATE TABLE "stock_counts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lot_id" uuid NOT NULL,
	"counted_on" date NOT NULL,
	"diff_kg" numeric(12, 3) NOT NULL,
	"diff_nos" integer NOT NULL,
	"reason" varchar(200) NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "stock_lots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"receipt_line_id" uuid,
	"received_on" date NOT NULL,
	"item_code" varchar(60),
	"description" varchar(200) NOT NULL,
	"size" varchar(80),
	"metal" varchar(40) NOT NULL,
	"batch_no" varchar(60),
	"heat_no" varchar(60),
	"qty_kg" numeric(12, 3),
	"qty_nos" integer,
	"rate" numeric(14, 3),
	"rate_basis" varchar(3) NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "stock_lots_receipt_line_id_unique" UNIQUE("receipt_line_id"),
	CONSTRAINT "stock_lots_qty_chk" CHECK ("stock_lots"."qty_kg" > 0 or "stock_lots"."qty_nos" > 0)
);
--> statement-breakpoint
CREATE TABLE "tax_invoice_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"dispatch_id" uuid,
	"order_no" varchar(30) NOT NULL,
	"po_no" varchar(60),
	"part_code" varchar(60),
	"part_name" varchar(200) NOT NULL,
	"size" varchar(80),
	"metal" varchar(40) NOT NULL,
	"hsn_code" varchar(8) NOT NULL,
	"qty" integer NOT NULL,
	"rate" numeric(14, 3) NOT NULL
);
--> statement-breakpoint
CREATE TABLE "tax_invoices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"invoice_no" varchar(16) NOT NULL,
	"invoice_date" date NOT NULL,
	"customer_id" uuid NOT NULL,
	"bill_name" varchar(200) NOT NULL,
	"bill_address" text,
	"bill_gstin" varchar(15),
	"state_code" varchar(2) NOT NULL,
	"ship_to" text,
	"gst_rate" numeric(14, 3) NOT NULL,
	"payment_terms" varchar(120),
	"transport" varchar(120),
	"vehicle_no" varchar(20),
	"eway_bill_no" varchar(20),
	"remarks" text,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_invoices_invoice_no_unique" UNIQUE("invoice_no")
);
--> statement-breakpoint
ALTER TABLE "material_issue_lines" ADD CONSTRAINT "material_issue_lines_issue_id_material_issues_id_fk" FOREIGN KEY ("issue_id") REFERENCES "public"."material_issues"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_issue_lines" ADD CONSTRAINT "material_issue_lines_lot_id_stock_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."stock_lots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_issues" ADD CONSTRAINT "material_issues_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "material_issues" ADD CONSTRAINT "material_issues_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_lot_id_stock_lots_id_fk" FOREIGN KEY ("lot_id") REFERENCES "public"."stock_lots"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_counts" ADD CONSTRAINT "stock_counts_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_receipt_line_id_goods_receipt_lines_id_fk" FOREIGN KEY ("receipt_line_id") REFERENCES "public"."goods_receipt_lines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_invoice_lines" ADD CONSTRAINT "tax_invoice_lines_invoice_id_tax_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."tax_invoices"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_invoice_lines" ADD CONSTRAINT "tax_invoice_lines_dispatch_id_dispatches_id_fk" FOREIGN KEY ("dispatch_id") REFERENCES "public"."dispatches"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_invoices" ADD CONSTRAINT "tax_invoices_customer_id_parties_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."parties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_invoices" ADD CONSTRAINT "tax_invoices_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "material_issue_lines_issue_idx" ON "material_issue_lines" USING btree ("issue_id","sequence");--> statement-breakpoint
CREATE INDEX "material_issue_lines_lot_idx" ON "material_issue_lines" USING btree ("lot_id");--> statement-breakpoint
CREATE INDEX "material_issues_date_idx" ON "material_issues" USING btree ("issued_on");--> statement-breakpoint
CREATE INDEX "material_issues_work_order_idx" ON "material_issues" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "stock_counts_lot_idx" ON "stock_counts" USING btree ("lot_id");--> statement-breakpoint
CREATE INDEX "stock_lots_received_idx" ON "stock_lots" USING btree ("received_on");--> statement-breakpoint
CREATE INDEX "tax_invoice_lines_invoice_idx" ON "tax_invoice_lines" USING btree ("invoice_id","sequence");--> statement-breakpoint
CREATE INDEX "tax_invoice_lines_dispatch_idx" ON "tax_invoice_lines" USING btree ("dispatch_id");--> statement-breakpoint
CREATE INDEX "tax_invoices_date_idx" ON "tax_invoices" USING btree ("invoice_date");--> statement-breakpoint
CREATE INDEX "tax_invoices_customer_idx" ON "tax_invoices" USING btree ("customer_id");--> statement-breakpoint
-- Goods received before this migration become stock too.
INSERT INTO "stock_lots" ("receipt_line_id", "received_on", "item_code", "description", "size", "metal", "batch_no", "heat_no", "qty_kg", "qty_nos", "rate", "rate_basis", "created_by", "created_at")
SELECT g."id", h."grn_date", l."item_code", l."description", l."size", l."metal", g."batch_no", g."heat_no", nullif(g."qty_kg", 0), nullif(g."qty_nos", 0), l."rate", l."rate_basis", h."created_by", h."created_at"
FROM "goods_receipt_lines" g
JOIN "goods_receipts" h ON h."id" = g."receipt_id"
JOIN "purchase_order_lines" l ON l."id" = g."po_line_id"
WHERE g."qty_kg" > 0 OR g."qty_nos" > 0;
