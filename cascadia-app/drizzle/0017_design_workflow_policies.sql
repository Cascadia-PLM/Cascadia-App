CREATE TABLE "design_workflow_policies" (
	"design_id" uuid NOT NULL,
	"change_type" varchar(20) NOT NULL,
	"workflow_definition_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_by" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_by" uuid,
	CONSTRAINT "design_workflow_policies_pk" PRIMARY KEY("design_id","change_type")
);
--> statement-breakpoint
ALTER TABLE "design_workflow_policies" ADD CONSTRAINT "fk_design_wf_policies_design" FOREIGN KEY ("design_id") REFERENCES "public"."designs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_workflow_policies" ADD CONSTRAINT "fk_design_wf_policies_workflow" FOREIGN KEY ("workflow_definition_id") REFERENCES "public"."workflow_definitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_workflow_policies" ADD CONSTRAINT "fk_design_wf_policies_created_by" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "design_workflow_policies" ADD CONSTRAINT "fk_design_wf_policies_updated_by" FOREIGN KEY ("updated_by") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_design_workflow_policies_workflow" ON "design_workflow_policies" USING btree ("workflow_definition_id");