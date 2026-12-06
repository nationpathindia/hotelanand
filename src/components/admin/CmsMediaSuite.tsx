import React, { useCallback, useEffect, useState } from 'react';
import {
  Crop,
  FileCode2,
  ImagePlus,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import type {
  AnnouncementItem,
  BanquetVenue,
  CmsPage,
  CmsSection,
  HotelSettings,
  LanguageCode,
  MediaAsset,
  RestaurantMenuItem,
  RoomType,
  SpaService,
} from '../../types/hospitality';
import { SeoRankCockpitPanel } from './SeoRankCockpitPanel';
import { VisualPageBuilder } from './VisualPageBuilder';

const MEDIA_CATEGORIES = [
  'A. Hotel exterior',
  'B. Main entrance',
  'C. Reception and lobby',
  'D. Pashupati Suite',
  'E. Kutumba Family Room',
  'F. Namah AC Deluxe',
  'G. OM Non-AC Room',
  'H. Ashram Dormitory',
  'I. Bathrooms',
  'J. Restaurant and dining',
  'K. Food photography',
  'L. Spa',
  'M. Yoga',
  'N. Banquet',
  'O. Boardroom',
  'P. Meeting facilities',
  'Q. Rooftop and views',
  'R. Corridors and common areas',
  'S. Spiritual and local experiences',
  'T. Other hotel facilities',
];

interface CmsVersionRow {
  id: number;
  entity_type: string;
  entity_id: string;
  snapshot_json: string;
  created_by: string;
  created_at: string;
}

interface MissingReportCategory {
  category: string;
  total_count: number;
  official_count: number;
  owner_uploaded_count: number;
  approved_count: number;
  missing: boolean;
  status: string;
}

interface CmsMediaSuiteProps {
  roomTypes: RoomType[];
  hotelSettings: HotelSettings | null;
  menu?: RestaurantMenuItem[];
  spaServices?: SpaService[];
  banquetVenues?: BanquetVenue[];
  onUpdateHotelSettings: (next: HotelSettings) => void;
  onNotify: (msg: string) => void;
  onRefreshPublicData: () => void;
}

export const CmsMediaSuite: React.FC<CmsMediaSuiteProps> = ({
  roomTypes,
  hotelSettings,
  menu = [],
  spaServices = [],
  banquetVenues = [],
  onUpdateHotelSettings,
  onNotify,
  onRefreshPublicData,
}) => {
  const [subTab, setSubTab] = useState<'sections' | 'pages' | 'seo_cockpit' | 'rooms' | 'media' | 'announcements' | 'settings'>('sections');
  const [cmsLang, setCmsLang] = useState<LanguageCode>('en');

  // Sections & Pages
  const [sections, setSections] = useState<CmsSection[]>([]);
  const [pages, setPages] = useState<CmsPage[]>([]);
  const [selectedPageSlug, setSelectedPageSlug] = useState<string>('home');

  // Room Specs Editor
  const [editRoomId, setEditRoomId] = useState<string>(roomTypes[0]?.id || 'pashupati-suite');
  const [roomDraft, setRoomDraft] = useState<RoomType | null>(null);
  const [roomAmenitiesText, setRoomAmenitiesText] = useState('');

  // Media Library
  const [mediaAssets, setMediaAssets] = useState<MediaAsset[]>([]);
  const [missingReport, setMissingReport] = useState<MissingReportCategory[]>([]);
  const [mediaFilterCat, setMediaFilterCat] = useState<string>('all');
  const [uploadCat, setUploadCat] = useState<string>('B. Main entrance');
  const [uploadRoomId, setUploadRoomId] = useState<string>('');
  const [uploadTitle, setUploadTitle] = useState<string>('');
  const [uploadCaption, setUploadCaption] = useState<string>('');
  const [uploadFeatured, setUploadFeatured] = useState<boolean>(false);
  const [selectedFiles, setSelectedFiles] = useState<{ name: string; base64: string }[]>([]);
  const [uploading, setUploading] = useState(false);

  // SVG Upload, Focal Point / Crop Modal, and Delete Asset Guard Modal
  const [svgFilename, setSvgFilename] = useState('custom-badge.svg');
  const [svgTitle, setSvgTitle] = useState('');
  const [svgContent, setSvgContent] = useState('');
  const [cropTarget, setCropTarget] = useState<MediaAsset | null>(null);
  const [focalInput, setFocalInput] = useState('50% 50%');
  const [cropZoom, setCropZoom] = useState(1);
  const [deleteGuard, setDeleteGuard] = useState<{ asset: MediaAsset; refs: { type: string; id: string; label: string }[] } | null>(null);

  // Announcements
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [annTitleEn, setAnnTitleEn] = useState('');
  const [annBodyEn, setAnnBodyEn] = useState('');
  const [annCtaRoute, setAnnCtaRoute] = useState('offers');

  const loadAll = useCallback(async () => {
    try {
      const [secRes, pgRes, medRes, repRes, annRes] = await Promise.all([
        apiRequest<{ data: CmsSection[] }>('/api/v1/admin/cms/sections').catch(() => apiRequest<{ data: CmsSection[] }>('/api/v1/cms/sections')),
        apiRequest<{ data: CmsPage[] }>('/api/v1/admin/cms/pages'),
        apiRequest<{ data: MediaAsset[] }>('/api/v1/admin/media'),
        apiRequest<{ categories: MissingReportCategory[] }>('/api/v1/admin/media/missing-report'),
        apiRequest<{ data: AnnouncementItem[] }>('/api/v1/admin/announcements'),
      ]);
      setSections(Array.isArray(secRes?.data) ? secRes.data : []);
      setPages(Array.isArray(pgRes?.data) ? pgRes.data : []);
      setMediaAssets(Array.isArray(medRes?.data) ? medRes.data : []);
      setMissingReport(Array.isArray(repRes?.categories) ? repRes.categories : []);
      setAnnouncements(Array.isArray(annRes?.data) ? annRes.data : []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to load CMS data');
    }
  }, [onNotify]);

  useEffect(() => {
    loadAll();
  }, [loadAll]);

  useEffect(() => {
    const rt = roomTypes.find((r) => r.id === editRoomId) || roomTypes[0];
    if (rt) {
      setRoomDraft({ ...rt });
      setRoomAmenitiesText(rt.amenities.join(', '));
    }
  }, [roomTypes, editRoomId]);

  const handleSvgUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await apiRequest('/api/v1/admin/media/upload-svg', {
        method: 'POST',
        body: JSON.stringify({
          filename: svgFilename,
          svg_text: svgContent,
          title: svgTitle || svgFilename,
          category: uploadCat,
        }),
      });
      setSvgContent('');
      setSvgTitle('');
      onNotify('Sanitized SVG uploaded to Media Library.');
      loadAll();
      onRefreshPublicData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'SVG upload rejected');
    }
  };

  const handleDeleteAsset = async (asset: MediaAsset) => {
    try {
      const usage = await apiRequest<{ references: { type: string; id: string; label: string }[] }>(
        `/api/v1/admin/media/${asset.id}/usage`
      );
      if ((usage.references || []).length > 0) {
        setDeleteGuard({ asset, refs: usage.references });
        return;
      }
      await apiRequest(`/api/v1/admin/media/${asset.id}`, { method: 'DELETE' });
      onNotify('Media item removed.');
      onRefreshPublicData();
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete blocked or failed');
    }
  };

  const handlePickFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = Array.from(e.target.files || []);
    const converted: { name: string; base64: string }[] = [];
    for (const file of fileList) {
      const b64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('File read error'));
        reader.readAsDataURL(file);
      });
      converted.push({ name: file.name, base64: b64 });
    }
    setSelectedFiles(converted);
    if (!uploadTitle && converted[0]) {
      setUploadTitle(converted[0].name.replace(/\.[^.]+$/, '').replace(/[-_]+/g, ' '));
    }
  };

  const handleUploadBatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedFiles.length === 0) {
      onNotify('Choose at least one PNG, JPEG, or WEBP file.');
      return;
    }
    setUploading(true);
    try {
      await apiRequest('/api/v1/admin/media/upload', {
        method: 'POST',
        body: JSON.stringify({
          files: selectedFiles.map((f, idx) => ({
            filename: f.name,
            base64_data: f.base64,
            title: selectedFiles.length > 1 ? `${uploadTitle || f.name} (${idx + 1})` : uploadTitle || f.name,
            category: uploadCat,
            alt_text: `${uploadTitle || f.name} — Hotel Ananda Pashupati`,
            caption: uploadCaption,
            room_type_id: uploadRoomId || null,
            is_featured: idx === 0 && uploadFeatured,
          })),
        }),
      });
      setSelectedFiles([]);
      setUploadTitle('');
      setUploadCaption('');
      setUploadFeatured(false);
      onNotify(`Uploaded ${selectedFiles.length} image(s) to ${uploadCat}.`);
      onRefreshPublicData();
      loadAll();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setUploading(false);
    }
  };

  const selectedPage = pages.find((p) => p.slug === selectedPageSlug);
  const filteredMedia = mediaFilterCat === 'all'
    ? mediaAssets
    : mediaAssets.filter((m) => m.category === mediaFilterCat);

  const missingCount = missingReport.filter((c) => c.missing).length;

  return (
    <div className="space-y-6">
      {/* Sub-navigation + Language selector */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-1.5">
          {[
            { id: 'sections', label: 'Visual Page Builder' },
            { id: 'pages', label: `Pages & SEO (${pages.length})` },
            { id: 'seo_cockpit', label: 'SEO & Rank Cockpit' },
            { id: 'rooms', label: 'Rooms & Specs Editor' },
            { id: 'media', label: `Media Library (${mediaAssets.length})` },
            { id: 'announcements', label: 'Announcements' },
            { id: 'settings', label: 'Tax & Hotel Rules' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id as typeof subTab)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 cursor-pointer ${
                subTab === t.id
                  ? 'bg-[#38A333] text-white'
                  : 'text-[#525C56] hover:bg-[#F3F1EA] hover:text-[#18201B]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-1">
          <span className="text-xs text-[#525C56] mr-1">Edit Language:</span>
          {(['en', 'ne', 'hi'] as LanguageCode[]).map((lang) => (
            <button
              key={lang}
              type="button"
              onClick={() => setCmsLang(lang)}
              className={`px-2.5 py-1 text-xs rounded border cursor-pointer ${
                cmsLang === lang ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'border-[#E2E0D6] text-[#525C56]'
              }`}
            >
              {lang.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      {/* 1. 3-PANEL VISUAL DRAG-AND-DROP PAGE & CHROME BUILDER */}
      {subTab === 'sections' && (
        <VisualPageBuilder
          cmsLang={cmsLang}
          onChangeLang={setCmsLang}
          sections={sections}
          pages={pages}
          mediaAssets={mediaAssets}
          roomTypes={roomTypes}
          hotelSettings={hotelSettings}
          menu={menu}
          spaServices={spaServices}
          banquetVenues={banquetVenues}
          onNotify={onNotify}
          onReloadCms={loadAll}
          onRefreshPublicData={onRefreshPublicData}
        />
      )}

      {/* 2. 28 PAGES & SEO MANAGER */}
      {subTab === 'pages' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
            <div className="p-4 border-b border-[#E2E0D6] font-semibold text-sm text-[#18201B]">
              All Public Routes & SEO Pages ({pages.length})
            </div>
            <div className="divide-y divide-[#E2E0D6] max-h-[540px] overflow-y-auto text-xs">
              {pages.map((pg) => (
                <button
                  key={pg.slug}
                  type="button"
                  onClick={() => setSelectedPageSlug(pg.slug)}
                  className={`w-full text-left px-4 py-3 flex items-center justify-between gap-3 cursor-pointer ${
                    selectedPageSlug === pg.slug ? 'bg-[#EEF7EE]' : 'hover:bg-[#FAFAF7]'
                  }`}
                >
                  <div>
                    <div className="font-semibold text-[#18201B]">{pg.title[cmsLang] || pg.title.en}</div>
                    <div className="font-mono text-[#1B6BB0]">/{pg.slug === 'home' ? '' : pg.slug}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono text-[#257521]">{pg.status}</span>
                    {pg.requires_confirmation && (
                      <div className="text-[11px] text-[#7A5412]">Needs Hotel Confirmation</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
          </div>

          {selectedPage && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                await apiRequest(`/api/v1/admin/cms/pages/${selectedPage.slug}`, {
                  method: 'PATCH',
                  body: JSON.stringify({
                    title: selectedPage.title,
                    seo_title: selectedPage.seo_title,
                    seo_description: selectedPage.seo_description,
                    status: selectedPage.status,
                    requires_confirmation: selectedPage.requires_confirmation,
                  }),
                });
                onNotify(`Saved SEO & metadata for /${selectedPage.slug}.`);
                onRefreshPublicData();
                loadAll();
              }}
              className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
            >
              <div className="font-semibold text-sm text-[#18201B]">
                Edit Page SEO: <span className="font-mono text-[#1B6BB0]">/{selectedPage.slug}</span> ({cmsLang.toUpperCase()})
              </div>
              <div>
                <label className="block text-xs text-[#525C56] mb-1">Page Title ({cmsLang.toUpperCase()})</label>
                <input
                  type="text"
                  value={selectedPage.title[cmsLang] || ''}
                  onChange={(e) =>
                    setPages((prev) =>
                      prev.map((p) =>
                        p.slug === selectedPage.slug
                          ? { ...p, title: { ...p.title, [cmsLang]: e.target.value } }
                          : p
                      )
                    )
                  }
                  className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-xs text-[#525C56] mb-1">SEO Meta Title ({cmsLang.toUpperCase()})</label>
                <input
                  type="text"
                  value={selectedPage.seo_title[cmsLang] || ''}
                  onChange={(e) =>
                    setPages((prev) =>
                      prev.map((p) =>
                        p.slug === selectedPage.slug
                          ? { ...p, seo_title: { ...p.seo_title, [cmsLang]: e.target.value } }
                          : p
                      )
                    )
                  }
                  className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-xs text-[#525C56] mb-1">SEO Meta Description ({cmsLang.toUpperCase()})</label>
                <textarea
                  rows={3}
                  value={selectedPage.seo_description[cmsLang] || ''}
                  onChange={(e) =>
                    setPages((prev) =>
                      prev.map((p) =>
                        p.slug === selectedPage.slug
                          ? { ...p, seo_description: { ...p.seo_description, [cmsLang]: e.target.value } }
                          : p
                      )
                    )
                  }
                  className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded"
                />
              </div>
              <div className="flex items-center justify-between gap-2 text-xs">
                <select
                  value={selectedPage.status}
                  onChange={(e) =>
                    setPages((prev) =>
                      prev.map((p) =>
                        p.slug === selectedPage.slug ? { ...p, status: e.target.value as 'draft' | 'published' } : p
                      )
                    )
                  }
                  className="px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                >
                  <option value="published">Published</option>
                  <option value="draft">Draft</option>
                </select>
                <label className="flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={selectedPage.requires_confirmation}
                    onChange={(e) =>
                      setPages((prev) =>
                        prev.map((p) =>
                          p.slug === selectedPage.slug ? { ...p, requires_confirmation: e.target.checked } : p
                        )
                      )
                    }
                  />
                  Requires Hotel Confirmation
                </label>
              </div>
              <button type="submit" className="w-full py-2 text-xs font-medium rounded bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer">
                Save Page SEO & Metadata
              </button>
            </form>
          )}
        </div>
      )}

      {/* 3. ROOMS & SPECS FULL EDITOR */}
      {subTab === 'rooms' && roomDraft && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-base font-semibold text-[#18201B]">Full Room Category Editor ({cmsLang.toUpperCase()})</h3>
            <select
              value={editRoomId}
              onChange={(e) => setEditRoomId(e.target.value)}
              className="px-3 py-2 text-xs border border-[#E2E0D6] rounded bg-[#FAFAF7]"
            >
              {roomTypes.map((rt) => (
                <option key={rt.id} value={rt.id}>{rt.name.en} ({rt.code})</option>
              ))}
            </select>
          </div>

          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest(`/api/v1/admin/room-types/${roomDraft.id}/full`, {
                method: 'PATCH',
                body: JSON.stringify({
                  name: roomDraft.name,
                  subtitle: roomDraft.subtitle,
                  description: roomDraft.description,
                  base_rate_npr: roomDraft.base_rate_npr,
                  extra_adult_npr: roomDraft.extra_adult_npr,
                  extra_child_npr: roomDraft.extra_child_npr,
                  max_adults: roomDraft.max_adults,
                  max_children: roomDraft.max_children,
                  max_occupancy: roomDraft.max_occupancy,
                  bed_configuration: roomDraft.bed_configuration,
                  area_sqm: roomDraft.area_sqm,
                  area_verified: roomDraft.area_verified,
                  rate_verified: roomDraft.rate_verified,
                  has_ac: roomDraft.has_ac,
                  bathroom_features: roomDraft.bathroom_features,
                  seating_area: roomDraft.seating_area,
                  entertainment: roomDraft.entertainment,
                  confirmation_notes: roomDraft.confirmation_notes,
                  amenities: roomAmenitiesText.split(',').map((s) => s.trim()).filter(Boolean),
                  requires_confirmation: roomDraft.requires_confirmation,
                }),
              });
              onNotify(`Updated ${roomDraft.name.en} specs and copy.`);
              onRefreshPublicData();
            }}
            className="space-y-4 text-xs"
          >
            <div className="grid md:grid-cols-2 gap-4">
              <div>
                <label className="block text-[#525C56] mb-1">Room Title ({cmsLang.toUpperCase()})</label>
                <input
                  type="text"
                  value={roomDraft.name[cmsLang] || ''}
                  onChange={(e) => setRoomDraft({ ...roomDraft, name: { ...roomDraft.name, [cmsLang]: e.target.value } })}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Subtitle ({cmsLang.toUpperCase()})</label>
                <input
                  type="text"
                  value={roomDraft.subtitle[cmsLang] || ''}
                  onChange={(e) => setRoomDraft({ ...roomDraft, subtitle: { ...roomDraft.subtitle, [cmsLang]: e.target.value } })}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
                />
              </div>
              <div className="md:col-span-2">
                <label className="block text-[#525C56] mb-1">Description ({cmsLang.toUpperCase()})</label>
                <textarea
                  rows={3}
                  value={roomDraft.description[cmsLang] || ''}
                  onChange={(e) => setRoomDraft({ ...roomDraft, description: { ...roomDraft.description, [cmsLang]: e.target.value } })}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Bed Configuration</label>
                <input
                  type="text"
                  value={roomDraft.bed_configuration}
                  onChange={(e) => setRoomDraft({ ...roomDraft, bed_configuration: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Amenities (comma separated)</label>
                <input
                  type="text"
                  value={roomAmenitiesText}
                  onChange={(e) => setRoomAmenitiesText(e.target.value)}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Bathroom Features</label>
                <input
                  type="text"
                  value={roomDraft.bathroom_features}
                  onChange={(e) => setRoomDraft({ ...roomDraft, bathroom_features: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
                />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Seating / Entertainment</label>
                <input
                  type="text"
                  value={roomDraft.seating_area}
                  onChange={(e) => setRoomDraft({ ...roomDraft, seating_area: e.target.value })}
                  className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
              <div>
                <label className="block text-[#525C56] mb-1">Base Rate (NPR)</label>
                <input type="number" min={100} value={roomDraft.base_rate_npr} onChange={(e) => setRoomDraft({ ...roomDraft, base_rate_npr: Number(e.target.value) })} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Extra Adult (NPR)</label>
                <input type="number" min={0} value={roomDraft.extra_adult_npr} onChange={(e) => setRoomDraft({ ...roomDraft, extra_adult_npr: Number(e.target.value) })} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Area (sqm)</label>
                <input type="number" min={0} value={roomDraft.area_sqm} onChange={(e) => setRoomDraft({ ...roomDraft, area_sqm: Number(e.target.value) })} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Max Adults</label>
                <input type="number" min={1} value={roomDraft.max_adults} onChange={(e) => setRoomDraft({ ...roomDraft, max_adults: Number(e.target.value) })} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Max Children</label>
                <input type="number" min={0} value={roomDraft.max_children} onChange={(e) => setRoomDraft({ ...roomDraft, max_children: Number(e.target.value) })} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Max Occupancy</label>
                <input type="number" min={1} value={roomDraft.max_occupancy} onChange={(e) => setRoomDraft({ ...roomDraft, max_occupancy: Number(e.target.value) })} className="w-full px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
              </div>
            </div>

            <div>
              <label className="block text-[#525C56] mb-1">Hotel Confirmation Notes</label>
              <input
                type="text"
                value={roomDraft.confirmation_notes}
                onChange={(e) => setRoomDraft({ ...roomDraft, confirmation_notes: e.target.value })}
                className="w-full px-3 py-2 border border-[#E2E0D6] rounded"
              />
            </div>

            <div className="flex flex-wrap gap-5 pt-1">
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={roomDraft.has_ac} onChange={(e) => setRoomDraft({ ...roomDraft, has_ac: e.target.checked })} />
                Air-Conditioned
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={roomDraft.area_verified} onChange={(e) => setRoomDraft({ ...roomDraft, area_verified: e.target.checked })} />
                Room Size Verified by Hotel
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={roomDraft.rate_verified} onChange={(e) => setRoomDraft({ ...roomDraft, rate_verified: e.target.checked })} />
                Tariff Verified by Hotel
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={roomDraft.requires_confirmation} onChange={(e) => setRoomDraft({ ...roomDraft, requires_confirmation: e.target.checked })} />
                Flag as Requires Hotel Confirmation
              </label>
            </div>

            <button type="submit" className="px-5 py-2.5 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] cursor-pointer">
              Save Room Category Details
            </button>
          </form>
        </div>
      )}

      {/* 4. MEDIA LIBRARY, MULTI-UPLOAD & MISSING ASSET REPORT */}
      {subTab === 'media' && (
        <div className="space-y-6">
          {/* Upload + Missing Asset Report */}
          <div className="grid lg:grid-cols-12 gap-6">
            <form onSubmit={handleUploadBatch} className="lg:col-span-6 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
                <ImagePlus className="w-4 h-4 text-[#38A333]" />
                Upload Real Hotel Photos (Multi-file PNG / JPEG / WEBP, max 5MB each)
              </div>
              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[#525C56] mb-1">Category (A–T Taxonomy)</label>
                  <select value={uploadCat} onChange={(e) => setUploadCat(e.target.value)} className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded">
                    {MEDIA_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Assign to Room Category (Optional)</label>
                  <select value={uploadRoomId} onChange={(e) => setUploadRoomId(e.target.value)} className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded">
                    <option value="">General Hotel / Facility</option>
                    {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name.en}</option>)}
                  </select>
                </div>
              </div>
              <input
                type="text"
                value={uploadTitle}
                onChange={(e) => setUploadTitle(e.target.value)}
                placeholder="Photo Title / Subject"
                className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded"
              />
              <input
                type="text"
                value={uploadCaption}
                onChange={(e) => setUploadCaption(e.target.value)}
                placeholder="Caption / Alt Context"
                className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded"
              />
              <div className="p-3 bg-[#FAFAF7] border border-dashed border-[#E2E0D6] rounded text-xs">
                <input type="file" multiple accept="image/png,image/jpeg,image/webp" onChange={handlePickFiles} className="w-full cursor-pointer" />
                {selectedFiles.length > 0 && (
                  <div className="mt-2 text-[#257521] font-medium">{selectedFiles.length} image(s) queued for upload</div>
                )}
              </div>
              <label className="flex items-center gap-2 text-xs cursor-pointer">
                <input type="checkbox" checked={uploadFeatured} onChange={(e) => setUploadFeatured(e.target.checked)} />
                Set first uploaded image as Featured for assigned room
              </label>
              <button
                type="submit"
                disabled={uploading}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium rounded bg-[#38A333] text-white hover:bg-[#257521] disabled:opacity-60 cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5" />
                {uploading ? 'Uploading...' : 'Upload & Publish to Media Library'}
              </button>
            </form>

            <div className="lg:col-span-6 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-semibold text-sm text-[#18201B]">Missing Asset Coverage Report (A–T)</h3>
                <span className="text-xs font-mono text-[#7A5412]">{missingCount} categories need owner photos</span>
              </div>
              <div className="max-h-72 overflow-y-auto divide-y divide-[#E2E0D6] text-xs">
                {missingReport.map((cat) => (
                  <div key={cat.category} className="py-2 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMediaFilterCat(cat.category);
                        setUploadCat(cat.category);
                      }}
                      className="text-left hover:text-[#1B6BB0] font-medium cursor-pointer"
                    >
                      {cat.category}
                    </button>
                    <div className="flex items-center gap-3 shrink-0 tabular-nums">
                      <span className="font-mono text-[#525C56]">{cat.total_count} photos</span>
                      <span className={cat.missing ? 'text-red-700 font-medium' : 'text-[#257521]'}>
                        {cat.status}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* Media Assets Grid */}
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h3 className="font-semibold text-sm text-[#18201B]">Verified Media Assets ({filteredMedia.length})</h3>
              <select
                value={mediaFilterCat}
                onChange={(e) => setMediaFilterCat(e.target.value)}
                className="px-3 py-1.5 text-xs border border-[#E2E0D6] rounded"
              >
                <option value="all">All Categories ({mediaAssets.length})</option>
                {MEDIA_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {filteredMedia.map((m) => (
                <div key={m.id} className="border border-[#E2E0D6] rounded-lg overflow-hidden bg-[#FAFAF7] flex flex-col justify-between">
                  <div>
                    <div className="aspect-[16/10] bg-[#F3F1EA] overflow-hidden">
                      <img src={m.url} alt={m.alt_text || m.title} className="w-full h-full object-cover" loading="lazy" />
                    </div>
                    <div className="p-3 space-y-1.5 text-xs">
                      <div className="font-mono text-[11px] text-[#1B6BB0]">{m.asset_code} · {m.category}</div>
                      <div className="font-semibold text-[#18201B] line-clamp-1">{m.title}</div>
                      <div className="text-[#525C56] text-[11px]">
                        {m.source === 'official_website' ? 'Official Hotel Photo' : 'Owner Uploaded'} · {m.approval_status}
                      </div>
                      {(m.width || m.file_size) ? (
                        <div className="font-mono text-[10px] text-[#525C56] tabular-nums">
                          {m.width && m.height ? `${m.width}×${m.height}px` : ''}
                          {m.width && m.file_size ? ' · ' : ''}
                          {m.file_size ? `${Math.max(1, Math.round(m.file_size / 1024))} KB` : ''}
                          {m.focal_point && m.focal_point !== 'center' ? ` · ${m.focal_point}` : ''}
                        </div>
                      ) : null}
                      <select
                        aria-label="Assign media to room category"
                        value={m.room_type_id || ''}
                        onChange={async (e) => {
                          await apiRequest(`/api/v1/admin/media/${m.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ room_type_id: e.target.value || null }),
                          });
                          onNotify('Room assignment updated.');
                          onRefreshPublicData();
                          loadAll();
                        }}
                        className="w-full px-2 py-1 text-[11px] border border-[#E2E0D6] rounded bg-white"
                      >
                        <option value="">General Hotel Media</option>
                        {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name.en}</option>)}
                      </select>
                    </div>
                  </div>
                  <div className="px-3 pb-3 flex items-center justify-between gap-2 text-[11px]">
                    <div className="flex gap-1">
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/media/${m.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ is_featured: !m.is_featured }),
                          });
                          onNotify(m.is_featured ? 'Unfeatured.' : 'Set as featured.');
                          onRefreshPublicData();
                          loadAll();
                        }}
                        className={`px-2 py-1 rounded border cursor-pointer ${
                          m.is_featured ? 'bg-[#38A333] text-white border-[#38A333]' : 'border-[#E2E0D6] bg-white'
                        }`}
                      >
                        {m.is_featured ? 'Featured' : 'Feature'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setCropTarget(m);
                          setFocalInput(/^\d{1,3}%\s+\d{1,3}%$/.test(m.focal_point || '') ? (m.focal_point as string) : '50% 50%');
                          setCropZoom(1);
                        }}
                        title="Focal point & crop"
                        className="px-2 py-1 rounded border border-[#E2E0D6] bg-white cursor-pointer"
                      >
                        <Crop className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const nextStatus = m.approval_status === 'approved' ? 'rejected' : 'approved';
                          await apiRequest(`/api/v1/admin/media/${m.id}`, {
                            method: 'PATCH',
                            body: JSON.stringify({ approval_status: nextStatus }),
                          });
                          onRefreshPublicData();
                          loadAll();
                        }}
                        className="px-2 py-1 rounded border border-[#E2E0D6] bg-white cursor-pointer"
                      >
                        {m.approval_status === 'approved' ? 'Hide' : 'Approve'}
                      </button>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteAsset(m)}
                      className="text-red-700 hover:underline cursor-pointer"
                      aria-label="Delete media item"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Sanitized SVG Logo / Vector Icon Uploader */}
          <form onSubmit={handleSvgUpload} className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 font-semibold text-sm text-[#18201B]">
              <FileCode2 className="w-4 h-4 text-[#1B6BB0]" />
              Sanitized SVG Logo / Icon Upload (Blocks &lt;script&gt;, event handlers &amp; foreignObject)
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              <input value={svgFilename} onChange={(e) => setSvgFilename(e.target.value)} placeholder="logo-mark.svg" className="px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
              <input value={svgTitle} onChange={(e) => setSvgTitle(e.target.value)} placeholder="SVG Title" className="px-3 py-2 border border-[#E2E0D6] rounded" />
            </div>
            <textarea
              required
              rows={3}
              value={svgContent}
              onChange={(e) => setSvgContent(e.target.value)}
              placeholder='<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">...</svg>'
              className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono"
            />
            <button type="submit" className="px-4 py-2 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
              Validate &amp; Upload Safe SVG
            </button>
          </form>

          {/* Focal Point & Crop Editor Modal */}
          {cropTarget && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="w-full max-w-md bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4 text-xs">
                <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-2">
                  <h4 className="font-semibold text-sm text-[#18201B]">Focal Point &amp; Crop — {cropTarget.title}</h4>
                  <button type="button" onClick={() => setCropTarget(null)} className="text-[#525C56] cursor-pointer">Close</button>
                </div>
                <div className="h-44 rounded overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA]">
                  <img
                    src={cropTarget.url}
                    alt={cropTarget.title}
                    style={{ objectPosition: focalInput, transform: `scale(${cropZoom})` }}
                    className="w-full h-full object-cover transition-all"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[#525C56] mb-1">Focal Anchor</label>
                    <select value={focalInput} onChange={(e) => setFocalInput(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded">
                      <option value="50% 50%">Center (50% 50%)</option>
                      <option value="50% 15%">Top (50% 15%)</option>
                      <option value="50% 85%">Bottom (50% 85%)</option>
                      <option value="15% 50%">Left (15% 50%)</option>
                      <option value="85% 50%">Right (85% 50%)</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Preview Scale ({cropZoom}x)</label>
                    <input type="range" min={1} max={1.5} step={0.05} value={cropZoom} onChange={(e) => setCropZoom(Number(e.target.value))} className="w-full mt-2" />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/v1/admin/media/${cropTarget.id}/crop`, {
                      method: 'PATCH',
                      body: JSON.stringify({ focal_point: focalInput, crop: { zoom: cropZoom } }),
                    });
                    setCropTarget(null);
                    onNotify('Focal point saved.');
                    loadAll();
                  }}
                  className="w-full py-2 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                >
                  Save Focal Point &amp; Crop
                </button>
              </div>
            </div>
          )}

          {/* Delete Asset In-Use Guard Modal */}
          {deleteGuard && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="w-full max-w-md bg-white border border-red-300 rounded-lg p-5 space-y-3 text-xs">
                <h4 className="font-semibold text-sm text-red-700">Asset In Use — Confirm Removal</h4>
                <p className="text-[#525C56]">
                  <strong>{deleteGuard.asset.title}</strong> is currently referenced by:
                </p>
                <ul className="list-disc pl-5 space-y-1 text-[#18201B]">
                  {deleteGuard.refs.map((r, i) => (
                    <li key={i}>{r.type}: {r.label}</li>
                  ))}
                </ul>
                <div className="flex justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setDeleteGuard(null)} className="px-3 py-1.5 border border-[#E2E0D6] rounded cursor-pointer">
                    Keep Asset
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/admin/media/${deleteGuard.asset.id}?force=true`, { method: 'DELETE' });
                      setDeleteGuard(null);
                      onNotify('Media asset force-deleted.');
                      loadAll();
                      onRefreshPublicData();
                    }}
                    className="px-3 py-1.5 rounded bg-red-700 text-white font-medium cursor-pointer"
                  >
                    Force Delete Anyway
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* 5. ANNOUNCEMENTS */}
      {subTab === 'announcements' && (
        <div className="grid lg:grid-cols-12 gap-6">
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiRequest('/api/v1/admin/announcements', {
                method: 'POST',
                body: JSON.stringify({
                  title: { en: annTitleEn, ne: annTitleEn, hi: annTitleEn },
                  body: { en: annBodyEn, ne: annBodyEn, hi: annBodyEn },
                  cta_route: annCtaRoute,
                  active: true,
                }),
              });
              setAnnTitleEn('');
              setAnnBodyEn('');
              onNotify('Announcement published.');
              onRefreshPublicData();
              loadAll();
            }}
            className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
          >
            <h3 className="font-semibold text-sm text-[#18201B]">Create Public Website Announcement</h3>
            <input required type="text" value={annTitleEn} onChange={(e) => setAnnTitleEn(e.target.value)} placeholder="Short Banner Label (e.g. Direct Booking)" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
            <textarea required rows={3} value={annBodyEn} onChange={(e) => setAnnBodyEn(e.target.value)} placeholder="Announcement message..." className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
            <input type="text" value={annCtaRoute} onChange={(e) => setAnnCtaRoute(e.target.value)} placeholder="Target Route (e.g. booking, offers)" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
            <button type="submit" className="w-full py-2 text-xs font-medium rounded bg-[#38A333] text-white cursor-pointer">Publish Announcement</button>
          </form>

          <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
            {announcements.map((a) => (
              <div key={a.id} className="p-4 flex items-center justify-between gap-4 text-xs">
                <div>
                  <div className="font-semibold text-[#18201B]">{a.title.en} → /{a.cta_route}</div>
                  <p className="text-[#525C56] mt-0.5">{a.body.en}</p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/admin/announcements/${a.id}`, {
                        method: 'PATCH',
                        body: JSON.stringify({ active: !a.active }),
                      });
                      onRefreshPublicData();
                      loadAll();
                    }}
                    className={`px-2.5 py-1 rounded border cursor-pointer ${a.active ? 'border-[#38A333] text-[#257521]' : 'border-[#E2E0D6] text-[#525C56]'}`}
                  >
                    {a.active ? 'Active' : 'Paused'}
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiRequest(`/api/v1/admin/announcements/${a.id}`, { method: 'DELETE' });
                      onRefreshPublicData();
                      loadAll();
                    }}
                    className="text-red-700 hover:underline cursor-pointer"
                  >
                    Delete
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 2B. SEO & RANK COCKPIT */}
      {subTab === 'seo_cockpit' && (
        <SeoRankCockpitPanel
          onNotify={onNotify}
          onJumpToPagesSeo={(slug) => {
            setSelectedPageSlug(slug);
            setSubTab('pages');
          }}
        />
      )}

      {/* 6. PROPERTY TAX & OPERATIONAL SETTINGS */}
      {subTab === 'settings' && hotelSettings && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            await apiRequest('/api/v1/admin/settings', {
              method: 'PATCH',
              body: JSON.stringify({
                tax_rate_percent: hotelSettings.tax_rate_percent,
                service_charge_percent: hotelSettings.service_charge_percent,
                checkin_time: hotelSettings.checkin_time,
                checkout_time: hotelSettings.checkout_time,
                wifi_ssid: hotelSettings.wifi_ssid,
                wifi_instructions: hotelSettings.wifi_instructions,
                tax_requires_confirmation: hotelSettings.tax_requires_confirmation,
              }),
            });
            onNotify('Hotel tax & operational rules updated.');
            onRefreshPublicData();
          }}
          className="bg-white border border-[#E2E0D6] rounded-lg p-6 max-w-2xl space-y-4 text-xs"
        >
          <h3 className="font-semibold text-sm text-[#18201B]">Operational Policies, Check-in Window & Tax Rules</h3>
          <div className="grid sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[#525C56] mb-1">Tax Rate (%)</label>
              <input type="number" step="0.1" value={hotelSettings.tax_rate_percent} onChange={(e) => onUpdateHotelSettings({ ...hotelSettings, tax_rate_percent: Number(e.target.value) })} className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Service Charge (%)</label>
              <input type="number" step="0.1" value={hotelSettings.service_charge_percent} onChange={(e) => onUpdateHotelSettings({ ...hotelSettings, service_charge_percent: Number(e.target.value) })} className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Check-in Time</label>
              <input type="text" value={hotelSettings.checkin_time} onChange={(e) => onUpdateHotelSettings({ ...hotelSettings, checkin_time: e.target.value })} className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Check-out Time</label>
              <input type="text" value={hotelSettings.checkout_time} onChange={(e) => onUpdateHotelSettings({ ...hotelSettings, checkout_time: e.target.value })} className="w-full px-3 py-2 border border-[#E2E0D6] rounded font-mono" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Guest Wi-Fi SSID</label>
              <input type="text" value={hotelSettings.wifi_ssid} onChange={(e) => onUpdateHotelSettings({ ...hotelSettings, wifi_ssid: e.target.value })} className="w-full px-3 py-2 border border-[#E2E0D6] rounded" />
            </div>
            <div>
              <label className="block text-[#525C56] mb-1">Wi-Fi Instructions</label>
              <input type="text" value={hotelSettings.wifi_instructions} onChange={(e) => onUpdateHotelSettings({ ...hotelSettings, wifi_instructions: e.target.value })} className="w-full px-3 py-2 border border-[#E2E0D6] rounded" />
            </div>
          </div>
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={hotelSettings.tax_requires_confirmation}
              onChange={(e) => onUpdateHotelSettings({ ...hotelSettings, tax_requires_confirmation: e.target.checked })}
            />
            Display “Taxes & service charge subject to hotel confirmation” notice publicly
          </label>
          <button type="submit" className="px-4 py-2 font-medium rounded bg-[#1B6BB0] text-white hover:bg-[#124C80] cursor-pointer">
            Save Hotel Settings
          </button>
        </form>
      )}
    </div>
  );
};
