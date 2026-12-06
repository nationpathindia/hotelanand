import React, { useCallback, useEffect, useState } from 'react';
import { Download, Printer } from 'lucide-react';
import { apiRequest } from '../../lib/api';

interface ReportsResponse {
  range: { from: string; to: string };
  kpis: {
    daily_revenue_npr: number;
    room_revenue_npr: number;
    extras_revenue_npr: number;
    dining_revenue_npr: number;
    dining_orders_count: number;
    spa_revenue_npr?: number;
    spa_appointments_count?: number;
    event_revenue_npr?: number;
    event_bookings_count?: number;
    total_booked_npr: number;
    outstanding_payments_npr: number;
    occupancy_rate_percent: number;
    adr_npr: number;
    revpar_npr: number;
    arrivals_count: number;
    departures_count: number;
    cancellations_count: number;
    no_shows_count: number;
  };
  email_summary?: {
    sent: number;
    failed: number;
    awaiting_credentials: number;
    total: number;
  };
  daily_series: { day: string; collected_npr: number }[];
  by_source: { booking_source: string; bookings: number; revenue_npr: number }[];
  by_category: { id: string; code: string; name_json: string; bookings: number; nights_sold: number; revenue_npr: number }[];
  housekeeping_performance: { assigned_to: string; total_tasks: number; completed_tasks: number; open_tasks: number }[];
  maintenance_performance: { category: string; total_tickets: number; resolved_tickets: number; open_tickets: number }[];
}

