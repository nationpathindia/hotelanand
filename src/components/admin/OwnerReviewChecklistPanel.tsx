import React, { useCallback, useEffect, useState } from 'react';
import { CheckCircle2 } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { ChecklistPhase, OwnerReviewScreen } from '../../types/hospitality';

interface OwnerReviewChecklistPanelProps {
  phasesChecklist: ChecklistPhase[];
  onNotify: (msg: string) => void;
  onCreatedKey: (key: string) => void;
  createdApiKey: string | null;
}

export const OwnerReviewChecklistPanel: React.FC<OwnerReviewChecklistPanelProps> = ({
  phasesChecklist,
  onNotify,
  onCreatedKey,
  createdApiKey,
}) => {
  const [screens, setScreens] = useState<OwnerReviewScreen[]>([]);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});

  const loadChecklist = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: OwnerReviewScreen[] }>('/api/v1/admin/owner-review');
      setScreens(res.data);
      const map: Record<string, string> = {};
      for (const s of res.data) {
        map[s.screen_key] = s.owner_notes || '';
      }
      setNotesDraft(map);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load owner review checklist');
    }
  }, [onNotify]);

  useEffect(() => {
    loadChecklist();
  }, [loadChecklist]);

  const updateOwnerReview = async (screenKey: string, ownerStatus: OwnerReviewScreen['owner_status']) => {
    try {
      await apiRequest(`/api/v1/admin/owner-review/${encodeURIComponent(screenKey)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          owner_status: ownerStatus,
          owner_notes: notesDraft[screenKey] || '',
        }),
      });
      onNotify(`Saved owner review decision for ${screenKey}.`);
      loadChecklist();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed');
    }
  };

  return (
    <div className="space-y-6">
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h3 className="font-semibold text-base text-[#18201B]">Independent Booking Engine API & Partner Keys</h3>
          <p className="text-xs text-[#525C56] mt-0.5">
            OpenAPI 3.1 Spec:{' '}
            <a href="/api/v1/openapi.json" target="_blank" rel="noreferrer" className="font-mono text-[#1B6BB0] underline">
              /api/v1/openapi.json
            </a>{' '}
            · Sitemap:{' '}
            <a href="/sitemap.xml" target="_blank" rel="noreferrer" className="font-mono text-[#1B6BB0] underline">
              /sitemap.xml
            </a>
          </p>
        </div>
        <button
          type="button"
          onClick={async () => {
            const res = await apiRequest<{ key: string }>('/api/v1/admin/api-keys', {
              method: 'POST',
              body: JSON.stringify({ name: 'External Partner Booking Client' }),
            });
            onCreatedKey(res.key);
          }}
          className="px-4 py-2 text-xs font-medium rounded bg-[#1B6BB0] text-white hover:bg-[#124C80] cursor-pointer"
        >
          Generate Partner API Key
        </button>
      </div>

      {createdApiKey && (
        <div className="p-4 rounded-lg bg-[#EEF7EE] border border-[#38A333] text-xs">
          <strong>Copy Partner API Key Now (shown once):</strong> <span className="font-mono select-all">{createdApiKey}</span>
        </div>
      )}

      {/* 15-Screen Owner Visual Review Checklist */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
        <div className="p-5 border-b border-[#E2E0D6]">
          <h3 className="font-semibold text-base text-[#18201B]">Owner Visual Review & Hotel Verification Checklist ({screens.length} Screens)</h3>
          <p className="text-xs text-[#525C56] mt-1">
            All screens default to <span className="font-medium text-[#7A5412]">Owner Review Required</span> until inspected and confirmed by Hotel Ananda Pashupati management.
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56]">
              <tr>
                <th className="py-2.5 px-4">Screen / Module</th>
                <th className="py-2.5 px-4">Group</th>
                <th className="py-2.5 px-4">Dev / Test</th>
                <th className="py-2.5 px-4">Owner Review Status</th>
                <th className="py-2.5 px-4">Owner Notes</th>
                <th className="py-2.5 px-4 text-right">Save</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E0D6]">
              {screens.map((sc) => (
                <tr key={sc.screen_key} className="hover:bg-[#FAFAF7]">
                  <td className="py-2.5 px-4 font-medium text-[#18201B]">{sc.screen_name}</td>
                  <td className="py-2.5 px-4 text-[#525C56]">{sc.module_group}</td>
                  <td className="py-2.5 px-4 font-mono text-[#257521]">{sc.dev_status} · {sc.test_status}</td>
                  <td className="py-2.5 px-4">
                    <select
                      aria-label={`Owner review status for ${sc.screen_name}`}
                      value={sc.owner_status}
                      onChange={(e) => updateOwnerReview(sc.screen_key, e.target.value as OwnerReviewScreen['owner_status'])}
                      className={`px-2 py-1 border rounded text-xs font-medium ${
                        sc.owner_status === 'Approved'
                          ? 'border-[#38A333] bg-[#EEF7EE] text-[#257521]'
                          : sc.owner_status === 'Changes Requested'
                            ? 'border-red-300 bg-red-50 text-red-700'
                            : 'border-[#E2E0D6] bg-white text-[#7A5412]'
                      }`}
                    >
                      <option value="Owner Review Required">Owner Review Required</option>
                      <option value="Changes Requested">Changes Requested</option>
                      <option value="Approved">Approved</option>
                    </select>
                  </td>
                  <td className="py-2.5 px-4">
                    <input
                      type="text"
                      value={notesDraft[sc.screen_key] ?? ''}
                      onChange={(e) => setNotesDraft((prev) => ({ ...prev, [sc.screen_key]: e.target.value }))}
                      placeholder="Confirm tariffs, dimensions, photos..."
                      className="w-full min-w-[200px] px-2.5 py-1 border border-[#E2E0D6] rounded bg-white"
                    />
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => updateOwnerReview(sc.screen_key, sc.owner_status)}
                      className="px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      Save Note
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Platform Build Phases */}
      <div className="grid md:grid-cols-3 gap-4">
        {phasesChecklist.map((ph) => (
          <div key={ph.phase} className="bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-mono font-semibold text-[#1B6BB0]">{ph.phase}</span>
              <span className="text-[#257521] font-medium">{ph.status} · {ph.test_status}</span>
            </div>
            <h4 className="font-semibold text-sm text-[#18201B]">{ph.title}</h4>
            <div className="text-[11px] font-medium text-[#7A5412]">{ph.owner_review}</div>
            <ul className="space-y-1.5 text-xs text-[#525C56]">
              {ph.items.map((it) => (
                <li key={it.label} className="flex items-start gap-1.5">
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#38A333] shrink-0 mt-0.5" />
                  <span>{it.label}</span>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </div>
  );
};
