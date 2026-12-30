CREATE TABLE "api_tokens" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_id" uuid NOT NULL,
	"name" varchar(60) NOT NULL,
	"token_hash" varchar(64) NOT NULL,
	"hint" varchar(8) NOT NULL,
	"expires_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "api_tokens_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
CREATE TABLE "day_end_reports" (
	"report_date" date PRIMARY KEY NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "day_end_settings" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"is_enabled" boolean NOT NULL,
	"send_at" time NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "day_end_settings_single_chk" CHECK ("day_end_settings"."id" = 1)
);
--> statement-breakpoint
ALTER TABLE "chat_channels" ADD COLUMN "record_type" varchar(12);--> statement-breakpoint
ALTER TABLE "chat_channels" ADD COLUMN "record_id" uuid;--> statement-breakpoint
ALTER TABLE "api_tokens" ADD CONSTRAINT "api_tokens_admin_id_admins_id_fk" FOREIGN KEY ("admin_id") REFERENCES "public"."admins"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "api_tokens_admin_idx" ON "api_tokens" USING btree ("admin_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_channels_record_uidx" ON "chat_channels" USING btree ("record_type","record_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_channels_record_single_uidx" ON "chat_channels" USING btree ("record_type") WHERE "chat_channels"."record_type" is not null and "chat_channels"."record_id" is null;