-- AlterTable
ALTER TABLE "email_commitments" ADD COLUMN     "change_type" VARCHAR(20) NOT NULL DEFAULT 'CREATE',
ADD COLUMN     "confidence_tier" VARCHAR(16) NOT NULL DEFAULT 'MEDIUM',
ADD COLUMN     "conflict_details" JSONB,
ADD COLUMN     "event_fingerprint" VARCHAR(64),
ADD COLUMN     "extraction_json" JSONB,
ADD COLUMN     "is_duplicate_event" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "previous_details" JSONB,
ADD COLUMN     "source_history" JSONB,
ADD COLUMN     "target_schedule_id" UUID,
ADD COLUMN     "target_task_id" UUID;

-- CreateIndex
CREATE INDEX "email_commitments_user_id_event_fingerprint_idx" ON "email_commitments"("user_id", "event_fingerprint");
