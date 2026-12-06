import React, { useCallback, useEffect, useState } from 'react';
import { Activity, Check, Play, Plus, ShieldAlert, Sliders, Trash2, TrendingDown, TrendingUp, X } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { CsvBulkTool } from './CsvBulkTool';
import type {
  RoomType,
  YieldGuardrail,
  YieldRule,
  YieldRuleType,
  YieldSimulationNight,
  YieldSnapshot,
} from '../../types/hospitality';

interface DynamicYieldPanelProps {
  roomTypes: RoomType[];
  onNotify: (msg: string) => void;
  onRateMutated: () => void;
}

export const DynamicYieldPanel: React.FC<DynamicYieldPanelProps> = ({
  roomTypes,
  onNotify,
  onRateMutated,
}) => {
  const [rules, setRules] = useState<YieldRule[]>([]);
  const [guardrails, setGuardrails] = useState<YieldGuardrail[]>([]);
  const [snapshots, setSnapshots] = useState<YieldSnapshot[]>([]);
  const [autoMeta, setAutoMeta] = useState<{
    enabled: boolean;
    schedule_minutes: number;
    last_run_at: string | null;
    last_summary: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);

  const [grDrafts, setGrDrafts] = useState<
    Record<
      string,
      {
        enabled: boolean;
        minRate: number;
        maxRate: number;
        maxDisc: number;
        maxSurge: number;
        threshold: number;
      }
    >
  >({});
  const [ruleAdjDrafts, setRuleAdjDrafts] = useState<Record<number, number>>({});

  // Create Rule Form
  const [showNewRule, setShowNewRule] = useState(false);
  const [rName, setRName] = useState('');
  const [rType, setRType] = useState<YieldRuleType>('festival');
  const [rRoomType, setRRoomType] = useState('');
  const [rAdjType, setRAdjType] = useState<'percent' | 'flat_npr'>('percent');
  const [rAdjVal, setRAdjVal] = useState(15);
  const [rMinOcc, setRMinOcc] = useState('');
  const [rMaxOcc, setRMaxOcc] = useState('');
  const [rMinLead, setRMinLead] = useState('');
  const [rMaxLead, setRMaxLead] = useState('');
  const [rMinNights, setRMinNights] = useState('');
  const [rDays, setRDays] = useState('');
  const [rStart, setRStart] = useState('');
  const [rEnd, setREnd] = useState('');
  const [rBadge, setRBadge] = useState('Festival Tariff');
  const [rPriority, setRPriority] = useState(35);
  const [rReqApproval, setRReqApproval] = useState(false);

  // Simulator State
  const [simRoomId, setSimRoomId] = useState(roomTypes[0]?.id || 'namah-deluxe');
  const [simCheckIn, setSimCheckIn] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [simNights, setSimNights] = useState(3);
  const [simOccMode, setSimOccMode] = useState<'live' | 'custom'>('custom');
  const [simOccPct, setSimOccPct] = useState(75);
  const [simResult, setSimResult] = useState<{
    room_type: { id: string; name: string; base_rate_npr: number };
    nights: YieldSimulationNight[];
    average_rate_npr: number;
  } | null>(null);
  const [simulating, setSimulating] = useState(false);
  const [sweeping, setSweeping] = useState(false);

  const loadYield = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        rules: YieldRule[];
        guardrails: YieldGuardrail[];
        snapshots: YieldSnapshot[];
        automation_rule: {
          enabled: boolean;
          schedule_minutes: number;
          last_run_at: string | null;
          last_summary: string;
        } | null;
      }>('/api/v1/admin/yield');
      setRules(res.rules || []);
      setGuardrails(res.guardrails || []);
      setSnapshots(res.snapshots || []);
      setAutoMeta(res.automation_rule || null);

      const drafts: typeof grDrafts = {};
      for (const g of res.guardrails || []) {
        drafts[g.room_type_id] = {
          enabled: g.dynamic_pricing_enabled,
          minRate: g.min_rate_npr,
          maxRate: g.max_rate_npr,
          maxDisc: g.max_discount_percent,
          maxSurge: g.max_surge_percent,
          threshold: g.auto_apply_threshold_percent,
        };
      }
      setGrDrafts(drafts);

      const adjMap: Record<number, number> = {};
      for (const r of res.rules || []) adjMap[r.id] = r.adjustment_value;
      setRuleAdjDrafts(adjMap);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadYield();
  }, [loadYield]);

  useEffect(() => {
    if (!simRoomId && roomTypes[0]) setSimRoomId(roomTypes[0].id);
  }, [roomTypes, simRoomId]);

  const runSimulation = async () => {
    setSimulating(true);
    try {
      const res = await apiRequest<{
        data: {
          room_type: { id: string; name: string; base_rate_npr: number };
          nights: YieldSimulationNight[];
          average_rate_npr: number;
        };
      }>('/api/v1/admin/yield/simulate', {
        method: 'POST',
        body: JSON.stringify({
          room_type_id: simRoomId || roomTypes[0]?.id || 'namah-deluxe',
          check_in: simCheckIn,
          nights: simNights,
          simulated_occupancy_pct: simOccMode === 'custom' ? simOccPct : undefined,
        }),
      });
      setSimResult(res.data);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Simulation failed');
    } finally {
      setSimulating(false);
    }
  };

  const handleSweep = async () => {
    setSweeping(true);
    try {
      const res = await apiRequest<{ data: { summary: string } }>('/api/v1/admin/yield/sweep', {
        method: 'POST',
        body: JSON.stringify({ lookahead_days: 14 }),
      });
      onNotify(res.data.summary);
      await loadYield();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Yield sweep failed');
    } finally {
      setSweeping(false);
    }
  };

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/admin/yield/rules', {
        method: 'POST',
        body: JSON.stringify({
          name: rName.trim(),
          rule_type: rType,
          room_type_id: rRoomType || null,
          adjustment_type: rAdjType,
          adjustment_value: Number(rAdjVal),
          min_occupancy_pct: rMinOcc !== '' ? Number(rMinOcc) : null,
          max_occupancy_pct: rMaxOcc !== '' ? Number(rMaxOcc) : null,
          min_lead_days: rMinLead !== '' ? Number(rMinLead) : null,
          max_lead_days: rMaxLead !== '' ? Number(rMaxLead) : null,
          min_nights: rMinNights !== '' ? Number(rMinNights) : null,
          days_of_week: rDays.trim(),
          start_date: rStart.trim(),
          end_date: rEnd.trim(),
          priority: Number(rPriority) || 25,
          requires_approval: rReqApproval,
          badge_text: rBadge.trim(),
        }),
      });
      setRName('');
      setShowNewRule(false);
      onNotify('Dynamic yield rule created.');
      await loadYield();
      onRateMutated();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to create yield rule');
    }
  };

  const pendingApprovals = snapshots.filter((s) => s.status === 'pending_approval');

  const describeRuleCondition = (r: YieldRule) => {
    const parts: string[] = [];
    if (r.room_type_id) parts.push(`Room: ${r.room_type_id}`);
    else parts.push('All Room Categories');
    if (r.min_occupancy_pct !== null || r.max_occupancy_pct !== null) {
      parts.push(`Occ ${r.min_occupancy_pct ?? 0}%–${r.max_occupancy_pct ?? 100}%`);
    }
    if (r.min_lead_days !== null || r.max_lead_days !== null) {
      parts.push(`Lead ${r.min_lead_days ?? 0}–${r.max_lead_days ?? '∞'}d`);
    }
    if (r.min_nights !== null) parts.push(`Min ${r.min_nights} nights`);
    if (r.days_of_week) parts.push(`Weekdays [${r.days_of_week}]`);
    if (r.start_date || r.end_date) parts.push(`${r.start_date || '*'} → ${r.end_date || '*'}`);
    return parts.join(' · ');
  };

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 text-xs font-medium text-[#1B6BB0]">
            <Activity className="w-4 h-4" />
            <span>Automated Yield &amp; Dynamic Rate Fluctuation Engine</span>
          </div>
          <h3 className="text-lg font-semibold text-[#18201B] mt-0.5">
            Real-Time Occupancy, Weekend, Festival &amp; Lead-Time Pricing Rules
          </h3>
          <p className="text-xs text-[#525C56] mt-0.5">
            {autoMeta
              ? `Scheduler ${autoMeta.enabled ? 'Active' : 'Paused'} (every ${autoMeta.schedule_minutes} min)${autoMeta.last_summary ? ` · Last run: ${autoMeta.last_summary}` : ''}`
              : 'Live dynamic rules apply automatically during booking search & availability within floor/ceiling NPR caps.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowNewRule((v) => !v)}
            className="px-3.5 py-2 rounded-md bg-[#1B6BB0] text-white text-xs font-medium hover:bg-[#124C80] flex items-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" /> {showNewRule ? 'Close Rule Form' : 'Add Yield Rule'}
          </button>
          <button
            type="button"
            disabled={sweeping}
            onClick={handleSweep}
            className="px-3.5 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <Play className="w-3.5 h-3.5" /> {sweeping ? 'Running Sweep...' : 'Run 14-Day Yield Sweep'}
          </button>
        </div>
      </div>

      {/* Add Yield Rule Form */}
      {showNewRule && (
        <form onSubmit={handleCreateRule} className="bg-white border border-[#1B6BB0]/35 rounded-lg p-5 space-y-4 text-xs">
          <div className="font-semibold text-sm text-[#18201B]">Create Dynamic Pricing / Festival Fluctuation Rule</div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="block lg:col-span-2">
              <span className="block text-[11px] text-[#525C56] mb-1">Rule Name *</span>
              <input
                required
                value={rName}
                onChange={(e) => setRName(e.target.value)}
                placeholder="e.g. Maha Shivaratri Pilgrimage Surge"
                className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded"
              />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Trigger Type</span>
              <select value={rType} onChange={(e) => setRType(e.target.value as YieldRuleType)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
                <option value="occupancy">Occupancy (%)</option>
                <option value="festival">Festival / Season Dates</option>
                <option value="weekend">Weekend Days</option>
                <option value="lead_time">Lead Time (Advance / Tonight)</option>
                <option value="length_of_stay">Length of Stay (Nights)</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Target Room Category</span>
              <select value={rRoomType} onChange={(e) => setRRoomType(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
                <option value="">All Room Categories</option>
                {roomTypes.map((rt) => (
                  <option key={rt.id} value={rt.id}>{rt.name.en}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Adjustment Type</span>
              <select value={rAdjType} onChange={(e) => setRAdjType(e.target.value as 'percent' | 'flat_npr')} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
                <option value="percent">Percentage (% +/-)</option>
                <option value="flat_npr">Flat Amount (NPR +/-)</option>
              </select>
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Adjustment Value (- for discount, + for surge)</span>
              <input type="number" required value={rAdjVal} onChange={(e) => setRAdjVal(Number(e.target.value))} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Guest Badge Label</span>
              <input value={rBadge} onChange={(e) => setRBadge(e.target.value)} placeholder="e.g. Festival Tariff" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Priority (1–100)</span>
              <input type="number" min={1} max={100} value={rPriority} onChange={(e) => setRPriority(Number(e.target.value))} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Min Occupancy % (optional)</span>
              <input type="number" min={0} max={100} value={rMinOcc} onChange={(e) => setRMinOcc(e.target.value)} placeholder="e.g. 70" className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Max Occupancy % (optional)</span>
              <input type="number" min={0} max={100} value={rMaxOcc} onChange={(e) => setRMaxOcc(e.target.value)} placeholder="e.g. 100" className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Min / Max Lead Days</span>
              <div className="flex gap-1">
                <input type="number" min={0} value={rMinLead} onChange={(e) => setRMinLead(e.target.value)} placeholder="Min" className="w-1/2 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded" />
                <input type="number" min={0} value={rMaxLead} onChange={(e) => setRMaxLead(e.target.value)} placeholder="Max" className="w-1/2 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Min Stay Nights / Weekdays (0=Sun..6=Sat)</span>
              <div className="flex gap-1">
                <input type="number" min={1} value={rMinNights} onChange={(e) => setRMinNights(e.target.value)} placeholder="Nights" className="w-1/2 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded" />
                <input value={rDays} onChange={(e) => setRDays(e.target.value)} placeholder="5,6" className="w-1/2 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">Start Date (optional)</span>
              <input type="date" value={rStart} onChange={(e) => setRStart(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
            </label>
            <label className="block">
              <span className="block text-[11px] text-[#525C56] mb-1">End Date (optional)</span>
              <input type="date" value={rEnd} onChange={(e) => setREnd(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
            </label>
            <label className="flex items-center gap-2 pt-4">
              <input type="checkbox" checked={rReqApproval} onChange={(e) => setRReqApproval(e.target.checked)} />
              <span>Flag sweep snapshots for Admin Approval</span>
            </label>
          </div>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowNewRule(false)} className="px-3 py-1.5 border border-[#E2E0D6] rounded cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] cursor-pointer">Save Yield Rule</button>
          </div>
        </form>
      )}

      {/* Safety Guardrails (Min / Max NPR Floor & Ceiling) */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
        <div className="p-4 border-b border-[#E2E0D6] flex items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
              <Sliders className="w-4 h-4 text-[#257521]" />
              <span>Owner Safety Guardrails (Floor / Ceiling NPR &amp; Max Fluctuation %)</span>
            </div>
            <div className="text-[11px] text-[#525C56]">
              Prevents automated rules from ever pricing below your floor cost or above your maximum ceiling tariff.
            </div>
          </div>
        </div>
        <div className="divide-y divide-[#E2E0D6]">
          {loading ? (
            <div className="p-4 text-xs text-[#525C56]">Loading yield guardrails...</div>
          ) : (
            guardrails.map((g) => {
              const d = grDrafts[g.room_type_id] || {
                enabled: g.dynamic_pricing_enabled,
                minRate: g.min_rate_npr,
                maxRate: g.max_rate_npr,
                maxDisc: g.max_discount_percent,
                maxSurge: g.max_surge_percent,
                threshold: g.auto_apply_threshold_percent,
              };
              return (
                <div key={g.room_type_id} className="p-4 flex flex-wrap items-end justify-between gap-3 text-xs">
                  <div className="min-w-[180px]">
                    <div className="font-semibold text-[#18201B]">{g.room_type_name || g.room_type_id}</div>
                    <div className="text-[11px] text-[#525C56] font-mono">Base: NPR {(g.base_rate_npr || 0).toLocaleString()}</div>
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-[#E2E0D6] bg-[#FAFAF7] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={d.enabled}
                        onChange={(e) => setGrDrafts((p) => ({ ...p, [g.room_type_id]: { ...d, enabled: e.target.checked } }))}
                      />
                      <span>Auto Yield On</span>
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-[#525C56] mb-0.5">Floor NPR</span>
                      <input
                        type="number"
                        min={300}
                        value={d.minRate}
                        onChange={(e) => setGrDrafts((p) => ({ ...p, [g.room_type_id]: { ...d, minRate: Number(e.target.value) } }))}
                        className="w-24 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-[#525C56] mb-0.5">Ceiling NPR</span>
                      <input
                        type="number"
                        min={300}
                        value={d.maxRate}
                        onChange={(e) => setGrDrafts((p) => ({ ...p, [g.room_type_id]: { ...d, maxRate: Number(e.target.value) } }))}
                        className="w-24 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-[#525C56] mb-0.5">Max Drop %</span>
                      <input
                        type="number"
                        min={0}
                        max={75}
                        value={d.maxDisc}
                        onChange={(e) => setGrDrafts((p) => ({ ...p, [g.room_type_id]: { ...d, maxDisc: Number(e.target.value) } }))}
                        className="w-16 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded"
                      />
                    </label>
                    <label className="block">
                      <span className="block text-[10px] text-[#525C56] mb-0.5">Max Surge %</span>
                      <input
                        type="number"
                        min={0}
                        max={150}
                        value={d.maxSurge}
                        onChange={(e) => setGrDrafts((p) => ({ ...p, [g.room_type_id]: { ...d, maxSurge: Number(e.target.value) } }))}
                        className="w-16 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded"
                      />
                    </label>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/admin/yield/guardrails/${g.room_type_id}`, {
                          method: 'PATCH',
                          body: JSON.stringify({
                            dynamic_pricing_enabled: d.enabled,
                            min_rate_npr: d.minRate,
                            max_rate_npr: d.maxRate,
                            max_discount_percent: d.maxDisc,
                            max_surge_percent: d.maxSurge,
                            auto_apply_threshold_percent: d.threshold,
                          }),
                        });
                        onNotify(`Guardrails updated for ${g.room_type_name || g.room_type_id}.`);
                        await loadYield();
                        onRateMutated();
                      }}
                      className="px-3 py-1.5 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] cursor-pointer"
                    >
                      Save Caps
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>

      {/* Active Yield Rules + Live Rate Simulator */}
      <div className="grid lg:grid-cols-12 gap-6">
        <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
          <div className="p-4">
            <div className="font-semibold text-sm text-[#18201B]">Active Yield Fluctuation Rules ({rules.length})</div>
            <div className="text-[11px] text-[#525C56]">
              Rules stack cleanly by priority up to your Floor/Ceiling Guardrails. Manual date overrides always take priority.
            </div>
          </div>
          {rules.map((r) => {
            const adjDraft = ruleAdjDrafts[r.id] ?? r.adjustment_value;
            const isSurge = adjDraft > 0;
            return (
              <div key={r.id} className="p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="min-w-[210px] flex-1">
                  <div className="flex items-center gap-2 font-semibold text-[#18201B]">
                    {isSurge ? <TrendingUp className="w-3.5 h-3.5 text-amber-600 shrink-0" /> : <TrendingDown className="w-3.5 h-3.5 text-[#257521] shrink-0" />}
                    <span>{r.name}</span>
                  </div>
                  <div className="text-[11px] text-[#525C56] mt-0.5">
                    {r.rule_type.replace(/_/g, ' ')} · {describeRuleCondition(r)}
                    {r.badge_text ? ` · Badge: "${r.badge_text}"` : ''}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    type="number"
                    value={adjDraft}
                    onChange={(e) => setRuleAdjDrafts((p) => ({ ...p, [r.id]: Number(e.target.value) }))}
                    className="w-16 px-2 py-1 font-mono border border-[#E2E0D6] rounded text-right"
                  />
                  <span className="font-mono text-[#525C56] mr-1">{r.adjustment_type === 'flat_npr' ? 'NPR' : '%'}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/admin/yield/rules/${r.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ adjustment_value: adjDraft }),
                      });
                      onNotify(`Rule "${r.name}" updated to ${adjDraft > 0 ? '+' : ''}${adjDraft}${r.adjustment_type === 'flat_npr' ? ' NPR' : '%'}.`);
                      await loadYield();
                      onRateMutated();
                    }}
                    className="px-2.5 py-1 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/admin/yield/rules/${r.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ active: !r.active }),
                      });
                      await loadYield();
                      onRateMutated();
                    }}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${r.active ? 'bg-[#EEF7EE] border-[#38A333]/35 text-[#257521]' : 'bg-[#FAFAF7] border-[#E2E0D6] text-[#525C56]'}`}
                  >
                    {r.active ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/admin/yield/rules/${r.id}`, { method: 'DELETE' });
                      onNotify(`Deleted rule "${r.name}".`);
                      await loadYield();
                    }}
                    aria-label={`Delete ${r.name}`}
                    className="p-1.5 text-red-700 hover:bg-red-50 rounded cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        {/* Live Dynamic Rate Simulator */}
        <div className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4 text-xs">
          <div>
            <div className="font-semibold text-sm text-[#18201B]">Live Rate Fluctuation Simulator</div>
            <div className="text-[11px] text-[#525C56]">
              Test how occupancy, weekends, lead-time, and guardrails calculate final nightly NPR before guests search.
            </div>
          </div>
          <div className="grid sm:grid-cols-2 gap-2.5">
            <label className="block sm:col-span-2">
              <span className="block text-[10px] text-[#525C56] mb-1">Room Category</span>
              <select value={simRoomId} onChange={(e) => setSimRoomId(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white">
                {roomTypes.map((rt) => (
                  <option key={rt.id} value={rt.id}>{rt.name.en} (Base NPR {rt.base_rate_npr.toLocaleString()})</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="block text-[10px] text-[#525C56] mb-1">Check-In Date</span>
              <input type="date" value={simCheckIn} onChange={(e) => setSimCheckIn(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
            </label>
            <label className="block">
              <span className="block text-[10px] text-[#525C56] mb-1">Stay Nights</span>
              <input type="number" min={1} max={30} value={simNights} onChange={(e) => setSimNights(Math.max(1, Number(e.target.value)))} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
            </label>
            <div className="sm:col-span-2 space-y-1.5 bg-[#FAFAF7] p-3 rounded border border-[#E2E0D6]">
              <div className="flex items-center justify-between">
                <span className="font-medium text-[#18201B]">Occupancy Mode</span>
                <div className="flex gap-1">
                  <button
                    type="button"
                    onClick={() => setSimOccMode('live')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${simOccMode === 'live' ? 'bg-[#18201B] text-white' : 'bg-white border border-[#E2E0D6]'}`}
                  >
                    Live DB Occ
                  </button>
                  <button
                    type="button"
                    onClick={() => setSimOccMode('custom')}
                    className={`px-2 py-0.5 rounded text-[11px] cursor-pointer ${simOccMode === 'custom' ? 'bg-[#18201B] text-white' : 'bg-white border border-[#E2E0D6]'}`}
                  >
                    Simulate %
                  </button>
                </div>
              </div>
              {simOccMode === 'custom' && (
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={simOccPct}
                    onChange={(e) => setSimOccPct(Number(e.target.value))}
                    className="flex-1 accent-[#38A333]"
                  />
                  <span className="font-mono font-semibold w-10 text-right">{simOccPct}%</span>
                </div>
              )}
            </div>
            <button
              type="button"
              disabled={simulating}
              onClick={runSimulation}
              className="sm:col-span-2 py-2 rounded bg-[#18201B] text-white font-medium hover:bg-black cursor-pointer"
            >
              {simulating ? 'Calculating...' : 'Simulate Night-by-Night Rates'}
            </button>
          </div>

          {simResult && (
            <div className="space-y-2 border-t border-[#E2E0D6] pt-3">
              <div className="flex items-center justify-between font-semibold text-[#18201B]">
                <span>{simResult.room_type.name}</span>
                <span className="font-mono text-[#257521]">Avg: NPR {simResult.average_rate_npr.toLocaleString()}/night</span>
              </div>
              <div className="divide-y divide-[#E2E0D6] max-h-64 overflow-y-auto">
                {simResult.nights.map((n) => (
                  <div key={n.date} className="py-2 space-y-0.5">
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-medium">{n.date} ({n.occupancy_percent}% occ)</span>
                      <span className="font-mono font-semibold">
                        <span className="text-[#525C56] line-through mr-1.5">NPR {n.base_rate_npr.toLocaleString()}</span>
                        <span className={n.adjustment_percent > 0 ? 'text-amber-700' : n.adjustment_percent < 0 ? 'text-[#257521]' : 'text-[#18201B]'}>
                          NPR {n.effective_rate_npr.toLocaleString()} ({n.adjustment_percent > 0 ? `+${n.adjustment_percent}%` : `${n.adjustment_percent}%`})
                        </span>
                      </span>
                    </div>
                    {n.matched_rules.length > 0 && (
                      <div className="text-[10px] text-[#525C56]">
                        Rules: {n.matched_rules.map((m) => `${m.name} (${m.delta_npr >= 0 ? '+' : ''}${m.delta_npr})`).join(' · ')}
                        {n.guardrail_clamped ? ' · Guardrail Capped' : ''}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Pending Yield Approval Queue & Recent Sweeps */}
      {(pendingApprovals.length > 0 || snapshots.length > 0) && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
          <div className="flex items-center justify-between">
            <div className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
              <ShieldAlert className="w-4 h-4 text-[#EA580C]" />
              <span>Yield Sweep Snapshot Log &amp; High-Variance Approval Queue ({pendingApprovals.length} pending)</span>
            </div>
          </div>
          <div className="divide-y divide-[#E2E0D6] max-h-72 overflow-y-auto">
            {snapshots.slice(0, 20).map((s) => (
              <div key={s.id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="font-medium text-[#18201B]">
                    {s.room_type_name || s.room_type_id} · <span className="font-mono">{s.target_date}</span> · {s.occupancy_percent}% Occ
                  </div>
                  <div className="text-[11px] text-[#525C56] font-mono">
                    Base NPR {s.base_rate_npr.toLocaleString()} → Yield NPR {s.computed_rate_npr.toLocaleString()} · Status: {s.status.replace(/_/g, ' ')}
                  </div>
                </div>
                {s.status === 'pending_approval' && (
                  <div className="flex gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/admin/yield/snapshots/${s.id}/decision`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'approve' }),
                        });
                        onNotify(`Approved dynamic tariff NPR ${s.computed_rate_npr.toLocaleString()} for ${s.target_date}.`);
                        await loadYield();
                        onRateMutated();
                      }}
                      className="px-2.5 py-1 rounded bg-[#38A333] text-white font-medium flex items-center gap-1 cursor-pointer"
                    >
                      <Check className="w-3 h-3" /> Approve Override
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/admin/yield/snapshots/${s.id}/decision`, {
                          method: 'POST',
                          body: JSON.stringify({ decision: 'reject' }),
                        });
                        await loadYield();
                      }}
                      className="px-2.5 py-1 rounded border border-[#E2E0D6] text-red-700 flex items-center gap-1 cursor-pointer"
                    >
                      <X className="w-3 h-3" /> Reject
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Bulk Seasonal Room Rates CSV Export / Dry-Run Import */}
      <CsvBulkTool
        title="Seasonal & Date-Range Room Rates CSV Bulk Tool"
        subtitle="Export existing date-range tariffs, edit in Excel/Sheets, preview changes & guardrail warnings, and commit safely."
        exportEndpoint="/api/v1/admin/rates/overrides/csv"
        exportFilename="ananda-seasonal-rates.csv"
        importEndpoint="/api/v1/admin/rates/overrides/csv-import"
        sampleHint="room_type_id, start_date (YYYY-MM-DD), end_date (YYYY-MM-DD), rate_npr, label"
        onNotify={onNotify}
        onImported={() => {
          void loadYield();
          onRateMutated();
        }}
      />
    </div>
  );
};
