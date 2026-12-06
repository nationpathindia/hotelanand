import { db } from './db.ts';
import { resolveWifiForRoom } from './wifiService.ts';
import type { EmailStatusInfo, LanguageCode } from '../src/types/hospitality.ts';

function readEnvEmailConfig() {
  const apiKey = (process.env.RESEND_API_KEY || '').trim();
  const fromEmail = (process.env.EMAIL_FROM || '').trim();
  const fromName = (process.env.EMAIL_FROM_NAME || 'Hotel Ananda Pashupati').trim();
  const notifOverride = getHotelEmailSetting('hotel_notification_email') || (process.env.HOTEL_NOTIFICATION_EMAIL || '').trim();
  const resOverride = getHotelEmailSetting('hotel_reservation_email') || (process.env.HOTEL_RESERVATION_EMAIL || '').trim();
  const contactOverride = getHotelEmailSetting('hotel_contact_email') || (process.env.HOTEL_CONTACT_EMAIL || '').trim();
  const publicSiteUrl = (process.env.PUBLIC_SITE_URL || process.env.APP_URL || 'https://hotelanand.com').trim();

  const missing: string[] = [];
  if (!apiKey) missing.push('RESEND_API_KEY');
  if (!fromEmail) missing.push('EMAIL_FROM');

  return {
    configured: Boolean(apiKey && fromEmail),
    apiKey,
    fromEmail,
    fromName,
    hotelNotificationEmail: notifOverride || 'info@hotelanand.com',
    hotelReservationEmail: resOverride || notifOverride || 'info@hotelanand.com',
    hotelContactEmail: contactOverride || notifOverride || 'info@hotelanand.com',
    publicSiteUrl,
    missing,
  };
}

function getHotelEmailSetting(key: string): string {
  try {
    const row = db.prepare(`SELECT value FROM app_kv_settings WHERE key = ?`).get(key) as { value: string } | undefined;
    return row?.value?.trim() || '';
  } catch {
    return '';
  }
}

export function setHotelEmailRecipientSettings(updates: Record<string, string>): void {
  const stmt = db.prepare(`
    INSERT INTO app_kv_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `);
  for (const [k, v] of Object.entries(updates)) {
    stmt.run(k, v.trim());
  }
}

export function getEmailSystemStatus(): EmailStatusInfo {
  const cfg = readEnvEmailConfig();
  const summaryRow = db.prepare(`
    SELECT
      SUM(CASE WHEN status = 'sent' THEN 1 ELSE 0 END) as sent,
      SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) as failed,
      SUM(CASE WHEN status IN ('awaiting_credentials', 'queued', 'queued_provider_not_configured') THEN 1 ELSE 0 END) as awaiting_credentials,
      COUNT(*) as total
    FROM notification_outbox
    WHERE channel = 'email'
  `).get() as { sent: number | null; failed: number | null; awaiting_credentials: number | null; total: number | null };

  return {
    configured: cfg.configured,
    status_label: cfg.configured ? 'CONNECTED' : 'AWAITING RESEND CREDENTIALS',
    missing_vars: cfg.missing,
    email_from: cfg.fromEmail || 'Not configured (set EMAIL_FROM)',
    email_from_name: cfg.fromName,
    hotel_notification_email: cfg.hotelNotificationEmail,
    hotel_reservation_email: cfg.hotelReservationEmail,
    hotel_contact_email: cfg.hotelContactEmail,
    public_site_url: cfg.publicSiteUrl,
    summary: {
      sent: Number(summaryRow?.sent || 0),
      failed: Number(summaryRow?.failed || 0),
      awaiting_credentials: Number(summaryRow?.awaiting_credentials || 0),
      total: Number(summaryRow?.total || 0),
    },
  };
}

function escapeHtml(text: string): string {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function interpolateTemplate(tpl: string, vars: Record<string, string | number>): string {
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (_m, k) => {
    const val = vars[k];
    return val !== undefined && val !== null ? String(val) : '';
  });
}

