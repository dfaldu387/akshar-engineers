ALTER TABLE "items" ADD COLUMN "material_kind" varchar(10);--> statement-breakpoint
ALTER TABLE "items" ADD COLUMN "hsn_code" varchar(8);--> statement-breakpoint
ALTER TABLE "purchase_order_lines" ADD COLUMN "hsn_code" varchar(20);--> statement-breakpoint
ALTER TABLE "work_orders" ADD COLUMN "marking" varchar(100);--> statement-breakpoint
-- The HSN code moves from the order to each of its items.
UPDATE "purchase_order_lines" l SET "hsn_code" = nullif(trim(o."hsn_code"), '') FROM "purchase_orders" o WHERE o."id" = l."order_id";--> statement-breakpoint
ALTER TABLE "purchase_orders" DROP COLUMN "hsn_code";--> statement-breakpoint
-- The client's sheets gave the type and HSN code of a material, kept until now as a note: "RM-Bar, HSN 722220".
UPDATE "items" SET
  "material_kind" = case lower(substring("note" from '^(.+), HSN '))
    when 'rm-bar' then 'bar' when 'rm-casting' then 'casting' when 'ready made' then 'ready_made' else 'other' end,
  "hsn_code" = substring("note" from 'HSN ([0-9]+)$'),
  "note" = null
WHERE "type" = 'material' AND "note" ~* '^(RM-Bar|RM-Casting|Ready Made|Other), HSN ([0-9]{4}|[0-9]{6}|[0-9]{8})$';--> statement-breakpoint
-- Other materials take the code they were ordered with. In those sheets 722220 is always bar and 73251000 casting.
UPDATE "items" i SET "hsn_code" = b."hsn_code",
  "material_kind" = case b."hsn_code" when '722220' then 'bar' when '73251000' then 'casting' end
FROM (
  SELECT lower("description") as name, lower("metal") as metal, lower(coalesce("size", '')) as size, min("hsn_code") as hsn_code
  FROM "purchase_order_lines" WHERE "hsn_code" ~ '^([0-9]{4}|[0-9]{6}|[0-9]{8})$'
  GROUP BY 1, 2, 3 HAVING count(distinct "hsn_code") = 1
) b
WHERE i."type" = 'material' AND i."hsn_code" IS NULL
  AND lower(i."name") = b.name AND lower(i."metal") = b.metal AND lower(coalesce(i."size", '')) = b.size;--> statement-breakpoint
ALTER TABLE "items" ADD CONSTRAINT "items_material_kind_chk" CHECK ("items"."material_kind" in ('bar', 'casting', 'ready_made', 'other'));