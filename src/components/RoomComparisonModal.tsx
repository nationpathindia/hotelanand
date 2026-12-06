import React from 'react';
import { X } from 'lucide-react';
import { pickLocalized } from '../lib/i18n';
import type { LanguageCode, RoomType } from '../types/hospitality';
import { SafeHotelImage } from './LightboxGallery';

interface RoomComparisonModalProps {
  roomTypes: RoomType[];
  lang: LanguageCode;
  onSelectRoom: (roomTypeId: string) => void;
  onClose: () => void;
}

export const RoomComparisonModal: React.FC<RoomComparisonModalProps> = ({
  roomTypes,
  lang,
  onSelectRoom,
  onClose,
}) => {
  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4"
    >
      <div className="bg-white border border-[#E2E0D6] rounded-xl max-w-6xl w-full max-h-[90vh] flex flex-col overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E0D6] flex items-center justify-between">
          <div>
            <h2 className="text-2xl font-semibold text-[#18201B]">Compare Room Categories</h2>
            <p className="text-xs text-[#525C56]">
              Official categories from hotelanand.com · Rates and unverified dimensions can be updated anytime in CMS
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close comparison"
            className="p-2 rounded-md border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-auto flex-1 p-6">
          <table className="w-full text-xs text-left border-collapse min-w-[780px]">
            <thead>
              <tr className="border-b border-[#E2E0D6]">
                <th className="py-3 pr-4 font-semibold text-[#525C56] w-40">Specification</th>
                {roomTypes.map((rt) => (
                  <th key={rt.id} className="py-3 px-3 align-top">
                    <div className="h-24 rounded-md overflow-hidden border border-[#E2E0D6] mb-2">
                      <SafeHotelImage src={rt.images[0]} alt={pickLocalized(rt.name, lang)} />
                    </div>
                    <div className="text-sm font-semibold text-[#18201B]">{pickLocalized(rt.name, lang)}</div>
                    <div className="text-[11px] font-normal text-[#525C56] mt-0.5">{rt.code}</div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E0D6]/70">
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Reference Tariff</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3 font-mono tabular-nums font-semibold text-[#18201B]">
                    NPR {rt.base_rate_npr.toLocaleString()}
                    {(!rt.rate_verified || rt.requires_confirmation) && (
                      <div className="text-[10px] font-sans font-normal text-amber-800 mt-0.5">
                        Subject to confirmation
                      </div>
                    )}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Max Occupancy</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3 tabular-nums">
                    {rt.max_occupancy} guests ({rt.max_adults}A / {rt.max_children}C)
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Climate Control</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3">
                    {rt.has_ac ? 'Air Conditioned (AC)' : 'Ceiling Fan (Non-AC)'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Bed Configuration</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3 text-[#18201B]">{rt.bed_configuration}</td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Seating & Living</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3">{rt.seating_area || '—'}</td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Bathroom</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3">{rt.bathroom_features || 'Private bathroom'}</td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Room Area</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3 tabular-nums">
                    {rt.area_verified && rt.area_sqm > 0 ? `${rt.area_sqm} m²` : 'Needs confirmation'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4 font-medium text-[#525C56]">Photo Count</td>
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3 font-mono tabular-nums">
                    {rt.images.length} official photo{rt.images.length === 1 ? '' : 's'}
                  </td>
                ))}
              </tr>
              <tr>
                <td className="py-3 pr-4" />
                {roomTypes.map((rt) => (
                  <td key={rt.id} className="py-3 px-3">
                    <button
                      type="button"
                      onClick={() => onSelectRoom(rt.id)}
                      className="w-full px-3 py-2 rounded-md bg-[#38A333] text-white font-medium hover:bg-[#257521] transition-colors whitespace-nowrap cursor-pointer"
                    >
                      Book {rt.code}
                    </button>
                  </td>
                ))}
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
