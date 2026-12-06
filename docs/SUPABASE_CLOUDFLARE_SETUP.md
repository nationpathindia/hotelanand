# Supabase & Cloudflare Deployment + Client Review Guide

## 1. Fastest Way to Send to Client for Review Right Now (Local Server + Cloudflare Tunnel)
Because the active HMS server (`server.ts`) already bundles Vite + PWA + SQLite (`data/ananda.db`) + Google Maps + 3D Campus + Resend Outbox, you can share a live HTTPS URL with your client immediately in ~2 minutes without refactoring the DB layer:

1. Build the production PWA & frontend bundle:
   ```bash
   npm run build
   ```
2. Start the production server locally on port 3000:
   ```bash
   NODE_ENV=production npm start
   ```
3. Expose port 3000 over Cloudflare's secure edge tunnel:
   ```bash
   cloudflared tunnel --url http://127.0.0.1:3000
   ```
   Cloudflare prints a live HTTPS link (e.g. `https://<random>.trycloudflare.com`) that supports:
   - Mobile & Desktop **PWA Install (`Add to Home Screen`)**
   - Offline service-worker caching
   - Live SQLite database persistence across reservations, Wi-Fi rotations, and CMS edits
   - Google Maps (add `https://*.trycloudflare.com/*` or your custom domain to `VITE_GOOGLE_MAPS_API_KEY` HTTP referrers in Google Cloud Console)

---

## 2. Supabase Cloud Database & Storage Setup (When Ready for Cloud Postgres)
1. In your Supabase Project → **SQL Editor**, execute in order:
   - `supabase/migrations/001_initial_schema.sql`
   - `supabase/migrations/002_full_hms_wifi_cms_sync.sql`
   This provisions all 50+ tables (Rooms, Reservations, Folios, KYC, Parikar Dining, Spa, Banquet, Visual CMS, Floor Wi-Fi, Automation, Night Audit, Staff Notifications), RLS policies, and the `hotel-media` (public) + `guest-kyc` (private) Storage buckets.
2. Add your Supabase keys to server environment secrets (never expose `SUPABASE_SERVICE_ROLE_KEY` in `VITE_*` frontend variables):
   - `SUPABASE_URL`
   - `SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY`
3. Verify `/api/v1/health` returns `"supabase_configured": true`.

---

## 3. Cloudflare R2 Object Storage Setup (Zero Egress Media & KYC)
The backend (`server/mediaStorage.ts`) automatically uses **Cloudflare R2** via zero-dependency S3v4 signing as soon as R2 credentials are present, and falls back smoothly to local `public/uploads/` when testing locally:
1. Create an R2 bucket in Cloudflare Dashboard → **R2 Object Storage** (e.g. `ananda-media`). Keep the bucket private or connect a public custom domain (`https://media.hotelanand.com`) for public hotel photos (`media/` and `svg/`).
2. Create an R2 API Token (**Object Read & Write** scoped to `ananda-media`) and configure:
   - `R2_ACCOUNT_ID`
   - `R2_ACCESS_KEY_ID`
   - `R2_SECRET_ACCESS_KEY`
   - `R2_BUCKET=ananda-media`
   - `R2_PUBLIC_URL=https://media.hotelanand.com` *(optional — if omitted, `/api/v1/r2/*` streams objects cleanly via your server)*
3. Guest KYC ID scans (`kyc/`) automatically stay private with `Cache-Control: private, no-store` and stream through `/api/v1/r2/kyc/...` without requiring public ACL exposure on R2.
4. Check `/api/v1/health` → confirm `"storage": { "driver": "cloudflare_r2", "r2_configured": true }`.

---

## 4. Production Cloudflare, GitHub & External API Checklist
- **GitHub Push Hygiene**: Never commit `.env` or `data/ananda.db` with secrets. Keep only `.env.example` and `wrangler.toml.example` tracked; configure secrets via your host dashboard or `npx wrangler secret put <KEY>`.
- **Google Maps (`VITE_GOOGLE_MAPS_API_KEY`)**: Restrict HTTP referrers to your Cloudflare production/review domain and limit APIs to **Maps JavaScript API**.
- **Google Search & Google Hotel Links**: Verify `https://hotelanand.com` in Google Search Console (paste meta tag in **HMS → SEO & Rank Cockpit**), submit `/sitemap.xml`, and add `https://hotelanand.com/booking?source=google_maps` inside your verified Google Business Profile.
- **Gemini OCR (`GEMINI_API_KEY`)**: Keep server-side only (`process.env.GEMINI_API_KEY`) for Check-In ID Card auto-fill.
- **Resend Email (`RESEND_API_KEY` + `EMAIL_FROM`)**: Add Resend DKIM/SPF/DMARC DNS records in Cloudflare DNS (DNS-only) so check-in, checkout, booking confirmation, and Parikar table emails send live instead of queuing in Outbox.
- **Security Secrets**: Set strong random values for `SESSION_SECRET`, `CREDENTIAL_ENCRYPTION_KEY`, `DEFAULT_SUPERADMIN_EMAIL`, and `DEFAULT_SUPERADMIN_PASSWORD`.
- **Cloudflare Runtime Note**: Deploy the Node Express backend + `dist/` PWA bundle on **Cloudflare Containers / VPS / Cloud Run** behind Cloudflare DNS for zero-change instant production launch (standard edge `workerd` does not run native C++ `better-sqlite3`).
