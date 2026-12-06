ALTER TABLE "designs" ADD COLUMN "eco_workflow_definition_id" uuid;--> statement-breakpoint
ALTER TABLE "designs" ADD COLUMN "ecn_workflow_definition_id" uuid;--> statement-breakpoint
ALTER TABLE "designs" ADD COLUMN "mco_workflow_definition_id" uuid;--> statement-breakpoint
ALTER TABLE "designs" ADD COLUMN "deviation_workflow_definition_id" uuid;--> statement-breakpoint
ALTER TABLE "designs" ADD COLUMN "xco_workflow_definition_id" uuid;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_eco_workflow_definition_id_workflow_definitions_id_fk" FOREIGN KEY ("eco_workflow_definition_id") REFERENCES "public"."workflow_definitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_ecn_workflow_definition_id_workflow_definitions_id_fk" FOREIGN KEY ("ecn_workflow_definition_id") REFERENCES "public"."workflow_definitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_mco_workflow_definition_id_workflow_definitions_id_fk" FOREIGN KEY ("mco_workflow_definition_id") REFERENCES "public"."workflow_definitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_deviation_workflow_definition_id_workflow_definitions_id_fk" FOREIGN KEY ("deviation_workflow_definition_id") REFERENCES "public"."workflow_definitions"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "designs" ADD CONSTRAINT "designs_xco_workflow_definition_id_workflow_definitions_id_fk" FOREIGN KEY ("xco_workflow_definition_id") REFERENCES "public"."workflow_definitions"("id") ON DELETE restrict ON UPDATE no action;