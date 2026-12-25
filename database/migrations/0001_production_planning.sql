CREATE TABLE "stage_limits" (
	"stage_type" varchar(20) PRIMARY KEY NOT NULL,
	"allowed_days" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "work_order_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"work_order_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"type" varchar(20) NOT NULL,
	"name" varchar(40) NOT NULL,
	"status" varchar(16) DEFAULT 'pending' NOT NULL,
	"machine_no" varchar(40),
	"operator_name" varchar(80),
	"vendor_name" varchar(120),
	"cycle_time_sec" integer,
	"started_on" date,
	"completed_on" date,
	"received_qty" integer,
	"rejected_qty" integer,
	"total_time_min" integer,
	"weight_after" numeric(12, 3),
	"report_no" varchar(60),
	"note" text,
	"hold_reason" varchar(20),
	"hold_note" text,
	"held_on" date,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_order_stages_status_chk" CHECK ("work_order_stages"."status" in ('pending', 'in_progress', 'on_hold', 'done')),
	CONSTRAINT "work_order_stages_done_chk" CHECK ("work_order_stages"."status" <> 'done' or "work_order_stages"."completed_on" is not null),
	CONSTRAINT "work_order_stages_hold_chk" CHECK ("work_order_stages"."status" <> 'on_hold' or "work_order_stages"."hold_reason" is not null),
	CONSTRAINT "work_order_stages_qty_chk" CHECK ("work_order_stages"."rejected_qty" <= "work_order_stages"."received_qty")
);
--> statement-breakpoint
CREATE TABLE "work_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"wo_no" varchar(30) NOT NULL,
	"customer_code" varchar(40) NOT NULL,
	"po_no" varchar(60),
	"po_date" date,
	"card_date" date NOT NULL,
	"delivery_date" date,
	"part_code" varchar(60),
	"customer_part_code" varchar(60),
	"part_name" varchar(200) NOT NULL,
	"drawing_no" varchar(80),
	"drawing_rev" varchar(20),
	"rm_size" varchar(80),
	"metal" varchar(40) NOT NULL,
	"raw_weight" numeric(12, 3),
	"finish_weight" numeric(12, 3),
	"order_qty" integer NOT NULL,
	"job_qty" integer NOT NULL,
	"material_description" varchar(160),
	"batch_no" varchar(60),
	"heat_no" varchar(60),
	"issued_kg" numeric(12, 3),
	"issued_nos" integer,
	"remarks" text,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "work_orders_wo_no_unique" UNIQUE("wo_no"),
	CONSTRAINT "work_orders_qty_chk" CHECK ("work_orders"."order_qty" > 0 and "work_orders"."job_qty" > 0)
);
--> statement-breakpoint
ALTER TABLE "work_order_stages" ADD CONSTRAINT "work_order_stages_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "work_order_stages_seq_uidx" ON "work_order_stages" USING btree ("work_order_id","sequence");--> statement-breakpoint
CREATE INDEX "work_order_stages_open_idx" ON "work_order_stages" USING btree ("work_order_id","sequence") WHERE "work_order_stages"."status" <> 'done';--> statement-breakpoint
CREATE INDEX "work_orders_delivery_idx" ON "work_orders" USING btree ("delivery_date");--> statement-breakpoint
CREATE INDEX "work_orders_customer_idx" ON "work_orders" USING btree ("customer_code");