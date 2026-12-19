CREATE TYPE "public"."anomaly_severity" AS ENUM('LOW', 'MEDIUM', 'HIGH');--> statement-breakpoint
CREATE TYPE "public"."anomaly_status" AS ENUM('OPEN', 'DISMISSED', 'RESOLVED');--> statement-breakpoint
CREATE TYPE "public"."verification_status" AS ENUM('UPLOADING', 'PENDING', 'APPROVED', 'REJECTED');--> statement-breakpoint
ALTER TYPE "public"."ledger_kind" ADD VALUE 'TRANSFER';--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	"actor_id" uuid,
	"actor_role" text NOT NULL,
	"action" text NOT NULL,
	"target" text NOT NULL,
	"before" jsonb,
	"input" jsonb
);
--> statement-breakpoint
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "card_replacements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"old_card_id" varchar(24) NOT NULL,
	"new_card_id" varchar(24) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"move_after" timestamp with time zone NOT NULL,
	"moved_at" timestamp with time zone,
	"moved_paisa" bigint DEFAULT 0 NOT NULL,
	"moves" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "card_replacements_old_card_id_unique" UNIQUE("old_card_id"),
	CONSTRAINT "card_replacements_new_card_id_unique" UNIQUE("new_card_id")
);
--> statement-breakpoint
ALTER TABLE "card_replacements" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"card_id" varchar(24) NOT NULL,
	"applicant_id" uuid NOT NULL,
	"tier" "tier" NOT NULL,
	"institution" text,
	"id_last4" text NOT NULL,
	"photo_path" text,
	"status" "verification_status" DEFAULT 'UPLOADING' NOT NULL,
	"reject_reason" text,
	"tier_expiry" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_by" uuid,
	"decided_at" timestamp with time zone,
	CONSTRAINT "verifications_tier" CHECK ("verifications"."tier" in ('STUDENT', 'SENIOR')),
	CONSTRAINT "verifications_id" CHECK (length("verifications"."id_last4") = 4)
);
--> statement-breakpoint
ALTER TABLE "verifications" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
DROP INDEX "reader_events_card";--> statement-breakpoint
ALTER TABLE "anomalies" ADD COLUMN "severity" "anomaly_severity";--> statement-breakpoint
ALTER TABLE "anomalies" ADD COLUMN "status" "anomaly_status" DEFAULT 'OPEN' NOT NULL;--> statement-breakpoint
ALTER TABLE "anomalies" ADD COLUMN "summary" text;--> statement-breakpoint
ALTER TABLE "anomalies" ADD COLUMN "note" text;--> statement-breakpoint
ALTER TABLE "anomalies" ADD COLUMN "closed_by" uuid;--> statement-breakpoint
ALTER TABLE "anomalies" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "reader_events" ADD COLUMN "phone_fare_paisa" bigint;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_actor_id_profiles_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_replacements" ADD CONSTRAINT "card_replacements_old_card_id_cards_id_fk" FOREIGN KEY ("old_card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_replacements" ADD CONSTRAINT "card_replacements_new_card_id_cards_id_fk" FOREIGN KEY ("new_card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_applicant_id_profiles_id_fk" FOREIGN KEY ("applicant_id") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verifications" ADD CONSTRAINT "verifications_decided_by_profiles_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_at" ON "audit_log" USING btree ("at");--> statement-breakpoint
CREATE INDEX "audit_log_target" ON "audit_log" USING btree ("target");--> statement-breakpoint
CREATE UNIQUE INDEX "verifications_one_waiting" ON "verifications" USING btree ("card_id") WHERE "verifications"."status" in ('UPLOADING', 'PENDING');--> statement-breakpoint
CREATE INDEX "verifications_applicant" ON "verifications" USING btree ("applicant_id");--> statement-breakpoint
ALTER TABLE "anomalies" ADD CONSTRAINT "anomalies_closed_by_profiles_id_fk" FOREIGN KEY ("closed_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "anomalies_created" ON "anomalies" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "trips_discounted" ON "trips" USING btree ("started_at") WHERE "trips"."discount_paisa" > 0;--> statement-breakpoint
CREATE INDEX "reader_events_card" ON "reader_events" USING btree ("card_id","tapped_at");--> statement-breakpoint
ALTER TABLE "anomalies" DROP CONSTRAINT "anomalies_tap_event_id_tap_events_id_fk";
--> statement-breakpoint
ALTER TABLE "anomalies" DROP COLUMN "tap_event_id";--> statement-breakpoint
-- The only kind so far.
UPDATE "anomalies" SET "kind" = 'REJECTED_TAP', "severity" = 'LOW', "summary" = 'The server could not use a tap from this phone, so nobody was charged for it.';--> statement-breakpoint
ALTER TABLE "anomalies" ALTER COLUMN "severity" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "anomalies" ALTER COLUMN "summary" SET NOT NULL;--> statement-breakpoint
CREATE FUNCTION reject_audit_change() RETURNS trigger LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$;--> statement-breakpoint
CREATE TRIGGER audit_log_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON audit_log
  FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_change();
