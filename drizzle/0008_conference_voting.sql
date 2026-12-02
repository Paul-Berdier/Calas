CREATE TABLE "conference_responses" (
	"session_id" uuid NOT NULL,
	"question_id" uuid NOT NULL,
	"voter_hash" text NOT NULL,
	"option_ids" jsonb NOT NULL,
	CONSTRAINT "conference_responses_session_id_question_id_voter_hash_pk" PRIMARY KEY("session_id","question_id","voter_hash"),
	CONSTRAINT "conference_responses_options" CHECK (jsonb_typeof("conference_responses"."option_ids") = 'array' AND jsonb_array_length("conference_responses"."option_ids") BETWEEN 1 AND 12)
);
--> statement-breakpoint
CREATE TABLE "conference_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"template_id" uuid NOT NULL,
	"title" text NOT NULL,
	"code" text NOT NULL,
	"rehearsal" boolean NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'waiting' NOT NULL,
	"active_question_id" uuid,
	"results_visible" boolean DEFAULT false NOT NULL,
	"questions" jsonb NOT NULL,
	"archived_results" jsonb,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "conference_sessions_code_unique" UNIQUE("code"),
	CONSTRAINT "conference_sessions_version" CHECK ("conference_sessions"."version" >= 0),
	CONSTRAINT "conference_sessions_status" CHECK ("conference_sessions"."status" IN ('waiting','open','closed','ended')),
	CONSTRAINT "conference_sessions_active" CHECK ("conference_sessions"."status" NOT IN ('open','closed') OR "conference_sessions"."active_question_id" IS NOT NULL),
	CONSTRAINT "conference_sessions_questions" CHECK (jsonb_typeof("conference_sessions"."questions") = 'array' AND jsonb_array_length("conference_sessions"."questions") BETWEEN 1 AND 30)
);
--> statement-breakpoint
CREATE TABLE "conference_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"version" integer DEFAULT 0 NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"questions" jsonb NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "conference_templates_version" CHECK ("conference_templates"."version" >= 0),
	CONSTRAINT "conference_templates_questions" CHECK (jsonb_typeof("conference_templates"."questions") = 'array' AND jsonb_array_length("conference_templates"."questions") BETWEEN 1 AND 30)
);
--> statement-breakpoint
ALTER TABLE "conference_responses" ADD CONSTRAINT "conference_responses_session_id_conference_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."conference_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD CONSTRAINT "conference_sessions_template_id_conference_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."conference_templates"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD CONSTRAINT "conference_sessions_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_templates" ADD CONSTRAINT "conference_templates_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conference_sessions_created" ON "conference_sessions" USING btree ("created_at","id");--> statement-breakpoint
CREATE INDEX "conference_sessions_template" ON "conference_sessions" USING btree ("template_id","created_at");--> statement-breakpoint
CREATE INDEX "conference_sessions_expiry" ON "conference_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "conference_templates_created" ON "conference_templates" USING btree ("created_at","id");