function buildBrandedEmailHtml(opts: {
  title: string;
  subtitle: string;
  bodyParagraphs: string[];
  detailsRows?: { label: string; value: string }[];
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
}): string {
  const hotel = db.prepare(`SELECT * FROM hotel_settings WHERE id = 1`).get() as Record<string, unknown> | undefined;
  const hotelName = String(hotel?.name || 'Hotel Ananda Pashupati');
  const address = String(hotel?.address || 'Tilganga-08, Pashupatinath Area, Kathmandu, Nepal');
  const phone1 = String(hotel?.phone_primary || '+977-9802321916');
  const phoneDesk = String(hotel?.phone_front_desk || '+977-9802311758');
  const siteUrl = readEnvEmailConfig().publicSiteUrl;

  const detailsHtml = opts.detailsRows && opts.detailsRows.length > 0
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:20px 0;border:1px solid #E2E0D6;border-radius:6px;background:#FAFAF7;">
        ${opts.detailsRows.map((r) => `
          <tr>
            <td style="padding:10px 14px;border-bottom:1px solid #E2E0D6;font-size:13px;color:#525C56;width:42%;">${escapeHtml(r.label)}</td>
            <td style="padding:10px 14px;border-bottom:1px solid #E2E0D6;font-size:13px;color:#18201B;font-weight:600;">${escapeHtml(r.value)}</td>
          </tr>
        `).join('')}
      </table>`
    : '';

  const ctaHtml = opts.ctaLabel && opts.ctaUrl
    ? `<div style="margin:24px 0;">
         <a href="${escapeHtml(opts.ctaUrl)}" style="display:inline-block;padding:12px 22px;background:#38A333;color:#FFFFFF;text-decoration:none;font-weight:600;font-size:14px;border-radius:6px;">${escapeHtml(opts.ctaLabel)}</a>
       </div>`
    : '';

  return `<!doctype html>
<html>
<body style="margin:0;padding:0;background:#F3F1EA;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#18201B;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;background:#FFFFFF;border:1px solid #E2E0D6;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="padding:24px 28px;border-bottom:1px solid #E2E0D6;background:#FFFFFF;">
              <div style="font-size:20px;font-weight:700;color:#18201B;">${escapeHtml(hotelName)}</div>
              <div style="font-size:12px;color:#257521;margin-top:4px;font-weight:600;">100% Pure Vegetarian Sanctuary · Pashupatinath Area, Kathmandu</div>
            </td>
          </tr>
          <tr>
            <td style="padding:28px;">
              <div style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#1B6BB0;font-weight:600;">${escapeHtml(opts.subtitle)}</div>
              <h1 style="margin:8px 0 16px;font-size:22px;line-height:1.3;color:#18201B;">${escapeHtml(opts.title)}</h1>
              ${opts.bodyParagraphs.map((p) => `<p style="margin:0 0 12px;font-size:14px;line-height:1.6;color:#334139;">${escapeHtml(p)}</p>`).join('')}
              ${detailsHtml}
              ${ctaHtml}
              ${opts.footerNote ? `<p style="margin:18px 0 0;font-size:12px;color:#525C56;line-height:1.5;">${escapeHtml(opts.footerNote)}</p>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:18px 28px;background:#FAFAF7;border-top:1px solid #E2E0D6;font-size:12px;color:#525C56;line-height:1.6;">
              <div><strong>${escapeHtml(hotelName)}</strong> · ${escapeHtml(address)}</div>
              <div>Reservations: ${escapeHtml(phone1)} · Front Desk: ${escapeHtml(phoneDesk)} · <a href="${escapeHtml(siteUrl)}" style="color:#1B6BB0;text-decoration:none;">hotelanand.com</a></div>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function sendViaResendApi(payload: {
  from: string;
  to: string[];
  subject: string;
  html: string;
  text: string;
}): Promise<{ ok: boolean; id?: string; raw?: string; error?: string }> {
  const cfg = readEnvEmailConfig();
  if (!cfg.configured) {
    return { ok: false, error: `AWAITING RESEND CREDENTIALS (missing: ${cfg.missing.join(', ')})` };
  }

  try {
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${cfg.apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const text = await response.text();
    let parsed: { id?: string; message?: string } = {};
    try {
      parsed = JSON.parse(text);
    } catch {
      // non-json response
    }
    if (!response.ok) {
      return { ok: false, raw: text, error: parsed.message || `Resend HTTP ${response.status}` };
    }
    return { ok: true, id: parsed.id || 'resend_accepted', raw: text };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Resend network error' };
  }
}

export async function enqueueAndDispatchEmail(opts: {
  eventKey: string;
  category: string;
  recipientEmail: string;
  recipientName?: string;
  lang?: LanguageCode;
  vars?: Record<string, string | number>;
  fallbackSubject: string;
  fallbackTitle: string;
  fallbackSubtitle: string;
  fallbackParagraphs: string[];
  detailsRows?: { label: string; value: string }[];
  ctaLabel?: string;
  ctaUrl?: string;
  footerNote?: string;
  idempotencyKey?: string;
}): Promise<{ id: number; status: string; deduplicated?: boolean; error?: string }> {
  if (!opts.recipientEmail || !opts.recipientEmail.includes('@')) {
    return { id: 0, status: 'skipped_invalid_recipient', error: 'Invalid email address' };
  }

  // Deduplicate if idempotencyKey provided
  if (opts.idempotencyKey) {
    const existing = db.prepare(`SELECT id, status FROM notification_outbox WHERE idempotency_key = ?`).get(opts.idempotencyKey) as
      | { id: number; status: string }
      | undefined;
    if (existing) {
      return { id: existing.id, status: existing.status, deduplicated: true };
    }
  }

  const lang = opts.lang || 'en';
  const vars = opts.vars || {};

  // Load customizable template if active
  const tpl = db.prepare(`SELECT * FROM notification_templates WHERE event_key = ? AND channel = 'email' AND active = 1 LIMIT 1`).get(
    opts.eventKey
  ) as { subject_json: string; body_json: string } | undefined;

  let subject = opts.fallbackSubject;
  let bodyText = opts.fallbackParagraphs.join('\n\n');
  if (tpl) {
    try {
      const subMap = JSON.parse(tpl.subject_json || '{}') as Record<string, string>;
      const bodyMap = JSON.parse(tpl.body_json || '{}') as Record<string, string>;
      const rawSub = subMap[lang] || subMap.en;
      const rawBody = bodyMap[lang] || bodyMap.en;
      if (rawSub) subject = interpolateTemplate(rawSub, vars);
      if (rawBody) bodyText = interpolateTemplate(rawBody, vars);
    } catch {
      // keep fallback copy
    }
  }

  const detailsText = (opts.detailsRows || []).map((r) => `${r.label}: ${r.value}`).join('\n');
  const fullText = [bodyText, detailsText, opts.ctaUrl ? `Details: ${opts.ctaUrl}` : ''].filter(Boolean).join('\n\n');
  const html = buildBrandedEmailHtml({
    title: opts.fallbackTitle,
    subtitle: opts.fallbackSubtitle,
    bodyParagraphs: bodyText.split('\n\n').filter(Boolean),
    detailsRows: opts.detailsRows,
    ctaLabel: opts.ctaLabel,
    ctaUrl: opts.ctaUrl,
    footerNote: opts.footerNote,
  });

  const cfg = readEnvEmailConfig();
  const initialStatus = cfg.configured ? 'queued' : 'awaiting_credentials';
  const initialError = cfg.configured ? null : `Awaiting Resend credentials (${cfg.missing.join(', ')})`;

  const info = db.prepare(`
    INSERT INTO notification_outbox (
      idempotency_key, category, event_key, channel, recipient, recipient_name,
      subject, body, html_body, text_body, status, attempts, last_error
    ) VALUES (?, ?, ?, 'email', ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    opts.idempotencyKey || null,
    opts.category,
    opts.eventKey,
    opts.recipientEmail.trim().toLowerCase(),
    opts.recipientName || '',
    subject,
    fullText,
    html,
    fullText,
    initialStatus,
    cfg.configured ? 1 : 0,
    initialError
  );

  const outboxId = Number(info.lastInsertRowid);
  if (!cfg.configured) {
    return { id: outboxId, status: 'awaiting_credentials', error: initialError || undefined };
  }

  const result = await sendViaResendApi({
    from: `${cfg.fromName} <${cfg.fromEmail}>`,
    to: [opts.recipientEmail.trim().toLowerCase()],
    subject,
    html,
    text: fullText,
  });

  if (result.ok) {
    db.prepare(`
      UPDATE notification_outbox
      SET status = 'sent', provider_message_id = ?, provider_response = ?, last_error = NULL, sent_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(result.id || '', result.raw || '', outboxId);
    return { id: outboxId, status: 'sent' };
  }

  db.prepare(`
    UPDATE notification_outbox
    SET status = 'failed', provider_response = ?, last_error = ?
    WHERE id = ?
  `).run(result.raw || '', result.error || 'Unknown Resend error', outboxId);

  return { id: outboxId, status: 'failed', error: result.error };
}

export async function retryOutboxEmail(id: number): Promise<{ id: number; status: string; error?: string }> {
  const row = db.prepare(`SELECT * FROM notification_outbox WHERE id = ?`).get(id) as
    | { id: number; recipient: string; subject: string; html_body: string; text_body: string; body: string; attempts: number }
    | undefined;
  if (!row) throw new Error('Outbox entry not found');

  const cfg = readEnvEmailConfig();
  if (!cfg.configured) {
    const msg = `Awaiting Resend credentials (${cfg.missing.join(', ')})`;
    db.prepare(`UPDATE notification_outbox SET status = 'awaiting_credentials', last_error = ? WHERE id = ?`).run(msg, id);
    return { id, status: 'awaiting_credentials', error: msg };
  }

  const nextAttempts = Number(row.attempts || 0) + 1;
  const result = await sendViaResendApi({
    from: `${cfg.fromName} <${cfg.fromEmail}>`,
    to: [row.recipient],
    subject: row.subject,
    html: row.html_body || `<p>${escapeHtml(row.body)}</p>`,
    text: row.text_body || row.body,
  });

  if (result.ok) {
    db.prepare(`
      UPDATE notification_outbox
      SET status = 'sent', attempts = ?, provider_message_id = ?, provider_response = ?, last_error = NULL, sent_at = CURRENT_TIMESTAMP
      WHERE id = ?
    `).run(nextAttempts, result.id || '', result.raw || '', id);
    return { id, status: 'sent' };
  }

  db.prepare(`
    UPDATE notification_outbox
    SET status = 'failed', attempts = ?, provider_response = ?, last_error = ?
    WHERE id = ?
  `).run(nextAttempts, result.raw || '', result.error || 'Retry failed', id);
  return { id, status: 'failed', error: result.error };
}

export async function dispatchReservationEmailBundle(params: {
  trigger: 'booking_created' | 'booking_modified' | 'booking_cancelled' | 'checked_in' | 'checked_out';
  reservationId: number;
  lang?: LanguageCode;
}) {
  const row = db.prepare(`
    SELECT r.*, g.full_name as guest_name, g.email as guest_email, g.phone as guest_phone,
           rm.room_number as assigned_room_number,
           rt.name_json as room_type_name_json
    FROM reservations r
    JOIN guests g ON g.id = r.guest_id
    JOIN room_types rt ON rt.id = r.room_type_id
    LEFT JOIN rooms rm ON rm.id = r.assigned_room_id
    WHERE r.id = ?
  `).get(params.reservationId) as Record<string, unknown> | undefined;
  if (!row) return;

  const cfg = readEnvEmailConfig();
  const hotel = db.prepare(`SELECT wifi_ssid, wifi_instructions, checkin_time, checkout_time FROM hotel_settings WHERE id = 1`).get() as
    | { wifi_ssid?: string; wifi_instructions?: string; checkin_time?: string; checkout_time?: string }
    | undefined;
  const lang: LanguageCode = params.lang || 'en';
  const roomNameObj = JSON.parse(String(row.room_type_name_json || '{}')) as Record<string, string>;
  const roomName = roomNameObj[lang] || roomNameObj.en || String(row.room_type_id);
  const roomNum = row.assigned_room_number ? String(row.assigned_room_number) : 'To Be Assigned';
  const roomWifi = row.assigned_room_number ? resolveWifiForRoom(roomNum) : null;
  const wifiSsid = roomWifi?.ssid || hotel?.wifi_ssid || 'Ananda_Guest_WiFi';
  const wifiPass = roomWifi?.password || '';
  const ref = String(row.reference);
  const lookupUrl = `${cfg.publicSiteUrl}/my-stays?ref=${encodeURIComponent(ref)}`;
  const reviewUrl = `${cfg.publicSiteUrl}/reviews?ref=${encodeURIComponent(ref)}`;
  const vars = {
    guest_name: String(row.guest_name),
    reference: ref,
    room_type: roomName,
    room_number: roomNum,
    wifi_ssid: wifiPass ? `${wifiSsid} · Password: ${wifiPass}` : wifiSsid,
    check_in: String(row.check_in),
    check_out: String(row.check_out),
    nights: Number(row.nights),
    total_npr: Number(row.total_npr),
  };

  const titleMap: Record<string, { eventKey: string; subject: string; title: string; subtitle: string; intro: string; ctaLabel: string; ctaUrl: string }> = {
    booking_created: {
      eventKey: 'booking_confirmed',
      subject: `Booking Confirmed (${ref}) – Hotel Ananda Pashupati`,
      title: `Namaste ${row.guest_name}, your stay is confirmed`,
      subtitle: 'Reservation Confirmation',
      intro: `Thank you for reserving directly with Hotel Ananda Pashupati. Your reservation ${ref} for ${roomName} from ${row.check_in} to ${row.check_out} (${row.nights} nights) is recorded.`,
      ctaLabel: 'Open My Stays & Booking Pass',
      ctaUrl: lookupUrl,
    },
    booking_modified: {
      eventKey: 'booking_modified',
      subject: `Reservation Updated (${ref}) – Hotel Ananda Pashupati`,
      title: `Your reservation ${ref} has been updated`,
      subtitle: 'Reservation Modification',
      intro: `Namaste ${row.guest_name}, your stay details for ${ref} have been updated to ${row.check_in} – ${row.check_out}.`,
      ctaLabel: 'View Updated Reservation',
      ctaUrl: lookupUrl,
    },
    booking_cancelled: {
      eventKey: 'booking_cancelled',
      subject: `Reservation Cancelled (${ref}) – Hotel Ananda Pashupati`,
      title: `Reservation ${ref} cancelled`,
      subtitle: 'Cancellation Notice',
      intro: `Namaste ${row.guest_name}, your reservation ${ref} (${row.check_in} – ${row.check_out}) has been cancelled as requested.`,
      ctaLabel: 'Book Another Stay',
      ctaUrl: `${cfg.publicSiteUrl}/booking`,
    },
    checked_in: {
      eventKey: 'guest_checked_in',
      subject: `Welcome to Hotel Ananda Pashupati (${ref})`,
      title: `Welcome, ${row.guest_name}`,
      subtitle: 'Check-In Welcome & Floor Wi-Fi Access',
      intro: `You are now checked in to ${roomName} (Room ${roomNum}). Connect to complimentary ${roomWifi?.zone_name || 'Guest'} Wi-Fi "${wifiSsid}"${wifiPass ? ` (Password: ${wifiPass})` : ''} and enjoy 100% pure vegetarian Satvik dining at Parikar (06:30 – 22:00 daily).`,
      ctaLabel: 'Open Room Services, Wi-Fi QR & Guide',
      ctaUrl: `${cfg.publicSiteUrl}/qr?room=${encodeURIComponent(roomNum)}`,
    },
    checked_out: {
      eventKey: 'guest_checked_out',
      subject: `Thank You for Staying With Us (${ref})`,
      title: `Dhanyabad & Safe Travels, ${row.guest_name}`,
      subtitle: 'Check-Out Summary & Feedback',
      intro: `Thank you for choosing Hotel Ananda Pashupati for your stay (${row.check_in} to ${row.check_out}). Your final folio summary is below—we warmly invite you to leave a 30-second review.`,
      ctaLabel: 'Share Your Stay Review',
      ctaUrl: reviewUrl,
    },
  };

  const spec = titleMap[params.trigger];
  const detailsRows = [
    { label: 'Reference', value: ref },
    { label: 'Room Category & Room', value: `${roomName}${row.assigned_room_number ? ` · Room ${roomNum}` : ''}` },
    { label: 'Check-In / Check-Out', value: `${row.check_in} → ${row.check_out} (${row.nights} nights)` },
    { label: 'Guests / Rooms', value: `${row.adults} Adults, ${row.children} Children · ${row.rooms_count} Room(s)` },
    { label: 'Stay Total (Incl. Taxes)', value: `NPR ${Number(row.total_npr).toLocaleString()} (Paid: NPR ${Number(row.paid_npr || 0).toLocaleString()})` },
    { label: 'Payment Status', value: `${row.payment_status} (${row.payment_method})` },
    ...(params.trigger === 'checked_in'
      ? [
          {
            label: `${roomWifi?.zone_name || 'Guest Floor'} Wi-Fi`,
            value: wifiPass ? `SSID: ${wifiSsid} · Pass: ${wifiPass}` : `SSID: ${wifiSsid}`,
          },
          { label: 'Parikar Dining Hours', value: '100% Pure-Veg Satvik Kitchen 06:30–22:00' },
        ]
      : []),
  ];

  // Guest email
  await enqueueAndDispatchEmail({
    eventKey: spec.eventKey,
    category: 'reservation',
    recipientEmail: String(row.guest_email),
    recipientName: String(row.guest_name),
    lang,
    vars,
    fallbackSubject: spec.subject,
    fallbackTitle: spec.title,
    fallbackSubtitle: spec.subtitle,
    fallbackParagraphs: [spec.intro],
    detailsRows,
    ctaLabel: spec.ctaLabel,
    ctaUrl: spec.ctaUrl,
    footerNote: 'Thank you for booking directly with Hotel Ananda Pashupati. For airport pickup or Satvik dining requests, contact Front Desk (+977-9802311758).',
    idempotencyKey: `${params.trigger}:guest:${ref}:${row.updated_at || Date.now()}`,
  });

  // Staff / Hotel admin notification on new booking or cancellation
  if (params.trigger === 'booking_created' || params.trigger === 'booking_cancelled') {
    await enqueueAndDispatchEmail({
      eventKey: params.trigger === 'booking_created' ? 'admin_new_booking' : 'admin_booking_cancelled',
      category: 'admin_alert',
      recipientEmail: cfg.hotelReservationEmail,
      recipientName: 'Hotel Reservations Desk',
      vars,
      fallbackSubject: `[Front Desk] ${params.trigger === 'booking_created' ? 'New Booking' : 'Cancelled'}: ${ref} (${row.guest_name})`,
      fallbackTitle: `${params.trigger === 'booking_created' ? 'New Direct Reservation' : 'Reservation Cancelled'}: ${ref}`,
      fallbackSubtitle: 'Internal HMS Alert',
      fallbackParagraphs: [
        `Guest ${row.guest_name} (${row.guest_phone}, ${row.guest_email}) — ${roomName} from ${row.check_in} to ${row.check_out}.`,
      ],
      detailsRows,
      idempotencyKey: `${params.trigger}:admin:${ref}:${row.updated_at || Date.now()}`,
    });
  }
}

export async function dispatchPaymentEmail(opts: {
  reservationId: number;
  invoiceNumber: string;
  amountNpr: number;
  paymentType: string;
  method: string;
}) {
  const row = db.prepare(`
    SELECT r.reference, r.total_npr, r.paid_npr, r.payment_status, g.full_name as guest_name, g.email as guest_email
    FROM reservations r JOIN guests g ON g.id = r.guest_id WHERE r.id = ?
  `).get(opts.reservationId) as Record<string, unknown> | undefined;
  if (!row) return;

  await enqueueAndDispatchEmail({
    eventKey: 'payment_confirmation',
    category: 'payment',
    recipientEmail: String(row.guest_email),
    recipientName: String(row.guest_name),
    vars: {
      guest_name: String(row.guest_name),
      reference: String(row.reference),
      invoice_number: opts.invoiceNumber,
      amount_npr: opts.amountNpr,
    },
    fallbackSubject: `Payment Receipt ${opts.invoiceNumber} (${row.reference}) – Hotel Ananda Pashupati`,
    fallbackTitle: `Payment ${opts.paymentType === 'refund' ? 'Refund' : 'Receipt'} Recorded`,
    fallbackSubtitle: 'Folio & Settlement',
    fallbackParagraphs: [
      `Namaste ${row.guest_name}, we have recorded ${opts.paymentType} of NPR ${opts.amountNpr.toLocaleString()} via ${opts.method} for reservation ${row.reference}.`,
    ],
    detailsRows: [
      { label: 'Invoice Number', value: opts.invoiceNumber },
      { label: 'Reservation Reference', value: String(row.reference) },
      { label: 'Amount', value: `NPR ${opts.amountNpr.toLocaleString()} (${opts.paymentType})` },
      { label: 'Folio Total / Paid', value: `NPR ${Number(row.total_npr).toLocaleString()} / NPR ${Number(row.paid_npr).toLocaleString()} (${row.payment_status})` },
    ],
    ctaLabel: 'Open My Stays Folio',
    ctaUrl: `${readEnvEmailConfig().publicSiteUrl}/my-stays?ref=${encodeURIComponent(String(row.reference))}`,
    idempotencyKey: `payment:${opts.invoiceNumber}`,
  });
}

export async function dispatchTableBookingEmail(opts: {
  tableBookingId: number;
  trigger: 'created' | 'confirmed' | 'cancelled';
  lang?: LanguageCode;
}) {
  const row = db.prepare(`SELECT * FROM table_reservations WHERE id = ?`).get(opts.tableBookingId) as
    | Record<string, unknown>
    | undefined;
  if (!row) return;

  const cfg = readEnvEmailConfig();
  const ref = String(row.booking_ref);
  const vars = {
    guest_name: String(row.guest_name),
    booking_ref: ref,
    party_size: Number(row.party_size),
    reservation_date: String(row.reservation_date),
    time_slot: String(row.time_slot),
    table_number: String(row.table_number || 'Assigned on arrival'),
  };

  if (row.guest_email && String(row.guest_email).includes('@')) {
    await enqueueAndDispatchEmail({
      eventKey: opts.trigger === 'cancelled' ? 'booking_cancelled' : 'table_booking_confirmed',
      category: 'restaurant',
      recipientEmail: String(row.guest_email),
      recipientName: String(row.guest_name),
      lang: opts.lang || 'en',
      vars,
      fallbackSubject:
        opts.trigger === 'cancelled'
          ? `Parikar Table Reservation Cancelled (${ref})`
          : `Parikar Pure-Veg Dining Reservation (${ref}) – Hotel Ananda Pashupati`,
      fallbackTitle:
        opts.trigger === 'cancelled'
          ? `Dining Reservation ${ref} Cancelled`
          : `Namaste ${row.guest_name}, your Parikar table is reserved`,
      fallbackSubtitle: 'Parikar 100% Pure Vegetarian Restaurant',
      fallbackParagraphs: [
        opts.trigger === 'cancelled'
          ? `Your dining reservation ${ref} for ${row.reservation_date} at ${row.time_slot} has been cancelled.`
          : `We look forward to hosting ${row.party_size} guests at Parikar Restaurant on ${row.reservation_date} at ${row.time_slot}. All dishes are prepared in our strictly pure vegetarian kitchen.`,
      ],
      detailsRows: [
        { label: 'Dining Reference', value: ref },
        { label: 'Date & Time', value: `${row.reservation_date} · ${row.time_slot}` },
        { label: 'Guests / Table', value: `${row.party_size} Guests · ${row.table_number || 'Best available table'}` },
        { label: 'Dietary Note', value: String(row.dietary_preference || 'pure_veg').replace(/_/g, ' ') },
      ],
      ctaLabel: 'View Parikar Menu',
      ctaUrl: `${cfg.publicSiteUrl}/restaurant-parikar`,
      idempotencyKey: `table:${opts.trigger}:guest:${ref}:${row.updated_at || Date.now()}`,
    });
  }

  if (opts.trigger === 'created') {
    await enqueueAndDispatchEmail({
      eventKey: 'table_booking_admin',
      category: 'admin_alert',
      recipientEmail: cfg.hotelReservationEmail,
      recipientName: 'Parikar Dining Desk',
      vars,
      fallbackSubject: `[Parikar Dining] New Table Booking ${ref} (${row.party_size} pax · ${row.reservation_date} ${row.time_slot})`,
      fallbackTitle: `New Parikar Table Reservation: ${ref}`,
      fallbackSubtitle: 'Restaurant Reservation Alert',
      fallbackParagraphs: [
        `Guest ${row.guest_name} (${row.guest_phone}) requested a table for ${row.party_size} on ${row.reservation_date} at ${row.time_slot}.`,
      ],
      detailsRows: [
        { label: 'Guest', value: `${row.guest_name} (${row.guest_phone})` },
        { label: 'Assigned Table', value: String(row.table_number || 'Unassigned') },
        { label: 'Dietary / Notes', value: `${row.dietary_preference}${row.special_notes ? ` · ${row.special_notes}` : ''}` },
      ],
      idempotencyKey: `table:created:admin:${ref}`,
    });
  }
}

export async function dispatchInquiryEmails(opts: {
  inquiryId: number;
  inquiryType: string;
  contactName: string;
  organization: string;
  email: string;
  phone: string;
  eventDate?: string | null;
  guestCount: number;
  notes: string;
}) {
  const cfg = readEnvEmailConfig();
  const isEvent = ['banquet', 'boardroom', 'meeting', 'group_accommodation', 'corporate'].includes(opts.inquiryType);
  const guestEventKey = isEvent ? 'banquet_inquiry_guest' : 'contact_inquiry_guest';
  const adminEventKey = isEvent ? 'banquet_inquiry_admin' : 'contact_inquiry_admin';

  await enqueueAndDispatchEmail({
    eventKey: guestEventKey,
    category: isEvent ? 'event' : 'inquiry',
    recipientEmail: opts.email,
    recipientName: opts.contactName,
    vars: {
      guest_name: opts.contactName,
      inquiry_type: opts.inquiryType,
      event_date: opts.eventDate || 'TBD',
      guest_count: opts.guestCount,
    },
    fallbackSubject: `Inquiry Received (#${opts.inquiryId}) – Hotel Ananda Pashupati`,
    fallbackTitle: `Namaste ${opts.contactName}, thank you for contacting us`,
    fallbackSubtitle: isEvent ? 'Events, Banquet & Group Desk' : 'Guest Relations',
    fallbackParagraphs: [
      `We have received your ${opts.inquiryType.replace('_', ' ')} inquiry (#${opts.inquiryId}). Our team will review requirements and reply directly.`,
    ],
    detailsRows: [
      { label: 'Inquiry Reference', value: `#${opts.inquiryId}` },
      { label: 'Organization / Guest', value: opts.organization || opts.contactName },
      { label: 'Preferred Date', value: opts.eventDate || 'To be confirmed' },
      { label: 'Expected Guests', value: String(opts.guestCount) },
    ],
    idempotencyKey: `inq:guest:${opts.inquiryId}`,
  });

  await enqueueAndDispatchEmail({
    eventKey: adminEventKey,
    category: 'admin_alert',
    recipientEmail: isEvent ? cfg.hotelNotificationEmail : cfg.hotelContactEmail,
    recipientName: 'Hotel Management Desk',
    vars: {
      guest_name: opts.contactName,
      inquiry_type: opts.inquiryType,
      event_date: opts.eventDate || 'TBD',
      guest_count: opts.guestCount,
    },
    fallbackSubject: `[Inquiry #${opts.inquiryId}] ${opts.inquiryType} from ${opts.contactName}`,
    fallbackTitle: `New ${opts.inquiryType} Inquiry (#${opts.inquiryId})`,
    fallbackSubtitle: 'Website Inquiry Alert',
    fallbackParagraphs: [opts.notes || `Submitted by ${opts.contactName} (${opts.email}, ${opts.phone}).`],
    detailsRows: [
      { label: 'Contact', value: `${opts.contactName} (${opts.phone})` },
      { label: 'Email', value: opts.email },
      { label: 'Date / Headcount', value: `${opts.eventDate || 'TBD'} · ${opts.guestCount} guests` },
    ],
    idempotencyKey: `inq:admin:${opts.inquiryId}`,
  });
}
