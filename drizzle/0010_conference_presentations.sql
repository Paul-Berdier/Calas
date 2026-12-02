CREATE TABLE "conference_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"storage_key" text NOT NULL,
	"mime_type" text NOT NULL,
	"byte_size" integer NOT NULL,
	"width" integer,
	"height" integer,
	"pages" integer,
	"sha256" text NOT NULL,
	"original_filename" text NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"idempotency_key" uuid NOT NULL,
	CONSTRAINT "conference_assets_storage_key_unique" UNIQUE("storage_key"),
	CONSTRAINT "conference_assets_size" CHECK ("conference_assets"."byte_size" > 0 AND "conference_assets"."byte_size" <= 20971520),
	CONSTRAINT "conference_assets_mime" CHECK ("conference_assets"."mime_type" IN ('image/jpeg','image/png','application/pdf')),
	CONSTRAINT "conference_assets_sha256" CHECK ("conference_assets"."sha256" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "conference_assets_dimensions" CHECK (("conference_assets"."mime_type" = 'application/pdf' AND "conference_assets"."pages" IS NOT NULL AND "conference_assets"."pages" BETWEEN 1 AND 40 AND "conference_assets"."width" IS NULL AND "conference_assets"."height" IS NULL) OR ("conference_assets"."mime_type" IN ('image/jpeg','image/png') AND "conference_assets"."width" IS NOT NULL AND "conference_assets"."height" IS NOT NULL AND "conference_assets"."width" > 0 AND "conference_assets"."height" > 0 AND "conference_assets"."pages" IS NULL))
);
--> statement-breakpoint
CREATE TABLE "conference_session_assets" (
	"session_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	CONSTRAINT "conference_session_assets_session_id_asset_id_pk" PRIMARY KEY("session_id","asset_id")
);
--> statement-breakpoint
CREATE TABLE "conference_template_assets" (
	"template_id" uuid NOT NULL,
	"asset_id" uuid NOT NULL,
	CONSTRAINT "conference_template_assets_template_id_asset_id_pk" PRIMARY KEY("template_id","asset_id")
);
--> statement-breakpoint
ALTER TABLE "conference_sessions" DROP CONSTRAINT "conference_sessions_questions";--> statement-breakpoint
ALTER TABLE "conference_templates" DROP CONSTRAINT "conference_templates_questions";--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD COLUMN "slides" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD COLUMN "active_slide_id" uuid;--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD COLUMN "revealed_question_ids" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
-- Preserve only a revelation that is still observable in the previous schema.
-- Historical hidden revelations cannot be reconstructed without inventing state.
UPDATE "conference_sessions" SET "revealed_question_ids" = jsonb_build_array("active_question_id"::text), "status" = CASE WHEN "status" = 'open' THEN 'closed' ELSE "status" END, "version" = "version" + 1, "updated_at" = now() WHERE "results_visible" = true AND "active_question_id" IS NOT NULL;--> statement-breakpoint
ALTER TABLE "conference_templates" ADD COLUMN "slides" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "conference_assets" ADD CONSTRAINT "conference_assets_created_by_auth_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."auth_user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_session_assets" ADD CONSTRAINT "conference_session_assets_session_id_conference_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."conference_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_session_assets" ADD CONSTRAINT "conference_session_assets_asset_id_conference_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."conference_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_template_assets" ADD CONSTRAINT "conference_template_assets_template_id_conference_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."conference_templates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conference_template_assets" ADD CONSTRAINT "conference_template_assets_asset_id_conference_assets_id_fk" FOREIGN KEY ("asset_id") REFERENCES "public"."conference_assets"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conference_assets_created" ON "conference_assets" USING btree ("created_at","id");--> statement-breakpoint
CREATE UNIQUE INDEX "conference_assets_actor_idempotency" ON "conference_assets" USING btree ("created_by","idempotency_key");--> statement-breakpoint
CREATE INDEX "conference_session_assets_asset" ON "conference_session_assets" USING btree ("asset_id");--> statement-breakpoint
CREATE INDEX "conference_template_assets_asset" ON "conference_template_assets" USING btree ("asset_id");--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD CONSTRAINT "conference_sessions_slides" CHECK (jsonb_typeof("conference_sessions"."slides") = 'array' AND jsonb_array_length("conference_sessions"."slides") <= 80 AND (jsonb_array_length("conference_sessions"."slides") > 0 OR jsonb_array_length("conference_sessions"."questions") > 0));--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD CONSTRAINT "conference_sessions_revealed" CHECK (jsonb_typeof("conference_sessions"."revealed_question_ids") = 'array' AND jsonb_array_length("conference_sessions"."revealed_question_ids") <= 30);--> statement-breakpoint
ALTER TABLE "conference_sessions" ADD CONSTRAINT "conference_sessions_questions" CHECK (jsonb_typeof("conference_sessions"."questions") = 'array' AND jsonb_array_length("conference_sessions"."questions") BETWEEN 0 AND 30);--> statement-breakpoint
ALTER TABLE "conference_templates" ADD CONSTRAINT "conference_templates_slides" CHECK (jsonb_typeof("conference_templates"."slides") = 'array' AND jsonb_array_length("conference_templates"."slides") <= 80 AND (jsonb_array_length("conference_templates"."slides") > 0 OR jsonb_array_length("conference_templates"."questions") > 0));--> statement-breakpoint
ALTER TABLE "conference_templates" ADD CONSTRAINT "conference_templates_questions" CHECK (jsonb_typeof("conference_templates"."questions") = 'array' AND jsonb_array_length("conference_templates"."questions") BETWEEN 0 AND 30);
