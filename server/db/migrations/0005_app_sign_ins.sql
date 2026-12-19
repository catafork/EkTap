CREATE TABLE "app_sign_ins" (
	"state" text PRIMARY KEY NOT NULL,
	"ticket" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "app_sign_ins" ENABLE ROW LEVEL SECURITY;