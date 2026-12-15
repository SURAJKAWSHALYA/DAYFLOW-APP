# DAYFLOW External Calendar Synchronization Rules (`docs/CALENDAR_SYNC.md`)

Phase 13 integrates DAYFLOW with **Google Calendar** (`GOOGLE_CALENDAR`) and **Microsoft 365 Calendar** (`MICROSOFT_CALENDAR`) via `CalendarSyncModule` (`backend/src/calendar-sync/`) and Phase 11's `IntegrationsModule`.

## 1. Supported Capabilities & Multi-Calendar Architecture
- Discovers all authorized primary and secondary calendars per connected provider and stores an isolated `ExternalCalendarCursor` per `(userId, provider, externalCalendarId)`.
- Users can toggle synchronization individually per external calendar (`PATCH /api/v1/calendar-sync/calendars/:cursorId`).
- Converts external local timestamps (`dateTime` + IANA or Windows timezone name, plus all-day `date` entries) to UTC `TIMESTAMPTZ` using `localDateTimeToUtc` and displays events in the user's configured DAYFLOW timezone.
- Supports recurring event expansion (`singleEvents=true` for Google / `calendarView/delta` for Outlook) while preserving `recurrenceRule` and `recurringSeriesId`.

## 2. Incremental Sync, Recovery & Webhook Renewal
- **Incremental Tokens:** Stores Google `nextSyncToken` and Microsoft Graph `@odata.deltaLink` in `ExternalCalendarCursor.syncTokenOrDeltaLink`.
- **Deleted Events & Changes:** Incremental pulls process remote updates and mark deleted/cancelled remote events as `isDeletedRemote = true`, `status = 'CANCELLED'`.
- **HTTP 410 Recovery:** When a provider invalidates an expired `syncToken`/`deltaLink` (`HTTP 410`), `CalendarSyncService` automatically resets the cursor and runs a clean bounded recovery pull without manual intervention.
- **Expired OAuth Tokens:** Uses `IntegrationsService.getAuthorizedProviderContext` which checks `tokenExpiresAt` and automatically refreshes + rotates encrypted OAuth tokens before calling external APIs.
- **Webhook Verification & Renewal:** Webhook receivers (`/calendar-sync/webhooks/google`, `/calendar-sync/webhooks/outlook`) verify `INTEGRATION_WEBHOOK_SECRET` with `crypto.timingSafeEqual`. A 10-minute `@Cron` job renews watch channels expiring within 24 hours and runs scheduled fallback incremental syncs.

## 3. Sync Loop Prevention & Deduplication
- **Loop Prevention:** Every event stores a deterministic SHA-256 `syncVersionHash` (`title | startAt | endAt | location | status`). Outbound pushes tag Google events with `extendedProperties.private.dayflowSyncHash` and update `syncVersionHash`. Incoming incremental pulls skip events whose hash matches existing state, eliminating infinite ping-pong loops.
- **Duplicate Prevention:** Composite unique index `(userId, provider, externalCalendarId, providerEventId)` plus `iCalUid` tracking ensures repeated syncs never create duplicate rows.

## 4. Hybrid Permissions & Conflict Resolution Policy
1. **Read-Only Default:** Read-only sync runs automatically upon OAuth authorization and during scheduled/webhook triggers without touching remote calendars.
2. **Outbound Writes Require Explicit Permission:** Creating, updating, or deleting external events requires BOTH `settings.syncDirection === 'TWO_WAY'` AND write OAuth consent scopes (`calendar.events` / `Calendars.ReadWrite`). Otherwise requests fail with `403 ForbiddenException`.
3. **Never Silently Overwrite Conflicts:** Incoming external events that overlap DAYFLOW `TaskSchedule` blocks are flagged (`OVERLAP_DETECTED` or `REMOTE_CHANGE_CONFLICT`) with full `conflictDetails`, and create a `PENDING` `CalendarSyncProposal` (`RESOLVE_CONFLICT`). Users resolve conflicts explicitly (`KEEP_EXTERNAL`, `KEEP_DAYFLOW`, or `ALLOW_BOTH`) via `POST /api/v1/calendar-sync/events/:eventId/resolve-conflict`.
4. **Approval Queue:** Outbound updates, deletions, and conflict-prone creates queue in `CalendarSyncProposal` and execute only after explicit approval (`POST /api/v1/calendar-sync/proposals/:id/approve`).
5. **Sync History:** All discoveries, syncs, refreshes, and errors are recorded in `integration_sync_logs`.
