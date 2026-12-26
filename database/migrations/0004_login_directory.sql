-- Registers every user of this company in platform.logins (see platform-migrations/0001).
INSERT INTO "platform"."logins" (email, schema_name, is_active)
SELECT email, current_schema(), status = 'active' FROM "admins" WHERE deleted_at IS NULL;
--> statement-breakpoint
CREATE TRIGGER "admins_sync_login"
AFTER INSERT OR DELETE OR UPDATE OF "email", "status", "deleted_at" ON "admins"
FOR EACH ROW EXECUTE FUNCTION "platform"."sync_login"();
