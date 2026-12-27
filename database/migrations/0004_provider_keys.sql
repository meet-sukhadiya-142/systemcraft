CREATE TABLE "provider_credentials" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"provider" text NOT NULL,
	"endpoint" text NOT NULL,
	"ciphertext" "bytea" NOT NULL,
	"nonce" "bytea" NOT NULL,
	"kek_id" text NOT NULL,
	"last4" text NOT NULL,
	"status" text DEFAULT 'valid' NOT NULL,
	"routes" jsonb,
	"efforts" text[] DEFAULT '{}' NOT NULL,
	"checked_at" timestamp with time zone NOT NULL,
	"created_by" text NOT NULL,
	"updated_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone,
	CONSTRAINT "provider_credentials_workspace_provider" UNIQUE("workspace_id","provider"),
	CONSTRAINT "provider_credentials_provider" CHECK ("provider_credentials"."provider" IN ('crest','openai')),
	CONSTRAINT "provider_credentials_endpoint" CHECK ("provider_credentials"."endpoint" LIKE 'https://%' AND char_length("provider_credentials"."endpoint") <= 512),
	CONSTRAINT "provider_credentials_nonce" CHECK (octet_length("provider_credentials"."nonce") = 12),
	CONSTRAINT "provider_credentials_last4" CHECK (char_length("provider_credentials"."last4") = 4),
	CONSTRAINT "provider_credentials_status" CHECK ("provider_credentials"."status" IN ('valid','invalid'))
);
--> statement-breakpoint
ALTER TABLE "budget_ledger" DROP CONSTRAINT "budget_ledger_key_class";--> statement-breakpoint
ALTER TABLE "workspaces" ADD COLUMN "ai_provider" text DEFAULT 'platform' NOT NULL;--> statement-breakpoint
ALTER TABLE "budget_ledger" ADD COLUMN "credential_id" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "key_source" text DEFAULT 'platform' NOT NULL;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "credential_id" text;--> statement-breakpoint
ALTER TABLE "provider_credentials" ADD CONSTRAINT "provider_credentials_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_credentials" ADD CONSTRAINT "provider_credentials_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "provider_credentials" ADD CONSTRAINT "provider_credentials_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspaces" ADD CONSTRAINT "workspaces_ai_provider" CHECK ("workspaces"."ai_provider" IN ('platform','crest','openai'));--> statement-breakpoint
ALTER TABLE "budget_ledger" ADD CONSTRAINT "budget_ledger_key_class" CHECK ("budget_ledger"."key_class" IN ('main','demo','probe','workspace'));--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_key_source" CHECK ("jobs"."key_source" IN ('platform','workspace'));--> statement-breakpoint
-- Row-level security as in 0002_tenancy: each workspace sees only its own provider keys; the job runner reads a
-- pinned key inside its job's workspace context, and only withSystem() reaches across workspaces.
ALTER TABLE "provider_credentials" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "provider_credentials" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "provider_credentials"
  USING (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
