import type {
  RoomType,
  YieldGuardrail,
  YieldMatchedRuleSummary,
  YieldRule,
  YieldSimulationNight,
  YieldSnapshot,
} from '../src/types/hospitality.ts';
import { db } from './db.ts';

export function mapYieldRuleRow(row: Record<string, unknown>): YieldRule {
  return {
    id: Number(row.id),
    name: String(row.name || ''),
    rule_type: String(row.rule_type || 'occupancy') as YieldRule['rule_type'],
    room_type_id: row.room_type_id ? String(row.room_type_id) : null,
    adjustment_type: (row.adjustment_type === 'flat_npr' ? 'flat_npr' : 'percent'),
    adjustment_value: Number(row.adjustment_value || 0),
    min_occupancy_pct: row.min_occupancy_pct !== null && row.min_occupancy_pct !== undefined ? Number(row.min_occupancy_pct) : null,
    max_occupancy_pct: row.max_occupancy_pct !== null && row.max_occupancy_pct !== undefined ? Number(row.max_occupancy_pct) : null,
    min_lead_days: row.min_lead_days !== null && row.min_lead_days !== undefined ? Number(row.min_lead_days) : null,
    max_lead_days: row.max_lead_days !== null && row.max_lead_days !== undefined ? Number(row.max_lead_days) : null,
    min_nights: row.min_nights !== null && row.min_nights !== undefined ? Number(row.min_nights) : null,
    days_of_week: String(row.days_of_week || ''),
    start_date: String(row.start_date || ''),
    end_date: String(row.end_date || ''),
    stack_mode: (['stack', 'highest_priority', 'exclusive'].includes(String(row.stack_mode))
      ? String(row.stack_mode)
      : 'stack') as YieldRule['stack_mode'],
    priority: Number(row.priority || 10),
    requires_approval: Boolean(row.requires_approval),
    active: Boolean(row.active),
    badge_text: String(row.badge_text || ''),
    updated_by: String(row.updated_by || 'system'),
    updated_at: String(row.updated_at || ''),
  };
}

export function mapYieldGuardrailRow(row: Record<string, unknown>): YieldGuardrail {
  return {
    room_type_id: String(row.room_type_id),
    room_type_name: row.room_type_name ? String(row.room_type_name) : undefined,
    base_rate_npr: row.base_rate_npr !== undefined ? Number(row.base_rate_npr) : undefined,
    dynamic_pricing_enabled: Boolean(row.dynamic_pricing_enabled),
    min_rate_npr: Number(row.min_rate_npr),
    max_rate_npr: Number(row.max_rate_npr),
    max_discount_percent: Number(row.max_discount_percent ?? 25),
    max_surge_percent: Number(row.max_surge_percent ?? 40),
    auto_apply_threshold_percent: Number(row.auto_apply_threshold_percent ?? 20),
    updated_by: String(row.updated_by || 'system'),
    updated_at: String(row.updated_at || ''),
  };
}

export function mapYieldSnapshotRow(row: Record<string, unknown>): YieldSnapshot {
  let appliedRules: YieldMatchedRuleSummary[] = [];
  try {
    const parsed = JSON.parse(String(row.applied_rules_json || '[]'));
    if (Array.isArray(parsed)) appliedRules = parsed;
  } catch {
    appliedRules = [];
  }
  return {
    id: Number(row.id),
    room_type_id: String(row.room_type_id),
    room_type_name: row.room_type_name ? String(row.room_type_name) : undefined,
    target_date: String(row.target_date),
    base_rate_npr: Number(row.base_rate_npr),
    computed_rate_npr: Number(row.computed_rate_npr),
    occupancy_percent: Number(row.occupancy_percent),
    applied_rules: appliedRules,
    status: (['applied', 'pending_approval', 'approved', 'rejected'].includes(String(row.status))
      ? String(row.status)
      : 'applied') as YieldSnapshot['status'],
    acted_by: String(row.acted_by || 'yield_engine'),
    created_at: String(row.created_at || ''),
  };
}

