CREATE SEQUENCE "public"."trip_settle_number" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
DROP INDEX "trips_operator";--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD COLUMN "trip_id" text GENERATED ALWAYS AS (case when kind = 'FARE' then split_part(idempotency_key, ':', 2) end) STORED;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "settled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "settle_number" bigint;--> statement-breakpoint
CREATE INDEX "ledger_entries_totals" ON "ledger_entries" USING btree ("account","operator_id","driver_id","device_id","amount_paisa");--> statement-breakpoint
CREATE INDEX "ledger_transactions_trip" ON "ledger_transactions" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "trips_operator_started" ON "trips" USING btree ("operator_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trips_settle_number" ON "trips" USING btree ("settle_number");--> statement-breakpoint
-- Trips settled before this was saved: the time of their last charge, or of the tap that ended them.
UPDATE "trips" SET "settled_at" = coalesce(
  (SELECT max(t."created_at") FROM "ledger_transactions" t WHERE t."trip_id" = "trips"."id"),
  (SELECT max(e."received_at") FROM "reader_events" e WHERE e."trip_id" = "trips"."id" AND e."type" <> 'ON'),
  "ended_at"
) WHERE "status" <> 'OPEN';--> statement-breakpoint
UPDATE "trips" SET "settle_number" = n."number"
FROM (SELECT "id", row_number() OVER (ORDER BY "settled_at", "id") AS "number" FROM "trips" WHERE "settled_at" IS NOT NULL) n
WHERE n."id" = "trips"."id";--> statement-breakpoint
SELECT setval('trip_settle_number', (SELECT count(*) FROM "trips" WHERE "settle_number" IS NOT NULL) + 1, false);
