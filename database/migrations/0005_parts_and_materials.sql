CREATE TABLE "items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" varchar(10) NOT NULL,
	"code" varchar(60),
	"name" varchar(200) NOT NULL,
	"metal" varchar(40) NOT NULL,
	"size" varchar(80),
	"raw_weight" numeric(12, 3),
	"finish_weight" numeric(12, 3),
	"drawing_no" varchar(80),
	"drawing_rev" varchar(20),
	"note" text,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "items_type_chk" CHECK ("items"."type" in ('ball', 'stem', 'other', 'material'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "items_name_metal_size_uidx" ON "items" USING btree (lower("name"),lower("metal"),lower(coalesce("size", '')));