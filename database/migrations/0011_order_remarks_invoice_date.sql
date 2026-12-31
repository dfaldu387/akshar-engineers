ALTER TABLE "goods_receipts" ADD COLUMN "invoice_date" date;--> statement-breakpoint
ALTER TABLE "sales_order_lines" ADD COLUMN "remark" varchar(500);