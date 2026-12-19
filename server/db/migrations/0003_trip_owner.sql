ALTER TABLE "cards" ADD COLUMN "updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "reader_events" ADD COLUMN "clock_wrong" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "device_id" varchar(24);--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "shift_trip_id" text;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "tier" "tier";--> statement-breakpoint
-- Trips that already exist take these from the tap that opened them.
UPDATE "trips" SET
  "device_id" = e."device_id",
  "shift_trip_id" = e."shift_trip_id",
  "tier" = CASE WHEN c."tier_expiry" >= "trips"."started_at" THEN c."tier" ELSE 'REGULAR'::"tier" END
FROM "reader_events" e, "cards" c
WHERE e."trip_id" = "trips"."id" AND e."type" = 'ON' AND c."id" = "trips"."card_id";--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "device_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "shift_trip_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "tier" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cards_updated_at" ON "cards" USING btree ("updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trips_one_open_per_run" ON "trips" USING btree ("card_id","device_id","shift_trip_id") WHERE "trips"."status" = 'OPEN';--> statement-breakpoint
CREATE FUNCTION touch_card() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;--> statement-breakpoint
CREATE TRIGGER cards_touch
  BEFORE UPDATE OF tier, tier_expiry, status ON cards
  FOR EACH ROW EXECUTE FUNCTION touch_card();
