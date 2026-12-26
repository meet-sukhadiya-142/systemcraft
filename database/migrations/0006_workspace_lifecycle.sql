ALTER TABLE "workspaces" ADD COLUMN "status" text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "status_reason" text;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "status_changed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "purge_after" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "purge_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "is_default" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_status" CHECK ("workspaces"."status" IN ('active','suspended','deleting','purged'));--> statement-breakpoint
-- D-51 backfill: each user's sign-up workspace is the earliest standard workspace they created themselves.
UPDATE "workspaces" SET "is_default" = true
WHERE "kind" = 'standard' AND "created_by" IS NOT NULL AND "id" IN (
  SELECT DISTINCT ON ("created_by") "id" FROM "workspaces"
  WHERE "kind" = 'standard' AND "created_by" IS NOT NULL
  ORDER BY "created_by", "created_at", "id"
);
