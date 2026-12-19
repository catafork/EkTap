CREATE TYPE "public"."operator_status" AS ENUM('PENDING', 'APPROVED');--> statement-breakpoint
CREATE TYPE "public"."vehicle_status" AS ENUM('ACTIVE', 'RETIRED');--> statement-breakpoint
ALTER TABLE "vehicles" DROP CONSTRAINT "vehicles_plate_unique";--> statement-breakpoint
ALTER TABLE "operators" ALTER COLUMN "owner_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "created_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "devices" ADD COLUMN "last_sync_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "fare_tables" ADD COLUMN "id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "operators" ADD COLUMN "status" "operator_status" DEFAULT 'PENDING' NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "email" text;--> statement-breakpoint
ALTER TABLE "route_stops" ADD COLUMN "manual_metres_from_start" integer;--> statement-breakpoint
ALTER TABLE "vehicles" ADD COLUMN "status" "vehicle_status" DEFAULT 'ACTIVE' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "vehicles_operator_plate" ON "vehicles" USING btree ("operator_id",upper("plate")) WHERE "vehicles"."status" = 'ACTIVE';--> statement-breakpoint
ALTER TABLE "fare_tables" ADD CONSTRAINT "fare_tables_id_unique" UNIQUE("id");