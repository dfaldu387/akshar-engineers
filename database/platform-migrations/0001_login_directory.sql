-- Keeps platform.logins in step with the admins of every company. It runs in the same transaction as
-- the change itself, so an email already used by another company is refused there and then.
CREATE FUNCTION "platform"."sync_login"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.deleted_at IS NULL THEN
    DELETE FROM "platform"."logins" WHERE email = OLD.email AND schema_name = TG_TABLE_SCHEMA;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.deleted_at IS NULL THEN
    INSERT INTO "platform"."logins" (email, schema_name, is_active)
    VALUES (NEW.email, TG_TABLE_SCHEMA, NEW.status = 'active');
  END IF;
  RETURN NULL;
END;
$$;
