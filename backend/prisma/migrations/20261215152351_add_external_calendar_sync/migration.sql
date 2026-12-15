-- CreateTable
CREATE TABLE "external_calendar_cursors" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "external_calendar_id" VARCHAR(255) NOT NULL,
    "calendar_name" VARCHAR(200) NOT NULL,
    "calendar_timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "is_primary" BOOLEAN NOT NULL DEFAULT false,
    "sync_enabled" BOOLEAN NOT NULL DEFAULT true,
    "sync_token_or_delta_link" TEXT,
    "webhook_channel_id" VARCHAR(255),
    "webhook_resource_id" VARCHAR(255),
    "webhook_expires_at" TIMESTAMPTZ(6),
    "last_synced_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "retry_count" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "external_calendar_cursors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "external_calendar_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "cursor_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "external_calendar_id" VARCHAR(255) NOT NULL,
    "provider_event_id" VARCHAR(255) NOT NULL,
    "ical_uid" VARCHAR(255),
    "etag" VARCHAR(128),
    "title" VARCHAR(300) NOT NULL,
    "description" TEXT,
    "location" VARCHAR(255),
    "start_at" TIMESTAMPTZ(6) NOT NULL,
    "end_at" TIMESTAMPTZ(6) NOT NULL,
    "is_all_day" BOOLEAN NOT NULL DEFAULT false,
    "source_timezone" VARCHAR(64) NOT NULL DEFAULT 'UTC',
    "recurrence_rule" TEXT,
    "recurring_series_id" VARCHAR(255),
    "status" VARCHAR(32) NOT NULL DEFAULT 'CONFIRMED',
    "is_deleted_remote" BOOLEAN NOT NULL DEFAULT false,
    "sync_origin" VARCHAR(24) NOT NULL DEFAULT 'EXTERNAL',
    "sync_version_hash" VARCHAR(64) NOT NULL,
    "last_external_updated_at" TIMESTAMPTZ(6),
    "linked_schedule_id" UUID,
    "conflict_state" VARCHAR(32) NOT NULL DEFAULT 'NONE',
    "conflict_details" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "external_calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "calendar_sync_proposals" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "external_calendar_id" VARCHAR(255) NOT NULL,
    "external_event_id" UUID,
    "schedule_id" UUID,
    "operation" VARCHAR(32) NOT NULL,
    "summary" VARCHAR(300) NOT NULL,
    "payload_json" JSONB NOT NULL,
    "conflict_info" JSONB,
    "status" VARCHAR(24) NOT NULL DEFAULT 'PENDING',
    "error_message" TEXT,
    "executed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "calendar_sync_proposals_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "external_calendar_cursors_user_id_provider_idx" ON "external_calendar_cursors"("user_id", "provider");

-- CreateIndex
CREATE INDEX "external_calendar_cursors_webhook_channel_id_idx" ON "external_calendar_cursors"("webhook_channel_id");

-- CreateIndex
CREATE UNIQUE INDEX "external_calendar_cursors_user_id_provider_external_calenda_key" ON "external_calendar_cursors"("user_id", "provider", "external_calendar_id");

-- CreateIndex
CREATE INDEX "external_calendar_events_user_id_start_at_end_at_idx" ON "external_calendar_events"("user_id", "start_at", "end_at");

-- CreateIndex
CREATE INDEX "external_calendar_events_user_id_ical_uid_idx" ON "external_calendar_events"("user_id", "ical_uid");

-- CreateIndex
CREATE INDEX "external_calendar_events_user_id_conflict_state_idx" ON "external_calendar_events"("user_id", "conflict_state");

-- CreateIndex
CREATE UNIQUE INDEX "external_calendar_events_user_id_provider_external_calendar_key" ON "external_calendar_events"("user_id", "provider", "external_calendar_id", "provider_event_id");

-- CreateIndex
CREATE INDEX "calendar_sync_proposals_user_id_status_idx" ON "calendar_sync_proposals"("user_id", "status");

-- CreateIndex
CREATE INDEX "calendar_sync_proposals_user_id_created_at_idx" ON "calendar_sync_proposals"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "external_calendar_cursors" ADD CONSTRAINT "external_calendar_cursors_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_calendar_cursors" ADD CONSTRAINT "external_calendar_cursors_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "integration_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_calendar_events" ADD CONSTRAINT "external_calendar_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "external_calendar_events" ADD CONSTRAINT "external_calendar_events_cursor_id_fkey" FOREIGN KEY ("cursor_id") REFERENCES "external_calendar_cursors"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "calendar_sync_proposals" ADD CONSTRAINT "calendar_sync_proposals_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
