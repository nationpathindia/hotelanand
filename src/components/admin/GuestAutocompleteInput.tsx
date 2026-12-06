import React, { useEffect, useRef, useState } from 'react';
import { Award, CheckCircle2, Search, ShieldCheck, Sparkles, User } from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type { GuestAutocompleteMatch } from '../../types/hospitality';

export function resizeImageToBase64(file: File, maxWidth = 1100, quality = 0.82): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image file.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format.'));
      img.onload = () => {
        const ratio = img.width > maxWidth ? maxWidth / img.width : 1;
        const w = Math.max(1, Math.round(img.width * ratio));
        const h = Math.max(1, Math.round(img.height * ratio));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}

export const LoyaltyBadge: React.FC<{ tier?: string; stays?: number }> = ({ tier = 'standard', stays }) => {
  const norm = String(tier || 'standard').toLowerCase();
  if (norm === 'vip') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 font-semibold text-[11px]">
        <Sparkles className="w-3 h-3" />
        VIP{typeof stays === 'number' && stays > 0 ? ` · ${stays} Stays` : ''}
      </span>
    );
  }
  if (norm === 'returning') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#EDF4FA] text-[#1B6BB0] border border-[#1B6BB0]/30 font-semibold text-[11px]">
        <Award className="w-3 h-3" />
        Repeat Guest{typeof stays === 'number' && stays > 0 ? ` · ${stays} Stays` : ''}
      </span>
    );
  }
  if (norm === 'corporate') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-purple-50 text-purple-800 border border-purple-200 font-semibold text-[11px]">
        Corporate{typeof stays === 'number' && stays > 0 ? ` · ${stays} Stays` : ''}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#F3F1EA] text-[#525C56] font-medium text-[11px]">
      <User className="w-3 h-3" />
      Standard{typeof stays === 'number' && stays > 0 ? ` · ${stays} Stays` : ''}
    </span>
  );
};

interface GuestAutocompleteInputProps {
  value: string;
  onChange: (val: string) => void;
  onSelectGuest: (guest: GuestAutocompleteMatch) => void;
  placeholder?: string;
  required?: boolean;
}

export const GuestAutocompleteInput: React.FC<GuestAutocompleteInputProps> = ({
  value,
  onChange,
  onSelectGuest,
  placeholder = 'Type name, phone, email, or citizenship/passport #...',
  required = true,
}) => {
  const [matches, setMatches] = useState<GuestAutocompleteMatch[]>([]);
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  useEffect(() => {
    const q = value.trim();
    if (q.length < 2) {
      setMatches([]);
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiRequest<{ data: GuestAutocompleteMatch[] }>(
          `/api/v1/admin/guests/search?q=${encodeURIComponent(q)}`
        );
        setMatches(res.data || []);
        setOpen(true);
      } catch {
        setMatches([]);
      } finally {
        setLoading(false);
      }
    }, 200);
    return () => clearTimeout(timer);
  }, [value]);

  return (
    <div ref={wrapRef} className="relative">
      <div className="relative">
        <Search className="w-3.5 h-3.5 text-[#525C56] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          required={required}
          value={value}
          onFocus={() => matches.length > 0 && setOpen(true)}
          onChange={(e) => {
            onChange(e.target.value);
            if (e.target.value.trim().length >= 2) setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full pl-8 pr-3 py-2 border border-[#E2E0D6] rounded-md text-sm bg-white"
        />
        {loading && (
          <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#525C56]">
            searching...
          </span>
        )}
      </div>

      {open && matches.length > 0 && (
        <div className="absolute z-50 left-0 right-0 mt-1 bg-white border border-[#E2E0D6] rounded-lg shadow-xl max-h-72 overflow-y-auto divide-y divide-[#E2E0D6]">
          <div className="px-3 py-1.5 bg-[#FAFAF7] text-[10px] font-mono uppercase tracking-wider text-[#525C56]">
            Existing Guest Profiles ({matches.length}) — Click to auto-fill KYC &amp; History
          </div>
          {matches.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => {
                onSelectGuest(g);
                setOpen(false);
              }}
              className="w-full text-left px-3 py-2.5 hover:bg-[#EEF7EE] transition-colors space-y-1 cursor-pointer"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-xs text-[#18201B]">{g.full_name}</span>
                <div className="flex items-center gap-1.5">
                  {g.has_kyc && (
                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-[#EEF7EE] text-[#257521] text-[10px] font-medium">
                      <ShieldCheck className="w-3 h-3" />
                      ID on file
                    </span>
                  )}
                  <LoyaltyBadge tier={g.vip_status} stays={g.total_stays} />
                </div>
              </div>
              <div className="text-[11px] text-[#525C56] font-mono flex flex-wrap gap-x-2">
                <span>{g.phone}</span>
                <span>·</span>
                <span>{g.email}</span>
                {g.id_number && (
                  <>
                    <span>·</span>
                    <span>
                      {(g.id_type || 'ID').toUpperCase()}: {g.id_number}
                    </span>
                  </>
                )}
              </div>
              <div className="text-[11px] text-[#525C56] flex flex-wrap items-center justify-between gap-2">
                <span className="truncate">
                  {g.preferences ? `Pref: ${g.preferences}` : g.last_room_type ? `Last stay: ${g.last_room_type}` : 'Returning guest record'}
                </span>
                <span className="font-mono text-[#18201B] shrink-0">
                  Spend: NPR {Number(g.lifetime_spend_npr || 0).toLocaleString()}
                </span>
              </div>
              {g.kyc_verified_at && (
                <div className="text-[10px] text-[#257521] flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" /> Verified KYC ({g.country})
                </div>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
