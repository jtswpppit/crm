CREATE TABLE "weekly_reports" (
  "id"           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id"      uuid NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "week_start"   date NOT NULL,
  "task_id"      uuid NOT NULL REFERENCES "tasks"("id") ON DELETE CASCADE,
  "quantity"     integer NOT NULL DEFAULT 0,
  "submitted_at" timestamp NOT NULL DEFAULT now(),
  CONSTRAINT "weekly_reports_user_week_task_unique"
    UNIQUE ("user_id", "week_start", "task_id")
);
