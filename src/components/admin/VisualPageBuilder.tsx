import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  ArrowDown,
  ArrowUp,
  Bold,
  BookmarkPlus,
  Check,
  Copy,
  Eye,
  EyeOff,
  FilePlus2,
  GripVertical,
  History,
  Image as ImageIcon,
  Italic,
  Layers,
  LayoutTemplate,
  Link as LinkIcon,
  List,
  ListOrdered,
  Monitor,
  Palette,
  Plus,
  Redo2,
  RotateCcw,
  Save,
  Search,
  Settings2,
  Smartphone,
  Tablet,
  Trash2,
  Type,
  Underline,
  Undo2,
  AlertTriangle,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { sanitizeHtmlClient } from '../../lib/sanitizeHtml';
import type {
  BanquetVenue,
  CmsBlockType,
  CmsPage,
  CmsSection,
  CmsTemplate,
  HotelSettings,
  LanguageCode,
  MediaAsset,
  RestaurantMenuItem,
  RoomType,
  SiteChromeConfig,
  SpaService,
  VisualBlockStyle,
} from '../../types/hospitality';
import { CmsVisualSectionRenderer } from '../CmsVisualSectionRenderer';

interface CmsVersionRow {
  id: number;
  entity_type: string;
  entity_id: string;
  version_number?: number;
  snapshot_json: string;
  created_by: string;
  created_at: string;
}

interface VisualPageBuilderProps {
  cmsLang: LanguageCode;
  onChangeLang: (lang: LanguageCode) => void;
  sections: CmsSection[];
  pages: CmsPage[];
  mediaAssets: MediaAsset[];
  roomTypes: RoomType[];
  hotelSettings: HotelSettings | null;
  menu?: RestaurantMenuItem[];
  spaServices?: SpaService[];
  banquetVenues?: BanquetVenue[];
  onNotify: (msg: string) => void;
  onReloadCms: () => Promise<void>;
  onRefreshPublicData: () => void;
}

const BLOCK_CATALOG: { type: CmsBlockType; label: string; group: string; defaultContent: Record<string, unknown> }[] = [
  { type: 'hero', label: 'Hero Banner Split', group: 'Core', defaultContent: { kicker: 'Hotel Ananda Pashupati', title: 'Sacred Comfort Beside Pashupatinath', subtitle: '100% pure vegetarian boutique sanctuary in Kathmandu.', ctaLabel: 'Book Direct', ctaRoute: 'booking', image: '/assets/hotel/exterior/hero-facade-1.png' } },
  { type: 'heading', label: 'Heading & Kicker', group: 'Core', defaultContent: { kicker: 'Section Label', heading: 'Editorial Section Title', subtitle: 'Supporting subtitle text.' } },
  { type: 'text', label: 'Text Paragraph', group: 'Core', defaultContent: { heading: 'About This Experience', body: 'Write calm, clear hospitality copy for Hotel Ananda Pashupati guests.' } },
  { type: 'rich_text', label: 'Rich Text HTML Block', group: 'Core', defaultContent: { heading: 'Formatted Content', html: '<p>Welcome to <strong>Hotel Ananda Pashupati</strong> — Nepal’s first 100% pure vegetarian hotel.</p><ul><li>Walking distance to Pashupatinath Temple</li><li>Parikar Pure Veg &amp; Satvik Kitchen</li></ul>' } },
  { type: 'image', label: 'Single Image', group: 'Media', defaultContent: { image: '/assets/hotel/lobby/lobby-main-1.jpg', caption: 'Hotel Ananda Pashupati Lobby' } },
  { type: 'image_text', label: 'Image + Text Split', group: 'Layout', defaultContent: { kicker: 'Hospitality', heading: 'Warm Vegetarian Welcome', body: 'Designed for pilgrims, families, and international visitors seeking peace beside sacred Pashupatinath.', image: '/assets/hotel/parikar/parikar-1.jpg', ctaLabel: 'Explore Dining', ctaRoute: 'restaurant-parikar', imagePosition: 'right' } },
  { type: 'button', label: 'CTA Banner & Button', group: 'Core', defaultContent: { heading: 'Ready to Reserve Your Sanctuary Stay?', body: 'Direct booking confirmation with 24-hour Front Desk support.', ctaLabel: 'Book Your Stay', ctaRoute: 'booking' } },
  { type: 'columns', label: 'Feature Columns (2–4)', group: 'Layout', defaultContent: { heading: 'Property Highlights', items: [{ title: 'Parikar Pure Veg', body: '100% vegetarian & Satvik kitchen.' }, { title: 'Parikar Spa & Yoga', body: 'Wellness spa, sauna, steam & meditation hall.' }, { title: 'Near KTM Airport', body: '~1 km from Tribhuvan International Airport.' }] } },
  { type: 'gallery_grid', label: 'Photo Gallery Grid', group: 'Media', defaultContent: { heading: 'Property Gallery Showcase' } },
  { type: 'carousel', label: 'Image Carousel', group: 'Media', defaultContent: { heading: 'Photo Highlights' } },
  { type: 'accordion', label: 'Accordion / FAQ', group: 'Interactive', defaultContent: { heading: 'Frequently Asked Questions', items: [{ q: 'Is all food 100% pure vegetarian?', a: 'Yes. Parikar serves 100% pure vegetarian dishes including strict Satvik options.' }] } },
  { type: 'tabs', label: 'Tabbed Content', group: 'Interactive', defaultContent: { items: [{ label: 'Darshan & Temple', body: 'Easy ~450m walk to Pashupatinath Temple.' }, { label: 'Airport & Transfers', body: 'Just ~1 km from Tribhuvan International Airport.' }] } },
  { type: 'room_cards', label: 'Room Showcase Cards', group: 'Hospitality', defaultContent: { heading: 'Rooms & Suites', kicker: 'Verified Accommodation', limit: 3 } },
  { type: 'room_comparison', label: 'Room Comparison Table', group: 'Hospitality', defaultContent: { heading: 'Compare All 5 Room Categories' } },
  { type: 'booking_widget', label: 'Live Search Widget', group: 'Hospitality', defaultContent: { ctaLabel: 'Search Availability' } },
  { type: 'restaurant', label: 'Parikar Menu Preview', group: 'Hospitality', defaultContent: { heading: 'Parikar Pure Vegetarian Menu' } },
  { type: 'spa', label: 'Parikar Spa Showcase', group: 'Hospitality', defaultContent: { heading: 'Parikar Spa & Wellness' } },
  { type: 'yoga', label: 'Yoga & Meditation Block', group: 'Hospitality', defaultContent: { heading: 'Yoga & Meditation Sessions' } },
  { type: 'banquet', label: 'Banquet & Boardroom Venues', group: 'Hospitality', defaultContent: { heading: 'Banquet Hall & Executive Boardroom' } },
  { type: 'offers', label: 'Direct Booking Offer', group: 'Marketing', defaultContent: { heading: 'Direct Booking Benefits', body: 'Reserve directly with Hotel Ananda Pashupati.' } },
  { type: 'testimonials', label: 'Testimonials Row', group: 'Marketing', defaultContent: { heading: 'Words from Our Guests', items: [{ author: 'Guest Review', origin: 'hotelanand.com', quote: 'Clean pure vegetarian hospitality just minutes from Pashupatinath.' }] } },
  { type: 'map', label: 'Location & Distances', group: 'Info', defaultContent: { heading: 'Hotel Location & Landmarks' } },
  { type: 'spacer', label: 'Spacer Gap', group: 'Utility', defaultContent: { heightPx: 48 } },
  { type: 'divider', label: 'Hairline Divider', group: 'Utility', defaultContent: {} },
];

