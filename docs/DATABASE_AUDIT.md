# Hotel Ananda Pashupati — Database Consistency, Persistence & Migration Audit

## 1. Live Runtime Database Verification
- **Active Live Engine**: **SQLite 3** (`better-sqlite3` driver) stored at `./data/ananda.db` in `WAL` journal mode with `PRAGMA foreign_keys = ON`.
- **Single Source of Truth**: Every live subsystem reads and writes to `./data/ananda.db`:
  - Public Website & Multilingual CMS (`cms_pages`, `cms_sections`, `cms_versions`, `cms_navigation`, `announcements`, `media_library`, `hotel_settings`)
  - Independent Booking Engine (`room_types`, `rooms`, `rate_plans`, `rate_overrides`, `promotions`, `guests`, `reservations`, `reservation_history`, `payments`)
  - Internal HMS / PMS (`housekeeping_tasks`, `lost_and_found`, `maintenance_tickets`, `guest_service_requests`, `room_status_history`)
  - Parikar Restaurant & Banquet/Events (`restaurant_menu_items`, `restaurant_orders`, `event_inquiries`)
  - Security, Integrations & Notifications (`staff_users`, `staff_sessions`, `audit_logs`, `api_keys`, `integration_providers`, `external_id_mappings`, `sync_jobs`, `webhook_events`, `integration_logs`, `notification_templates`, `notification_outbox`, `owner_review_checklist`)
- **Booking & HMS Synchronization**: There is zero split-brain between the public booking engine and internal HMS/PMS. A web booking, walk-in, check-in, check-out, maintenance out-of-service block, or housekeeping status update operates on the exact same `rooms` and `reservations` tables.
- **Transactional Concurrency Lock**: `createBookingAtomic` (`server/bookingEngine.ts`) uses SQLite `BEGIN IMMEDIATE` (`immediateTx.immediate()`) to serialize concurrent inventory checks and reservation inserts, plus `UNIQUE(idempotency_key)` to prevent duplicate double-clicks/retries.

## 2. Supabase / PostgreSQL Migration Blueprint Status
- **File**: `supabase/migrations/001_initial_schema.sql`
- **Runtime Status**: **Blueprint / Export Only — NOT executed at runtime.** This Express container does not connect to Supabase (`SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` are not configured).
- **Important**: Do not assume Supabase RLS or Postgres triggers are protecting the live Node container; live security is enforced by Express server middleware (`requireAuth`, `requirePermission`) against SQLite.

## 3. Infrastructure & Hosting Evaluation
| Deployment Model | SQLite Suitability | Recommendation |
|---|---|---|
| Single persistent Node/Docker VPS or Cloud VM with attached persistent volume (`./data`) | **Suitable** | Keep SQLite WAL mode with scheduled hourly/daily `.backup` snapshots to off-box object storage. |
| Cloudflare Pages / Stateless Serverless Functions / Multi-instance horizontal autoscaling | **Unsuitable** | Ephemeral local disk loses `./data/ananda.db` on redeploy and cannot share `BEGIN IMMEDIATE` locks across instances. Migrate to Supabase/PostgreSQL (`001_initial_schema.sql` + `SELECT ... FOR UPDATE` or exclusion constraints) before deploying multi-instance or serverless. |

## 4. Backup, Migration & Rollback Procedures
1. **Pre-Migration Backup**: `sqlite3 data/ananda.db ".backup 'data/ananda-backup-$(date +%Y%m%d%H%M).db'"`
2. **Non-Destructive Data Export**: Export `guests`, `reservations`, `payments`, `room_types`, `rooms`, `cms_sections`, `media_library` via deterministic script preserving primary keys and `reference` IDs before importing into PostgreSQL/Supabase.
3. **Rollback Plan**: Retain pre-migration SQLite snapshot and previous container release tag; revert runtime env and restore snapshot if verification checks fail.
