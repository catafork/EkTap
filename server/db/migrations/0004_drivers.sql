CREATE TYPE "public"."driver_status" AS ENUM('ACTIVE', 'DISABLED');--> statement-breakpoint
CREATE TABLE "drivers" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operator_id" varchar(16) NOT NULL,
	"name" text NOT NULL,
	"code" text NOT NULL,
	"status" "driver_status" DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT "drivers_code_unique" UNIQUE("code")
);
--> statement-breakpoint
ALTER TABLE "drivers" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sign_in_tries" (
	"ip" text PRIMARY KEY NOT NULL,
	"tries" integer DEFAULT 1 NOT NULL,
	"window_started_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sign_in_tries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "unknown_cards" (
	"tag_serial" text PRIMARY KEY NOT NULL,
	"times_seen" integer DEFAULT 1 NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "unknown_cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "operators" DROP CONSTRAINT "operators_pairing_code_unique";--> statement-breakpoint
ALTER TABLE "ledger_entries" DROP CONSTRAINT "ledger_entries_account_ref";--> statement-breakpoint
ALTER TABLE "payouts" DROP CONSTRAINT "payouts_driver_device_id_devices_id_fk";
--> statement-breakpoint
ALTER TABLE "cards" ADD COLUMN "status_reason" text;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "driver_id" uuid;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "revoked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD COLUMN "driver_id" uuid;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "driver_id" uuid;--> statement-breakpoint
ALTER TABLE "reader_events" ADD COLUMN "needs_review" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "driver_id" uuid;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "plate" text;--> statement-breakpoint
-- One driver for each name an operator's phones were signed in with. Codes are random until a person hands them out.
INSERT INTO "drivers" ("operator_id", "name", "code")
SELECT v."operator_id", d."driver_name", upper(left(replace(gen_random_uuid()::text, '-', ''), 8))
FROM "devices" d JOIN "vehicles" v ON v."id" = d."vehicle_id"
GROUP BY v."operator_id", d."driver_name";--> statement-breakpoint
UPDATE "devices" SET "driver_id" = dr."id"
FROM "vehicles" v, "drivers" dr
WHERE v."id" = "devices"."vehicle_id" AND dr."operator_id" = v."operator_id" AND dr."name" = "devices"."driver_name";--> statement-breakpoint
UPDATE "trips" SET "driver_id" = d."driver_id" FROM "devices" d WHERE d."id" = "trips"."device_id";--> statement-breakpoint
-- An operator whose code was never used still needs someone to hold it.
INSERT INTO "drivers" ("operator_id", "name", "code")
SELECT o."id", o."name", upper(left(replace(gen_random_uuid()::text, '-', ''), 8))
FROM "operators" o
WHERE o."pairing_code" IS NOT NULL AND NOT EXISTS (SELECT FROM "drivers" dr WHERE dr."operator_id" = o."id");--> statement-breakpoint
-- The operator's code goes to whichever of its drivers worked last.
UPDATE "drivers" SET "code" = o."pairing_code"
FROM "operators" o
WHERE o."pairing_code" IS NOT NULL AND "drivers"."id" = (
  SELECT dr."id" FROM "drivers" dr
  LEFT JOIN "devices" d ON d."driver_id" = dr."id"
  LEFT JOIN "reader_events" e ON e."device_id" = d."id"
  WHERE dr."operator_id" = o."id"
  GROUP BY dr."id", dr."name"
  ORDER BY max(e."received_at") DESC NULLS LAST, dr."name"
  LIMIT 1
);--> statement-breakpoint
UPDATE "payouts" SET "driver_id" = d."driver_id" FROM "devices" d WHERE d."id" = "payouts"."driver_device_id";--> statement-breakpoint
-- Until someone enters the real plates.
UPDATE "vehicles" SET "plate" = "id";--> statement-breakpoint
-- When these were revoked was never saved. Counting from now lets them upload what they still hold.
UPDATE "devices" SET "revoked_at" = now() WHERE "status" = 'REVOKED';--> statement-breakpoint
UPDATE "cards" SET "tag_serial" = upper(regexp_replace("tag_serial", '[:\s-]', '', 'g')), "updated_at" = now()
WHERE "tag_serial" <> upper(regexp_replace("tag_serial", '[:\s-]', '', 'g'));--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "driver_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "driver_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vehicles" ALTER COLUMN "plate" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "drivers" ADD CONSTRAINT "drivers_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "unknown_cards_last_seen" ON "unknown_cards" USING btree ("last_seen_at");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_driver_id_drivers_id_fk" FOREIGN KEY ("driver_id") REFERENCES "public"."drivers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_entries_driver" ON "ledger_entries" USING btree ("driver_id");--> statement-breakpoint
ALTER TABLE "operators" DROP COLUMN "pairing_code";--> statement-breakpoint
ALTER TABLE "payouts" DROP COLUMN "driver_device_id";--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_plate_unique" UNIQUE("plate");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_revoked_at" CHECK (("devices"."revoked_at" is not null) = ("devices"."status" = 'REVOKED'));--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_account_ref" CHECK (("ledger_entries"."card_id" is not null) = ("ledger_entries"."account" = 'CARD_FLOAT')
        and ("ledger_entries"."operator_id" is not null) = ("ledger_entries"."account" = 'OPERATOR_PAYABLE')
        and num_nonnulls("ledger_entries"."driver_id", "ledger_entries"."device_id") = ("ledger_entries"."account" = 'DRIVER_PAYABLE')::int);--> statement-breakpoint
CREATE FUNCTION stamp_revoked_device() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'ACTIVE' THEN
    NEW.revoked_at = NULL;
  ELSIF OLD.status = 'ACTIVE' THEN
    NEW.revoked_at = now();
  END IF;
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER devices_stamp_revoked
  BEFORE UPDATE OF status ON devices
  FOR EACH ROW EXECUTE FUNCTION stamp_revoked_device();
