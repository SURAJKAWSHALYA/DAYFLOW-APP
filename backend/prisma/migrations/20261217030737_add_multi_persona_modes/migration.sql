-- CreateEnum
CREATE TYPE "PersonaMode" AS ENUM ('GENERAL', 'STUDENT', 'EMPLOYEE', 'FREELANCER', 'ENTREPRENEUR');

-- CreateEnum
CREATE TYPE "WorkflowSpace" AS ENUM ('PERSONAL', 'PROFESSIONAL');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'EXCUSED', 'LATE');

-- AlterTable
ALTER TABLE "goals" ADD COLUMN     "workflow_space" "WorkflowSpace" NOT NULL DEFAULT 'PERSONAL';

-- AlterTable
ALTER TABLE "projects" ADD COLUMN     "metadata_json" JSONB,
ADD COLUMN     "project_kind" VARCHAR(40),
ADD COLUMN     "workflow_space" "WorkflowSpace" NOT NULL DEFAULT 'PERSONAL';

-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "persona_tag" VARCHAR(40),
ADD COLUMN     "workflow_space" "WorkflowSpace" NOT NULL DEFAULT 'PERSONAL';

-- AlterTable
ALTER TABLE "user_preferences" ADD COLUMN     "active_persona" "PersonaMode" NOT NULL DEFAULT 'GENERAL',
ADD COLUMN     "enabled_personas" TEXT[] DEFAULT ARRAY['GENERAL']::TEXT[],
ADD COLUMN     "persona_settings" JSONB,
ADD COLUMN     "workflow_space_filter" VARCHAR(20) NOT NULL DEFAULT 'ALL';

-- CreateTable
CREATE TABLE "attendance_records" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "subject_project_id" UUID,
    "schedule_id" UUID,
    "course_title" VARCHAR(180) NOT NULL,
    "session_date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL DEFAULT 'PRESENT',
    "notes" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "attendance_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "attendance_records_user_id_session_date_idx" ON "attendance_records"("user_id", "session_date");

-- CreateIndex
CREATE INDEX "attendance_records_user_id_subject_project_id_idx" ON "attendance_records"("user_id", "subject_project_id");

-- CreateIndex
CREATE INDEX "projects_user_id_workflow_space_idx" ON "projects"("user_id", "workflow_space");

-- CreateIndex
CREATE INDEX "tasks_user_id_workflow_space_deleted_at_idx" ON "tasks"("user_id", "workflow_space", "deleted_at");

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_subject_project_id_fkey" FOREIGN KEY ("subject_project_id") REFERENCES "projects"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance_records" ADD CONSTRAINT "attendance_records_schedule_id_fkey" FOREIGN KEY ("schedule_id") REFERENCES "task_schedules"("id") ON DELETE SET NULL ON UPDATE CASCADE;
