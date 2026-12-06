import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  Bot,
  CalendarClock,
  CheckCircle2,
  Moon,
  Play,
  RefreshCw,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { AutomationLog, AutomationRule, NightAuditSnapshot } from '../../types/hospitality';

interface AutomationCenterPanelProps {
  onNotify: (msg: string) => void;
  onRefreshDashboard?: () => void;
}

export const AutomationCenterPanel: React.FC<AutomationCenterPanelProps> = ({
  onNotify,
  onRefreshDashboard,
}) => {
  const [rules, setRules] = useState<AutomationRule[]>([]);
  const [logs, setLogs] = useState<AutomationLog[]>([]);
  const [audits, setAudits] = useState<NightAuditSnapshot[]>([]);
  const [loading, setLoading] = useState(true);
  const [runningKey, setRunningKey] = useState<string | null>(null);
  const [auditNotes, setAuditNotes] = useState('');

  const loadAutomationState = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        rules: AutomationRule[];
        logs: AutomationLog[];
        audits: NightAuditSnapshot[];
      }>('/api/v1/admin/automation');
      setRules(res.rules || []);
      setLogs(res.logs || []);
      setAudits(res.audits || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load automation center');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAutomationState();
  }, [loadAutomationState]);

  const updateRule = async (
    ruleKey: string,
    patch: { enabled?: boolean; schedule_minutes?: number; config?: Record<string, unknown> },
    msg: string
  ) => {
    try {
      await apiRequest(`/api/v1/admin/automation/rules/${encodeURIComponent(ruleKey)}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotify(msg);
      await loadAutomationState();
      onRefreshDashboard?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to update rule');
    }
  };

  const runRuleNow = async (ruleKey: string) => {
    setRunningKey(ruleKey);
    try {
      if (ruleKey === 'all') {
        const res = await apiRequest<{ executed: number }>('/api/v1/admin/automation/rules/all/run', { method: 'POST' });
        onNotify(`Executed ${res.executed} enabled automation rules.`);
      } else {
        const res = await apiRequest<{ summary: string }>(`/api/v1/admin/automation/rules/${encodeURIComponent(ruleKey)}/run`, {
          method: 'POST',
        });
        onNotify(res.summary);
      }
      await loadAutomationState();
      onRefreshDashboard?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Automation run failed');
    } finally {
      setRunningKey(null);
    }
  };

  const runNightAuditNow = async () => {
    setRunningKey('night_audit_btn');
    try {
      const res = await apiRequest<{ snapshot: NightAuditSnapshot }>('/api/v1/admin/night-audit/run', {
        method: 'POST',
        body: JSON.stringify({ notes: auditNotes.trim() }),
      });
      setAuditNotes('');
      onNotify(
        `Night Audit closed for ${res.snapshot.audit_date}: Occupancy ${res.snapshot.occupancy_percent}%, ADR NPR ${res.snapshot.adr_npr.toLocaleString()}.`
      );
      await loadAutomationState();
      onRefreshDashboard?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Night Audit failed');
    } finally {
      setRunningKey(null);
    }
  };

  const activeCount = rules.filter((r) => r.enabled).length;

  return (
    <div className="space-y-6">
      {/* Control Banner */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-medium text-[#257521]">
            <Bot className="w-4 h-4" />
            Server-Side Automation Scheduler Active (60-Second Sweep)
          </div>
          <h2 className="text-xl font-semibold text-[#18201B]">
            HMS Workflows &amp; Night Audit Engine ({activeCount}/{rules.length} Active)
          </h2>
          <p className="text-xs text-[#525C56]">
            Scheduled jobs and real-time event triggers run automatically on the backend across Front Desk, Reviews, Housekeeping, QR SLA, CMS, and Finance.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={runningKey === 'all'}
            onClick={() => runRuleNow('all')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] cursor-pointer"
          >
            <Play className="w-3.5 h-3.5" />
            {runningKey === 'all' ? 'Running All...' : 'Run All Active Rules Now'}
          </button>
          <button
            type="button"
            onClick={loadAutomationState}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#E2E0D6] text-xs hover:bg-[#F3F1EA] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>
      </div>

      {/* Automation Rules Grid */}
      {loading ? (
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 text-xs text-[#525C56]">Loading automation rules...</div>
      ) : (
        <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
          {rules.map((rule) => (
            <div key={rule.rule_key} className={`bg-white border rounded-lg p-4 flex flex-col justify-between space-y-4 ${rule.enabled ? 'border-[#E2E0D6]' : 'border-[#E2E0D6] opacity-75'}`}>
              <div className="space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[11px] font-mono text-[#1B6BB0]">{rule.category}</span>
                    <h3 className="text-sm font-semibold text-[#18201B] mt-0.5">{rule.name}</h3>
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs cursor-pointer shrink-0">
                    <input
                      type="checkbox"
                      checked={rule.enabled}
                      onChange={(e) =>
                        updateRule(rule.rule_key, { enabled: e.target.checked }, `${rule.name} ${e.target.checked ? 'enabled' : 'paused'}.`)
                      }
                    />
                    <span className={rule.enabled ? 'text-[#257521] font-medium' : 'text-[#525C56]'}>
                      {rule.enabled ? 'Active' : 'Paused'}
                    </span>
                  </label>
                </div>
                <p className="text-xs text-[#525C56] leading-relaxed">{rule.description}</p>

                {/* Configurable Rule Parameters */}
                {rule.rule_key === 'qr_sla_escalation' && (
                  <div className="pt-1 flex items-center justify-between text-[11px]">
                    <span className="text-[#525C56]">Escalate pending QR after:</span>
                    <select
                      value={Number(rule.config.sla_minutes ?? 30)}
                      onChange={(e) =>
                        updateRule(rule.rule_key, { config: { ...rule.config, sla_minutes: Number(e.target.value) } }, 'QR SLA window updated.')
                      }
                      className="px-2 py-1 border border-[#E2E0D6] rounded bg-[#FAFAF7] font-mono"
                    >
                      {[10, 15, 30, 45, 60].map((m) => (
                        <option key={m} value={m}>{m} min</option>
                      ))}
                    </select>
                  </div>
                )}

                {rule.rule_key === 'post_checkout_review_invite' && (
                  <div className="pt-1 space-y-1 text-[11px]">
                    <label className="flex items-center gap-1.5 cursor-pointer text-[#525C56]">
                      <input
                        type="checkbox"
                        checked={Boolean(rule.config.auto_publish_verified ?? true)}
                        onChange={(e) =>
                          updateRule(
                            rule.rule_key,
                            { config: { ...rule.config, auto_publish_verified: e.target.checked } },
                            'Verified review auto-publish preference updated.'
                          )
                        }
                      />
                      <span>Auto-publish verified stays (4–5★)</span>
                    </label>
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-[#E2E0D6] space-y-2 text-[11px]">
                <div className="flex items-center justify-between text-[#525C56] font-mono">
                  <span className="inline-flex items-center gap-1">
                    <CalendarClock className="w-3.5 h-3.5" /> Every
                    <select
                      value={rule.schedule_minutes}
                      onChange={(e) =>
                        updateRule(rule.rule_key, { schedule_minutes: Number(e.target.value) }, `${rule.name} schedule updated.`)
                      }
                      className="ml-1 px-1.5 py-0.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                    >
                      {[5, 10, 15, 30, 60, 120, 360, 720].map((mins) => (
                        <option key={mins} value={mins}>{mins}m</option>
                      ))}
                    </select>
                  </span>
                  <span>Runs: {rule.total_runs}</span>
                </div>
                {rule.last_summary && (
                  <div className="text-[#334139] bg-[#FAFAF7] px-2.5 py-1.5 rounded border border-[#E2E0D6] line-clamp-2">
                    {rule.last_summary}
                  </div>
                )}
                <div className="flex items-center justify-between">
                  <span className="font-mono text-[#525C56]">
                    {rule.last_run_at ? `Last: ${rule.last_run_at.slice(0, 16)}` : 'Never run'}
                  </span>
                  <button
                    type="button"
                    disabled={runningKey === rule.rule_key}
                    onClick={() => runRuleNow(rule.rule_key)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#1B6BB0] text-white hover:bg-[#124C80] font-medium cursor-pointer"
                  >
                    <Play className="w-3 h-3" />
                    {runningKey === rule.rule_key ? 'Running...' : 'Run Now'}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Night Audit & Execution Ledger */}
      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Night Audit Snapshots */}
        <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E0D6] pb-3">
            <div>
              <h3 className="text-base font-semibold text-[#18201B] flex items-center gap-2">
                <Moon className="w-4 h-4 text-[#1B6BB0]" />
                Night Audit &amp; Daily Revenue Ledger
              </h3>
              <p className="text-[11px] text-[#525C56]">Closes today’s operational occupancy, ADR, RevPAR, Parikar/Spa/Banquet revenue &amp; pending balances.</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <input
              type="text"
              value={auditNotes}
              onChange={(e) => setAuditNotes(e.target.value)}
              placeholder="Shift handoff / Night Audit notes (optional)"
              className="flex-1 min-w-[200px] px-3 py-2 text-xs bg-[#FAFAF7] border border-[#E2E0D6] rounded"
            />
            <button
              type="button"
              disabled={runningKey === 'night_audit_btn'}
              onClick={runNightAuditNow}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded bg-[#18201B] text-white text-xs font-medium hover:bg-black cursor-pointer"
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              {runningKey === 'night_audit_btn' ? 'Closing Audit...' : 'Run Night Audit Now'}
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead className="border-b border-[#E2E0D6] text-[#525C56]">
                <tr>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Occ %</th>
                  <th className="py-2 pr-3">ADR / RevPAR</th>
                  <th className="py-2 pr-3">Room Rev</th>
                  <th className="py-2 pr-3">F&amp;B / Spa / Evt</th>
                  <th className="py-2">Collected / Bal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0D6] font-mono">
                {audits.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-4 text-center text-[#525C56] font-sans">
                      No Night Audit snapshots closed yet. Click “Run Night Audit Now” to capture today’s ledger.
                    </td>
                  </tr>
                ) : (
                  audits.map((a) => (
                    <tr key={a.audit_date}>
                      <td className="py-2.5 pr-3 font-semibold">{a.audit_date}</td>
                      <td className="py-2.5 pr-3">{a.occupancy_percent}% ({a.occupied_rooms}/{a.total_rooms})</td>
                      <td className="py-2.5 pr-3">NPR {Math.round(a.adr_npr).toLocaleString()} / {Math.round(a.revpar_npr).toLocaleString()}</td>
                      <td className="py-2.5 pr-3">NPR {Math.round(a.room_revenue_npr).toLocaleString()}</td>
                      <td className="py-2.5 pr-3">{Math.round(a.dining_revenue_npr + a.spa_revenue_npr + a.event_revenue_npr).toLocaleString()}</td>
                      <td className="py-2.5">
                        <span className="text-[#257521]">{Math.round(a.collected_npr).toLocaleString()}</span> /{' '}
                        <span className="text-amber-800">{Math.round(a.outstanding_npr).toLocaleString()}</span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Real-Time Automation Execution Log */}
        <div className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
          <h3 className="text-base font-semibold text-[#18201B] flex items-center gap-2 border-b border-[#E2E0D6] pb-3">
            <Activity className="w-4 h-4 text-[#38A333]" />
            Automation Execution Ledger ({logs.length})
          </h3>
          {logs.length === 0 ? (
            <p className="text-xs text-[#525C56]">No automation runs logged yet.</p>
          ) : (
            <div className="max-h-[420px] overflow-y-auto divide-y divide-[#E2E0D6] text-xs">
              {logs.map((log) => (
                <div key={log.id} className="py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="font-semibold text-[#18201B]">{log.rule_key}</span>
                    <span className={`px-1.5 py-0.5 rounded ${
                      log.status === 'success'
                        ? 'bg-[#EEF7EE] text-[#257521]'
                        : log.status === 'error'
                          ? 'bg-red-100 text-red-700'
                          : 'bg-gray-100 text-gray-600'
                    }`}>
                      {log.trigger_type} · {log.status} ({log.affected_count})
                    </span>
                  </div>
                  <p className="text-[#334139]">{log.summary}</p>
                  <div className="text-[10px] font-mono text-[#525C56]">
                    By {log.executed_by} · {log.created_at}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
