CREATE TYPE "public"."card_status" AS ENUM('ACTIVE', 'BLOCKED');--> statement-breakpoint
CREATE TYPE "public"."device_status" AS ENUM('ACTIVE', 'REVOKED');--> statement-breakpoint
CREATE TYPE "public"."ledger_account" AS ENUM('EXTERNAL_CASH', 'CARD_FLOAT', 'OPERATOR_PAYABLE', 'DRIVER_PAYABLE', 'PAYOUTS');--> statement-breakpoint
CREATE TYPE "public"."ledger_kind" AS ENUM('TOP_UP', 'FARE', 'PAYOUT', 'REVERSAL');--> statement-breakpoint
CREATE TYPE "public"."payout_status" AS ENUM('PENDING', 'PAID');--> statement-breakpoint
CREATE TYPE "public"."role" AS ENUM('PASSENGER', 'OWNER', 'ADMIN');--> statement-breakpoint
CREATE TYPE "public"."tap_kind" AS ENUM('TAP_IN', 'TAP_OUT', 'TOP_UP');--> statement-breakpoint
CREATE TYPE "public"."tap_status" AS ENUM('ACCEPTED', 'REJECTED');--> statement-breakpoint
CREATE TYPE "public"."tier" AS ENUM('REGULAR', 'STUDENT', 'SENIOR', 'TOURIST');--> statement-breakpoint
CREATE TYPE "public"."trip_status" AS ENUM('OPEN', 'CLOSED', 'AUTO_CLOSED', 'DISPUTED');--> statement-breakpoint
CREATE TYPE "public"."vehicle_kind" AS ENUM('TEMPO', 'BUS');--> statement-breakpoint
CREATE TABLE "anomalies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"card_id" varchar(24),
	"device_id" varchar(24),
	"tap_event_id" uuid,
	"details" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "anomalies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "cards" (
	"id" varchar(24) PRIMARY KEY NOT NULL,
	"tag_serial" text NOT NULL,
	"tier" "tier" NOT NULL,
	"tier_expiry" timestamp with time zone NOT NULL,
	"holder_id" uuid,
	"status" "card_status" DEFAULT 'ACTIVE' NOT NULL,
	"last_seen_counter" integer DEFAULT 0 NOT NULL,
	"last_seen_balance_paisa" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "cards_tag_serial_unique" UNIQUE("tag_serial")
);
--> statement-breakpoint
ALTER TABLE "cards" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "devices" (
	"id" varchar(24) PRIMARY KEY NOT NULL,
	"vehicle_id" varchar(16) NOT NULL,
	"driver_name" text NOT NULL,
	"public_key" text NOT NULL,
	"status" "device_status" DEFAULT 'ACTIVE' NOT NULL,
	CONSTRAINT "devices_public_key_unique" UNIQUE("public_key")
);
--> statement-breakpoint
ALTER TABLE "devices" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "fare_tables" (
	"region" text NOT NULL,
	"effective_from" timestamp with time zone NOT NULL,
	"slabs" jsonb NOT NULL,
	"above_top_slab_paisa" bigint NOT NULL,
	CONSTRAINT "fare_tables_region_effective_from_pk" PRIMARY KEY("region","effective_from")
);
--> statement-breakpoint
ALTER TABLE "fare_tables" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ledger_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"transaction_id" uuid NOT NULL,
	"account" "ledger_account" NOT NULL,
	"card_id" varchar(24),
	"operator_id" varchar(16),
	"device_id" varchar(24),
	"amount_paisa" bigint NOT NULL,
	CONSTRAINT "ledger_entries_amount" CHECK ("ledger_entries"."amount_paisa" <> 0),
	CONSTRAINT "ledger_entries_account_ref" CHECK (("ledger_entries"."card_id" is not null) = ("ledger_entries"."account" = 'CARD_FLOAT')
        and ("ledger_entries"."operator_id" is not null) = ("ledger_entries"."account" = 'OPERATOR_PAYABLE')
        and ("ledger_entries"."device_id" is not null) = ("ledger_entries"."account" = 'DRIVER_PAYABLE'))
);
--> statement-breakpoint
ALTER TABLE "ledger_entries" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "ledger_transactions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "ledger_kind" NOT NULL,
	"idempotency_key" text NOT NULL,
	"reverses_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ledger_transactions_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "ledger_transactions_reverses_id_unique" UNIQUE("reverses_id")
);
--> statement-breakpoint
ALTER TABLE "ledger_transactions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "operators" (
	"id" varchar(16) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"owner_id" uuid NOT NULL,
	"is_demo" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
