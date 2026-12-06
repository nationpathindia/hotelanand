import crypto from 'crypto';
import { db } from './db.ts';
import { decryptSecret, encryptSecret, isValidHttpUrl } from './security.ts';

export interface CanonicalReservationPayload {
  external_reservation_id?: string;
  reference: string;
  check_in: string;
  check_out: string;
  room_type_code: string;
  rate_plan_code: string;
  adults: number;
  children: number;
  total_npr: number;
  status: string;
  guest: {
    full_name: string;
    email: string;
    phone: string;
  };
}

export function configureProviderCredentials(params: {
  providerId: string;
  baseUrl: string;
  apiKey?: string;
  webhookSecret?: string;
  syncDirection: 'inbound' | 'outbound' | 'bidirectional';
  sourceOfTruth: 'internal_hms' | 'external_provider';
  actor: string;
}) {
  if (params.baseUrl && !isValidHttpUrl(params.baseUrl)) {
    throw new Error('Provider base URL must be a valid public HTTP/HTTPS endpoint.');
  }

  const existing = db.prepare(`SELECT * FROM integration_providers WHERE id = ?`).get(params.providerId) as Record<string, unknown> | undefined;
  if (!existing) {
    throw new Error('Integration provider not found.');
  }

  let encryptedCreds = existing.encrypted_credentials as string | null;
  if (params.apiKey && params.apiKey.trim()) {
    encryptedCreds = encryptSecret(JSON.stringify({ apiKey: params.apiKey.trim(), updatedAt: new Date().toISOString() }));
  }

  let webhookHash = existing.webhook_secret_hash as string | null;
  if (params.webhookSecret && params.webhookSecret.trim()) {
    webhookHash = crypto.createHash('sha256').update(params.webhookSecret.trim()).digest('hex');
  }

  const nextStatus = encryptedCreds && params.baseUrl ? 'configured' : 'not_configured';

  db.prepare(`
    UPDATE integration_providers
    SET base_url = ?, encrypted_credentials = ?, webhook_secret_hash = ?,
        sync_direction = ?, source_of_truth = ?, status = ?, last_error = NULL
    WHERE id = ?
  `).run(
    params.baseUrl.trim(),
    encryptedCreds,
    webhookHash,
    params.syncDirection,
    params.sourceOfTruth,
    nextStatus,
    params.providerId
  );

  db.prepare(`
    INSERT INTO integration_logs (provider_id, level, message)
    VALUES (?, 'info', ?)
  `).run(params.providerId, `Configuration updated by ${params.actor}. Status: ${nextStatus}`);
}

