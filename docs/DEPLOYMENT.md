# Hotel Ananda Pashupati — Digital Hospitality Platform Deployment & Operations Guide

## 1. Architecture Overview
- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Vite + `vite-plugin-pwa` (installable Guest & Staff PWA), 3-Panel Elementor/Webflow-style Visual Page & Chrome Builder (`VisualPageBuilder.tsx`).
- **Backend & Independent Booking Engine**: Express (`server.ts`, `server/routesExtended.ts`, `server/routesVisualCmsAndHms.ts`) exposing versioned REST endpoints (`/api/v1/*`) + OpenAPI 3.1 spec (`/api/v1/openapi.json`).
- **Database Source of Truth**:
  - **Active Runtime**: Persistent transactional SQLite (`data/ananda.db`) with `WAL` mode, foreign keys (`PRAGMA foreign_keys = ON`), append-only `folio_entries` ledger, and `BEGIN IMMEDIATE` atomic locks preventing concurrent double-booking or overselling.
  - **Cloud PostgreSQL / Supabase Migration**: Normalized PostgreSQL DDL & RLS policies provided in `supabase/migrations/001_initial_schema.sql`.
- **Media Storage**: Uploaded photos & sanitized SVGs stored in `/uploads/media/*` (with pixel dimension extraction, focal-point anchoring, and in-use reference delete protection); verified official photos live under `/public/assets/hotel/*`.

## 2. Production Environment Checklist
Configure all secrets strictly in server-side environment variables (never expose in `VITE_*` or frontend code):
- `NODE_ENV=production`
- `PORT=3000`
- `PUBLIC_SITE_URL` / `APP_URL` — Public HTTPS origin (e.g., `https://hotelanand.com`) for canonical tags, sitemap, Resend links, and OpenAPI server definition.
- `ADMIN_PASSCODE` — Optional server-side administrator passcode override (if unset, use the secure First-Run Super Admin claim form).
- `SESSION_SECRET` — Cryptographically strong HMAC signing secret (`openssl rand -hex 32`).
- `CREDENTIAL_ENCRYPTION_KEY` — 32+ character key for AES-256-GCM encryption of third-party PMS/OTA credentials.

### Resend Transactional Email Environment Variables
- `RESEND_API_KEY` — Server-side Resend API key (`re_...`). If unset, all emails persist in `notification_outbox` with `awaiting_credentials` status and the Admin Console reports `AWAITING RESEND CREDENTIALS`.
- `EMAIL_FROM` — Verified sender email on your domain (e.g., `reservations@hotelanand.com`).
- `EMAIL_FROM_NAME` — `Hotel Ananda Pashupati`
- `HOTEL_NOTIFICATION_EMAIL` — Internal admin / duty manager booking & inquiry alert inbox.
- `HOTEL_RESERVATION_EMAIL` — Reservation desk inbox.
- `HOTEL_CONTACT_EMAIL` — General contact & banquet inquiry inbox.

## 3. Resend Domain & Cloudflare DNS Verification
1. Add your sending domain (e.g., `hotelanand.com`) in **Resend → Domains**.
2. Publish the DNS records provided by Resend in **Cloudflare DNS** (DNS-only / gray cloud for email records):
   - **DKIM (`TXT`)**: `resend._domainkey.<yourdomain>`
   - **SPF (`MX` + `TXT`)**: `send.<yourdomain>` SPF TXT `v=spf1 include:amazonses.com ~all` (or exact value displayed in Resend)
   - **DMARC (`TXT`)**: `_dmarc.<yourdomain>` -> `v=DMARC1; p=quarantine; rua=mailto:postmaster@hotelanand.com`
3. Wait for Resend Domain status = **Verified**, then trigger a test email via **HMS → Email & Resend** (`/api/v1/admin/emails/test`).

## 4. Security Headers & Cloudflare Hardening
- Enforce HTTPS (`Always Use HTTPS`, HSTS `max-age=31536000; includeSubDomains`).
- Express responses enforce `X-Content-Type-Options: nosniff`, `X-Frame-Options: SAMEORIGIN`, `Referrer-Policy: strict-origin-when-cross-origin`, and strict CSP/SVG sanitization (`server/sanitize.ts`).
- Configure Cloudflare WAF rate limiting on `/api/v1/bookings`, `/api/v1/auth/*`, and `/api/v1/inquiries`.
- Restrict media upload sizes (5MB max for raster images, 512KB max for sanitized SVGs) and monitor `/api/v1/health`.

## 5. Build, Backup & Rollback
1. **Install & Build**: `npm install && npm run lint && npm run build`
2. **Health Check**: `GET /api/v1/health` returns `{ ok: true, db: "sqlite", ... }` with HTTP 200.
3. **Database Backup**:
   - Before deploying or running migrations, run an atomic online SQLite backup:
     `sqlite3 data/ananda.db ".backup 'backups/ananda-$(date +%F-%H%M).db'"`
   - Back up `/uploads/media/` alongside `data/ananda.db`.
4. **Rollback Procedure**:
   - Stop Node (`systemctl stop ananda-hms`), restore `data/ananda.db` from the pre-deploy snapshot, check out the previous Git tag, rebuild (`npm run build`), and restart (`NODE_ENV=production npm start`).