export function getRoomTypeOccupancyForDate(roomTypeId: string, dateStr: string): {
  operationalRooms: number;
  bookedRooms: number;
  occupancyPercent: number;
} {
  const opRow = db.prepare(`
    SELECT COUNT(*) as c FROM rooms
    WHERE room_type_id = ? AND is_blocked = 0 AND status NOT IN ('out_of_service', 'maintenance')
  `).get(roomTypeId) as { c: number };
  const operationalRooms = Math.max(0, Number(opRow?.c || 0));
  if (operationalRooms === 0) {
    return { operationalRooms: 0, bookedRooms: 0, occupancyPercent: 100 };
  }

  const nextDay = new Date(new Date(`${dateStr}T00:00:00Z`).getTime() + 86400000).toISOString().slice(0, 10);
  const resRow = db.prepare(`
    SELECT COALESCE(SUM(rooms_count), 0) as booked
    FROM reservations
    WHERE room_type_id = ?
      AND status IN ('pending', 'tentative', 'confirmed', 'checked_in')
      AND check_in < ?
      AND check_out > ?
  `).get(roomTypeId, nextDay, dateStr) as { booked: number };

  const bookedRooms = Math.min(operationalRooms, Math.max(0, Number(resRow?.booked || 0)));
  const occupancyPercent = Math.round((bookedRooms / operationalRooms) * 100);
  return { operationalRooms, bookedRooms, occupancyPercent };
}

export function getManualOverrideForDate(
  roomTypeId: string,
  dateStr: string
): { override_rate_npr: number; label: string } | null {
  const overrides = db.prepare(`
    SELECT override_rate_npr, label, is_weekend_only
    FROM rate_overrides
    WHERE room_type_id = ? AND start_date <= ? AND end_date >= ?
    ORDER BY id DESC
  `).all(roomTypeId, dateStr, dateStr) as { override_rate_npr: number; label: string; is_weekend_only: number }[];

  const day = new Date(`${dateStr}T00:00:00Z`).getUTCDay();
  const isWeekend = day === 5 || day === 6;

  for (const ov of overrides) {
    if (!ov.is_weekend_only || isWeekend) {
      return { override_rate_npr: Number(ov.override_rate_npr), label: String(ov.label || 'Override') };
    }
  }
  return null;
}

