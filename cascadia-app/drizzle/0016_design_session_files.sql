CREATE TABLE "design_session_files" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"node_temp_id" varchar(100),
	"kind" varchar(50) NOT NULL,
	"file_name" text NOT NULL,
	"mime_type" varchar(200) NOT NULL,
	"file_size" bigint NOT NULL,
	"file_hash" varchar(64) NOT NULL,
	"storage_path" text NOT NULL,
	"metadata" jsonb,
	"materialized_vault_file_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "design_session_files" ADD CONSTRAINT "design_session_files_session_id_design_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."design_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "design_session_files_session_id_idx" ON "design_session_files" USING btree ("session_id");--> statement-breakpoint
CREATE INDEX "design_session_files_session_node_idx" ON "design_session_files" USING btree ("session_id","node_temp_id");