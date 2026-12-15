-- CreateTable
CREATE TABLE "email_sync_cursors" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "history_id_or_delta_link" TEXT,
    "watch_resource_id" VARCHAR(255),
    "watch_expires_at" TIMESTAMPTZ(6),
    "last_synced_at" TIMESTAMPTZ(6),
    "automation_prefs" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_sync_cursors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_messages" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "provider_message_id" VARCHAR(255) NOT NULL,
    "thread_id" VARCHAR(255),
    "subject" VARCHAR(500) NOT NULL,
    "sender_name" VARCHAR(200),
    "sender_email" VARCHAR(255) NOT NULL,
    "received_at" TIMESTAMPTZ(6) NOT NULL,
    "snippet" TEXT,
    "sanitized_body" TEXT NOT NULL,
    "has_attachments" BOOLEAN NOT NULL DEFAULT false,
    "attachment_names" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "category" VARCHAR(40) NOT NULL DEFAULT 'GENERAL',
    "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    "is_important" BOOLEAN NOT NULL DEFAULT false,
    "summary" TEXT,
    "content_hash" VARCHAR(64) NOT NULL,
    "is_duplicate" BOOLEAN NOT NULL DEFAULT false,
    "duplicate_of_id" UUID,
    "is_deleted_remote" BOOLEAN NOT NULL DEFAULT false,
    "injection_flagged" BOOLEAN NOT NULL DEFAULT false,
    "processed_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_messages_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "email_commitments" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "email_message_id" UUID NOT NULL,
    "kind" VARCHAR(32) NOT NULL,
    "event_title" VARCHAR(255) NOT NULL,
    "event_category" VARCHAR(40) NOT NULL,
    "local_date" VARCHAR(10),
    "start_time" VARCHAR(5),
    "end_time" VARCHAR(5),
    "timezone" VARCHAR(64) NOT NULL,
    "location" VARCHAR(255),
    "deadline_at" TIMESTAMPTZ(6),
    "source_email_ref" VARCHAR(300) NOT NULL,
    "confidence_score" DECIMAL(4,3) NOT NULL,
    "needs_clarification" BOOLEAN NOT NULL DEFAULT false,
    "clarification_question" TEXT,
    "action_status" VARCHAR(32) NOT NULL DEFAULT 'PENDING_APPROVAL',
    "linked_task_id" UUID,
    "linked_schedule_id" UUID,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "email_commitments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "email_sync_cursors_connection_id_key" ON "email_sync_cursors"("connection_id");

-- CreateIndex
CREATE INDEX "email_sync_cursors_user_id_provider_idx" ON "email_sync_cursors"("user_id", "provider");

-- CreateIndex
CREATE INDEX "email_sync_cursors_watch_resource_id_idx" ON "email_sync_cursors"("watch_resource_id");

-- CreateIndex
CREATE INDEX "email_messages_user_id_category_idx" ON "email_messages"("user_id", "category");

-- CreateIndex
CREATE INDEX "email_messages_user_id_is_important_idx" ON "email_messages"("user_id", "is_important");

-- CreateIndex
CREATE INDEX "email_messages_user_id_content_hash_idx" ON "email_messages"("user_id", "content_hash");

-- CreateIndex
CREATE UNIQUE INDEX "email_messages_user_id_provider_provider_message_id_key" ON "email_messages"("user_id", "provider", "provider_message_id");

-- CreateIndex
CREATE INDEX "email_commitments_user_id_action_status_idx" ON "email_commitments"("user_id", "action_status");

-- CreateIndex
CREATE INDEX "email_commitments_email_message_id_idx" ON "email_commitments"("email_message_id");

-- AddForeignKey
ALTER TABLE "email_sync_cursors" ADD CONSTRAINT "email_sync_cursors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_sync_cursors" ADD CONSTRAINT "email_sync_cursors_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "integration_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_messages" ADD CONSTRAINT "email_messages_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "integration_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_commitments" ADD CONSTRAINT "email_commitments_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "email_commitments" ADD CONSTRAINT "email_commitments_email_message_id_fkey" FOREIGN KEY ("email_message_id") REFERENCES "email_messages"("id") ON DELETE CASCADE ON UPDATE CASCADE;
