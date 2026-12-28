CREATE TABLE "job_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"card_no" varchar(30) NOT NULL,
	"work_order_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"issued_on" date NOT NULL,
	"machine_id" uuid NOT NULL,
	"operator_name" varchar(80),
	"setup" varchar(40),
	"qty" integer NOT NULL,
	"cycle_time_sec" integer NOT NULL,
	"instructions" text,
	"closed_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_cards_card_no_unique" UNIQUE("card_no"),
	CONSTRAINT "job_cards_qty_chk" CHECK ("job_cards"."qty" > 0)
);
--> statement-breakpoint
ALTER TABLE "production_logs" ADD COLUMN "job_card_id" uuid;--> statement-breakpoint
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_work_order_id_work_orders_id_fk" FOREIGN KEY ("work_order_id") REFERENCES "public"."work_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_stage_id_work_order_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."work_order_stages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_machine_id_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."machines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_cards" ADD CONSTRAINT "job_cards_created_by_admins_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."admins"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "job_cards_work_order_idx" ON "job_cards" USING btree ("work_order_id");--> statement-breakpoint
CREATE INDEX "job_cards_stage_idx" ON "job_cards" USING btree ("stage_id");--> statement-breakpoint
CREATE INDEX "job_cards_machine_idx" ON "job_cards" USING btree ("machine_id");--> statement-breakpoint
ALTER TABLE "production_logs" ADD CONSTRAINT "production_logs_job_card_id_job_cards_id_fk" FOREIGN KEY ("job_card_id") REFERENCES "public"."job_cards"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "production_logs_job_card_idx" ON "production_logs" USING btree ("job_card_id");