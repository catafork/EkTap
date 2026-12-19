CREATE TYPE "public"."reader_event_status" AS ENUM('ACCEPTED', 'UNKNOWN_CARD', 'NO_OPEN_TRIP');--> statement-breakpoint
CREATE TYPE "public"."reader_event_type" AS ENUM('ON', 'OFF', 'END', 'CANCEL');--> statement-breakpoint
CREATE TABLE "reader_events" (
	"client_id" uuid PRIMARY KEY NOT NULL,
	"type" "reader_event_type" NOT NULL,
	"status" "reader_event_status" NOT NULL,
	"card_uid" text NOT NULL,
	"card_id" varchar(24),
	"device_id" varchar(24) NOT NULL,
	"trip_id" varchar(24),
	"shift_trip_id" text NOT NULL,
	"odometer_metres" integer NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"tapped_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"fare_paisa" bigint
);
--> statement-breakpoint
ALTER TABLE "reader_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "route_stops" (
	"route_id" varchar(12) NOT NULL,
	"seq" integer NOT NULL,
	"name" text NOT NULL,
	"name_ne" text,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"metres_from_start" integer NOT NULL,
	CONSTRAINT "route_stops_route_id_seq_pk" PRIMARY KEY("route_id","seq")
);
--> statement-breakpoint
ALTER TABLE "route_stops" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "devices" ALTER COLUMN "public_key" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "token_hash" text;--> statement-breakpoint
ALTER TABLE "operators" ADD COLUMN "pairing_code" text;--> statement-breakpoint
ALTER TABLE "reader_events" ADD CONSTRAINT "reader_events_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reader_events" ADD CONSTRAINT "reader_events_device_id_devices_id_fk" FOREIGN KEY ("device_id") REFERENCES "public"."devices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reader_events" ADD CONSTRAINT "reader_events_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "route_stops" ADD CONSTRAINT "route_stops_route_id_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."routes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "reader_events_card" ON "reader_events" USING btree ("card_id");--> statement-breakpoint
CREATE INDEX "reader_events_device" ON "reader_events" USING btree ("device_id");--> statement-breakpoint
CREATE INDEX "reader_events_trip" ON "reader_events" USING btree ("trip_id");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_token_hash_unique" UNIQUE("token_hash");--> statement-breakpoint
ALTER TABLE "operators" ADD CONSTRAINT "operators_pairing_code_unique" UNIQUE("pairing_code");--> statement-breakpoint
ALTER TABLE "devices" ADD CONSTRAINT "devices_one_credential" CHECK (("devices"."public_key" is not null) <> ("devices"."token_hash" is not null));