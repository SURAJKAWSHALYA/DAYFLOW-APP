-- CreateTable
CREATE TABLE "proactive_preferences" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "notify_high_priority_only" BOOLEAN NOT NULL DEFAULT true,
    "auto_book_focus_slots" BOOLEAN NOT NULL DEFAULT false,
    "muted_types" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "type_feedback_stats" JSONB,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "proactive_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "proactive_recommendations" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "type" VARCHAR(48) NOT NULL,
    "dedupe_key" VARCHAR(255) NOT NULL,
    "priority" VARCHAR(20) NOT NULL DEFAULT 'MEDIUM',
    "title" VARCHAR(200) NOT NULL,
    "message" TEXT NOT NULL,
    "explanation" TEXT NOT NULL,
    "evidence_json" JSONB NOT NULL,
    "suggested_action" JSONB,
    "status" VARCHAR(24) NOT NULL DEFAULT 'ACTIVE',
    "feedback" VARCHAR(20),
    "feedback_note" TEXT,
    "feedback_at" TIMESTAMPTZ(6),
    "notified_at" TIMESTAMPTZ(6),
    "local_date" VARCHAR(10) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "proactive_recommendations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "proactive_preferences_user_id_key" ON "proactive_preferences"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "proactive_recommendations_dedupe_key_key" ON "proactive_recommendations"("dedupe_key");

-- CreateIndex
CREATE INDEX "proactive_recommendations_user_id_status_local_date_idx" ON "proactive_recommendations"("user_id", "status", "local_date");

-- CreateIndex
CREATE INDEX "proactive_recommendations_user_id_created_at_idx" ON "proactive_recommendations"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "proactive_preferences" ADD CONSTRAINT "proactive_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "proactive_recommendations" ADD CONSTRAINT "proactive_recommendations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
