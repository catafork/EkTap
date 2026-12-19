CREATE TYPE "public"."topup_provider" AS ENUM('CASH', 'ESEWA', 'MOCK');--> statement-breakpoint
CREATE TYPE "public"."topup_review" AS ENUM('OVER_LIMIT', 'AMOUNT_DIFFERS', 'UNCLEAR');--> statement-breakpoint
CREATE TYPE "public"."topup_status" AS ENUM('PENDING', 'PAID', 'FAILED');--> statement-breakpoint
ALTER TYPE "public"."ledger_account" ADD VALUE 'HELD_TOP_UPS';--> statement-breakpoint
CREATE SEQUENCE "public"."topup_receipt_number" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1;--> statement-breakpoint
CREATE TABLE "card_claims" (
	"card_id" varchar(24) PRIMARY KEY NOT NULL,
	"code_hash" text NOT NULL,
	"tries" integer DEFAULT 0 NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "card_claims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "topups" ALTER COLUMN "sequence" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "cards" ADD COLUMN "unlinked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "created_by" uuid NOT NULL;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "provider" "topup_provider" NOT NULL;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "status" "topup_status" DEFAULT 'PENDING' NOT NULL;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "provider_reference" text;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "receipt_number" integer;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "review" "topup_review";--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "paid_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topups" ADD COLUMN "last_checked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "card_claims" ADD CONSTRAINT "card_claims_card_id_cards_id_fk" FOREIGN KEY ("card_id") REFERENCES "public"."cards"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topups" ADD CONSTRAINT "topups_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cards_holder" ON "cards" USING btree ("holder_id");--> statement-breakpoint
CREATE INDEX "topups_created_by" ON "topups" USING btree ("created_by");--> statement-breakpoint
CREATE INDEX "topups_pending" ON "topups" USING btree ("last_checked_at") WHERE "topups"."status" = 'PENDING';--> statement-breakpoint
ALTER TABLE "topups" ADD CONSTRAINT "topups_receipt_number_unique" UNIQUE("receipt_number");--> statement-breakpoint
ALTER TABLE "topups" ADD CONSTRAINT "topups_paid_at" CHECK (("topups"."paid_at" is not null) = ("topups"."status" = 'PAID'));