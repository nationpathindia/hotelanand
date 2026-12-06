import React, { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  EyeOff,
  Mail,
  MessageSquareReply,
  Plus,
  Send,
  ShieldCheck,
  Star,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { GuestReview, ReviewSummary, RoomType } from '../../types/hospitality';

interface GuestReviewsPanelProps {
  roomTypes: RoomType[];
  onNotify: (msg: string) => void;
  onRefreshPublicData?: () => void;
}

interface EligibleCheckout {
  id: number;
  reference: string;
  check_in: string;
  check_out: string;
  guest_name: string;
  guest_email: string;
  room_type_name_json: string;
  invite_sent: boolean;
}

export const GuestReviewsPanel: React.FC<GuestReviewsPanelProps> = ({
  roomTypes,
  onNotify,
  onRefreshPublicData,
}) => {
  const [reviews, setReviews] = useState<GuestReview[]>([]);
  const [summary, setSummary] = useState<ReviewSummary | null>(null);
  const [eligibleCheckouts, setEligibleCheckouts] = useState<EligibleCheckout[]>([]);
  const [filterStatus, setFilterStatus] = useState<'all' | 'pending' | 'published' | 'hidden'>('all');
  const [loading, setLoading] = useState(true);

  const [replyDrafts, setReplyDrafts] = useState<Record<number, string>>({});
  const [notifyGuestMap, setNotifyGuestMap] = useState<Record<number, boolean>>({});
  const [showAddForm, setShowAddForm] = useState(false);

  // Staff external / guestbook review entry
  const [newGuestName, setNewGuestName] = useState('');
  const [newOrigin, setNewOrigin] = useState('Guestbook / Direct');
  const [newRoomType, setNewRoomType] = useState('');
  const [newRating, setNewRating] = useState(5);
  const [newTitle, setNewTitle] = useState('');
  const [newComment, setNewComment] = useState('');
  const [newReply, setNewReply] = useState('');
  const [newFeatured, setNewFeatured] = useState(true);

  const loadReviews = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        data: GuestReview[];
        summary: ReviewSummary;
        eligible_checkouts: EligibleCheckout[];
      }>(`/api/v1/admin/reviews?status=${encodeURIComponent(filterStatus)}`);
      setReviews(res.data || []);
      setSummary(res.summary || null);
      setEligibleCheckouts(res.eligible_checkouts || []);
      const drafts: Record<number, string> = {};
      for (const r of res.data || []) {
        drafts[r.id] = r.staff_reply || '';
      }
      setReplyDrafts(drafts);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load guest reviews');
    } finally {
      setLoading(false);
    }
  }, [filterStatus, onNotify]);

  useEffect(() => {
    void loadReviews();
  }, [loadReviews]);

  const moderateReview = async (
    id: number,
    patch: { status?: 'pending' | 'published' | 'hidden'; featured?: boolean; verified_stay?: boolean; staff_reply?: string; notify_guest?: boolean },
    msg: string
  ) => {
    try {
      await apiRequest(`/api/v1/admin/reviews/${id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      onNotify(msg);
      await loadReviews();
      onRefreshPublicData?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to update review');
    }
  };

  const deleteReview = async (id: number) => {
    try {
      await apiRequest(`/api/v1/admin/reviews/${id}`, { method: 'DELETE' });
      onNotify('Review deleted.');
      await loadReviews();
      onRefreshPublicData?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const sendReviewInvite = async (reservationId: number, reference: string) => {
    try {
      const out = await apiRequest<{ sent: boolean; deduplicated?: boolean; reason?: string }>(
        `/api/v1/admin/reviews/invite/${reservationId}`,
        { method: 'POST' }
      );
      if (out.sent) {
        onNotify(`Verified review link queued for ${reference}.`);
      } else {
        onNotify(out.deduplicated ? `Review invite already sent for ${reference}.` : out.reason || 'Skipped');
      }
      await loadReviews();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Invite failed');
    }
  };

  const handleCreateStaffReview = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/admin/reviews', {
        method: 'POST',
        body: JSON.stringify({
          guest_name: newGuestName,
          origin: newOrigin,
          room_type_id: newRoomType,
          rating_overall: newRating,
          title: newTitle,
          comment: newComment,
          staff_reply: newReply,
          featured: newFeatured,
          verified_stay: true,
          status: 'published',
        }),
      });
      setShowAddForm(false);
      setNewGuestName('');
      setNewTitle('');
      setNewComment('');
      setNewReply('');
      onNotify('Verified guestbook / external review published.');
      await loadReviews();
      onRefreshPublicData?.();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Failed to create review');
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4">
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Average Score</div>
          <div className="text-2xl font-semibold font-mono text-[#18201B] mt-1 flex items-center gap-1.5">
            <span>{(summary?.average_rating ?? 5).toFixed(2)}</span>
            <Star className="w-5 h-5 fill-amber-500 text-amber-500" />
          </div>
          <div className="text-[11px] text-[#525C56] mt-1">Across published reviews</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Published Reviews</div>
          <div className="text-2xl font-semibold font-mono text-[#257521] mt-1">{summary?.total_published ?? 0}</div>
          <div className="text-[11px] text-[#525C56] mt-1">{summary?.verified_count ?? 0} verified stays</div>
        </div>
        <div className={`border rounded-lg p-4 ${(summary?.total_pending ?? 0) > 0 ? 'bg-amber-50 border-amber-300' : 'bg-white border-[#E2E0D6]'}`}>
          <div className="text-xs text-[#525C56]">Pending Moderation</div>
          <div className="text-2xl font-semibold font-mono text-[#18201B] mt-1">{summary?.total_pending ?? 0}</div>
          <div className="text-[11px] text-[#525C56] mt-1">Requires staff approval</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
          <div className="text-xs text-[#525C56]">Staff &amp; Dining Avg</div>
          <div className="text-lg font-semibold font-mono text-[#1B6BB0] mt-1">
            {summary?.category_averages.staff?.toFixed(1) ?? '5.0'} · {summary?.category_averages.dining?.toFixed(1) ?? '5.0'}
          </div>
          <div className="text-[11px] text-[#525C56] mt-1">Hospitality · Parikar Veg</div>
        </div>
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-col justify-between">
          <div className="text-xs text-[#525C56]">Guestbook / OTA Entry</div>
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="mt-2 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddForm ? 'Close Form' : 'Log Verified Review'}
          </button>
        </div>
      </div>

      {/* Add External / Guestbook Review Form */}
      {showAddForm && (
        <form onSubmit={handleCreateStaffReview} className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
          <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
            <h3 className="text-sm font-semibold text-[#18201B]">Log Verified Guestbook / OTA / Direct Review</h3>
            <span className="text-[11px] text-[#525C56]">Publishes immediately to Public Reviews &amp; Homepage</span>
          </div>
          <div className="grid sm:grid-cols-4 gap-3 text-xs">
            <input required placeholder="Guest Name *" value={newGuestName} onChange={(e) => setNewGuestName(e.target.value)} className="px-3 py-2 border border-[#E2E0D6] rounded" />
            <input placeholder="Origin / Channel (e.g. Google Review)" value={newOrigin} onChange={(e) => setNewOrigin(e.target.value)} className="px-3 py-2 border border-[#E2E0D6] rounded" />
            <select value={newRoomType} onChange={(e) => setNewRoomType(e.target.value)} className="px-3 py-2 border border-[#E2E0D6] rounded">
              <option value="">General Hotel Stay</option>
              {roomTypes.map((rt) => (
                <option key={rt.id} value={rt.id}>{rt.name.en}</option>
              ))}
            </select>
            <select value={newRating} onChange={(e) => setNewRating(Number(e.target.value))} className="px-3 py-2 border border-[#E2E0D6] rounded">
              {[5, 4, 3, 2, 1].map((s) => (
                <option key={s} value={s}>{s} Stars</option>
              ))}
            </select>
          </div>
          <div className="grid sm:grid-cols-2 gap-3 text-xs">
            <input placeholder="Headline (Optional)" value={newTitle} onChange={(e) => setNewTitle(e.target.value)} className="px-3 py-2 border border-[#E2E0D6] rounded" />
            <label className="flex items-center gap-2 px-3 py-2 border border-[#E2E0D6] rounded bg-[#FAFAF7] cursor-pointer">
              <input type="checkbox" checked={newFeatured} onChange={(e) => setNewFeatured(e.target.checked)} />
              <span>Feature on Homepage Testimonials</span>
            </label>
          </div>
          <textarea required rows={2} placeholder="Guest review text..." value={newComment} onChange={(e) => setNewComment(e.target.value)} className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
          <textarea rows={2} placeholder="Official Management Reply (optional)..." value={newReply} onChange={(e) => setNewReply(e.target.value)} className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setShowAddForm(false)} className="px-3 py-1.5 text-xs border border-[#E2E0D6] rounded cursor-pointer">Cancel</button>
            <button type="submit" className="px-4 py-1.5 text-xs font-medium bg-[#38A333] text-white rounded hover:bg-[#257521] cursor-pointer">Publish Review</button>
          </div>
        </form>
      )}

      <div className="grid lg:grid-cols-12 gap-6 items-start">
        {/* Left: Moderation & Replies Queue */}
        <div className="lg:col-span-8 space-y-4">
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-base font-semibold text-[#18201B]">Guest Reviews Moderation &amp; Replies ({reviews.length})</h2>
            <div className="flex flex-wrap gap-1.5 text-xs">
              {(['all', 'pending', 'published', 'hidden'] as const).map((st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setFilterStatus(st)}
                  className={`px-3 py-1.5 rounded border capitalize cursor-pointer ${
                    filterStatus === st ? 'bg-[#18201B] text-white border-[#18201B]' : 'bg-[#FAFAF7] text-[#525C56] border-[#E2E0D6]'
                  }`}
                >
                  {st}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 text-xs text-[#525C56]">Loading reviews...</div>
          ) : reviews.length === 0 ? (
            <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 text-xs text-[#525C56]">No reviews match the selected filter.</div>
          ) : (
            <div className="space-y-4">
              {reviews.map((rev) => (
                <div key={rev.id} className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-[#E2E0D6] pb-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <div className="flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <Star
                              key={star}
                              className={`w-3.5 h-3.5 ${star <= rev.rating_overall ? 'fill-amber-500 text-amber-500' : 'text-gray-300'}`}
                            />
                          ))}
                        </div>
                        <span className="text-sm font-semibold text-[#18201B]">{rev.guest_name}</span>
                        {rev.verified_stay && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#257521] bg-[#EEF7EE] px-2 py-0.5 rounded">
                            <ShieldCheck className="w-3 h-3" /> Verified Stay
                          </span>
                        )}
                        <span className={`text-[11px] font-mono px-2 py-0.5 rounded capitalize ${
                          rev.status === 'published'
                            ? 'bg-[#EEF7EE] text-[#257521]'
                            : rev.status === 'pending'
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-gray-100 text-gray-600'
                        }`}>
                          {rev.status}
                        </span>
                        {rev.featured && (
                          <span className="text-[11px] font-medium bg-[#EDF4FA] text-[#1B6BB0] px-2 py-0.5 rounded">
                            Featured on Home
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-[#525C56] mt-1 font-mono">
                        {rev.origin} · Source: {rev.source}
                        {rev.booking_reference ? ` · Ref: ${rev.booking_reference}` : ''}
                        {rev.room_type_name ? ` · ${rev.room_type_name}` : ''}
                        {rev.guest_email ? ` · ${rev.guest_email}` : ''}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      {rev.status !== 'published' && (
                        <button
                          type="button"
                          onClick={() => moderateReview(rev.id, { status: 'published' }, 'Review approved and published.')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#38A333] text-white cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" /> Publish
                        </button>
                      )}
                      {rev.status === 'published' ? (
                        <button
                          type="button"
                          onClick={() => moderateReview(rev.id, { status: 'hidden' }, 'Review hidden from public site.')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                        >
                          <EyeOff className="w-3.5 h-3.5" /> Hide
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => moderateReview(rev.id, { status: 'published' }, 'Review published.')}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                        >
                          <Eye className="w-3.5 h-3.5" /> Show
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => moderateReview(rev.id, { featured: !rev.featured }, rev.featured ? 'Removed from homepage.' : 'Featured on homepage.')}
                        className={`px-2.5 py-1 rounded border cursor-pointer ${
                          rev.featured ? 'border-[#1B6BB0] bg-[#EDF4FA] text-[#1B6BB0]' : 'border-[#E2E0D6]'
                        }`}
                      >
                        {rev.featured ? '★ Featured' : '☆ Feature'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteReview(rev.id)}
                        className="p-1.5 rounded border border-red-200 text-red-700 hover:bg-red-50 cursor-pointer"
                        title="Delete review"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {rev.title && <div className="text-sm font-semibold text-[#18201B]">{rev.title}</div>}
                  <p className="text-xs text-[#334139] leading-relaxed">“{rev.comment}”</p>
                  <div className="flex flex-wrap gap-3 text-[11px] text-[#525C56] font-mono">
                    <span>Cleanliness: {rev.rating_cleanliness}/5</span>
                    <span>Staff: {rev.rating_staff}/5</span>
                    <span>Dining: {rev.rating_dining}/5</span>
                    <span>Location: {rev.rating_location}/5</span>
                  </div>

                  {/* Inline Management Reply Editor */}
                  <div className="pt-3 border-t border-[#E2E0D6] space-y-2 bg-[#FAFAF7] p-3 rounded">
                    <div className="flex items-center justify-between text-[11px] font-medium text-[#18201B]">
                      <span className="inline-flex items-center gap-1.5">
                        <MessageSquareReply className="w-3.5 h-3.5 text-[#1B6BB0]" />
                        Official Management Reply {rev.replied_by ? `(by ${rev.replied_by})` : ''}
                      </span>
                      {rev.guest_email && (
                        <label className="inline-flex items-center gap-1.5 text-[#525C56] cursor-pointer">
                          <input
                            type="checkbox"
                            checked={notifyGuestMap[rev.id] ?? true}
                            onChange={(e) => setNotifyGuestMap((p) => ({ ...p, [rev.id]: e.target.checked }))}
                          />
                          <span>Email reply to guest</span>
                        </label>
                      )}
                    </div>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <textarea
                        rows={2}
                        value={replyDrafts[rev.id] ?? ''}
                        onChange={(e) => setReplyDrafts((p) => ({ ...p, [rev.id]: e.target.value }))}
                        placeholder="Write a warm, personalized hotel management response..."
                        className="flex-1 px-2.5 py-1.5 text-xs bg-white border border-[#E2E0D6] rounded"
                      />
                      <button
                        type="button"
                        onClick={() =>
                          moderateReview(
                            rev.id,
                            {
                              staff_reply: replyDrafts[rev.id] ?? '',
                              notify_guest: notifyGuestMap[rev.id] ?? true,
                            },
                            'Management response saved.'
                          )
                        }
                        className="px-3 py-1.5 text-xs font-medium rounded bg-[#1B6BB0] text-white hover:bg-[#124C80] self-end cursor-pointer whitespace-nowrap"
                      >
                        Save Reply
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Right: Post-Checkout Review Invites Queue */}
        <div className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
          <div className="border-b border-[#E2E0D6] pb-3">
            <h3 className="text-sm font-semibold text-[#18201B] flex items-center gap-1.5">
              <Mail className="w-4 h-4 text-[#38A333]" />
              Post-Checkout Review Invitations
            </h3>
            <p className="text-[11px] text-[#525C56] mt-1">
              Checked-out guests are automatically invited upon checkout. Send or re-queue a personalized verified review link below.
            </p>
          </div>
          {eligibleCheckouts.length === 0 ? (
            <p className="text-xs text-[#525C56]">All checked-out stays have already submitted reviews.</p>
          ) : (
            <div className="divide-y divide-[#E2E0D6] text-xs">
              {eligibleCheckouts.map((c) => (
                <div key={c.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-medium text-[#18201B] truncate">{c.guest_name}</div>
                    <div className="font-mono text-[11px] text-[#525C56] truncate">
                      {c.reference} · Out {c.check_out}
                    </div>
                    <div className="text-[11px] text-[#525C56] truncate">{c.guest_email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => sendReviewInvite(c.id, c.reference)}
                    className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded text-[11px] font-medium shrink-0 cursor-pointer ${
                      c.invite_sent
                        ? 'bg-[#EEF7EE] text-[#257521] border border-[#38A333]/30'
                        : 'bg-[#1B6BB0] text-white hover:bg-[#124C80]'
                    }`}
                  >
                    <Send className="w-3 h-3" />
                    {c.invite_sent ? 'Invited' : 'Send Invite'}
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
