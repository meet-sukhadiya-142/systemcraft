CREATE TABLE "workspaces" (
	"id" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"llm_quota_micro_usd" bigint,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workspaces_kind" CHECK ("workspaces"."kind" IN ('standard','demo'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspaces_one_demo" ON "workspaces" USING btree ("kind") WHERE "workspaces"."kind" = 'demo';--> statement-breakpoint
CREATE TABLE "audit_events" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text,
	"actor_user_id" text,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"details" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"role" text NOT NULL,
	"token_hash" text NOT NULL,
	"email" text,
	"project_id" text,
	"created_by" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"accepted_by" text,
	"accepted_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "invitations_token_hash_key" UNIQUE("token_hash"),
	CONSTRAINT "invitations_role" CHECK ("invitations"."role" IN ('owner','admin','editor','viewer'))
);
--> statement-breakpoint
CREATE TABLE "memberships" (
	"id" text PRIMARY KEY NOT NULL,
	"workspace_id" text NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "memberships_workspace_user" UNIQUE("workspace_id","user_id"),
	CONSTRAINT "memberships_role" CHECK ("memberships"."role" IN ('owner','admin','editor','viewer'))
);
--> statement-breakpoint
CREATE TABLE "platform_settings" (
	"key" text PRIMARY KEY NOT NULL,
	"value" jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "workspace_settings" (
	"workspace_id" text PRIMARY KEY NOT NULL,
	"settings" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"updated_by" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "budget_ledger" DROP CONSTRAINT "budget_ledger_key_class";--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "is_template" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "created_by" text;--> statement-breakpoint
ALTER TABLE "budget_ledger" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "budget_ledger" ADD COLUMN "evidence_ref" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "config" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "proposals" ADD COLUMN "diff_summary" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "kind" text DEFAULT 'user' NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "workspace_id" text;--> statement-breakpoint
ALTER TABLE "audit_events" ADD CONSTRAINT "audit_events_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "invitations" ADD CONSTRAINT "invitations_accepted_by_users_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_settings" ADD CONSTRAINT "platform_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workspace_settings" ADD CONSTRAINT "workspace_settings_updated_by_users_id_fk" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_events_workspace_created" ON "audit_events" USING btree ("workspace_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "invitations_workspace_idx" ON "invitations" USING btree ("workspace_id","created_at");--> statement-breakpoint
CREATE INDEX "memberships_user_idx" ON "memberships" USING btree ("user_id");--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "budget_ledger" ADD CONSTRAINT "budget_ledger_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "projects_workspace_updated" ON "projects" USING btree ("workspace_id","updated_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "budget_ledger_job" ON "budget_ledger" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "sessions_workspace_user_idx" ON "sessions" USING btree ("workspace_id","user_id");--> statement-breakpoint
ALTER TABLE "budget_ledger" ADD CONSTRAINT "budget_ledger_key_class" CHECK ("budget_ledger"."key_class" IN ('main','demo','probe'));--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_kind" CHECK ("sessions"."kind" IN ('user','guest'));
--> statement-breakpoint
-- IAM-02 data migration (module 06 deviation D1 ends here): every account gets its own workspace,
-- "<first name>'s workspace", with itself as owner; the shared Judges account (D2) gets the demo workspace
-- "Judges" as an editor. Each project moves into its owner's workspace, and the other people it was shared
-- with become members of that workspace with their highest project role. Projects without an owner (the
-- access-code era, D6) go to a "Team" or "Judges" workspace by their access scope; samples become templates.
-- IDs are GD-11 shaped: md5 hex mapped onto the base32 alphabet (0189 -> wxyz).
CREATE TEMP TABLE sc_user_workspace ON COMMIT DROP AS
  SELECT u.id AS user_id,
         'wsp_' || substr(translate(md5(random()::text || clock_timestamp()::text || u.id), '0189', 'wxyz'), 1, 16) AS workspace_id,
         CASE WHEN u.email = 'judges@guest.systemcraft.invalid' THEN 'Judges' ELSE u.first_name || '''s workspace' END AS name,
         CASE WHEN u.email = 'judges@guest.systemcraft.invalid' THEN 'demo' ELSE 'standard' END AS kind,
         u.created_at
    FROM users u;
--> statement-breakpoint
INSERT INTO workspaces (id, name, kind, created_by, created_at)
  SELECT workspace_id, name, kind, CASE WHEN kind = 'demo' THEN NULL ELSE user_id END, created_at
    FROM sc_user_workspace;
--> statement-breakpoint
INSERT INTO memberships (id, workspace_id, user_id, role, created_at)
  SELECT 'mbr_' || substr(translate(md5(random()::text || clock_timestamp()::text || user_id), '0189', 'wxyz'), 1, 16), workspace_id, user_id, CASE WHEN kind = 'demo' THEN 'editor' ELSE 'owner' END, created_at
    FROM sc_user_workspace;
--> statement-breakpoint
UPDATE projects p SET workspace_id = uw.workspace_id, created_by = pm.user_id
  FROM project_members pm JOIN sc_user_workspace uw ON uw.user_id = pm.user_id
 WHERE pm.project_id = p.id AND pm.role = 'owner';
--> statement-breakpoint
INSERT INTO memberships (id, workspace_id, user_id, role, created_at)
  SELECT 'mbr_' || substr(translate(md5(random()::text || clock_timestamp()::text || pm.user_id || p.workspace_id), '0189', 'wxyz'), 1, 16), p.workspace_id, pm.user_id,
         CASE WHEN bool_or(pm.role = 'editor') THEN 'editor' ELSE 'viewer' END, min(pm.created_at)
    FROM project_members pm JOIN projects p ON p.id = pm.project_id
   WHERE pm.role <> 'owner' AND p.workspace_id IS NOT NULL
   GROUP BY p.workspace_id, pm.user_id
  ON CONFLICT (workspace_id, user_id) DO NOTHING;
--> statement-breakpoint
UPDATE projects SET is_template = true WHERE workspace_id IS NULL AND access_scope = 'sample';
--> statement-breakpoint
INSERT INTO workspaces (id, name, kind, created_at)
  SELECT 'wsp_' || substr(translate(md5(random()::text || clock_timestamp()::text || 'team'), '0189', 'wxyz'), 1, 16), 'Team', 'standard', now()
   WHERE EXISTS (SELECT 1 FROM projects WHERE workspace_id IS NULL AND access_scope = 'team');
--> statement-breakpoint
INSERT INTO workspaces (id, name, kind, created_at)
  SELECT 'wsp_' || substr(translate(md5(random()::text || clock_timestamp()::text || 'judges'), '0189', 'wxyz'), 1, 16), 'Judges', 'demo', now()
   WHERE EXISTS (SELECT 1 FROM projects WHERE workspace_id IS NULL AND access_scope = 'judge')
     AND NOT EXISTS (SELECT 1 FROM workspaces WHERE kind = 'demo');
--> statement-breakpoint
UPDATE projects SET workspace_id = (
    SELECT w.id FROM workspaces w
     WHERE (projects.access_scope = 'team' AND w.name = 'Team' AND w.created_by IS NULL AND w.kind = 'standard')
        OR (projects.access_scope = 'judge' AND w.kind = 'demo')
     ORDER BY w.created_at LIMIT 1)
 WHERE workspace_id IS NULL AND NOT is_template;
--> statement-breakpoint
UPDATE sessions s SET workspace_id = uw.workspace_id,
       kind = CASE WHEN uw.kind = 'demo' THEN 'guest' ELSE 'user' END
  FROM sc_user_workspace uw WHERE uw.user_id = s.user_id;
--> statement-breakpoint
ALTER TABLE "sessions" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "projects" ADD CONSTRAINT "projects_owner" CHECK ("projects"."is_template" OR "projects"."workspace_id" IS NOT NULL);
--> statement-breakpoint
DROP TABLE "project_members" CASCADE;--> statement-breakpoint
ALTER TABLE "projects" DROP CONSTRAINT "projects_access_scope";--> statement-breakpoint
ALTER TABLE "projects" DROP COLUMN "access_scope";
--> statement-breakpoint
-- Row-level security (IAM-06), defence in depth behind the request context and requireProject.
-- withTenant() sets app.workspace_id and withSystem() sets app.system per transaction (set_config(..., true)).
-- FORCE applies the policies to the tables' owner too, which is the application role on Docker and the VM;
-- only a superuser bypasses them. With no context at all every policy returns no row (MTN-06).
-- A later migration that changes rows of these tables must first run SELECT set_config('app.system', 'on', true);
ALTER TABLE "projects" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "projects" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "projects"
  USING (is_template OR workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "graph_versions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "graph_versions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "graph_versions"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "graph_versions".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "graph_versions".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "requirement_revisions" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "requirement_revisions" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "requirement_revisions"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "requirement_revisions".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "requirement_revisions".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "engine_runs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "engine_runs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "engine_runs"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "engine_runs".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "engine_runs".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "scenario_sets" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "scenario_sets" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "scenario_sets"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "scenario_sets".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "scenario_sets".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "jobs" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "jobs" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "jobs"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "jobs".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "jobs".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "proposals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "proposals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "proposals"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "proposals".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "proposals".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "search_records" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "search_records" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "search_records"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "search_records".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "search_records".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "replay_recordings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "replay_recordings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "replay_recordings"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "replay_recordings".project_id) OR (visibility = 'judge' AND EXISTS (SELECT 1 FROM workspaces w WHERE w.id = current_setting('app.workspace_id', true) AND w.kind = 'demo')))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "replay_recordings".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "advisor_threads" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "advisor_threads" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "advisor_threads"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "advisor_threads".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "advisor_threads".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "reports" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "reports" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "reports"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "reports".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "reports".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "findings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "findings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "findings"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "findings".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "findings".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "llm_cache" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "llm_cache" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "llm_cache"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "llm_cache".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "llm_cache".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "llm_prompts" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "llm_prompts" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "llm_prompts"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = "llm_prompts".project_id))
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = "llm_prompts".project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "trace_spans" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "trace_spans" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "trace_spans"
  USING (EXISTS (SELECT 1 FROM projects p WHERE p.id = trace_spans.project_id) OR current_setting('app.system', true) = 'on')
  WITH CHECK (EXISTS (SELECT 1 FROM projects p WHERE p.id = trace_spans.project_id AND NOT p.is_template) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "job_events" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "job_events" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "job_events"
  USING (EXISTS (SELECT 1 FROM jobs x WHERE x.id = "job_events".job_id))
  WITH CHECK (EXISTS (SELECT 1 FROM jobs x WHERE x.id = "job_events".job_id) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "candidate_evals" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "candidate_evals" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "candidate_evals"
  USING (EXISTS (SELECT 1 FROM jobs x WHERE x.id = "candidate_evals".job_id))
  WITH CHECK (EXISTS (SELECT 1 FROM jobs x WHERE x.id = "candidate_evals".job_id) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "advisor_messages" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "advisor_messages" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "advisor_messages"
  USING (EXISTS (SELECT 1 FROM advisor_threads x WHERE x.id = "advisor_messages".thread_id))
  WITH CHECK (EXISTS (SELECT 1 FROM advisor_threads x WHERE x.id = "advisor_messages".thread_id) OR current_setting('app.system', true) = 'on');
--> statement-breakpoint
ALTER TABLE "workspace_settings" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "workspace_settings" FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY "tenant" ON "workspace_settings"
  USING (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on')
  WITH CHECK (workspace_id = current_setting('app.workspace_id', true) OR current_setting('app.system', true) = 'on');
