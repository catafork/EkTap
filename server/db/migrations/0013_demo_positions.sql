CREATE TABLE "demo_positions" (
	"vehicle_id" varchar(16) PRIMARY KEY NOT NULL,
	"lat" double precision NOT NULL,
	"lng" double precision NOT NULL,
	"odometer_metres" integer NOT NULL,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "demo_positions" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "demo_positions" ADD CONSTRAINT "demo_positions_vehicle_id_vehicles_id_fk" FOREIGN KEY ("vehicle_id") REFERENCES "public"."vehicles"("id") ON DELETE no action ON UPDATE no action;