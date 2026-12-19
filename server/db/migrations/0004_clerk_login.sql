ALTER TABLE "profiles" ADD COLUMN "clerk_id" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "email" text;--> statement-breakpoint
CREATE UNIQUE INDEX "profiles_email_key" ON "profiles" USING btree (lower("email"));--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_clerk_id_unique" UNIQUE("clerk_id");--> statement-breakpoint
-- Accounts made with Supabase Auth keep their emails, so their Clerk logins find them.
-- auth.users is on Supabase only; tests and a bare Postgres have no such table.
DO $$
BEGIN
  IF to_regclass('auth.users') IS NOT NULL THEN
    UPDATE "profiles" SET "email" = "users"."email"
    FROM "auth"."users" WHERE "users"."id" = "profiles"."id";
  END IF;
END $$;
