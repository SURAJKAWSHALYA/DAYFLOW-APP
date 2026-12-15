-- CreateTable
CREATE TABLE "integration_connections" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "category" VARCHAR(32) NOT NULL,
    "status" VARCHAR(32) NOT NULL DEFAULT 'DISCONNECTED',
    "account_email" VARCHAR(255),
    "external_account_id" VARCHAR(255),
    "encrypted_access_token" TEXT,
    "encrypted_refresh_token" TEXT,
    "token_type" VARCHAR(32),
    "token_expires_at" TIMESTAMPTZ(6),
    "granted_scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "requested_scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "settings_json" JSONB,
    "health_status" VARCHAR(24) NOT NULL DEFAULT 'UNKNOWN',
    "last_health_check_at" TIMESTAMPTZ(6),
    "last_sync_at" TIMESTAMPTZ(6),
    "last_error" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "integration_connections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_oauth_states" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "state_hash" VARCHAR(128) NOT NULL,
    "encrypted_code_verifier" TEXT NOT NULL,
    "redirect_uri" VARCHAR(500) NOT NULL,
    "requested_scopes" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "expires_at" TIMESTAMPTZ(6) NOT NULL,
    "consumed_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_oauth_states_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "integration_sync_logs" (
    "id" UUID NOT NULL,
    "connection_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" VARCHAR(48) NOT NULL,
    "action" VARCHAR(32) NOT NULL,
    "status" VARCHAR(24) NOT NULL,
    "items_processed" INTEGER NOT NULL DEFAULT 0,
    "duration_ms" INTEGER NOT NULL DEFAULT 0,
    "details_json" JSONB,
    "error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "integration_sync_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "integration_connections_user_id_status_idx" ON "integration_connections"("user_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "integration_connections_user_id_provider_key" ON "integration_connections"("user_id", "provider");

-- CreateIndex
CREATE UNIQUE INDEX "integration_oauth_states_state_hash_key" ON "integration_oauth_states"("state_hash");

-- CreateIndex
CREATE INDEX "integration_oauth_states_user_id_provider_idx" ON "integration_oauth_states"("user_id", "provider");

-- CreateIndex
CREATE INDEX "integration_oauth_states_expires_at_idx" ON "integration_oauth_states"("expires_at");

-- CreateIndex
CREATE INDEX "integration_sync_logs_connection_id_created_at_idx" ON "integration_sync_logs"("connection_id", "created_at");

-- CreateIndex
CREATE INDEX "integration_sync_logs_user_id_created_at_idx" ON "integration_sync_logs"("user_id", "created_at");

-- AddForeignKey
ALTER TABLE "integration_connections" ADD CONSTRAINT "integration_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_oauth_states" ADD CONSTRAINT "integration_oauth_states_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_sync_logs" ADD CONSTRAINT "integration_sync_logs_connection_id_fkey" FOREIGN KEY ("connection_id") REFERENCES "integration_connections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_sync_logs" ADD CONSTRAINT "integration_sync_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
