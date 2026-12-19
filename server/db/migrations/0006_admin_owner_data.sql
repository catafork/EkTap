-- Every operator so far was set up by hand and is already working.
UPDATE "operators" SET "status" = 'APPROVED';--> statement-breakpoint
UPDATE "devices" SET "last_sync_at" = e."at"
FROM (SELECT "device_id", max("received_at") AS "at" FROM "reader_events" GROUP BY "device_id") e
WHERE e."device_id" = "devices"."id";--> statement-breakpoint
-- The fares the server charged until now, when they were still in its code.
INSERT INTO "fare_tables" ("region", "effective_from", "slabs", "above_top_slab_paisa") VALUES (
  'KATHMANDU_VALLEY',
  '2025-01-01T00:00:00Z',
  '[{"upToKm":5,"farePaisa":2400},{"upToKm":10,"farePaisa":3300},{"upToKm":15,"farePaisa":3900},{"upToKm":20,"farePaisa":4400}]',
  5000
) ON CONFLICT DO NOTHING;