export function evaluateDynamicRateForDate(opts: {
  roomType: Pick<RoomType, 'id' | 'base_rate_npr'>;
  dateStr: string;
  stayNights?: number;
  checkInDateStr?: string;
  simulatedOccupancyPct?: number;
}): {
  date: string;
  base_rate_npr: number;
  effective_rate_npr: number;
  occupancy_percent: number;
  adjustment_percent: number;
  guardrail_clamped: boolean;
  manual_override_label: string | null;
  matched_rules: YieldMatchedRuleSummary[];
  badges: string[];
  requires_approval_triggered: boolean;
} {
  const baseRate = Number(opts.roomType.base_rate_npr || 0);
  const manualOv = getManualOverrideForDate(opts.roomType.id, opts.dateStr);
  const occStats = getRoomTypeOccupancyForDate(opts.roomType.id, opts.dateStr);
  const occupancyPct =
    opts.simulatedOccupancyPct !== undefined
      ? Math.max(0, Math.min(100, Number(opts.simulatedOccupancyPct)))
      : occStats.occupancyPercent;

  // Manual override always anchors the starting tariff cleanly
  const anchorRate = manualOv ? manualOv.override_rate_npr : baseRate;

  const grRow = db.prepare(`SELECT * FROM yield_guardrails WHERE room_type_id = ?`).get(opts.roomType.id) as
    | Record<string, unknown>
    | undefined;
  const guardrail: YieldGuardrail = grRow
    ? mapYieldGuardrailRow(grRow)
    : {
        room_type_id: opts.roomType.id,
        dynamic_pricing_enabled: true,
        min_rate_npr: Math.max(500, Math.round(baseRate * 0.75)),
        max_rate_npr: Math.round(baseRate * 1.45),
        max_discount_percent: 25,
        max_surge_percent: 40,
        auto_apply_threshold_percent: 20,
        updated_by: 'system',
        updated_at: '',
      };

  // Explicit manual override or disabled dynamic pricing skips automated fluctuation
  if (manualOv || !guardrail.dynamic_pricing_enabled) {
    return {
      date: opts.dateStr,
      base_rate_npr: baseRate,
      effective_rate_npr: Math.round(anchorRate),
      occupancy_percent: occupancyPct,
      adjustment_percent: baseRate > 0 ? Math.round(((anchorRate - baseRate) / baseRate) * 100) : 0,
      guardrail_clamped: false,
      manual_override_label: manualOv ? manualOv.label : null,
      matched_rules: [],
      badges: manualOv ? [manualOv.label] : [],
      requires_approval_triggered: false,
    };
  }

  const todayStr = new Date().toISOString().slice(0, 10);
  const leadOrigin = opts.checkInDateStr || opts.dateStr;
  const leadDays = Math.max(
    0,
    Math.round(
      (new Date(`${leadOrigin}T00:00:00Z`).getTime() - new Date(`${todayStr}T00:00:00Z`).getTime()) / 86400000
    )
  );
  const stayNights = Math.max(1, Number(opts.stayNights || 1));
  const dayOfWeek = new Date(`${opts.dateStr}T00:00:00Z`).getUTCDay();

  const ruleRows = db
    .prepare(`
      SELECT * FROM yield_rules
      WHERE active = 1 AND (room_type_id IS NULL OR room_type_id = ?)
      ORDER BY priority DESC, id ASC
    `)
    .all(opts.roomType.id) as Record<string, unknown>[];
  const rules = ruleRows.map(mapYieldRuleRow);

  const matched: YieldMatchedRuleSummary[] = [];
  let exclusiveHit = false;
  let requiresApproval = false;

  for (const r of rules) {
    if (exclusiveHit) break;

    if (r.start_date && opts.dateStr < r.start_date) continue;
    if (r.end_date && opts.dateStr > r.end_date) continue;

    if (r.min_occupancy_pct !== null && occupancyPct < r.min_occupancy_pct) continue;
    if (r.max_occupancy_pct !== null && occupancyPct > r.max_occupancy_pct) continue;

    if (r.min_lead_days !== null && leadDays < r.min_lead_days) continue;
    if (r.max_lead_days !== null && leadDays > r.max_lead_days) continue;

    if (r.min_nights !== null && stayNights < r.min_nights) continue;

    if (r.days_of_week.trim()) {
      const allowedDays = r.days_of_week
        .split(',')
        .map((s) => Number(s.trim()))
        .filter((n) => !Number.isNaN(n));
      if (allowedDays.length > 0 && !allowedDays.includes(dayOfWeek)) continue;
    }

    const deltaNpr =
      r.adjustment_type === 'flat_npr'
        ? Math.round(r.adjustment_value)
        : Math.round(anchorRate * (r.adjustment_value / 100));

    matched.push({
      id: r.id,
      name: r.name,
      rule_type: r.rule_type,
      adjustment_type: r.adjustment_type,
      adjustment_value: r.adjustment_value,
      delta_npr: deltaNpr,
      badge_text: r.badge_text,
    });

    if (r.requires_approval) {
      requiresApproval = true;
    }
    if (r.stack_mode === 'exclusive') {
      exclusiveHit = true;
    } else if (r.stack_mode === 'highest_priority' && matched.length === 1) {
      exclusiveHit = true;
    }
  }

  const rawDelta = matched.reduce((sum, m) => sum + m.delta_npr, 0);
  const rawRate = anchorRate + rawDelta;

  const pctMinAllowed = anchorRate * (1 - guardrail.max_discount_percent / 100);
  const pctMaxAllowed = anchorRate * (1 + guardrail.max_surge_percent / 100);
  const effectiveFloor = Math.max(guardrail.min_rate_npr, pctMinAllowed);
  const effectiveCeiling = Math.min(guardrail.max_rate_npr, pctMaxAllowed);

  const clampedRate = Math.min(Math.max(rawRate, effectiveFloor), Math.max(effectiveFloor, effectiveCeiling));
  // Round to nearest NPR 10 for clean hotel tariffs
  const finalRate = Math.max(500, Math.round(clampedRate / 10) * 10);
  const guardrailClamped = Math.abs(finalRate - Math.round(rawRate)) >= 10;
  const adjPct = anchorRate > 0 ? Math.round(((finalRate - anchorRate) / anchorRate) * 100) : 0;

  if (Math.abs(adjPct) > guardrail.auto_apply_threshold_percent) {
    requiresApproval = true;
  }

  const badges = Array.from(new Set(matched.map((m) => m.badge_text).filter(Boolean)));

  return {
    date: opts.dateStr,
    base_rate_npr: baseRate,
    effective_rate_npr: finalRate,
    occupancy_percent: occupancyPct,
    adjustment_percent: adjPct,
    guardrail_clamped: guardrailClamped,
    manual_override_label: null,
    matched_rules: matched,
    badges,
    requires_approval_triggered: requiresApproval,
  };
}

