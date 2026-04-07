ALTER TABLE "checkins" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "checkins" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "checkins" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "checkouts" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "checkouts" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "checkouts" ADD COLUMN "state" text;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD COLUMN "lat" real;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD COLUMN "lng" real;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD COLUMN "accuracy" real;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD COLUMN "location_name" text;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD COLUMN "address" text;--> statement-breakpoint
ALTER TABLE "job_tasks" ADD COLUMN "completed_at" timestamp;--> statement-breakpoint
ALTER TABLE "photos" ADD COLUMN "job_task_id" uuid;--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_job_task_id_job_tasks_id_fk" FOREIGN KEY ("job_task_id") REFERENCES "public"."job_tasks"("id") ON DELETE cascade ON UPDATE no action;