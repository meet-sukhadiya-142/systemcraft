CREATE TABLE "graph_versions" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"parent_id" text,
	"doc" jsonb NOT NULL,
	"doc_hash" text NOT NULL,
	"issues" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"input_hash" text,
	"run_id" text,
	"input_origins" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"requirement_rev" integer,
	"origin" text NOT NULL,
	"change_summary" text,
	"job_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "graph_versions_origin" CHECK ("graph_versions"."origin" IN ('user','ai_draft','reference_template','ai_architect','reviewer_fix','import'))
);
--> statement-breakpoint
CREATE TABLE "projects" (
	"id" text PRIMARY KEY NOT NULL,
	"access_scope" text NOT NULL,
	"name" text NOT NULL,
	"head_version_id" text,
	"requirement_rev" integer,
	"requirement_rev_seq" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "projects_access_scope" CHECK ("projects"."access_scope" IN ('team','judge','sample'))
);
--> statement-breakpoint
CREATE TABLE "requirement_revisions" (
	"project_id" text NOT NULL,
	"rev" integer NOT NULL,
	"spec" jsonb NOT NULL,
	"traits" text[] NOT NULL,
	"source" text NOT NULL,
	"confirmed" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "requirement_revisions_project_id_rev_pk" PRIMARY KEY("project_id","rev"),
	CONSTRAINT "requirement_revisions_source" CHECK ("requirement_revisions"."source" IN ('draft','user','sample'))
);
--> statement-breakpoint
CREATE TABLE "engine_runs" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"input_hash" text NOT NULL,
	"input" jsonb NOT NULL,
	"result" jsonb NOT NULL,
	"result_hash" text NOT NULL,
	"versions" jsonb NOT NULL,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "engine_runs_project_input" UNIQUE("project_id","input_hash")
);
--> statement-breakpoint
CREATE TABLE "candidate_evals" (
	"id" text PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"source" text NOT NULL,
	"base_version_id" text,
	"baseline_run_id" text NOT NULL,
	"slice" integer,
	"branch_id" text,
	"position_index" integer,
	"moves" jsonb NOT NULL,
	"sizing_patch" jsonb NOT NULL,
	"input_hash" text NOT NULL,
	"result_hash" text,
	"run_id" text,
	"verdict" text,
	"cost_micro_usd" bigint,
	"decision" text NOT NULL,
	"reason_code" text NOT NULL,
	"reason" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "candidate_evals_source" CHECK ("candidate_evals"."source" IN ('enumerator','agent','pinned'))
);
--> statement-breakpoint
CREATE TABLE "scenario_sets" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"version_id" text NOT NULL,
	"basis_id" text NOT NULL,
	"basis" jsonb NOT NULL,
	"kind" text NOT NULL,
	"spec" jsonb NOT NULL,
	"options" jsonb NOT NULL,
	"run_ids" text[] NOT NULL,
	"comparison" jsonb NOT NULL,
	"surge" jsonb,
	"versions" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "search_records" (
	"id" text PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"project_id" text NOT NULL,
	"job_id" text,
	"scope_id" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "search_records_kind" CHECK ("search_records"."kind" IN ('scope','coverage','certificate'))
);
--> statement-breakpoint
CREATE TABLE "advisor_messages" (
	"id" text PRIMARY KEY NOT NULL,
	"thread_id" text NOT NULL,
	"version_id" text,
	"role" text NOT NULL,
	"content" jsonb NOT NULL,
	"job_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "advisor_messages_role" CHECK ("advisor_messages"."role" IN ('user','assistant'))
);
--> statement-breakpoint
CREATE TABLE "advisor_threads" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "budget_ledger" (
	"id" text PRIMARY KEY NOT NULL,
	"job_id" text,
	"attempt" integer,
	"task" text,
	"span_id" text,
	"model" text NOT NULL,
	"reserved_micro_usd" bigint NOT NULL,
	"cost_micro_usd" bigint,
	"cost_source" text,
	"gateway_key_spend_micro_usd" bigint,
	"proxy_call_id" text,
	"proxy_retries" integer,
	"proxy_fallbacks" integer,
	"key_class" text DEFAULT 'main' NOT NULL,
	"key_spend_before_micro_usd" bigint,
	"status" text NOT NULL,
	"tag" text,
	"cleared_reason" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "budget_ledger_key_class" CHECK ("budget_ledger"."key_class" IN ('main','demo')),
	CONSTRAINT "budget_ledger_status" CHECK ("budget_ledger"."status" IN ('reserved','settled','released','unknown','exceeded'))
);
--> statement-breakpoint
CREATE TABLE "gateway_keys" (
	"key_class" text PRIMARY KEY NOT NULL,
	"serialised_since" timestamp with time zone,
	"serialised_reason" text,
	CONSTRAINT "gateway_keys_key_class" CHECK ("gateway_keys"."key_class" IN ('main','demo'))
);
--> statement-breakpoint
CREATE TABLE "job_events" (
	"job_id" text NOT NULL,
	"seq" integer NOT NULL,
	"attempt" integer NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_events_job_id_seq_pk" PRIMARY KEY("job_id","seq")
);
--> statement-breakpoint
CREATE TABLE "jobs" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"version_id" text,
	"kind" text NOT NULL,
	"status" text NOT NULL,
	"input" jsonb NOT NULL,
	"input_hash" text NOT NULL,
	"checkpoint" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"idempotency_key" text NOT NULL,
	"basis_id" text,
	"requirement_rev" integer,
	"client_rev" integer,
	"baseline_input_hash" text,
	"baseline_run_id" text,
	"destination_head_id" text,
	"proposal_id" text,
	"dispatched_at" timestamp with time zone,
	"attempt" integer DEFAULT 0 NOT NULL,
	"lease_owner" text,
	"lease_expires_at" timestamp with time zone,
	"attempt_deadline" timestamp with time zone,
	"job_deadline" timestamp with time zone,
	"remaining" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_seq" integer DEFAULT 0 NOT NULL,
	"cancel_requested_at" timestamp with time zone,
	"priority" integer DEFAULT 0 NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"result_ref" jsonb,
	"error" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	CONSTRAINT "jobs_idempotency" UNIQUE("project_id","kind","idempotency_key")
);
--> statement-breakpoint
CREATE TABLE "llm_cache" (
	"project_id" text NOT NULL,
	"key_hash" text NOT NULL,
	"model" text NOT NULL,
	"prompt_version" text NOT NULL,
	"context_hash" text NOT NULL,
	"response" jsonb NOT NULL,
	"usage" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "llm_cache_project_id_key_hash_pk" PRIMARY KEY("project_id","key_hash")
);
--> statement-breakpoint
CREATE TABLE "llm_prompts" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"span_id" text NOT NULL,
	"prompt_version" text NOT NULL,
	"prompt_hash" text NOT NULL,
	"redacted_messages" jsonb NOT NULL,
	"retrieval_manifest" jsonb,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" text PRIMARY KEY NOT NULL,
	"job_id" text NOT NULL,
	"project_id" text NOT NULL,
	"base_version_id" text,
	"baseline_run_id" text,
	"destination_head_id" text NOT NULL,
	"requirement_rev" integer,
	"basis_id" text,
	"scope_id" text,
	"client_rev" integer,
	"doc" jsonb NOT NULL,
	"doc_hash" text NOT NULL,
	"input_hash" text NOT NULL,
	"proposed_requirement" jsonb,
	"checks" jsonb NOT NULL,
	"run_id" text NOT NULL,
	"policy" jsonb NOT NULL,
	"policy_digest" text NOT NULL,
	"input_origins" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"version_origin" text NOT NULL,
	"state" text NOT NULL,
	"applied_version_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "proposals_job" UNIQUE("job_id"),
	CONSTRAINT "proposals_version_origin" CHECK ("proposals"."version_origin" IN ('ai_draft','reference_template','ai_architect','reviewer_fix')),
	CONSTRAINT "proposals_state" CHECK ("proposals"."state" IN ('checked','applied','superseded'))
);
--> statement-breakpoint
CREATE TABLE "replay_recordings" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"kind" text NOT NULL,
	"label" text NOT NULL,
	"source_job_id" text NOT NULL,
	"input_digest" text NOT NULL,
	"release" jsonb NOT NULL,
	"visibility" text DEFAULT 'team' NOT NULL,
	"published_at" timestamp with time zone,
	"events" jsonb NOT NULL,
	"result" jsonb,
	"evidence" jsonb NOT NULL,
	"trace_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "replay_recordings_visibility" CHECK ("replay_recordings"."visibility" IN ('team','judge'))
);
--> statement-breakpoint
CREATE TABLE "reports" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"job_id" text,
	"kind" text NOT NULL,
	"question" text,
	"report" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "reports_kind" CHECK ("reports"."kind" IN ('advisor','decision'))
);
--> statement-breakpoint
CREATE TABLE "trace_spans" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text,
	"trace_id" text NOT NULL,
	"parent_id" text,
	"job_id" text,
	"attempt" integer,
	"kind" text NOT NULL,
	"name" text NOT NULL,
	"started_at" timestamp with time zone NOT NULL,
	"ended_at" timestamp with time zone,
	"status" text NOT NULL,
	"attrs" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"origin" text,
	"model" text,
	"prompt_version" text,
	"prompt_hash" text,
	"prompt_ref" text,
	"ledger_id" text,
	"tokens_in" integer,
	"tokens_out" integer,
	"cost_micro_usd" bigint,
	"cache_hit" boolean,
	"served_model" text,
	"cost_source" text,
	"editor_session_id" text,
	"preview_seq" integer
);
--> statement-breakpoint
CREATE TABLE "findings" (
	"id" text PRIMARY KEY NOT NULL,
	"project_id" text NOT NULL,
	"version_id" text,
	"job_id" text,
	"proposal_id" text,
	"source" text NOT NULL,
	"item" text NOT NULL,
	"severity" text NOT NULL,
	"node_ids" text[] DEFAULT '{}' NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	CONSTRAINT "findings_one_target" CHECK (("findings"."version_id" IS NULL) <> ("findings"."proposal_id" IS NULL)),
	CONSTRAINT "findings_source" CHECK ("findings"."source" IN ('checklist','reviewer'))
);
--> statement-breakpoint
ALTER TABLE "graph_versions" ADD CONSTRAINT "graph_versions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "graph_versions" ADD CONSTRAINT "graph_versions_parent_id_graph_versions_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."graph_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "requirement_revisions" ADD CONSTRAINT "requirement_revisions_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "engine_runs" ADD CONSTRAINT "engine_runs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "candidate_evals" ADD CONSTRAINT "candidate_evals_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenario_sets" ADD CONSTRAINT "scenario_sets_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scenario_sets" ADD CONSTRAINT "scenario_sets_version_id_graph_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."graph_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_records" ADD CONSTRAINT "search_records_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "search_records" ADD CONSTRAINT "search_records_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_messages" ADD CONSTRAINT "advisor_messages_thread_id_advisor_threads_id_fk" FOREIGN KEY ("thread_id") REFERENCES "public"."advisor_threads"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_messages" ADD CONSTRAINT "advisor_messages_version_id_graph_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."graph_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advisor_threads" ADD CONSTRAINT "advisor_threads_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "job_events" ADD CONSTRAINT "job_events_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_version_id_graph_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."graph_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "jobs" ADD CONSTRAINT "jobs_proposal_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "llm_prompts" ADD CONSTRAINT "llm_prompts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "replay_recordings" ADD CONSTRAINT "replay_recordings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "replay_recordings" ADD CONSTRAINT "replay_recordings_source_job_id_jobs_id_fk" FOREIGN KEY ("source_job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "reports" ADD CONSTRAINT "reports_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_version_id_graph_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."graph_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "graph_versions_project_created" ON "graph_versions" USING btree ("project_id","created_at" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "candidate_evals_job" ON "candidate_evals" USING btree ("job_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "candidate_evals_position" ON "candidate_evals" USING btree ("job_id","branch_id","position_index") WHERE "candidate_evals"."position_index" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "budget_ledger_one_opening" ON "budget_ledger" USING btree ("tag") WHERE "budget_ledger"."tag" = 'opening';--> statement-breakpoint
CREATE INDEX "jobs_undispatched" ON "jobs" USING btree ("created_at") WHERE "jobs"."dispatched_at" IS NULL AND "jobs"."status" = 'queued';--> statement-breakpoint
CREATE INDEX "trace_spans_trace" ON "trace_spans" USING btree ("trace_id","started_at");--> statement-breakpoint
CREATE UNIQUE INDEX "trace_spans_preview" ON "trace_spans" USING btree ("project_id","editor_session_id","preview_seq") WHERE "trace_spans"."preview_seq" IS NOT NULL;