export function simulateDynamicPricing(opts: {
  roomTypeId: string;
  checkIn: string;
  nights: number;
  simulatedOccupancyPct?: number;
}): {
  room_type: { id: string; name: string; base_rate_npr: number };
  nights: YieldSimulationNight[];
  average_rate_npr: number;
} | null {
  const row = db.prepare(`SELECT id, name_json, base_rate_npr FROM room_types WHERE id = ?`).get(opts.roomTypeId) as
    | { id: string; name_json: string; base_rate_npr: number }
    | undefined;
  if (!row) return null;

  let roomName = row.id;
  try {
    roomName = (JSON.parse(row.name_json) as Record<string, string>).en || row.id;
  } catch {
    roomName = row.id;
  }

  const nightsCount = Math.max(1, Math.min(30, Number(opts.nights || 1)));
  const startMs = new Date(`${opts.checkIn}T00:00:00Z`).getTime();
  const nights: YieldSimulationNight[] = [];

  for (let i = 0; i < nightsCount; i++) {
    const dStr = new Date(startMs + i * 86400000).toISOString().slice(0, 10);
    const ev = evaluateDynamicRateForDate({
      roomType: { id: row.id, base_rate_npr: Number(row.base_rate_npr) },
      dateStr: dStr,
      stayNights: nightsCount,
      checkInDateStr: opts.checkIn,
      simulatedOccupancyPct: opts.simulatedOccupancyPct,
    });
    nights.push({
      date: ev.date,
      occupancy_percent: ev.occupancy_percent,
      base_rate_npr: ev.base_rate_npr,
      effective_rate_npr: ev.effective_rate_npr,
      adjustment_percent: ev.adjustment_percent,
      guardrail_clamped: ev.guardrail_clamped,
      manual_override_label: ev.manual_override_label,
      matched_rules: ev.matched_rules,
      badges: ev.badges,
    });
  }

  const avg = Math.round(nights.reduce((s, n) => s + n.effective_rate_npr, 0) / nights.length);
  return {
    room_type: { id: row.id, name: roomName, base_rate_npr: Number(row.base_rate_npr) },
    nights,
    average_rate_npr: avg,
  };
}

export function runDynamicYieldSweep(opts: {
  lookaheadDays?: number;
  executedBy?: string;
  requireApprovalAboveThreshold?: boolean;
}): {
  evaluated_pairs: number;
  adjusted_count: number;
  pending_approval_count: number;
  summary: string;
} {
  const days = Math.max(1, Math.min(30, Number(opts.lookaheadDays || 14)));
  const actor = opts.executedBy || 'yield_engine';
  const requireApproval = opts.requireApprovalAboveThreshold !== false;

  const rts = db.prepare(`SELECT id, base_rate_npr FROM room_types ORDER BY sort_order ASC`).all() as {
    id: string;
    base_rate_npr: number;
  }[];

  const todayMs = new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00Z`).getTime();
  let evaluatedPairs = 0;
  let adjustedCount = 0;
  let pendingApprovalCount = 0;

  const insertSnap = db.prepare(`
    INSERT INTO yield_rate_snapshots (
      room_type_id, target_date, base_rate_npr, computed_rate_npr, occupancy_percent, applied_rules_json, status, acted_by
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const tx = db.transaction(() => {
    // Keep only recent snapshot history and refresh upcoming lookahead snapshots cleanly
    for (const rt of rts) {
      for (let i = 0; i < days; i++) {
        const dStr = new Date(todayMs + i * 86400000).toISOString().slice(0, 10);
        const ev = evaluateDynamicRateForDate({
          roomType: { id: rt.id, base_rate_npr: Number(rt.base_rate_npr) },
          dateStr: dStr,
          stayNights: 1,
          checkInDateStr: dStr,
        });
        evaluatedPairs += 1;

        if (ev.effective_rate_npr !== ev.base_rate_npr || ev.matched_rules.length > 0) {
          adjustedCount += 1;
          const existingSame = db.prepare(`
            SELECT id, computed_rate_npr, status FROM yield_rate_snapshots
            WHERE room_type_id = ? AND target_date = ?
            ORDER BY id DESC LIMIT 1
          `).get(rt.id, dStr) as { id: number; computed_rate_npr: number; status: string } | undefined;

          const status = requireApproval && ev.requires_approval_triggered ? 'pending_approval' : 'applied';
          if (status === 'pending_approval') pendingApprovalCount += 1;

          if (!existingSame || existingSame.computed_rate_npr !== ev.effective_rate_npr) {
            insertSnap.run(
              rt.id,
              dStr,
              ev.base_rate_npr,
              ev.effective_rate_npr,
              ev.occupancy_percent,
              JSON.stringify(ev.matched_rules),
              status,
              actor
            );
          }
        }
      }
    }
  });
  tx.immediate();

  const summary = `Evaluated ${evaluatedPairs} room-night tariffs across ${days} days: ${adjustedCount} dynamic adjustment(s), ${pendingApprovalCount} awaiting review.`;
  return {
    evaluated_pairs: evaluatedPairs,
    adjusted_count: adjustedCount,
    pending_approval_count: pendingApprovalCount,
    summary,
  };
}
