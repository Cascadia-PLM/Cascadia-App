CREATE TABLE "connected_app_tokens" (
	"token_hash" varchar(64) PRIMARY KEY NOT NULL,
	"connected_app_id" uuid NOT NULL,
	"kind" varchar(16) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"replaced_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "connected_apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL,
	"client_id" text NOT NULL,
	"client_name" varchar(255) NOT NULL,
	"access" varchar(16) NOT NULL,
	"code_hash" varchar(64) NOT NULL,
	"code_expires_at" timestamp with time zone NOT NULL,
	"code_challenge" varchar(64) NOT NULL,
	"redirect_uri" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"connected_at" timestamp with time zone,
	"last_used_at" timestamp with time zone,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "connected_app_tokens" ADD CONSTRAINT "connected_app_tokens_connected_app_id_connected_apps_id_fk" FOREIGN KEY ("connected_app_id") REFERENCES "public"."connected_apps"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "connected_apps" ADD CONSTRAINT "connected_apps_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_connected_app_tokens_connected_app_id" ON "connected_app_tokens" USING btree ("connected_app_id");--> statement-breakpoint
CREATE UNIQUE INDEX "uq_connected_apps_code_hash" ON "connected_apps" USING btree ("code_hash");--> statement-breakpoint
CREATE INDEX "idx_connected_apps_user_id" ON "connected_apps" USING btree ("user_id");