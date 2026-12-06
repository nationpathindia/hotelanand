import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Eye, Mail, RefreshCw, Send, Settings } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { sanitizeHtmlClient } from '../../lib/sanitizeHtml';
import type { EmailOutboxItem, EmailStatusInfo, LanguageCode } from '../../types/hospitality';

interface NotifTemplate {
  id: string;
  event_key: string;
  channel: string;
  subject: Record<string, string>;
  body: Record<string, string>;
  active: boolean;
}

export const EmailNotificationsPanel: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const [statusInfo, setStatusInfo] = useState<EmailStatusInfo | null>(null);
  const [outbox, setOutbox] = useState<EmailOutboxItem[]>([]);
  const [templates, setTemplates] = useState<NotifTemplate[]>([]);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [searchQ, setSearchQ] = useState('');
  const [previewItem, setPreviewItem] = useState<EmailOutboxItem | null>(null);
  const [tplLang, setTplLang] = useState<LanguageCode>('en');

  // Test email state
  const [testTo, setTestTo] = useState('');
  const [testSubject, setTestSubject] = useState('Hotel Ananda Pashupati — Resend Verification Test');
  const [sendingTest, setSendingTest] = useState(false);

  // Non-secret recipient settings
  const [cfgFromName, setCfgFromName] = useState('Hotel Ananda Pashupati');
  const [cfgNotifEmail, setCfgNotifEmail] = useState('');
  const [cfgResEmail, setCfgResEmail] = useState('');
  const [cfgContactEmail, setCfgContactEmail] = useState('');
  const [cfgPublicUrl, setCfgPublicUrl] = useState('');

  const loadAll = useCallback(async () => {
    try {
      const [stRes, ob, tpls] = await Promise.all([
        apiRequest<{ data: EmailStatusInfo }>('/api/v1/admin/emails/status'),
        apiRequest<{ data: EmailOutboxItem[] }>(
          `/api/v1/admin/emails/outbox?status=${encodeURIComponent(statusFilter)}&q=${encodeURIComponent(searchQ)}`
        ),
        apiRequest<{ data: NotifTemplate[] }>('/api/v1/admin/notifications/templates'),
      ]);
      const st = stRes.data;
      setStatusInfo(st);
      setOutbox(ob.data || []);
      setTemplates(tpls.data || []);
      setCfgFromName(st.email_from_name || 'Hotel Ananda Pashupati');
      setCfgNotifEmail(st.hotel_notification_email || '');
      setCfgResEmail(st.hotel_reservation_email || '');
      setCfgContactEmail(st.hotel_contact_email || '');
      setCfgPublicUrl(st.public_site_url || '');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load email console');
    }
  }, [statusFilter, searchQ, onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  const handleSendTest = async (e: React.FormEvent) => {
    e.preventDefault();
    setSendingTest(true);
    try {
      const res = await apiRequest<{ data: { status: string; provider_message_id?: string; last_error?: string } }>(
        '/api/v1/admin/emails/test',
        {
          method: 'POST',
          body: JSON.stringify({ recipient_email: testTo, lang: tplLang }),
        }
      );
      const out = res.data;
      if (out.status === 'sent') {
        onNotify(`Test email sent via Resend (${out.provider_message_id}).`);
      } else {
        onNotify(`Email queued with status "${out.status}": ${out.last_error || 'Configure RESEND_API_KEY & EMAIL_FROM'}`);
      }
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Test send failed');
    } finally {
      setSendingTest(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const payload: Record<string, string> = {};
      if (cfgNotifEmail.trim()) payload.hotel_notification_email = cfgNotifEmail.trim();
      if (cfgResEmail.trim()) payload.hotel_reservation_email = cfgResEmail.trim();
      if (cfgContactEmail.trim()) payload.hotel_contact_email = cfgContactEmail.trim();
      await apiRequest('/api/v1/admin/emails/config', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      onNotify('Property notification routing updated.');
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Config update failed');
    }
  };

  return (
    <div className="space-y-6">
      {/* Honest Resend Credential Status Banner */}
      {statusInfo && (
        <div
          className={`border rounded-lg p-5 flex flex-wrap items-start justify-between gap-4 ${
            statusInfo.configured
              ? 'bg-[#EEF7EE] border-[#38A333]/40'
              : 'bg-amber-50 border-amber-300'
          }`}
        >
          <div className="space-y-1.5 max-w-2xl">
            <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
              {statusInfo.configured ? (
                <CheckCircle2 className="w-4 h-4 text-[#257521]" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-700" />
              )}
              <span>Resend Transactional Email Status: {statusInfo.status_label}</span>
            </div>
            {statusInfo.configured ? (
              <p className="text-xs text-[#257521]">
                Server-side Resend API key &amp; verified sender (<span className="font-mono">{statusInfo.email_from}</span>) are active.
              </p>
            ) : (
              <div className="text-xs text-amber-900 space-y-1">
                <p>
                  Emails are persisted in the outbox queue with <span className="font-mono font-semibold">awaiting_credentials</span> status and are never falsely marked as sent.
                </p>
                <p className="font-mono">
                  Missing server environment variables: {statusInfo.missing_vars.join(', ')}
                </p>
              </div>
            )}
          </div>
          <div className="grid grid-cols-4 gap-3 text-center text-xs tabular-nums">
            <div className="bg-white border border-[#E2E0D6] rounded px-3 py-2">
              <div className="font-mono font-semibold text-[#257521]">{statusInfo.summary.sent}</div>
              <div className="text-[#525C56]">Sent</div>
            </div>
            <div className="bg-white border border-[#E2E0D6] rounded px-3 py-2">
              <div className="font-mono font-semibold text-amber-700">{statusInfo.summary.awaiting_credentials}</div>
              <div className="text-[#525C56]">Awaiting</div>
            </div>
            <div className="bg-white border border-[#E2E0D6] rounded px-3 py-2">
              <div className="font-mono font-semibold text-red-700">{statusInfo.summary.failed}</div>
              <div className="text-[#525C56]">Failed</div>
            </div>
            <div className="bg-white border border-[#E2E0D6] rounded px-3 py-2">
              <div className="font-mono font-semibold text-[#18201B]">{statusInfo.summary.total}</div>
              <div className="text-[#525C56]">Total</div>
            </div>
          </div>
        </div>
      )}

      {/* Test Email + Non-Secret Routing Config */}
      <div className="grid lg:grid-cols-12 gap-6">
        <form onSubmit={handleSendTest} className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
            <Send className="w-4 h-4 text-[#1B6BB0]" />
            Send Test Transactional Email
          </div>
          <p className="text-[#525C56]">
            Dispatches a branded Hotel Ananda Pashupati HTML + plain-text test email exclusively from server-side Resend logic.
          </p>
          <input
            required
            type="email"
            value={testTo}
            onChange={(e) => setTestTo(e.target.value)}
            placeholder="recipient@example.com"
            className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
          />
          <input
            required
            type="text"
            value={testSubject}
            onChange={(e) => setTestSubject(e.target.value)}
            className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
          />
          <button
            type="submit"
            disabled={sendingTest}
            className="w-full py-2 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] disabled:opacity-60 cursor-pointer"
          >
            {sendingTest ? 'Dispatching...' : 'Queue & Dispatch Test Email'}
          </button>
        </form>

        <form onSubmit={handleSaveConfig} className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
          <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
            <Settings className="w-4 h-4 text-[#38A333]" />
            Property Notification Routing (Secret API Key stays in Server Env Only)
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-[#525C56] mb-1">Sender Display Name</label>
              <input value={cfgFromName} onChange={(e) => setCfgFromName(e.target.value)} className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Public Site URL</label>
              <input value={cfgPublicUrl} onChange={(e) => setCfgPublicUrl(e.target.value)} placeholder="https://hotelanand.com" className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Admin Notification Email</label>
              <input type="email" value={cfgNotifEmail} onChange={(e) => setCfgNotifEmail(e.target.value)} className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Reservation Desk Email</label>
              <input type="email" value={cfgResEmail} onChange={(e) => setCfgResEmail(e.target.value)} className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div className="sm:col-span-2">
              <label className="block text-[#525C56] mb-1">Contact &amp; Banquet Inquiry Email</label>
              <input type="email" value={cfgContactEmail} onChange={(e) => setCfgContactEmail(e.target.value)} className="w-full px-3 py-1.5 border border-[#E2E0D6] rounded font-mono" />
            </div>
          </div>
          <button type="submit" className="px-4 py-2 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
            Save Email Routing
          </button>
        </form>
      </div>

      {/* Outbox Queue & Delivery Logs */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
            <Mail className="w-4 h-4 text-[#1B6BB0]" />
            Email Outbox &amp; Audit Queue ({outbox.length})
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={searchQ}
              onChange={(e) => setSearchQ(e.target.value)}
              placeholder="Search recipient, event, subject..."
              className="px-2.5 py-1.5 border border-[#E2E0D6] rounded w-56"
            />
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded">
              <option value="all">All Statuses</option>
              <option value="sent">Sent</option>
              <option value="awaiting_credentials">Awaiting Credentials</option>
              <option value="failed">Failed</option>
            </select>
            <button type="button" onClick={loadAll} className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded cursor-pointer">
              <RefreshCw className="w-3.5 h-3.5" /> Refresh
            </button>
          </div>
        </div>

        {outbox.length === 0 ? (
          <p className="text-[#525C56]">No outbox entries matching filter.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56]">
                <tr>
                  <th className="py-2 px-3">Event</th>
                  <th className="py-2 px-3">Recipient</th>
                  <th className="py-2 px-3">Subject</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Attempts / Error</th>
                  <th className="py-2 px-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0D6]">
                {outbox.map((row) => (
                  <tr key={row.id} className="hover:bg-[#FAFAF7]">
                    <td className="py-2 px-3 font-mono text-[#1B6BB0]">{row.event_key}</td>
                    <td className="py-2 px-3">{row.recipient}</td>
                    <td className="py-2 px-3 max-w-xs truncate">{row.subject}</td>
                    <td className="py-2 px-3 font-mono">
                      <span
                        className={
                          row.status === 'sent'
                            ? 'text-[#257521] font-semibold'
                            : row.status === 'failed'
                              ? 'text-red-700 font-semibold'
                              : 'text-amber-700 font-semibold'
                        }
                      >
                        {row.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-[#525C56] max-w-xs truncate">
                      {row.attempts}x {row.last_error ? `· ${row.last_error}` : row.provider_message_id ? `· ${row.provider_message_id}` : ''}
                    </td>
                    <td className="py-2 px-3 text-right space-x-2 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => setPreviewItem(row)}
                        className="inline-flex items-center gap-1 text-[#1B6BB0] hover:underline cursor-pointer"
                      >
                        <Eye className="w-3 h-3" /> Preview
                      </button>
                      {row.status !== 'sent' && (
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await apiRequest<{ data: { status: string } }>(`/api/v1/admin/emails/${row.id}/retry`, { method: 'POST' });
                            onNotify(`Retry result: ${res.data.status}`);
                            loadAll();
                          }}
                          className="text-[#257521] font-medium hover:underline cursor-pointer"
                        >
                          Retry
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Email HTML Preview Modal */}
      {previewItem && (
        <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-2">
              <div>
                <div className="font-semibold text-sm text-[#18201B]">{previewItem.subject}</div>
                <div className="text-[#525C56] font-mono">To: {previewItem.recipient} · Status: {previewItem.status}</div>
              </div>
              <button type="button" onClick={() => setPreviewItem(null)} className="px-2.5 py-1 border border-[#E2E0D6] rounded cursor-pointer">Close</button>
            </div>
            <div
              className="border border-[#E2E0D6] rounded p-3 bg-[#FAFAF7]"
              dangerouslySetInnerHTML={{ __html: sanitizeHtmlClient(previewItem.html_body || previewItem.body) }}
            />
          </div>
        </div>
      )}

      {/* 14+ Multilingual Automated Email Templates */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="font-semibold text-sm text-[#18201B]">Multilingual Email Templates ({templates.length})</h3>
            <p className="text-[#525C56]">Supports template placeholders: {'{{guest_name}}'}, {'{{reference}}'}, {'{{check_in}}'}, {'{{check_out}}'}, {'{{room_type}}'}, {'{{total_npr}}'}, {'{{amount_npr}}'}</p>
          </div>
          <div className="flex gap-1">
            {(['en', 'ne', 'hi'] as LanguageCode[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => setTplLang(l)}
                className={`px-2.5 py-1 rounded border cursor-pointer ${tplLang === l ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'border-[#E2E0D6]'}`}
              >
                {l.toUpperCase()}
              </button>
            ))}
          </div>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          {templates.map((tpl) => (
            <div key={tpl.id} className="p-3.5 border border-[#E2E0D6] rounded-lg bg-[#FAFAF7] space-y-2">
              <div className="font-mono font-semibold text-[#1B6BB0]">{tpl.event_key}</div>
              <input
                value={tpl.subject[tplLang] || tpl.subject.en || ''}
                onChange={(e) =>
                  setTemplates((prev) =>
                    prev.map((x) => (x.id === tpl.id ? { ...x, subject: { ...x.subject, [tplLang]: e.target.value } } : x))
                  )
                }
                placeholder="Subject line"
                className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
              />
              <textarea
                rows={2}
                value={tpl.body[tplLang] || tpl.body.en || ''}
                onChange={(e) =>
                  setTemplates((prev) =>
                    prev.map((x) => (x.id === tpl.id ? { ...x, body: { ...x.body, [tplLang]: e.target.value } } : x))
                  )
                }
                className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white"
              />
              <button
                type="button"
                onClick={async () => {
                  await apiRequest(`/api/v1/admin/notifications/templates/${encodeURIComponent(tpl.id)}`, {
                    method: 'PATCH',
                    body: JSON.stringify({ subject: tpl.subject, body: tpl.body, active: tpl.active }),
                  });
                  onNotify(`Saved template ${tpl.event_key}.`);
                }}
                className="px-3 py-1 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer"
              >
                Save {tplLang.toUpperCase()} Template
              </button>
            </div>
          ))}
        </div>
      </div>

      {/* DNS Verification Guide */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 text-xs space-y-2 text-[#525C56]">
        <div className="font-semibold text-sm text-[#18201B]">Resend Domain DNS &amp; Environment Checklist</div>
        <p>
          1. In Resend Dashboard, verify your domain (e.g. <span className="font-mono">hotelanand.com</span>) by publishing the generated <strong>DKIM TXT</strong>, <strong>SPF MX/TXT</strong>, and optional <strong>DMARC</strong> records in Cloudflare DNS.
        </p>
        <p>
          2. Configure server secrets: <span className="font-mono">RESEND_API_KEY</span>, <span className="font-mono">EMAIL_FROM</span>, <span className="font-mono">EMAIL_FROM_NAME</span>, <span className="font-mono">HOTEL_NOTIFICATION_EMAIL</span>, <span className="font-mono">HOTEL_RESERVATION_EMAIL</span>, <span className="font-mono">HOTEL_CONTACT_EMAIL</span>, and <span className="font-mono">PUBLIC_SITE_URL</span>.
        </p>
      </div>
    </div>
  );
};