ALTER TABLE "operators" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"operator_id" varchar(16) NOT NULL,
	"driver_device_id" varchar(24),
	"amount_paisa" bigint NOT NULL,
	"status" "payout_status" DEFAULT 'PENDING' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"paid_at" timestamp with time zone,
	CONSTRAINT "payouts_amount" CHECK ("payouts"."amount_paisa" > 0)
);
--> statement-breakpoint
ALTER TABLE "payouts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "profiles" (
	"id" uuid PRIMARY KEY NOT NULL,
	"role" "role" DEFAULT 'PASSENGER' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "routes" (
	"id" varchar(12) PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"fare_region" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "routes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "split_rules" (
	"operator_id" varchar(16) PRIMARY KEY NOT NULL,
	"owner_percent" integer NOT NULL,
	"driver_percent" integer NOT NULL,
	CONSTRAINT "split_rules_total" CHECK ("split_rules"."owner_percent" >= 0 and "split_rules"."driver_percent" >= 0 and "split_rules"."owner_percent" + "split_rules"."driver_percent" = 100)
);
--> statement-breakpoint
ALTER TABLE "split_rules" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tap_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" "tap_kind" NOT NULL,
	"status" "tap_status" NOT NULL,
	"reject_reason" text,
	"card_id" varchar(24) NOT NULL,
	"device_id" varchar(24) NOT NULL,
	"trip_id" varchar(24),
	"counter" integer NOT NULL,
	"record_before" text NOT NULL,
	"record_after" text,
	"tapped_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	CONSTRAINT "tap_events_accepted_has_record" CHECK ("tap_events"."status" = 'REJECTED' or "tap_events"."record_after" is not null)
);
--> statement-breakpoint
ALTER TABLE "tap_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "topups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"card_id" varchar(24) NOT NULL,
	"sequence" integer NOT NULL,
	"amount_paisa" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone,
	CONSTRAINT "topups_card_sequence" UNIQUE("card_id","sequence"),
	CONSTRAINT "topups_amount" CHECK ("topups"."amount_paisa" > 0)
);
--> statement-breakpoint
ALTER TABLE "topups" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "trips" (
	"id" varchar(24) PRIMARY KEY NOT NULL,
	"card_id" varchar(24) NOT NULL,
	"vehicle_id" varchar(16) NOT NULL,
	"operator_id" varchar(16) NOT NULL,
	"route_id" varchar(12) NOT NULL,
	"status" "trip_status" DEFAULT 'OPEN' NOT NULL,
	"group_size" integer NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"distance_metres" integer,
	"full_fare_paisa" bigint,
	"discount_paisa" bigint,
	"fare_paisa" bigint,
	CONSTRAINT "trips_group_size" CHECK ("trips"."group_size" >= 1),
	CONSTRAINT "trips_fare_adds_up" CHECK ("trips"."fare_paisa" = "trips"."full_fare_paisa" - "trips"."discount_paisa")
);
--> statement-breakpoint
ALTER TABLE "trips" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "vehicles" (
	"id" varchar(16) PRIMARY KEY NOT NULL,
	"operator_id" varchar(16) NOT NULL,
	"route_id" varchar(12) NOT NULL,
	"kind" "vehicle_kind" NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vehicles" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "anomalies" ADD CONSTRAINT "anomalies_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anomalies" ADD CONSTRAINT "anomalies_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "anomalies" ADD CONSTRAINT "anomalies_tap_event_id_tap_events_id_fk" FOREIGN KEY ("tap_event_id") REFERENCES "public"."tap_events"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cards" ADD CONSTRAINT "cards_holder_id_profiles_id_fk" FOREIGN KEY ("holder_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_transaction_id_ledger_transactions_id_fk" FOREIGN KEY ("transaction_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_entries" ADD CONSTRAINT "ledger_entries_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ledger_transactions" ADD CONSTRAINT "ledger_transactions_reverses_id_ledger_transactions_id_fk" FOREIGN KEY ("reverses_id") REFERENCES "public"."ledger_transactions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "operators" ADD CONSTRAINT "operators_owner_id_profiles_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_driver_device_id_devices_id_fk" FOREIGN KEY ("driver_device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "split_rules" ADD CONSTRAINT "split_rules_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tap_events" ADD CONSTRAINT "tap_events_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tap_events" ADD CONSTRAINT "tap_events_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tap_events" ADD CONSTRAINT "tap_events_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topups" ADD CONSTRAINT "topups_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_operator_id_operators_id_fk" FOREIGN KEY ("operator_id") REFERENCES "public"."operators"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vehicles" ADD CONSTRAINT "vehicles_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ledger_entries_transaction" ON "ledger_entries" USING btree ("transaction_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_card" ON "ledger_entries" USING btree ("card_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_operator" ON "ledger_entries" USING btree ("operator_id");--> statement-breakpoint
CREATE INDEX "ledger_entries_device" ON "ledger_entries" USING btree ("device_id");--> statement-breakpoint
CREATE UNIQUE INDEX "tap_events_accepted_counter" ON "tap_events" USING btree ("card_id","counter") WHERE "tap_events"."status" = 'ACCEPTED';--> statement-breakpoint
CREATE INDEX "trips_card" ON "trips" USING btree ("card_id");--> statement-breakpoint
CREATE INDEX "trips_operator" ON "trips" USING btree ("operator_id");