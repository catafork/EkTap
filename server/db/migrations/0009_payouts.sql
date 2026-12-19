CREATE TABLE "payout_entries" (
	"payout_id" uuid NOT NULL,
	"ledger_entry_id" uuid NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "payout_entries_payout_id_ledger_entry_id_pk" PRIMARY KEY("payout_id","ledger_entry_id")
);
--> statement-breakpoint
ALTER TABLE "payout_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "payouts" ALTER COLUMN "status" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "payouts" ALTER COLUMN "status" SET DEFAULT 'PENDING'::text;--> statement-breakpoint
DROP TYPE "public"."payout_status";--> statement-breakpoint
CREATE TYPE "public"."payout_status" AS ENUM('PENDING', 'SENT', 'FAILED');--> statement-breakpoint
ALTER TABLE "payouts" ALTER COLUMN "status" SET DEFAULT 'PENDING'::"public"."payout_status";--> statement-breakpoint
ALTER TABLE "payouts" ALTER COLUMN "status" SET DATA TYPE "public"."payout_status" USING "status"::"public"."payout_status";--> statement-breakpoint
ALTER TABLE "split_rules" DROP CONSTRAINT "split_rules_pkey";--> statement-breakpoint
ALTER TABLE "split_rules" ALTER COLUMN "owner_percent" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "split_rules" ALTER COLUMN "driver_percent" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "day" date NOT NULL;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "transfer_reference" text;--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "failure_reason" text;--> statement-breakpoint
ALTER TABLE "split_rules" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "split_rules" ADD COLUMN "vehicle_id" varchar(16);--> statement-breakpoint
ALTER TABLE "split_rules" ADD COLUMN "daily_fuel_paisa" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "split_rules" ADD COLUMN "starts_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "split_rules" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "owner_percent" integer;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "daily_fuel_paisa" bigint;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "fuel_paisa" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
-- The rules so far had no start, so they count from before any trip.
UPDATE "split_rules" SET "starts_at" = '2000-01-01T00:00:00Z';--> statement-breakpoint
UPDATE "trips" SET "daily_fuel_paisa" = 0, "owner_percent" = coalesce(
  (SELECT r."owner_percent" FROM "split_rules" r WHERE r."operator_id" = "trips"."operator_id"), 100
);--> statement-breakpoint
ALTER TABLE "split_rules" ALTER COLUMN "starts_at" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "owner_percent" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ALTER COLUMN "daily_fuel_paisa" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "daily_lease_paisa" bigint;--> statement-breakpoint
ALTER TABLE "payout_entries" ADD CONSTRAINT "payout_entries_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_entries" ADD CONSTRAINT "payout_entries_ledger_entry_id_ledger_entries_id_fk" FOREIGN KEY ("ledger_entry_id") REFERENCES "public"."ledger_entries"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payout_entries_paid_once" ON "payout_entries" USING btree ("ledger_entry_id") WHERE "payout_entries"."active";--> statement-breakpoint
ALTER TABLE "split_rules" ADD CONSTRAINT "split_rules_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_owner_day" ON "payouts" USING btree ("day","operator_id") WHERE "payouts"."driver_id" is null and "payouts"."status" <> 'FAILED';--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_driver_day" ON "payouts" USING btree ("day","driver_id") WHERE "payouts"."driver_id" is not null and "payouts"."status" <> 'FAILED';--> statement-breakpoint
CREATE INDEX "payouts_operator" ON "payouts" USING btree ("operator_id","created_at");--> statement-breakpoint
CREATE INDEX "split_rules_operator" ON "split_rules" USING btree ("operator_id","starts_at");--> statement-breakpoint
CREATE INDEX "trips_vehicle_started" ON "trips" USING btree ("vehicle_id","started_at");--> statement-breakpoint
ALTER TABLE "split_rules" ADD CONSTRAINT "split_rules_percent" CHECK (num_nonnulls("split_rules"."owner_percent", "split_rules"."driver_percent") = 2 or ("split_rules"."vehicle_id" is not null and num_nonnulls("split_rules"."owner_percent", "split_rules"."driver_percent") = 0));--> statement-breakpoint
ALTER TABLE "split_rules" ADD CONSTRAINT "split_rules_fuel" CHECK ("split_rules"."daily_fuel_paisa" >= 0);
