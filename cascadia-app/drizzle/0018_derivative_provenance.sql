ALTER TABLE "vault_files" ADD COLUMN "derivative_source_file_id" uuid;--> statement-breakpoint
ALTER TABLE "vault_files" ADD COLUMN "derivative_source_file_version" integer;--> statement-breakpoint
ALTER TABLE "vault_files" ADD COLUMN "derivative_converter" varchar(100);--> statement-breakpoint
ALTER TABLE "vault_files" ADD COLUMN "derivative_converter_version" varchar(100);--> statement-breakpoint
CREATE INDEX "idx_vault_files_derivative_source" ON "vault_files" USING btree ("derivative_source_file_id");