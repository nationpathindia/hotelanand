import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Globe,
  Monitor,
  RefreshCw,
  Search,
  Smartphone,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { SeoAuditReport, SeoConfigSettings } from '../../types/hospitality';

interface SeoRankCockpitPanelProps {
  onNotify: (msg: string) => void;
  onJumpToPagesSeo?: (slug: string) => void;
}

export const SeoRankCockpitPanel: React.FC<SeoRankCockpitPanelProps> = ({
  onNotify,
  onJumpToPagesSeo,
}) => {
  const [report, setReport] = useState<SeoAuditReport | null>(null);
  const [configDraft, setConfigDraft] = useState<SeoConfigSettings | null>(null);
  const [selectedSlug, setSelectedSlug] = useState<string>('home');
  const [serpMode, setSerpMode] = useState<'desktop' | 'mobile'>('desktop');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [fixingAlt, setFixingAlt] = useState(false);

  const loadAudit = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<SeoAuditReport>('/api/v1/admin/seo/audit');
      setReport(res);
      setConfigDraft(res.config);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load SEO audit.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    void loadAudit();
  }, [loadAudit]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!configDraft) return;
    setSaving(true);
    try {
      await apiRequest('/api/v1/admin/seo/settings', {
        method: 'POST',
        body: JSON.stringify(configDraft),
      });
      onNotify('Global SEO verification tags & social profile schema saved.');
      await loadAudit();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to save SEO settings');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoFixAlt = async () => {
    setFixingAlt(true);
    try {
      const res = await apiRequest<{ ok: boolean; fixed_count: number }>('/api/v1/admin/seo/auto-fix-alt', {
        method: 'POST',
      });
      onNotify(`Auto-generated keyword-rich alt texts for ${res.fixed_count} image(s).`);
      await loadAudit();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Alt text auto-fix failed');
    } finally {
      setFixingAlt(false);
    }
  };

  if (loading && !report) {
    return <div className="bg-white border border-[#E2E0D6] rounded-lg p-8 text-xs text-[#525C56]">Running live SEO &amp; Schema audit...</div>;
  }

  if (!report) return null;

  const activePage = report.pages.find((p) => p.slug === selectedSlug) || report.pages[0];
  const scoreColor =
    report.overall_score >= 85
      ? 'text-[#257521]'
      : report.overall_score >= 65
        ? 'text-amber-700'
        : 'text-red-700';

  const altCoverage =
    report.media_stats.total > 0
      ? Math.round(((report.media_stats.total - report.media_stats.missing_alt) / report.media_stats.total) * 100)
      : 100;

  return (
    <div className="space-y-6 text-xs">
      {/* Top Score & KPIs */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-1">
          <div className="text-[#525C56]">Sitewide SEO Health Score</div>
          <div className={`text-3xl font-bold font-mono tabular-nums ${scoreColor}`}>{report.overall_score} / 100</div>
          <div className="text-[11px] text-[#525C56]">SSR Meta + JSON-LD + Hreflang Active</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-1">
          <div className="text-[#525C56]">Published Indexable Pages</div>
          <div className="text-3xl font-bold font-mono tabular-nums text-[#18201B]">
            {report.published_pages} / {report.total_pages}
          </div>
          <div className="text-[11px] text-[#257521]">{report.pages_missing_meta} page(s) need meta tuning</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-[#525C56]">Image Alt Coverage</span>
            <span className="font-mono font-semibold text-[#18201B]">{altCoverage}%</span>
          </div>
          <div className="h-2 rounded-full bg-[#F3F1EA] overflow-hidden">
            <div className="h-full bg-[#38A333]" style={{ width: `${altCoverage}%` }} />
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[11px] text-[#525C56]">{report.media_stats.missing_alt} missing alt tag(s)</span>
            {report.media_stats.missing_alt > 0 && (
              <button
                type="button"
                disabled={fixingAlt}
                onClick={handleAutoFixAlt}
                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#38A333] text-white font-medium cursor-pointer"
              >
                <Wrench className="w-3 h-3" /> {fixingAlt ? 'Fixing...' : 'Auto-Fix All'}
              </button>
            )}
          </div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-2">
          <div className="text-[#525C56] font-medium">Live Crawler &amp; Google Booking Endpoints</div>
          <div className="space-y-1">
            <a
              href={report.sitemap_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] text-[#1B6BB0] hover:underline"
            >
              <span>/sitemap.xml (Dynamic + Images)</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href={report.robots_url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#FAFAF7] border border-[#E2E0D6] text-[#1B6BB0] hover:underline"
            >
              <span>/robots.txt</span>
              <ExternalLink className="w-3 h-3" />
            </a>
            <a
              href="/api/v1/google-hotels/feed.xml"
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between px-2.5 py-1.5 rounded bg-[#EEF7EE] border border-[#38A333]/35 text-[#257521] font-medium hover:underline"
            >
              <span>Google Hotels Free Booking XML</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {/* Google Search & Google Hotels Direct Booking Integration Card */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="text-xs font-semibold text-[#257521] flex items-center gap-1.5">
            <Globe className="w-4 h-4 text-[#38A333]" />
            Google Search / Maps Direct Booking &amp; Keyword Targeting Active
          </div>
          <p className="text-xs text-[#525C56] leading-relaxed">
            Schema.org <span className="font-mono text-[#18201B]">ReserveAction</span> and Google Hotel Center XML feed (<span className="font-mono text-[#1B6BB0]">/api/v1/google-hotels/feed.xml</span> + <span className="font-mono text-[#1B6BB0]">/api/v1/google-hotels/rates</span>) route guests directly from Google Search &amp; Maps to zero-commission official booking with prefilled dates &amp; guest counts, targeting high-intent queries like <strong className="text-[#18201B]">hotels in nepal</strong>, <strong className="text-[#18201B]">veg hotel in nepal</strong>, and <strong className="text-[#18201B]">pure vegetarian hotel near Pashupatinath Temple</strong>.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <a
            href="/api/v1/google-hotels/rates"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-md border border-[#E2E0D6] bg-[#FAFAF7] text-[#18201B] font-medium hover:bg-[#F3F1EA] inline-flex items-center gap-1.5"
          >
            Live JSON Rates <ExternalLink className="w-3 h-3" />
          </a>
          <a
            href="/booking?source=google_hotels&adults=2"
            target="_blank"
            rel="noopener noreferrer"
            className="px-3 py-1.5 rounded-md bg-[#38A333] text-white font-semibold hover:bg-[#257521] inline-flex items-center gap-1.5"
          >
            Test Google Direct Booking <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      </div>

      {/* Live Google SERP Preview + Meta Character Meters */}
      {activePage && (
        <div className="grid lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E2E0D6] pb-3">
              <div className="flex items-center gap-2">
                <Search className="w-4 h-4 text-[#1B6BB0]" />
                <h3 className="font-semibold text-sm text-[#18201B]">Live Google Search (SERP) Preview</h3>
              </div>
              <div className="flex items-center gap-2">
                <select
                  value={selectedSlug}
                  onChange={(e) => setSelectedSlug(e.target.value)}
                  className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                >
                  {report.pages.map((p) => (
                    <option key={p.slug} value={p.slug}>
                      {p.url} ({p.score}/100)
                    </option>
                  ))}
                </select>
                <div className="flex border border-[#E2E0D6] rounded overflow-hidden">
                  <button
                    type="button"
                    onClick={() => setSerpMode('desktop')}
                    className={`px-2 py-1 cursor-pointer ${serpMode === 'desktop' ? 'bg-[#18201B] text-white' : 'bg-white text-[#525C56]'}`}
                    title="Desktop SERP"
                  >
                    <Monitor className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setSerpMode('mobile')}
                    className={`px-2 py-1 cursor-pointer ${serpMode === 'mobile' ? 'bg-[#18201B] text-white' : 'bg-white text-[#525C56]'}`}
                    title="Mobile SERP"
                  >
                    <Smartphone className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            <div className={`p-4 rounded-lg border border-[#E2E0D6] bg-white space-y-1.5 ${serpMode === 'mobile' ? 'max-w-sm' : 'w-full'}`}>
              <div className="flex items-center gap-2 text-[11px] text-[#525C56]">
                <span className="w-5 h-5 rounded-full bg-[#EEF7EE] text-[#257521] flex items-center justify-center font-bold">A</span>
                <div>
                  <div className="font-medium text-[#18201B]">Hotel Ananda Pashupati</div>
                  <div className="text-[11px] text-[#525C56] truncate">https://hotelanand.com{activePage.url}</div>
                </div>
              </div>
              <div className="text-base sm:text-lg font-medium text-[#1A0DAB] leading-snug">
                {activePage.seo_title || 'Missing SEO Title'}
              </div>
              <p className="text-xs text-[#4D5156] leading-relaxed">
                {activePage.seo_description || 'Missing meta description — edit this page in Pages & SEO to boost search click-through rate.'}
              </p>
              <div className="pt-1 flex flex-wrap gap-2 text-[11px] text-[#257521]">
                <span>★★★★★ {report.review_count} verified stays</span>
                <span>· Pure Vegetarian</span>
                <span>· Pashupatinath 450m</span>
              </div>
            </div>

            {/* Character Length Meters */}
            <div className="grid sm:grid-cols-2 gap-4 pt-2">
              <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#525C56]">Title Length (Target 30–65 chars)</span>
                  <span className={`font-mono font-semibold ${activePage.title_length >= 30 && activePage.title_length <= 65 ? 'text-[#257521]' : 'text-amber-700'}`}>
                    {activePage.title_length} chars
                  </span>
                </div>
                <div className="h-1.5 rounded bg-[#E2E0D6] overflow-hidden">
                  <div
                    className={`h-full ${activePage.title_length >= 30 && activePage.title_length <= 65 ? 'bg-[#38A333]' : 'bg-amber-500'}`}
                    style={{ width: `${Math.min(100, Math.round((activePage.title_length / 65) * 100))}%` }}
                  />
                </div>
              </div>
              <div className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] space-y-1.5">
                <div className="flex justify-between">
                  <span className="text-[#525C56]">Description Length (Target 110–165 chars)</span>
                  <span className={`font-mono font-semibold ${activePage.description_length >= 110 && activePage.description_length <= 165 ? 'text-[#257521]' : 'text-amber-700'}`}>
                    {activePage.description_length} chars
                  </span>
                </div>
                <div className="h-1.5 rounded bg-[#E2E0D6] overflow-hidden">
                  <div
                    className={`h-full ${activePage.description_length >= 110 && activePage.description_length <= 165 ? 'bg-[#38A333]' : 'bg-amber-500'}`}
                    style={{ width: `${Math.min(100, Math.round((activePage.description_length / 165) * 100))}%` }}
                  />
                </div>
              </div>
            </div>

            {onJumpToPagesSeo && (
              <button
                type="button"
                onClick={() => onJumpToPagesSeo(activePage.slug)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#1B6BB0]/40 text-[#1B6BB0] hover:bg-[#EDF4FA] font-medium cursor-pointer"
              >
                <Sparkles className="w-3.5 h-3.5" /> Edit Title &amp; Meta Description for {activePage.url}
              </button>
            )}
          </div>

          {/* Global Search Console & Analytics Integration */}
          {configDraft && (
            <form onSubmit={handleSaveSettings} className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
                <h3 className="font-semibold text-sm text-[#18201B] flex items-center gap-1.5">
                  <Globe className="w-4 h-4 text-[#38A333]" /> Search Verification &amp; Schema Config
                </h3>
                <button
                  type="button"
                  onClick={loadAudit}
                  className="p-1.5 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                  title="Refresh Audit"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Canonical Production Domain URL</label>
                <input
                  value={configDraft.site_url}
                  onChange={(e) => setConfigDraft({ ...configDraft, site_url: e.target.value })}
                  placeholder="https://hotelanand.com"
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Default Social / OpenGraph Image Path</label>
                <input
                  value={configDraft.default_og_image}
                  onChange={(e) => setConfigDraft({ ...configDraft, default_og_image: e.target.value })}
                  placeholder="/assets/hotel/exterior/hero-facade-1.png"
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#525C56] mb-1">Google Search Console Token</label>
                  <input
                    value={configDraft.google_site_verification}
                    onChange={(e) => setConfigDraft({ ...configDraft, google_site_verification: e.target.value })}
                    placeholder="google-site-verification content"
                    className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Bing Webmaster Token</label>
                  <input
                    value={configDraft.bing_site_verification}
                    onChange={(e) => setConfigDraft({ ...configDraft, bing_site_verification: e.target.value })}
                    placeholder="msvalidate.01 content"
                    className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded font-mono"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[#525C56] mb-1">GA4 Measurement ID</label>
                  <input
                    value={configDraft.ga4_measurement_id}
                    onChange={(e) => setConfigDraft({ ...configDraft, ga4_measurement_id: e.target.value })}
                    placeholder="G-XXXXXXXXXX"
                    className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded font-mono"
                  />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Schema Price Range</label>
                  <input
                    value={configDraft.price_range}
                    onChange={(e) => setConfigDraft({ ...configDraft, price_range: e.target.value })}
                    placeholder="NPR 1,500 - NPR 12,000"
                    className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Official Facebook &amp; Instagram URLs (for Schema sameAs)</label>
                <div className="grid grid-cols-2 gap-2">
                  <input
                    value={configDraft.facebook_page_url}
                    onChange={(e) => setConfigDraft({ ...configDraft, facebook_page_url: e.target.value })}
                    placeholder="https://facebook.com/..."
                    className="px-2.5 py-2 border border-[#E2E0D6] rounded"
                  />
                  <input
                    value={configDraft.instagram_url}
                    onChange={(e) => setConfigDraft({ ...configDraft, instagram_url: e.target.value })}
                    placeholder="https://instagram.com/..."
                    className="px-2.5 py-2 border border-[#E2E0D6] rounded"
                  />
                </div>
              </div>
              <button
                type="submit"
                disabled={saving}
                className="w-full py-2.5 rounded-md bg-[#1B6BB0] hover:bg-[#124C80] text-white font-semibold cursor-pointer"
              >
                {saving ? 'Saving...' : 'Save Search & Schema Config'}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Page-by-Page Audit Checklist Table */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E2E0D6] flex flex-wrap items-center justify-between gap-2 bg-[#FAFAF7]">
          <h3 className="font-semibold text-sm text-[#18201B]">Page-by-Page SEO Readiness Matrix ({report.pages.length} Routes)</h3>
          <span className="text-[11px] text-[#525C56]">Click any row to preview SERP snippet above</span>
        </div>
        <div className="overflow-x-auto max-h-[380px]">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E2E0D6] text-[11px] text-[#525C56] bg-[#FAFAF7]">
                <th className="py-2.5 px-4">Route</th>
                <th className="py-2.5 px-3">Title Chars</th>
                <th className="py-2.5 px-3">Desc Chars</th>
                <th className="py-2.5 px-3">Schema &amp; Status</th>
                <th className="py-2.5 px-3">Issues / Action</th>
                <th className="py-2.5 px-4 text-right">Score</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E0D6]">
              {report.pages.map((p) => (
                <tr
                  key={p.slug}
                  onClick={() => setSelectedSlug(p.slug)}
                  className={`cursor-pointer hover:bg-[#FAFAF7] ${selectedSlug === p.slug ? 'bg-[#EDF4FA]/60' : ''}`}
                >
                  <td className="py-2.5 px-4 font-mono font-semibold text-[#18201B]">{p.url}</td>
                  <td className="py-2.5 px-3 font-mono">{p.title_length}</td>
                  <td className="py-2.5 px-3 font-mono">{p.description_length}</td>
                  <td className="py-2.5 px-3">
                    <span className={`px-2 py-0.5 rounded text-[10px] font-medium ${p.status === 'published' ? 'bg-[#EEF7EE] text-[#257521]' : 'bg-amber-50 text-amber-800'}`}>
                      {p.status} · JSON-LD
                    </span>
                  </td>
                  <td className="py-2.5 px-3 text-[#525C56]">
                    {p.issues.length === 0 ? (
                      <span className="inline-flex items-center gap-1 text-[#257521]">
                        <CheckCircle2 className="w-3.5 h-3.5" /> Ready to Rank
                      </span>
                    ) : (
                      p.issues.join(' · ')
                    )}
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono font-bold text-[#18201B]">{p.score}/100</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