export const ReportsAnalyticsPanel: React.FC<{ onNotify: (msg: string) => void }> = ({ onNotify }) => {
  const today = new Date().toISOString().slice(0, 10);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 86400000).toISOString().slice(0, 10);

  const [from, setFrom] = useState(thirtyDaysAgo);
  const [to, setTo] = useState(today);
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [loading, setLoading] = useState(false);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ReportsResponse>(
        `/api/v1/admin/reports?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`
      );
      setData(res);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load reports');
    } finally {
      setLoading(false);
    }
  }, [from, to, onNotify]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const exportCsv = () => {
    if (!data) return;
    const lines = [
      'Section,Label,Metric1,Metric2,Metric3',
      `KPI,Daily Revenue NPR,${data.kpis.daily_revenue_npr},,`,
      `KPI,Room Revenue NPR,${data.kpis.room_revenue_npr},,`,
      `KPI,Dining Revenue NPR,${data.kpis.dining_revenue_npr},${data.kpis.dining_orders_count} orders,`,
      `KPI,Spa & Yoga Revenue NPR,${data.kpis.spa_revenue_npr ?? 0},${data.kpis.spa_appointments_count ?? 0} sessions,`,
      `KPI,Event & Banquet Revenue NPR,${data.kpis.event_revenue_npr ?? 0},${data.kpis.event_bookings_count ?? 0} events,`,
      `KPI,Occupancy %,${data.kpis.occupancy_rate_percent},ADR ${data.kpis.adr_npr},RevPAR ${data.kpis.revpar_npr}`,
      `KPI,Outstanding Payments NPR,${data.kpis.outstanding_payments_npr},Cancellations ${data.kpis.cancellations_count},NoShows ${data.kpis.no_shows_count}`,
      ...data.by_source.map((s) => `Source,${s.booking_source},${s.bookings} bookings,NPR ${s.revenue_npr},`),
      ...data.by_category.map((c) => {
        const name = (JSON.parse(c.name_json || '{}') as { en?: string }).en || c.code;
        return `Category,${name},${c.bookings} bookings,${c.nights_sold} nights,NPR ${c.revenue_npr}`;
      }),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ananda-kpi-report-${from}-to-${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <label className="text-[#525C56]">
            From{' '}
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className="ml-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
          </label>
          <label className="text-[#525C56]">
            To{' '}
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className="ml-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
          </label>
          <button type="button" onClick={loadReports} className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
            {loading ? 'Refreshing...' : 'Apply Range'}
          </button>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!data}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
          <button
            type="button"
            onClick={exportCsv}
            disabled={!data}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Report CSV
          </button>
        </div>
      </div>

      {data && (
        <>
          <div className="grid grid-cols-2 md:grid-cols-5 gap-4">
            {[
              { label: 'Daily Collected Revenue', value: `NPR ${data.kpis.daily_revenue_npr.toLocaleString()}` },
              { label: 'Room Revenue (Period)', value: `NPR ${data.kpis.room_revenue_npr.toLocaleString()}` },
              { label: 'Parikar Dining Revenue', value: `NPR ${data.kpis.dining_revenue_npr.toLocaleString()} (${data.kpis.dining_orders_count})` },
              { label: 'Spa & Yoga Revenue', value: `NPR ${(data.kpis.spa_revenue_npr ?? 0).toLocaleString()} (${data.kpis.spa_appointments_count ?? 0})` },
              { label: 'Banquet & Event Revenue', value: `NPR ${(data.kpis.event_revenue_npr ?? 0).toLocaleString()} (${data.kpis.event_bookings_count ?? 0})` },
              { label: 'Occupancy / ADR / RevPAR', value: `${data.kpis.occupancy_rate_percent}% · ${data.kpis.adr_npr} · ${data.kpis.revpar_npr}` },
              { label: 'Period Arrivals', value: String(data.kpis.arrivals_count) },
              { label: 'Period Departures', value: String(data.kpis.departures_count) },
              { label: 'Outstanding Receivables', value: `NPR ${data.kpis.outstanding_payments_npr.toLocaleString()}` },
              { label: 'Email Queue (Sent/Await/Fail)', value: `${data.email_summary?.sent ?? 0} / ${data.email_summary?.awaiting_credentials ?? 0} / ${data.email_summary?.failed ?? 0}` },
            ].map((kpi) => (
              <div key={kpi.label} className="bg-white border border-[#E2E0D6] rounded-lg p-4">
                <div className="text-xs text-[#525C56]">{kpi.label}</div>
                <div className="text-base font-semibold font-mono tabular-nums text-[#18201B] mt-1">{kpi.value}</div>
              </div>
            ))}
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#18201B]">Bookings & Revenue by Source</h3>
              <div className="divide-y divide-[#E2E0D6] text-xs tabular-nums">
                {data.by_source.length === 0 ? (
                  <p className="text-[#525C56]">No bookings in selected date range.</p>
                ) : (
                  data.by_source.map((s) => (
                    <div key={s.booking_source} className="py-2.5 flex justify-between">
                      <span className="font-medium capitalize">{s.booking_source.replace('_', ' ')} ({s.bookings})</span>
                      <span className="font-mono">NPR {s.revenue_npr.toLocaleString()}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#18201B]">Performance by Room Category</h3>
              <div className="divide-y divide-[#E2E0D6] text-xs tabular-nums">
                {data.by_category.map((c) => {
                  const name = (JSON.parse(c.name_json || '{}') as { en?: string }).en || c.code;
                  return (
                    <div key={c.id} className="py-2.5 flex justify-between">
                      <span className="font-medium">{name} ({c.bookings} res · {c.nights_sold} nights)</span>
                      <span className="font-mono">NPR {c.revenue_npr.toLocaleString()}</span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#18201B]">Housekeeping Staff Throughput</h3>
              <div className="divide-y divide-[#E2E0D6] text-xs tabular-nums">
                {data.housekeeping_performance.map((hk) => (
                  <div key={hk.assigned_to} className="py-2 flex justify-between">
                    <span>{hk.assigned_to}</span>
                    <span className="font-mono">{hk.completed_tasks} ready / {hk.total_tasks} total ({hk.open_tasks} open)</span>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#18201B]">Maintenance Ticket Resolution</h3>
              <div className="divide-y divide-[#E2E0D6] text-xs tabular-nums">
                {data.maintenance_performance.length === 0 ? (
                  <p className="text-[#525C56]">No maintenance tickets logged.</p>
                ) : (
                  data.maintenance_performance.map((mt) => (
                    <div key={mt.category} className="py-2 flex justify-between">
                      <span>{mt.category}</span>
                      <span className="font-mono">{mt.resolved_tickets} resolved / {mt.total_tickets} total</span>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>

          {data.daily_series.length > 0 && (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <h3 className="text-sm font-semibold text-[#18201B]">Daily Payment Collection Ledger</h3>
              <div className="divide-y divide-[#E2E0D6] text-xs tabular-nums">
                {data.daily_series.map((d) => (
                  <div key={d.day} className="py-2 flex justify-between font-mono">
                    <span>{d.day}</span>
                    <span className="text-[#257521] font-semibold">NPR {d.collected_npr.toLocaleString()}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
};