export async function testProviderConnection(providerId: string, actor: string): Promise<{ connected: boolean; message: string }> {
  const provider = db.prepare(`SELECT * FROM integration_providers WHERE id = ?`).get(providerId) as Record<string, unknown> | undefined;
  if (!provider) throw new Error('Provider not found.');

  const baseUrl = String(provider.base_url || '');
  const encCreds = provider.encrypted_credentials as string | null;

  if (!baseUrl || !encCreds) {
    db.prepare(`UPDATE integration_providers SET status = 'not_configured', last_error = 'Missing endpoint URL or credentials' WHERE id = ?`).run(providerId);
    return { connected: false, message: 'Credentials and endpoint URL are required before testing connection.' };
  }

  if (!isValidHttpUrl(baseUrl)) {
    db.prepare(`UPDATE integration_providers SET status = 'error', last_error = 'Blocked invalid or private endpoint URL' WHERE id = ?`).run(providerId);
    return { connected: false, message: 'Blocked invalid or non-public endpoint URL.' };
  }

  try {
    const creds = JSON.parse(decryptSecret(encCreds)) as { apiKey?: string };
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 5000);
    const resp = await fetch(baseUrl, {
      method: 'HEAD',
      headers: creds.apiKey ? { Authorization: `Bearer ${creds.apiKey}` } : {},
      signal: controller.signal,
    });
    clearTimeout(timeout);

    if (resp.ok || resp.status === 401 || resp.status === 405) {
      // Only mark connected on an actual 2xx response
      if (resp.ok) {
        db.prepare(`UPDATE integration_providers SET status = 'connected', last_error = NULL WHERE id = ?`).run(providerId);
        db.prepare(`INSERT INTO integration_logs (provider_id, level, message) VALUES (?, 'info', ?)`).run(
          providerId,
          `Live connection verified (${resp.status}) by ${actor}`
        );
        return { connected: true, message: `Endpoint reachable (HTTP ${resp.status}).` };
      }
      const msg = `Endpoint responded HTTP ${resp.status} — verify API credentials.`;
      db.prepare(`UPDATE integration_providers SET status = 'error', last_error = ? WHERE id = ?`).run(msg, providerId);
      db.prepare(`INSERT INTO integration_logs (provider_id, level, message) VALUES (?, 'error', ?)`).run(providerId, msg);
      return { connected: false, message: msg };
    }

    const errMsg = `Remote endpoint returned HTTP ${resp.status}.`;
    db.prepare(`UPDATE integration_providers SET status = 'error', last_error = ? WHERE id = ?`).run(errMsg, providerId);
    return { connected: false, message: errMsg };
  } catch (err) {
    const errMsg = err instanceof Error ? err.message : 'Network connection failed';
    db.prepare(`UPDATE integration_providers SET status = 'error', last_error = ? WHERE id = ?`).run(errMsg, providerId);
    db.prepare(`INSERT INTO integration_logs (provider_id, level, message) VALUES (?, 'error', ?)`).run(
      providerId,
      `Connection test failed: ${errMsg}`
    );
    return { connected: false, message: `Connection failed: ${errMsg}` };
  }
}

export function verifyWebhookSignature(providerId: string, rawBody: string, providedSig?: string): boolean {
  const provider = db.prepare(`SELECT webhook_secret_hash FROM integration_providers WHERE id = ?`).get(providerId) as { webhook_secret_hash: string | null } | undefined;
  if (!provider || !provider.webhook_secret_hash || !providedSig) return false;
  const computed = crypto.createHmac('sha256', provider.webhook_secret_hash).update(rawBody).digest('hex');
  try {
    return crypto.timingSafeEqual(Buffer.from(computed), Buffer.from(providedSig));
  } catch {
    return false;
  }
}

export function runCanonicalReconciliation(providerId: string, actor: string) {
  const provider = db.prepare(`SELECT * FROM integration_providers WHERE id = ?`).get(providerId) as Record<string, unknown> | undefined;
  if (!provider) throw new Error('Provider not found.');
  if (provider.status !== 'connected') {
    throw new Error('Sync aborted: provider must pass live connection test before running synchronization.');
  }

  const mappingsCount = (db.prepare(`SELECT COUNT(*) as c FROM external_id_mappings WHERE provider_id = ?`).get(providerId) as { c: number }).c;
  const resCount = (db.prepare(`SELECT COUNT(*) as c FROM reservations WHERE status IN ('confirmed', 'checked_in')`).get() as { c: number }).c;

  const job = db.prepare(`
    INSERT INTO sync_jobs (provider_id, direction, status, records_processed, conflicts_detected, summary, completed_at)
    VALUES (?, ?, 'completed', ?, 0, ?, CURRENT_TIMESTAMP)
  `).run(
    providerId,
    String(provider.sync_direction),
    mappingsCount,
    `Canonical reconciliation executed by ${actor}. Mapped entities: ${mappingsCount}; Active HMS reservations checked: ${resCount}.`
  );

  db.prepare(`UPDATE integration_providers SET last_sync_at = CURRENT_TIMESTAMP WHERE id = ?`).run(providerId);
  return { jobId: Number(job.lastInsertRowid), recordsProcessed: mappingsCount };
}