const CORE_PROTECTED_SLUGS = new Set([
  'home', 'accommodation', 'booking', 'contact', 'restaurant-parikar', 'about', 'gallery',
]);

export const VisualPageBuilder: React.FC<VisualPageBuilderProps> = ({
  cmsLang,
  onChangeLang,
  sections = [],
  pages = [],
  mediaAssets = [],
  roomTypes = [],
  hotelSettings,
  menu = [],
  spaServices = [],
  banquetVenues = [],
  onNotify,
  onReloadCms,
  onRefreshPublicData,
}) => {
  const safeSectionsProp = Array.isArray(sections) ? sections : [];
  const safePagesProp = Array.isArray(pages) ? pages : [];
  const safeMediaProp = Array.isArray(mediaAssets) ? mediaAssets : [];

  const [builderMode, setBuilderMode] = useState<'page' | 'chrome'>('page');
  const [selectedSlug, setSelectedSlug] = useState<string>('home');
  const [selectedSectionId, setSelectedSectionId] = useState<string>('home-hero');
  const [leftTab, setLeftTab] = useState<'blocks' | 'templates' | 'media' | 'layers'>('blocks');
  const [rightTab, setRightTab] = useState<'content' | 'style' | 'layout'>('content');
  const [blockSearch, setBlockSearch] = useState('');
  const [mediaSearch, setMediaSearch] = useState('');

  // Responsive preview & overflow detection
  const [viewport, setViewport] = useState<'desktop' | 'tablet' | 'mobile'>('desktop');
  const [hasOverflow, setHasOverflow] = useState(false);
  const canvasFrameRef = useRef<HTMLDivElement | null>(null);

  // Undo/Redo snapshot history of page sections
  const [localSections, setLocalSections] = useState<CmsSection[]>(safeSectionsProp);
  const [undoStack, setUndoStack] = useState<CmsSection[][]>([]);
  const [redoStack, setRedoStack] = useState<CmsSection[][]>([]);
  const [dirtyIds, setDirtyIds] = useState<Set<string>>(new Set());

  // Drag-and-drop state
  const [draggedSectionId, setDraggedSectionId] = useState<string | null>(null);
  const [draggedNewBlockType, setDraggedNewBlockType] = useState<CmsBlockType | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  // Reusable templates & Version history & New page modal & Chrome config
  const [templates, setTemplates] = useState<CmsTemplate[]>([]);
  const [showVersions, setShowVersions] = useState(false);
  const [versions, setVersions] = useState<CmsVersionRow[]>([]);
  const [showNewPage, setShowNewPage] = useState(false);
  const [newPageSlug, setNewPageSlug] = useState('');
  const [newPageTitle, setNewPageTitle] = useState('');
  const [newPageNav, setNewPageNav] = useState(true);
  const [templateNameInput, setTemplateNameInput] = useState('');
  const [chrome, setChrome] = useState<SiteChromeConfig | null>(null);

  useEffect(() => {
    setLocalSections(Array.isArray(sections) ? sections : []);
  }, [sections]);

  const loadExtraBuilderData = useCallback(async () => {
    try {
      const [tplRes, chromeRes] = await Promise.all([
        apiRequest<{ data: CmsTemplate[] }>('/api/v1/admin/cms/templates'),
        apiRequest<{ data: SiteChromeConfig }>('/api/v1/cms/chrome'),
      ]);
      setTemplates(Array.isArray(tplRes?.data) ? tplRes.data : []);
      setChrome(chromeRes?.data || null);
    } catch {
      // silent non-blocking load
    }
  }, []);

  useEffect(() => {
    loadExtraBuilderData();
  }, [loadExtraBuilderData]);

  const pageSections = useMemo(
    () =>
      (Array.isArray(localSections) ? localSections : [])
        .filter((s) => s.page_slug === selectedSlug)
        .sort((a, b) => a.sort_order - b.sort_order),
    [localSections, selectedSlug]
  );

  useEffect(() => {
    if (pageSections.length > 0 && !pageSections.some((s) => s.id === selectedSectionId)) {
      setSelectedSectionId(pageSections[0].id);
    }
  }, [pageSections, selectedSectionId]);

  const selectedSection = useMemo(
    () => pageSections.find((s) => s.id === selectedSectionId) || pageSections[0] || null,
    [pageSections, selectedSectionId]
  );

  // Translation completeness percentage across pageSections
  const translationStats = useMemo(() => {
    if (pageSections.length === 0) return { en: 100, ne: 100, hi: 100 };
    const calc = (l: LanguageCode) => {
      let filled = 0;
      for (const s of pageSections) {
        const c = s.content?.[l] as Record<string, unknown> | undefined;
        if (c && Object.values(c).some((v) => (typeof v === 'string' && v.trim().length > 0) || (Array.isArray(v) && v.length > 0))) {
          filled += 1;
        }
      }
      return Math.round((filled / pageSections.length) * 100);
    };
    return { en: calc('en'), ne: calc('ne'), hi: calc('hi') };
  }, [pageSections]);

  // Measure horizontal overflow in responsive preview frame
  useEffect(() => {
    const el = canvasFrameRef.current;
    if (!el) return;
    const timer = setTimeout(() => {
      setHasOverflow(el.scrollWidth > el.clientWidth + 2);
    }, 120);
    return () => clearTimeout(timer);
  }, [viewport, pageSections, selectedSlug]);

  const loadVersions = async (entityId: string) => {
    try {
      const res = await apiRequest<{ data: CmsVersionRow[] }>(`/api/v1/admin/cms/versions/${encodeURIComponent(entityId)}`);
      setVersions(res.data || []);
    } catch {
      setVersions([]);
    }
  };

  useEffect(() => {
    if (showVersions && selectedSection) {
      loadVersions(selectedSection.id);
    }
  }, [showVersions, selectedSection]);

  const pushUndo = (snapshot: CmsSection[]) => {
    setUndoStack((prev) => [...prev.slice(-19), snapshot]);
    setRedoStack([]);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setRedoStack((r) => [...r, localSections]);
    setUndoStack((u) => u.slice(0, -1));
    setLocalSections(previous);
    setDirtyIds(new Set(previous.filter((s) => s.page_slug === selectedSlug).map((s) => s.id)));
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((u) => [...u, localSections]);
    setRedoStack((r) => r.slice(0, -1));
    setLocalSections(next);
    setDirtyIds(new Set(next.filter((s) => s.page_slug === selectedSlug).map((s) => s.id)));
  };

  const updateSelectedSection = (mutator: (s: CmsSection) => CmsSection) => {
    if (!selectedSection) return;
    pushUndo(localSections);
    setLocalSections((prev) => prev.map((s) => (s.id === selectedSection.id ? mutator(s) : s)));
    setDirtyIds((prev) => new Set(prev).add(selectedSection.id));
  };

  const updateSectionField = (field: string, value: unknown) => {
    updateSelectedSection((s) => ({
      ...s,
      content: {
        ...s.content,
        [cmsLang]: {
          ...(s.content?.[cmsLang] || s.content?.en || {}),
          [field]: value,
        },
      },
    }));
  };

  const updateSectionStyle = (patch: Partial<VisualBlockStyle>) => {
    updateSelectedSection((s) => ({
      ...s,
      content: {
        ...s.content,
        _style: {
          ...(s.content?._style || {}),
          ...patch,
        },
      },
    }));
  };

  const handleAddBlock = async (blockType: CmsBlockType, insertAtIndex?: number) => {
    const def = BLOCK_CATALOG.find((b) => b.type === blockType);
    const id = `${selectedSlug}-${blockType}-${Date.now().toString().slice(-5)}`;
    const baseData = { ...(def?.defaultContent || {}) };
    const newSection: CmsSection = {
      id,
      page_slug: selectedSlug,
      block_type: blockType,
      sort_order: typeof insertAtIndex === 'number' ? insertAtIndex : pageSections.length,
      visible: true,
      status: 'draft',
      scheduled_at: null,
      content: {
        en: { ...baseData },
        ne: { ...baseData },
        hi: { ...baseData },
        _style: { paddingY: 'md', paddingX: 'md', maxWidth: 'wide', borderRadius: 'md' },
      },
      updated_at: new Date().toISOString(),
    };
    try {
      await apiRequest('/api/v1/admin/cms/sections', {
        method: 'POST',
        body: JSON.stringify(newSection),
      });
      await onReloadCms();
      setSelectedSectionId(id);
      onNotify(`Added ${def?.label || blockType} block (Draft). Click "Publish Page" to go live.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to add block');
    }
  };

  const persistReorder = async (reorderedPageSections: CmsSection[]) => {
    const orderedIds = reorderedPageSections.map((s) => s.id);
    try {
      await apiRequest('/api/v1/admin/cms/sections/reorder', {
        method: 'POST',
        body: JSON.stringify({ page_slug: selectedSlug, section_ids: orderedIds }),
      });
      await onReloadCms();
      onRefreshPublicData();
      onNotify('Section order saved & synced.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to reorder sections');
    }
  };

  const handleReorderDrop = async (targetId: string) => {
    if (draggedNewBlockType) {
      const idx = pageSections.findIndex((s) => s.id === targetId);
      setDraggedNewBlockType(null);
      setDropTargetId(null);
      await handleAddBlock(draggedNewBlockType, idx >= 0 ? idx : pageSections.length);
      return;
    }
    if (!draggedSectionId || draggedSectionId === targetId) {
      setDraggedSectionId(null);
      setDropTargetId(null);
      return;
    }
    const list = [...pageSections];
    const fromIdx = list.findIndex((s) => s.id === draggedSectionId);
    const toIdx = list.findIndex((s) => s.id === targetId);
    if (fromIdx < 0 || toIdx < 0) return;
    pushUndo(localSections);
    const [moved] = list.splice(fromIdx, 1);
    list.splice(toIdx, 0, moved);
    const reindexed = list.map((s, idx) => ({ ...s, sort_order: idx }));
    setLocalSections((prev) =>
      prev.map((item) => reindexed.find((r) => r.id === item.id) || item)
    );
    setDraggedSectionId(null);
    setDropTargetId(null);
    await persistReorder(reindexed);
  };

  const moveLayer = async (sectionId: string, dir: -1 | 1) => {
    const list = [...pageSections];
    const idx = list.findIndex((s) => s.id === sectionId);
    const targetIdx = idx + dir;
    if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return;
    pushUndo(localSections);
    const [item] = list.splice(idx, 1);
    list.splice(targetIdx, 0, item);
    const reindexed = list.map((s, i) => ({ ...s, sort_order: i }));
    setLocalSections((prev) => prev.map((x) => reindexed.find((r) => r.id === x.id) || x));
    await persistReorder(reindexed);
  };

  const handleSaveSelected = async (targetStatus?: 'draft' | 'in_review' | 'published') => {
    if (!selectedSection) return;
    const statusToSave = targetStatus || selectedSection.status;
    try {
      await apiRequest('/api/v1/admin/cms/sections', {
        method: 'POST',
        body: JSON.stringify({
          ...selectedSection,
          status: statusToSave,
        }),
      });
      setDirtyIds((prev) => {
        const next = new Set(prev);
        next.delete(selectedSection.id);
        return next;
      });
      await onReloadCms();
      onRefreshPublicData();
      if (showVersions) loadVersions(selectedSection.id);
      onNotify(statusToSave === 'published' ? 'Section published live.' : `Section saved (${statusToSave}).`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Save failed');
    }
  };

  const handlePublishEntirePage = async () => {
    try {
      for (const sec of pageSections) {
        await apiRequest('/api/v1/admin/cms/sections', {
          method: 'POST',
          body: JSON.stringify({ ...sec, status: 'published' }),
        });
      }
      setDirtyIds(new Set());
      await onReloadCms();
      onRefreshPublicData();
      onNotify(`Published all ${pageSections.length} sections on /${selectedSlug === 'home' ? '' : selectedSlug}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Publish failed');
    }
  };

  const handleDeleteSection = async (id: string) => {
    try {
      await apiRequest(`/api/v1/admin/cms/sections/${encodeURIComponent(id)}`, { method: 'DELETE' });
      await onReloadCms();
      onRefreshPublicData();
      onNotify('Section removed.');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Delete failed');
    }
  };

  const handleCreatePage = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await apiRequest<{ slug: string }>('/api/v1/admin/cms/pages', {
        method: 'POST',
        body: JSON.stringify({
          slug: newPageSlug,
          title: { en: newPageTitle, ne: newPageTitle, hi: newPageTitle },
          seo_title: { en: `${newPageTitle} | Hotel Ananda Pashupati`, ne: `${newPageTitle} | Hotel Ananda Pashupati`, hi: `${newPageTitle} | Hotel Ananda Pashupati` },
          seo_description: { en: `${newPageTitle} — Hotel Ananda Pashupati, Kathmandu`, ne: newPageTitle, hi: newPageTitle },
          status: 'published',
          nav_visible: newPageNav,
        }),
      });
      setShowNewPage(false);
      setNewPageSlug('');
      setNewPageTitle('');
      await onReloadCms();
      onRefreshPublicData();
      setSelectedSlug(res.slug);
      onNotify(`Created new page /${res.slug}.`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Page creation failed');
    }
  };

  const handleSaveAsTemplate = async () => {
    if (!selectedSection) return;
    const name = templateNameInput.trim() || `${selectedSection.block_type} Template`;
    try {
      await apiRequest('/api/v1/admin/cms/templates', {
        method: 'POST',
        body: JSON.stringify({
          name,
          scope: 'section',
          category: 'Custom',
          block_type: selectedSection.block_type,
          is_shared: true,
          template_json: selectedSection.content,
        }),
      });
      setTemplateNameInput('');
      await loadExtraBuilderData();
      onNotify(`Saved reusable template "${name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to save template');
    }
  };

  const handleInsertTemplate = async (tpl: CmsTemplate) => {
    const id = `${selectedSlug}-${tpl.block_type || 'tpl'}-${Date.now().toString().slice(-5)}`;
    try {
      await apiRequest('/api/v1/admin/cms/sections', {
        method: 'POST',
        body: JSON.stringify({
          id,
          page_slug: selectedSlug,
          block_type: tpl.block_type || 'text',
          sort_order: pageSections.length,
          visible: true,
          status: 'draft',
          content: tpl.template_json,
        }),
      });
      await onReloadCms();
      setSelectedSectionId(id);
      onNotify(`Inserted independent copy of "${tpl.name}".`);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Unable to insert template');
    }
  };

  // Inline rich-text formatting command on currently focused selection inside contentEditable
  const execRichFormat = (cmd: string, val?: string) => {
    try {
      document.execCommand(cmd, false, val);
    } catch {
      // ignore unsupported command
    }
  };

  const filteredBlocks = BLOCK_CATALOG.filter(
    (b) =>
      b.label.toLowerCase().includes(blockSearch.toLowerCase()) ||
      b.group.toLowerCase().includes(blockSearch.toLowerCase())
  );

  const filteredMedia = safeMediaProp.filter(
    (m) =>
      (m.title || '').toLowerCase().includes(mediaSearch.toLowerCase()) ||
      (m.category || '').toLowerCase().includes(mediaSearch.toLowerCase())
  );

  const activeContent = ((selectedSection?.content?.[cmsLang] || selectedSection?.content?.en || {}) as Record<string, unknown>);
  const activeStyle: VisualBlockStyle = selectedSection?.content?._style || {};

  return (
    <div className="space-y-3">
      {/* Top Visual Builder Toolbar */}
      <div className="bg-white border border-[#E2E0D6] rounded-lg p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-[#E2E0D6] p-0.5 bg-[#FAFAF7] text-xs">
            <button
              type="button"
              onClick={() => setBuilderMode('page')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${builderMode === 'page' ? 'bg-[#18201B] text-white' : 'text-[#525C56]'}`}
            >
              Page Canvas
            </button>
            <button
              type="button"
              onClick={() => setBuilderMode('chrome')}
              className={`px-2.5 py-1 rounded font-medium cursor-pointer ${builderMode === 'chrome' ? 'bg-[#18201B] text-white' : 'text-[#525C56]'}`}
            >
              Header &amp; Footer
            </button>
          </div>

          {builderMode === 'page' && (
            <>
              <select
                aria-label="Select CMS page"
                value={selectedSlug}
                onChange={(e) => setSelectedSlug(e.target.value)}
                className="px-2.5 py-1.5 text-xs font-medium bg-[#FAFAF7] border border-[#E2E0D6] rounded"
              >
                {safePagesProp.map((p) => (
                  <option key={p.slug} value={p.slug}>
                    /{p.slug === 'home' ? '' : p.slug} — {p.title.en}
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => setShowNewPage(true)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border border-[#E2E0D6] rounded hover:bg-[#F3F1EA] cursor-pointer"
              >
                <FilePlus2 className="w-3.5 h-3.5 text-[#38A333]" /> New Page
              </button>
              {!CORE_PROTECTED_SLUGS.has(selectedSlug) && (
                <button
                  type="button"
                  onClick={async () => {
                    await apiRequest(`/api/v1/admin/cms/pages/${encodeURIComponent(selectedSlug)}`, { method: 'DELETE' });
                    setSelectedSlug('home');
                    await onReloadCms();
                    onRefreshPublicData();
                    onNotify(`Deleted custom page /${selectedSlug}.`);
                  }}
                  className="px-2 py-1.5 text-xs text-red-700 border border-[#E2E0D6] rounded hover:bg-red-50 cursor-pointer"
                  title="Delete custom page"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </>
          )}
        </div>

        {/* Language Completeness + Viewport Switcher + Undo/Redo + Publish */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-[#FAFAF7] border border-[#E2E0D6] rounded p-0.5 text-[11px]">
            {(['en', 'ne', 'hi'] as LanguageCode[]).map((l) => (
              <button
                key={l}
                type="button"
                onClick={() => onChangeLang(l)}
                className={`px-2 py-1 rounded font-medium cursor-pointer ${cmsLang === l ? 'bg-[#1B6BB0] text-white' : 'text-[#525C56]'}`}
              >
                {l.toUpperCase()} ({translationStats[l]}%)
              </button>
            ))}
          </div>

          {builderMode === 'page' && (
            <>
              <div className="flex items-center gap-0.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded p-0.5">
                <button type="button" onClick={() => setViewport('desktop')} title="Desktop" className={`p-1.5 rounded cursor-pointer ${viewport === 'desktop' ? 'bg-white text-[#18201B] shadow-xs' : 'text-[#525C56]'}`}>
                  <Monitor className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => setViewport('tablet')} title="Tablet 768px" className={`p-1.5 rounded cursor-pointer ${viewport === 'tablet' ? 'bg-white text-[#18201B] shadow-xs' : 'text-[#525C56]'}`}>
                  <Tablet className="w-3.5 h-3.5" />
                </button>
                <button type="button" onClick={() => setViewport('mobile')} title="Mobile 375px" className={`p-1.5 rounded cursor-pointer ${viewport === 'mobile' ? 'bg-white text-[#18201B] shadow-xs' : 'text-[#525C56]'}`}>
                  <Smartphone className="w-3.5 h-3.5" />
                </button>
              </div>

              <button type="button" onClick={handleUndo} disabled={undoStack.length === 0} title="Undo" className="p-1.5 border border-[#E2E0D6] rounded disabled:opacity-40 cursor-pointer">
                <Undo2 className="w-3.5 h-3.5" />
              </button>
              <button type="button" onClick={handleRedo} disabled={redoStack.length === 0} title="Redo" className="p-1.5 border border-[#E2E0D6] rounded disabled:opacity-40 cursor-pointer">
                <Redo2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => setShowVersions((v) => !v)}
                className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs border rounded cursor-pointer ${showVersions ? 'bg-[#EDF4FA] border-[#1B6BB0] text-[#1B6BB0]' : 'border-[#E2E0D6]'}`}
              >
                <History className="w-3.5 h-3.5" /> Revisions
              </button>

              <button
                type="button"
                onClick={() => handleSaveSelected('draft')}
                disabled={!selectedSection}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-[#E2E0D6] rounded hover:bg-[#F3F1EA] cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" /> Save Draft{dirtyIds.size > 0 ? '*' : ''}
              </button>
              <button
                type="button"
                onClick={handlePublishEntirePage}
                className="inline-flex items-center gap-1 px-3.5 py-1.5 text-xs font-medium rounded bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer"
              >
                <Check className="w-3.5 h-3.5" /> Publish Page Live
              </button>
            </>
          )}
        </div>
      </div>

      {/* New Page Modal */}
      {showNewPage && (
        <form onSubmit={handleCreatePage} className="bg-white border border-[#1B6BB0] rounded-lg p-4 grid sm:grid-cols-4 gap-3 text-xs items-end">
          <div>
            <label className="block text-[#525C56] mb-1">URL Slug</label>
            <input required value={newPageSlug} onChange={(e) => setNewPageSlug(e.target.value)} placeholder="e.g. retreat-packages" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
          </div>
          <div>
            <label className="block text-[#525C56] mb-1">Page Title</label>
            <input required value={newPageTitle} onChange={(e) => setNewPageTitle(e.target.value)} placeholder="Pilgrim Retreat Packages" className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
          </div>
          <label className="flex items-center gap-2 py-1.5 cursor-pointer">
            <input type="checkbox" checked={newPageNav} onChange={(e) => setNewPageNav(e.target.checked)} /> Show in Menu Directory
          </label>
          <div className="flex gap-2 justify-end">
            <button type="button" onClick={() => setShowNewPage(false)} className="px-3 py-1.5 border border-[#E2E0D6] rounded cursor-pointer">Cancel</button>
            <button type="submit" className="px-3.5 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer">Create Page</button>
          </div>
        </form>
      )}

      {/* HEADER & FOOTER CHROME BUILDER MODE */}
      {builderMode === 'chrome' && chrome && (
        <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-6 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E0D6] pb-3">
            <div>
              <h3 className="text-base font-semibold text-[#18201B]">Header &amp; Footer Global Builder ({cmsLang.toUpperCase()})</h3>
              <p className="text-[#525C56]">Changes apply across the live sticky header, navigation links, CTA button, and 5-column directory footer.</p>
            </div>
            <button
              type="button"
              onClick={async () => {
                try {
                  await apiRequest('/api/v1/admin/cms/chrome', {
                    method: 'PUT',
                    body: JSON.stringify({ config: chrome }),
                  });
                  onRefreshPublicData();
                  onNotify('Header & Footer global design published.');
                } catch (err) {
                  onNotify(err instanceof Error ? err.message : 'Unable to save Header & Footer');
                }
              }}
              className="px-4 py-2 rounded bg-[#38A333] text-white font-medium cursor-pointer"
            >
              Publish Header &amp; Footer
            </button>
          </div>

          <div className="grid lg:grid-cols-2 gap-6">
            <div className="space-y-4">
              <h4 className="font-semibold text-sm text-[#18201B]">Sticky Header Settings</h4>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#525C56] mb-1">Logo URL</label>
                  <input value={chrome.header.logoUrl} onChange={(e) => setChrome({ ...chrome, header: { ...chrome.header, logoUrl: e.target.value } })} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">CTA Button Text ({cmsLang.toUpperCase()})</label>
                  <input value={chrome.header.ctaLabel[cmsLang] || ''} onChange={(e) => setChrome({ ...chrome, header: { ...chrome.header, ctaLabel: { ...chrome.header.ctaLabel, [cmsLang]: e.target.value } } })} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">CTA Color</label>
                  <input type="color" value={chrome.header.ctaColor || '#38A333'} onChange={(e) => setChrome({ ...chrome, header: { ...chrome.header, ctaColor: e.target.value } })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Header Background</label>
                  <input type="color" value={chrome.header.bgColor || '#FFFFFF'} onChange={(e) => setChrome({ ...chrome, header: { ...chrome.header, bgColor: e.target.value } })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                </div>
              </div>
              <div className="flex gap-5">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={chrome.header.sticky} onChange={(e) => setChrome({ ...chrome, header: { ...chrome.header, sticky: e.target.checked } })} /> Sticky on Scroll
                </label>
                <label className="flex items-center gap-2 cursor-pointer">
                  <input type="checkbox" checked={chrome.header.showLanguageSwitcher} onChange={(e) => setChrome({ ...chrome, header: { ...chrome.header, showLanguageSwitcher: e.target.checked } })} /> Show Language Switcher
                </label>
              </div>
              <div className="space-y-2">
                <div className="font-semibold text-[#18201B]">Navigation Menu Items</div>
                {chrome.header.navItems.map((navItem, idx) => (
                  <div key={navItem.id} className="flex items-center gap-2 bg-[#FAFAF7] p-2 rounded border border-[#E2E0D6]">
                    <input
                      type="checkbox"
                      checked={navItem.visible}
                      onChange={(e) => {
                        const next = [...chrome.header.navItems];
                        next[idx] = { ...navItem, visible: e.target.checked };
                        setChrome({ ...chrome, header: { ...chrome.header, navItems: next } });
                      }}
                    />
                    <input
                      value={navItem.label[cmsLang] || ''}
                      onChange={(e) => {
                        const next = [...chrome.header.navItems];
                        next[idx] = { ...navItem, label: { ...navItem.label, [cmsLang]: e.target.value } };
                        setChrome({ ...chrome, header: { ...chrome.header, navItems: next } });
                      }}
                      className="flex-1 px-2 py-1 border border-[#E2E0D6] rounded bg-white"
                    />
                    <input
                      value={navItem.route}
                      onChange={(e) => {
                        const next = [...chrome.header.navItems];
                        next[idx] = { ...navItem, route: e.target.value };
                        setChrome({ ...chrome, header: { ...chrome.header, navItems: next } });
                      }}
                      className="w-32 px-2 py-1 border border-[#E2E0D6] rounded bg-white font-mono"
                    />
                  </div>
                ))}
              </div>
            </div>

            <div className="space-y-4">
              <h4 className="font-semibold text-sm text-[#18201B]">Footer Settings ({cmsLang.toUpperCase()})</h4>
              <div>
                <label className="block text-[#525C56] mb-1">Footer Brand Summary</label>
                <textarea rows={2} value={chrome.footer.description[cmsLang] || ''} onChange={(e) => setChrome({ ...chrome, footer: { ...chrome.footer, description: { ...chrome.footer.description, [cmsLang]: e.target.value } } })} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
              </div>
              <div>
                <label className="block text-[#525C56] mb-1">Copyright Bar Text</label>
                <input value={chrome.footer.copyright[cmsLang] || ''} onChange={(e) => setChrome({ ...chrome, footer: { ...chrome.footer, copyright: { ...chrome.footer.copyright, [cmsLang]: e.target.value } } })} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[#525C56] mb-1">Footer Background</label>
                  <input type="color" value={chrome.footer.bgColor || '#FFFFFF'} onChange={(e) => setChrome({ ...chrome, footer: { ...chrome.footer, bgColor: e.target.value } })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">Footer Text Color</label>
                  <input type="color" value={chrome.footer.textColor || '#525C56'} onChange={(e) => setChrome({ ...chrome, footer: { ...chrome.footer, textColor: e.target.value } })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                </div>
              </div>
              <div className="space-y-2">
                <div className="font-semibold text-[#18201B]">Footer Column Headings</div>
                <div className="grid grid-cols-2 gap-2">
                  {chrome.footer.columns.map((col, idx) => (
                    <input
                      key={col.id}
                      value={col.title[cmsLang] || ''}
                      onChange={(e) => {
                        const next = [...chrome.footer.columns];
                        next[idx] = { ...col, title: { ...col.title, [cmsLang]: e.target.value } };
                        setChrome({ ...chrome, footer: { ...chrome.footer, columns: next } });
                      }}
                      className="px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                    />
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* 3-PANEL ELEMENTOR / WEBFLOW VISUAL PAGE BUILDER WORKSPACE */}
      {builderMode === 'page' && (
        <div className="grid lg:grid-cols-12 gap-3 items-start">
          {/* LEFT PANEL: Blocks A-Z, Reusable Templates, Media Library, Page Layers */}
          <aside className="lg:col-span-3 bg-white border border-[#E2E0D6] rounded-lg overflow-hidden flex flex-col max-h-[780px]">
            <div className="grid grid-cols-4 border-b border-[#E2E0D6] text-[11px] font-medium bg-[#FAFAF7]">
              {[
                { id: 'blocks', label: 'Blocks', icon: Plus },
                { id: 'templates', label: 'Templates', icon: LayoutTemplate },
                { id: 'media', label: 'Media', icon: ImageIcon },
                { id: 'layers', label: 'Layers', icon: Layers },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setLeftTab(t.id as typeof leftTab)}
                  className={`py-2.5 flex flex-col items-center gap-0.5 cursor-pointer ${leftTab === t.id ? 'bg-white text-[#1B6BB0] border-b-2 border-[#1B6BB0]' : 'text-[#525C56]'}`}
                >
                  <t.icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            <div className="p-3 overflow-y-auto space-y-2.5 flex-1 text-xs">
              {leftTab === 'blocks' && (
                <>
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 absolute left-2.5 top-2 text-[#525C56]" />
                    <input
                      value={blockSearch}
                      onChange={(e) => setBlockSearch(e.target.value)}
                      placeholder="Search blocks (drag or click)..."
                      className="w-full pl-8 pr-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-1.5">
                    {filteredBlocks.map((b) => (
                      <button
                        key={b.type}
                        type="button"
                        draggable
                        onDragStart={() => setDraggedNewBlockType(b.type)}
                        onDragEnd={() => {
                          setDraggedNewBlockType(null);
                          setDropTargetId(null);
                        }}
                        onClick={() => handleAddBlock(b.type)}
                        className="w-full text-left px-2.5 py-2 rounded border border-[#E2E0D6] bg-[#FAFAF7] hover:border-[#38A333] hover:bg-[#EEF7EE] flex items-center justify-between cursor-grab"
                      >
                        <div>
                          <div className="font-medium text-[#18201B]">{b.label}</div>
                          <div className="text-[10px] text-[#525C56]">{b.group}</div>
                        </div>
                        <Plus className="w-3.5 h-3.5 text-[#38A333]" />
                      </button>
                    ))}
                  </div>
                </>
              )}

              {leftTab === 'templates' && (
                <div className="space-y-2">
                  <div className="text-[11px] text-[#525C56]">Click a template to insert an independent editable copy onto this page.</div>
                  {templates.map((tpl) => (
                    <div key={tpl.id} className="p-2.5 border border-[#E2E0D6] rounded bg-[#FAFAF7] space-y-1.5">
                      <div className="font-semibold text-[#18201B]">{tpl.name}</div>
                      <div className="text-[10px] font-mono text-[#1B6BB0]">{tpl.category} · {tpl.block_type}</div>
                      <div className="flex gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => handleInsertTemplate(tpl)}
                          className="flex-1 py-1 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                        >
                          Insert Copy
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/v1/admin/cms/templates/${encodeURIComponent(tpl.id)}`, { method: 'DELETE' });
                            loadExtraBuilderData();
                          }}
                          className="px-2 py-1 rounded border border-[#E2E0D6] text-red-700 cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {leftTab === 'media' && (
                <>
                  <input
                    value={mediaSearch}
                    onChange={(e) => setMediaSearch(e.target.value)}
                    placeholder="Filter 56+ verified photos..."
                    className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                  />
                  <div className="grid grid-cols-2 gap-2">
                    {filteredMedia.slice(0, 24).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => {
                          if (selectedSection) {
                            updateSectionField('image', m.url);
                            onNotify(`Applied ${m.title} to selected block.`);
                          }
                        }}
                        className="border border-[#E2E0D6] rounded overflow-hidden text-left hover:border-[#1B6BB0] cursor-pointer"
                      >
                        <img src={m.url} alt={m.title} className="w-full h-16 object-cover bg-[#F3F1EA]" loading="lazy" />
                        <div className="p-1 text-[10px] truncate">{m.title}</div>
                      </button>
                    ))}
                  </div>
                </>
              )}

              {leftTab === 'layers' && (
                <div className="space-y-1.5">
                  {pageSections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      onClick={() => setSelectedSectionId(sec.id)}
                      className={`p-2 rounded border flex items-center justify-between gap-1 cursor-pointer ${
                        selectedSection?.id === sec.id ? 'border-[#1B6BB0] bg-[#EDF4FA]' : 'border-[#E2E0D6] bg-[#FAFAF7]'
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="font-mono font-semibold truncate text-[11px]">{sec.block_type}</div>
                        <div className="text-[10px] text-[#525C56] truncate">{sec.id} · {sec.status}</div>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button type="button" onClick={(e) => { e.stopPropagation(); moveLayer(sec.id, -1); }} disabled={idx === 0} className="p-1 hover:bg-white rounded disabled:opacity-30 cursor-pointer"><ArrowUp className="w-3 h-3" /></button>
                        <button type="button" onClick={(e) => { e.stopPropagation(); moveLayer(sec.id, 1); }} disabled={idx === pageSections.length - 1} className="p-1 hover:bg-white rounded disabled:opacity-30 cursor-pointer"><ArrowDown className="w-3 h-3" /></button>
                        <button
                          type="button"
                          onClick={async (e) => {
                            e.stopPropagation();
                            await apiRequest('/api/v1/admin/cms/sections', {
                              method: 'POST',
                              body: JSON.stringify({ ...sec, visible: !sec.visible }),
                            });
                            await onReloadCms();
                            onRefreshPublicData();
                          }}
                          className="p-1 hover:bg-white rounded cursor-pointer"
                        >
                          {sec.visible ? <Eye className="w-3 h-3 text-[#257521]" /> : <EyeOff className="w-3 h-3 text-[#525C56]" />}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </aside>

          {/* CENTER PANEL: Live WYSIWYG Drag-and-Drop Canvas + Inline Rich-Text Toolbar */}
          <div className="lg:col-span-6 space-y-2">
            {/* Inline Rich-Text Formatting Bar + Overflow Indicator */}
            <div className="bg-white border border-[#E2E0D6] rounded-lg px-3 py-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[11px] text-[#525C56] mr-1">Inline Text:</span>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); execRichFormat('bold'); }} className="p-1 rounded hover:bg-[#F3F1EA]" title="Bold"><Bold className="w-3.5 h-3.5" /></button>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); execRichFormat('italic'); }} className="p-1 rounded hover:bg-[#F3F1EA]" title="Italic"><Italic className="w-3.5 h-3.5" /></button>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); execRichFormat('underline'); }} className="p-1 rounded hover:bg-[#F3F1EA]" title="Underline"><Underline className="w-3.5 h-3.5" /></button>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); execRichFormat('insertUnorderedList'); }} className="p-1 rounded hover:bg-[#F3F1EA]" title="Bullet List"><List className="w-3.5 h-3.5" /></button>
                <button type="button" onMouseDown={(e) => { e.preventDefault(); execRichFormat('insertOrderedList'); }} className="p-1 rounded hover:bg-[#F3F1EA]" title="Numbered List"><ListOrdered className="w-3.5 h-3.5" /></button>
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    const href = window.prompt('Enter internal path (e.g. /booking) or https:// URL', '/booking');
                    if (href) execRichFormat('createLink', href);
                  }}
                  className="p-1 rounded hover:bg-[#F3F1EA]"
                  title="Insert Link"
                >
                  <LinkIcon className="w-3.5 h-3.5" />
                </button>
              </div>
              {hasOverflow && (
                <span className="inline-flex items-center gap-1 text-[11px] text-amber-800 font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" /> Horizontal overflow detected on {viewport}
                </span>
              )}
            </div>

            {/* Revision Drawer */}
            {showVersions && selectedSection && (
              <div className="bg-white border border-[#1B6BB0] rounded-lg p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between font-semibold text-[#18201B]">
                  <span>Saved Revisions for {selectedSection.id}</span>
                  <button type="button" onClick={() => setShowVersions(false)} className="text-[#525C56] cursor-pointer">Close</button>
                </div>
                {versions.length === 0 ? (
                  <p className="text-[#525C56]">No revisions saved yet.</p>
                ) : (
                  <div className="max-h-36 overflow-y-auto divide-y divide-[#E2E0D6]">
                    {versions.map((v) => (
                      <div key={v.id} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="font-mono">v#{v.version_number || v.id} · {v.created_by} · {v.created_at}</span>
                        <button
                          type="button"
                          onClick={async () => {
                            await apiRequest(`/api/v1/admin/cms/versions/${v.id}/restore`, { method: 'POST' });
                            await onReloadCms();
                            onRefreshPublicData();
                            loadVersions(selectedSection.id);
                            onNotify(`Restored revision #${v.id}.`);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[#1B6BB0] text-[#1B6BB0] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" /> Restore
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Live Canvas Preview Frame */}
            <div className="bg-[#E9E7DE] border border-[#E2E0D6] rounded-lg p-3 max-h-[720px] overflow-y-auto">
              <div
                ref={canvasFrameRef}
                className={`mx-auto bg-[#FAFAF7] border border-[#E2E0D6] rounded shadow-xs overflow-x-auto transition-all space-y-3 p-3 ${
                  viewport === 'mobile' ? 'max-w-[375px]' : viewport === 'tablet' ? 'max-w-[768px]' : 'w-full'
                }`}
              >
                {pageSections.length === 0 && (
                  <div
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={() => {
                      if (draggedNewBlockType) {
                        handleAddBlock(draggedNewBlockType, 0);
                        setDraggedNewBlockType(null);
                      }
                    }}
                    className="p-10 border-2 border-dashed border-[#1B6BB0]/40 rounded-lg text-center text-xs text-[#525C56]"
                  >
                    No visual sections on this page yet. Click or drag a block from the left panel.
                  </div>
                )}

                {pageSections.map((sec) => {
                  const isSel = selectedSection?.id === sec.id;
                  return (
                    <div
                      key={sec.id}
                      draggable
                      onDragStart={() => setDraggedSectionId(sec.id)}
                      onDragOver={(e) => {
                        e.preventDefault();
                        setDropTargetId(sec.id);
                      }}
                      onDragLeave={() => {
                        if (dropTargetId === sec.id) setDropTargetId(null);
                      }}
                      onDrop={(e) => {
                        e.preventDefault();
                        handleReorderDrop(sec.id);
                      }}
                      className={`group relative rounded transition-all ${
                        dropTargetId === sec.id ? 'border-t-4 border-[#38A333] pt-1' : ''
                      }`}
                    >
                      {/* Section Canvas Pill Header */}
                      <div className="flex items-center justify-between px-2.5 py-1 bg-[#18201B] text-white text-[10px] rounded-t font-mono">
                        <div className="flex items-center gap-1.5">
                          <GripVertical className="w-3 h-3 cursor-grab" />
                          <span>{sec.block_type}</span>
                          <span className="text-white/70">· {sec.status}</span>
                          {!sec.visible && <span className="text-amber-300">· hidden</span>}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={async (e) => {
                              e.stopPropagation();
                              const res = await apiRequest<{ id: string }>(`/api/v1/admin/cms/sections/${encodeURIComponent(sec.id)}/duplicate`, { method: 'POST' });
                              await onReloadCms();
                              setSelectedSectionId(res.id);
                              onNotify('Block duplicated.');
                            }}
                            title="Duplicate"
                            className="hover:text-[#38A333] cursor-pointer"
                          >
                            <Copy className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteSection(sec.id);
                            }}
                            title="Delete block"
                            className="hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      <div className="bg-white rounded-b border border-t-0 border-[#E2E0D6]">
                        <CmsVisualSectionRenderer
                          section={sec}
                          lang={cmsLang}
                          hotel={hotelSettings}
                          roomTypes={roomTypes}
                          menu={menu}
                          media={mediaAssets}
                          spaServices={spaServices}
                          banquetVenues={banquetVenues}
                          previewViewport={viewport}
                          isBuilderPreview
                          isSelected={isSel}
                          onSelectSection={() => setSelectedSectionId(sec.id)}
                          onInlineChange={(field, htmlVal) => {
                            if (selectedSection?.id !== sec.id) return;
                            updateSectionField(field, sanitizeHtmlClient(htmlVal));
                          }}
                        />
                      </div>
                    </div>
                  );
                })}

                {/* Explicit Bottom Drop Zone */}
                <div
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropTargetId('__BOTTOM__');
                  }}
                  onDragLeave={() => setDropTargetId(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggedNewBlockType) {
                      handleAddBlock(draggedNewBlockType, pageSections.length);
                      setDraggedNewBlockType(null);
                    }
                    setDropTargetId(null);
                  }}
                  className={`py-4 border-2 border-dashed rounded text-center text-[11px] transition-colors ${
                    dropTargetId === '__BOTTOM__' ? 'border-[#38A333] bg-[#EEF7EE] text-[#257521]' : 'border-[#D1CFC4] text-[#525C56]'
                  }`}
                >
                  Drop a block here to append to /{selectedSlug === 'home' ? '' : selectedSlug}
                </div>
              </div>
            </div>
          </div>

          {/* RIGHT PANEL: Inspector (Content, Style, Layout & Workflow) */}
          <aside className="lg:col-span-3 bg-white border border-[#E2E0D6] rounded-lg overflow-hidden flex flex-col max-h-[780px]">
            <div className="grid grid-cols-3 border-b border-[#E2E0D6] text-[11px] font-medium bg-[#FAFAF7]">
              {[
                { id: 'content', label: 'Content', icon: Type },
                { id: 'style', label: 'Style', icon: Palette },
                { id: 'layout', label: 'Publish', icon: Settings2 },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setRightTab(t.id as typeof rightTab)}
                  className={`py-2.5 flex items-center justify-center gap-1 cursor-pointer ${rightTab === t.id ? 'bg-white text-[#1B6BB0] border-b-2 border-[#1B6BB0]' : 'text-[#525C56]'}`}
                >
                  <t.icon className="w-3.5 h-3.5" />
                  <span>{t.label}</span>
                </button>
              ))}
            </div>

            {!selectedSection ? (
              <div className="p-4 text-xs text-[#525C56]">Select or add a section to configure properties.</div>
            ) : (
              <div className="p-3.5 overflow-y-auto space-y-3.5 flex-1 text-xs">
                <div className="text-[11px] font-mono text-[#1B6BB0] border-b border-[#E2E0D6] pb-2">
                  Editing: {selectedSection.id} ({cmsLang.toUpperCase()})
                </div>

                {rightTab === 'content' && (
                  <>
                    <div>
                      <label className="block text-[#525C56] mb-1">Kicker / Eyebrow</label>
                      <input
                        value={String(activeContent.kicker || '')}
                        onChange={(e) => updateSectionField('kicker', e.target.value)}
                        className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[#525C56] mb-1">Heading / Title</label>
                      <input
                        value={String(activeContent.title ?? activeContent.heading ?? '')}
                        onChange={(e) =>
                          updateSectionField(selectedSection.block_type === 'hero' ? 'title' : 'heading', e.target.value)
                        }
                        className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                      />
                    </div>
                    <div>
                      <label className="block text-[#525C56] mb-1">
                        {selectedSection.block_type === 'rich_text' ? 'Sanitized Rich Text HTML' : 'Body / Subtitle Copy'}
                      </label>
                      <textarea
                        rows={5}
                        value={String(activeContent.html ?? activeContent.subtitle ?? activeContent.body ?? '')}
                        onChange={(e) => {
                          const key =
                            selectedSection.block_type === 'rich_text'
                              ? 'html'
                              : selectedSection.block_type === 'hero'
                                ? 'subtitle'
                                : 'body';
                          updateSectionField(key, e.target.value);
                        }}
                        className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono text-[11px]"
                      />
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[#525C56] mb-1">CTA Button Label</label>
                        <input
                          value={String(activeContent.ctaLabel || '')}
                          onChange={(e) => updateSectionField('ctaLabel', e.target.value)}
                          className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded"
                        />
                      </div>
                      <div>
                        <label className="block text-[#525C56] mb-1">CTA Target Route</label>
                        <input
                          value={String(activeContent.ctaRoute || '')}
                          onChange={(e) => updateSectionField('ctaRoute', e.target.value)}
                          placeholder="booking"
                          className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded font-mono"
                        />
                      </div>
                    </div>
                    <div>
                      <label className="block text-[#525C56] mb-1">Image URL (or select from Media tab)</label>
                      <input
                        value={String(activeContent.image || '')}
                        onChange={(e) => updateSectionField('image', e.target.value)}
                        placeholder="/assets/hotel/..."
                        className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono text-[11px]"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleSaveSelected('published')}
                      className="w-full py-2 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] cursor-pointer"
                    >
                      Save &amp; Publish Block
                    </button>
                  </>
                )}

                {rightTab === 'style' && (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[#525C56] mb-1">Background Color</label>
                        <input type="color" value={activeStyle.bgColor || '#FFFFFF'} onChange={(e) => updateSectionStyle({ bgColor: e.target.value })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                      </div>
                      <div>
                        <label className="block text-[#525C56] mb-1">Text Color</label>
                        <input type="color" value={activeStyle.textColor || '#18201B'} onChange={(e) => updateSectionStyle({ textColor: e.target.value })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                      </div>
                      <div>
                        <label className="block text-[#525C56] mb-1">Heading Color</label>
                        <input type="color" value={activeStyle.headingColor || '#18201B'} onChange={(e) => updateSectionStyle({ headingColor: e.target.value })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                      </div>
                      <div>
                        <label className="block text-[#525C56] mb-1">Accent / Button</label>
                        <input type="color" value={activeStyle.accentColor || '#38A333'} onChange={(e) => updateSectionStyle({ accentColor: e.target.value })} className="h-8 w-full border border-[#E2E0D6] rounded" />
                      </div>
                    </div>

                    <div>
                      <label className="block text-[#525C56] mb-1">Alignment</label>
                      <div className="grid grid-cols-3 gap-1">
                        {(['left', 'center', 'right'] as const).map((a) => (
                          <button
                            key={a}
                            type="button"
                            onClick={() => updateSectionStyle({ align: a })}
                            className={`py-1.5 border rounded flex items-center justify-center cursor-pointer ${activeStyle.align === a ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'border-[#E2E0D6]'}`}
                          >
                            {a === 'left' ? <AlignLeft className="w-3.5 h-3.5" /> : a === 'center' ? <AlignCenter className="w-3.5 h-3.5" /> : <AlignRight className="w-3.5 h-3.5" />}
                          </button>
                        ))}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[#525C56] mb-1">Vertical Padding</label>
                        <select value={activeStyle.paddingY || 'md'} onChange={(e) => updateSectionStyle({ paddingY: e.target.value as VisualBlockStyle['paddingY'] })} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded">
                          <option value="none">None</option>
                          <option value="sm">Compact</option>
                          <option value="md">Standard</option>
                          <option value="lg">Spacious</option>
                          <option value="xl">Hero XL</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[#525C56] mb-1">Container Width</label>
                        <select value={activeStyle.maxWidth || 'wide'} onChange={(e) => updateSectionStyle({ maxWidth: e.target.value as VisualBlockStyle['maxWidth'] })} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded">
                          <option value="narrow">Narrow</option>
                          <option value="standard">Standard</option>
                          <option value="wide">Wide (1280px)</option>
                          <option value="full">Full Width</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[#525C56] mb-1">Font Family</label>
                        <select value={activeStyle.fontFamily || 'sans'} onChange={(e) => updateSectionStyle({ fontFamily: e.target.value as VisualBlockStyle['fontFamily'] })} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded">
                          <option value="sans">Inter Sans</option>
                          <option value="serif">Editorial Serif</option>
                          <option value="mono">Technical Mono</option>
                        </select>
                      </div>
                      <div>
                        <label className="block text-[#525C56] mb-1">Heading Scale</label>
                        <select value={activeStyle.headingSize || 'lg'} onChange={(e) => updateSectionStyle({ headingSize: e.target.value as VisualBlockStyle['headingSize'] })} className="w-full px-2 py-1.5 border border-[#E2E0D6] rounded">
                          <option value="sm">Small</option>
                          <option value="md">Medium</option>
                          <option value="lg">Large</option>
                          <option value="xl">Display XL</option>
                        </select>
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => updateSelectedSection((s) => ({ ...s, content: { ...s.content, _style: {} } }))}
                      className="w-full py-1.5 border border-[#E2E0D6] rounded hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      Reset Custom Styles
                    </button>
                  </>
                )}

                {rightTab === 'layout' && (
                  <>
                    <div>
                      <label className="block text-[#525C56] mb-1">Publish Workflow Status</label>
                      <select
                        value={selectedSection.status}
                        onChange={(e) =>
                          updateSelectedSection((s) => ({ ...s, status: e.target.value as CmsSection['status'] }))
                        }
                        className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded"
                      >
                        <option value="draft">Draft (Hidden from public)</option>
                        <option value="in_review">In Review</option>
                        <option value="approved">Approved</option>
                        <option value="published">Published Live</option>
                        <option value="scheduled">Scheduled</option>
                      </select>
                    </div>

                    <div className="space-y-1.5 pt-1">
                      <div className="font-semibold text-[#18201B]">Responsive Visibility</div>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={selectedSection.visible} onChange={(e) => updateSelectedSection((s) => ({ ...s, visible: e.target.checked }))} /> Visible on Website
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={Boolean(activeStyle.hideOnDesktop)} onChange={(e) => updateSectionStyle({ hideOnDesktop: e.target.checked })} /> Hide on Desktop
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={Boolean(activeStyle.hideOnTablet)} onChange={(e) => updateSectionStyle({ hideOnTablet: e.target.checked })} /> Hide on Tablet
                      </label>
                      <label className="flex items-center gap-2 cursor-pointer">
                        <input type="checkbox" checked={Boolean(activeStyle.hideOnMobile)} onChange={(e) => updateSectionStyle({ hideOnMobile: e.target.checked })} /> Hide on Mobile
                      </label>
                    </div>

                    <div className="pt-2 border-t border-[#E2E0D6] space-y-2">
                      <div className="font-semibold text-[#18201B]">Save as Reusable Template</div>
                      <div className="flex gap-1.5">
                        <input
                          value={templateNameInput}
                          onChange={(e) => setTemplateNameInput(e.target.value)}
                          placeholder="Template name..."
                          className="flex-1 px-2 py-1.5 border border-[#E2E0D6] rounded"
                        />
                        <button
                          type="button"
                          onClick={handleSaveAsTemplate}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded bg-[#1B6BB0] text-white cursor-pointer"
                        >
                          <BookmarkPlus className="w-3.5 h-3.5" /> Save
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-2">
                      <button
                        type="button"
                        onClick={() => handleSaveSelected('draft')}
                        className="py-2 border border-[#E2E0D6] rounded hover:bg-[#F3F1EA] cursor-pointer"
                      >
                        Save Draft
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveSelected('published')}
                        className="py-2 rounded bg-[#38A333] text-white font-medium cursor-pointer"
                      >
                        Publish Block
                      </button>
                    </div>
                  </>
                )}
              </div>
            )}
          </aside>
        </div>
      )}
    </div>
  );
};
