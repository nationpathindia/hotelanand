import React, { useState } from 'react';
import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Expand, MapPin, MessageCircle, Phone } from 'lucide-react';
import { pickLocalized } from '../lib/i18n';
import { sanitizeHtmlClient } from '../lib/sanitizeHtml';
import type {
  BanquetVenue,
  CmsSection,
  HotelSettings,
  LanguageCode,
  MediaAsset,
  RestaurantMenuItem,
  RoomType,
  SpaService,
  VisualBlockStyle,
} from '../types/hospitality';
import { SafeHotelImage } from './LightboxGallery';

interface CmsVisualSectionRendererProps {
  section: CmsSection;
  lang: LanguageCode;
  hotel?: HotelSettings | null;
  roomTypes?: RoomType[];
  menu?: RestaurantMenuItem[];
  media?: MediaAsset[];
  spaServices?: SpaService[];
  banquetVenues?: BanquetVenue[];
  previewViewport?: 'desktop' | 'tablet' | 'mobile';
  isBuilderPreview?: boolean;
  isSelected?: boolean;
  onSelectSection?: () => void;
  onNavigate?: (route: string, opts?: { roomTypeId?: string; checkIn?: string; checkOut?: string }) => void;
  onOpenLightbox?: (images: { url: string; title?: string; caption?: string }[], index?: number) => void;
  onOpenCompare?: () => void;
  onInlineChange?: (field: string, value: string) => void;
}

const PAD_Y: Record<string, string> = {
  none: 'py-0',
  sm: 'py-4',
  md: 'py-8',
  lg: 'py-12',
  xl: 'py-16',
};

const PAD_X: Record<string, string> = {
  none: 'px-0',
  sm: 'px-3',
  md: 'px-5',
  lg: 'px-8',
};

const MAX_W: Record<string, string> = {
  narrow: 'max-w-3xl',
  standard: 'max-w-5xl',
  wide: 'max-w-7xl',
  full: 'max-w-full',
};

const RAD: Record<string, string> = {
  none: 'rounded-none',
  sm: 'rounded',
  md: 'rounded-lg',
  lg: 'rounded-xl',
};

const HEAD_SIZE: Record<string, string> = {
  sm: 'text-xl sm:text-2xl',
  md: 'text-2xl sm:text-3xl',
  lg: 'text-3xl sm:text-4xl',
  xl: 'text-4xl sm:text-5xl',
};

export const CmsVisualSectionRenderer: React.FC<CmsVisualSectionRendererProps> = ({
  section,
  lang,
  hotel,
  roomTypes = [],
  menu = [],
  media = [],
  spaServices = [],
  banquetVenues = [],
  previewViewport,
  isBuilderPreview = false,
  isSelected = false,
  onSelectSection,
  onNavigate,
  onOpenLightbox,
  onOpenCompare,
  onInlineChange,
}) => {
  const [openAccIdx, setOpenAccIdx] = useState<number | null>(0);
  const [activeTabIdx, setActiveTabIdx] = useState<number>(0);
  const [carouselIdx, setCarouselIdx] = useState<number>(0);
  const [widgetIn, setWidgetIn] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [widgetOut, setWidgetOut] = useState(() => new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10));

  const style: VisualBlockStyle = section.content?._style || {};
  const rawContent = (section.content?.[lang] || section.content?.en || {}) as Record<string, unknown>;
  const c = rawContent as Record<string, string>;

  // Responsive visibility
  if (previewViewport) {
    if (previewViewport === 'desktop' && style.hideOnDesktop) {
      return isBuilderPreview ? (
        <div onClick={onSelectSection} className="px-4 py-2 border border-dashed border-[#E2E0D6] text-[11px] text-[#525C56] bg-[#F3F1EA]/60 cursor-pointer">
          Hidden on Desktop ({section.block_type}) — Click to inspect
        </div>
      ) : null;
    }
    if (previewViewport === 'tablet' && style.hideOnTablet) {
      return isBuilderPreview ? (
        <div onClick={onSelectSection} className="px-4 py-2 border border-dashed border-[#E2E0D6] text-[11px] text-[#525C56] bg-[#F3F1EA]/60 cursor-pointer">
          Hidden on Tablet ({section.block_type}) — Click to inspect
        </div>
      ) : null;
    }
    if (previewViewport === 'mobile' && style.hideOnMobile) {
      return isBuilderPreview ? (
        <div onClick={onSelectSection} className="px-4 py-2 border border-dashed border-[#E2E0D6] text-[11px] text-[#525C56] bg-[#F3F1EA]/60 cursor-pointer">
          Hidden on Mobile ({section.block_type}) — Click to inspect
        </div>
      ) : null;
    }
  }

  const visClasses = [
    style.hideOnMobile ? 'hidden sm:block' : '',
    style.hideOnTablet ? 'sm:hidden lg:block' : '',
    style.hideOnDesktop ? 'lg:hidden' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const wrapperInlineStyle: React.CSSProperties = {
    backgroundColor: style.bgColor || undefined,
    backgroundImage: style.gradient
      ? style.gradient
      : style.bgImage
        ? `url(${style.bgImage})`
        : undefined,
    backgroundSize: style.bgImage ? 'cover' : undefined,
    backgroundPosition: style.bgImage ? 'center' : undefined,
    color: style.textColor || undefined,
    borderColor: style.borderColor || undefined,
  };

  const alignClass = style.align === 'center' ? 'text-center' : style.align === 'right' ? 'text-right' : 'text-left';
  const fontClass = style.fontFamily === 'serif' ? 'font-serif' : style.fontFamily === 'mono' ? 'font-mono' : 'font-sans';
  const headClass = HEAD_SIZE[style.headingSize || 'lg'] || HEAD_SIZE.lg;
  const padYClass = PAD_Y[style.paddingY || 'md'] || PAD_Y.md;
  const padXClass = PAD_X[style.paddingX || 'md'] || PAD_X.md;
  const maxWClass = MAX_W[style.maxWidth || 'wide'] || MAX_W.wide;
  const radClass = RAD[style.borderRadius || 'md'] || RAD.md;
  const borderClass = style.borderWidth === '1' ? 'border border-[#E2E0D6]' : '';
  const shadowClass = style.shadow === 'sm' ? 'shadow-sm' : style.shadow === 'md' ? 'shadow-md' : '';

  const nav = (r: string, opts?: { roomTypeId?: string; checkIn?: string; checkOut?: string }) => {
    if (isBuilderPreview) return;
    onNavigate?.(r, opts);
  };

  const renderEditableText = (field: string, fallbackText: string, tag: 'h1' | 'h2' | 'h3' | 'p' = 'p', className = '') => {
    const val = c[field] || fallbackText;
    const html = sanitizeHtmlClient(val);
    const props = {
      className,
      style: tag !== 'p' && style.headingColor ? { color: style.headingColor } : undefined,
      dangerouslySetInnerHTML: { __html: html },
    };
    if (isBuilderPreview && isSelected && onInlineChange) {
      const EditTag = tag;
      return (
        <EditTag
          contentEditable
          suppressContentEditableWarning
          onBlur={(e) => onInlineChange(field, sanitizeHtmlClient(e.currentTarget.innerHTML))}
          onClick={(e) => e.stopPropagation()}
          className={`${className} outline-dashed outline-1 outline-[#1B6BB0]/60 focus:outline-[#38A333] rounded px-1 -mx-1`}
          style={tag !== 'p' && style.headingColor ? { color: style.headingColor } : undefined}
          dangerouslySetInnerHTML={{ __html: html }}
        />
      );
    }
    const Tag = tag;
    return <Tag {...props} />;
  };

  const colCount = Number(style.columnsCount || 3);
  const gridColsClass =
    colCount === 2 ? 'grid md:grid-cols-2 gap-6' : colCount === 4 ? 'grid sm:grid-cols-2 lg:grid-cols-4 gap-5' : 'grid md:grid-cols-3 gap-6';

  const renderInner = () => {
    switch (section.block_type) {
      case 'spacer':
        return <div style={{ height: `${Number(rawContent.heightPx || 40)}px` }} aria-hidden="true" />;

      case 'divider':
        return <hr className="border-t border-[#E2E0D6] my-2" />;

      case 'heading':
        return (
          <div className={`space-y-2 ${alignClass}`}>
            {c.kicker && <div className="text-xs font-medium text-[#1B6BB0]">{c.kicker}</div>}
            {renderEditableText('heading', c.title || 'Section Heading', 'h2', `${headClass} font-semibold text-[#18201B] tracking-tight`)}
            {c.subtitle && renderEditableText('subtitle', '', 'p', 'text-sm text-[#525C56] leading-relaxed')}
          </div>
        );

      case 'text':
      case 'rich_text':
      case 'container':
        return (
          <div className={`space-y-3 ${alignClass}`}>
            {c.kicker && <div className="text-xs font-medium text-[#1B6BB0]">{c.kicker}</div>}
            {(c.heading || c.title) &&
              renderEditableText(c.heading ? 'heading' : 'title', '', 'h2', `${headClass} font-semibold text-[#18201B]`)}
            {(c.html || c.body) &&
              renderEditableText(
                c.html ? 'html' : 'body',
                '',
                'p',
                'text-sm text-[#525C56] leading-relaxed prose prose-sm max-w-none [&_ul]:list-disc [&_ul]:pl-5 [&_ol]:list-decimal [&_ol]:pl-5 [&_a]:text-[#1B6BB0] [&_a]:underline'
              )}
            {c.ctaLabel && (
              <div className="pt-2">
                <button
                  type="button"
                  onClick={() => nav(c.ctaRoute || 'booking')}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 rounded-md text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: style.accentColor || '#38A333' }}
                >
                  {c.ctaLabel} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>
        );

      case 'hero':
        return (
          <div className="grid lg:grid-cols-12 gap-8 items-stretch">
            <div className="lg:col-span-6 flex flex-col justify-center space-y-5">
              {c.kicker && <p className="text-xs font-medium text-[#1B6BB0]">{c.kicker}</p>}
              {renderEditableText('title', c.heading || 'Hotel Ananda Pashupati', 'h1', 'text-4xl sm:text-5xl font-semibold text-[#18201B] leading-[1.08] tracking-tight')}
              {renderEditableText('subtitle', c.body || '', 'p', 'text-base text-[#525C56] leading-relaxed max-w-xl')}
              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => nav(c.ctaRoute || 'booking')}
                  className="px-6 py-3 rounded-md text-white text-sm font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
                  style={{ backgroundColor: style.accentColor || '#38A333' }}
                >
                  {c.ctaLabel || 'Book Your Stay'} <ArrowRight className="w-4 h-4" />
                </button>
                {c.secondaryLabel && (
                  <button
                    type="button"
                    onClick={() => nav(c.secondaryRoute || 'accommodation')}
                    className="px-5 py-3 rounded-md bg-white border border-[#E2E0D6] text-sm font-medium text-[#18201B] hover:bg-[#F3F1EA] cursor-pointer whitespace-nowrap shrink-0"
                  >
                    {c.secondaryLabel}
                  </button>
                )}
              </div>
            </div>
            <div className="lg:col-span-6 min-h-[340px] rounded-xl overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA]">
              <SafeHotelImage
                src={c.image || '/assets/hotel/exterior/hero-facade-1.png'}
                alt={c.heading || c.title || 'Hotel Ananda Pashupati'}
                className="w-full h-full object-cover"
              />
            </div>
          </div>
        );

      case 'image':
        return (
          <figure className="space-y-2">
            <div className={`overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA] ${radClass} max-h-[480px]`}>
              <SafeHotelImage src={c.image || c.url || '/assets/hotel/exterior/hero-facade-1.png'} alt={c.alt || c.caption || 'Hotel photo'} className="w-full h-full object-cover" />
            </div>
            {(c.caption || c.title) && <figcaption className="text-xs text-[#525C56]">{c.caption || c.title}</figcaption>}
          </figure>
        );

      case 'video':
        return (
          <div className="space-y-3">
            {c.heading && <h3 className="text-xl font-semibold text-[#18201B]">{c.heading}</h3>}
            {c.videoUrl ? (
              <div className="aspect-video rounded-lg overflow-hidden border border-[#E2E0D6] bg-black">
                <video src={c.videoUrl} controls className="w-full h-full object-contain" poster={c.poster || undefined} />
              </div>
            ) : (
              <div className="p-6 border border-dashed border-[#E2E0D6] rounded-lg text-xs text-[#525C56]">
                Configure a verified MP4/WebM hotel video URL in the Right Inspector.
              </div>
            )}
          </div>
        );

      case 'image_text':
        return (
          <div className="grid lg:grid-cols-12 gap-8 items-center">
            <div className={`lg:col-span-6 space-y-4 ${c.imagePosition === 'left' ? 'lg:order-2' : ''}`}>
              {c.kicker && <p className="text-xs font-medium text-[#1B6BB0]">{c.kicker}</p>}
              {renderEditableText('heading', c.title || 'Feature Highlight', 'h2', `${headClass} font-semibold text-[#18201B]`)}
              {renderEditableText('body', c.subtitle || '', 'p', 'text-sm text-[#525C56] leading-relaxed')}
              {c.ctaLabel && (
                <button
                  type="button"
                  onClick={() => nav(c.ctaRoute || 'booking')}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md text-xs font-medium text-white cursor-pointer"
                  style={{ backgroundColor: style.accentColor || '#38A333' }}
                >
                  {c.ctaLabel} <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
            <div className={`lg:col-span-6 h-72 rounded-xl overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA] ${c.imagePosition === 'left' ? 'lg:order-1' : ''}`}>
              <SafeHotelImage src={c.image || '/assets/hotel/lobby/lobby-main-1.jpg'} alt={c.heading || 'Hotel feature'} className="w-full h-full object-cover" />
            </div>
          </div>
        );

      case 'button':
      case 'cta':
        return (
          <div className={`bg-white border border-[#E2E0D6] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4 ${alignClass}`}>
            <div className="space-y-1">
              {renderEditableText('heading', c.title || 'Plan Your Stay Beside Pashupatinath', 'h3', 'text-xl font-semibold text-[#18201B]')}
              {c.body && renderEditableText('body', '', 'p', 'text-xs text-[#525C56]')}
            </div>
            <button
              type="button"
              onClick={() => nav(c.ctaRoute || 'booking')}
              className="px-5 py-2.5 rounded-md text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
              style={{ backgroundColor: style.accentColor || '#38A333' }}
            >
              {c.ctaLabel || 'Book Direct'}
            </button>
          </div>
        );

      case 'columns':
      case 'grid':
      case 'facility_cards':
      case 'service_cards': {
        const items = (rawContent.items as { title: string; subtitle?: string; body: string; image?: string; route?: string }[]) || [
          { title: '100% Pure Vegetarian Kitchen', body: 'Parikar Restaurant serves Nepalese, Indian & Satvik (no-onion/no-garlic) cuisine.' },
          { title: 'Parikar Spa & Yoga Hall', body: 'Restorative spa treatments, sauna, steam and serene meditation hall.' },
          { title: '24h Front Desk & Airport Transfers', body: 'Round-the-clock hospitality ~1 km from Tribhuvan International Airport.' },
        ];
        return (
          <div className="space-y-6">
            {(c.heading || c.title) && (
              <div className={alignClass}>
                {c.kicker && <p className="text-xs font-medium text-[#1B6BB0]">{c.kicker}</p>}
                {renderEditableText('heading', c.title || '', 'h2', `${headClass} font-semibold text-[#18201B]`)}
              </div>
            )}
            <div className={gridColsClass}>
              {items.map((it, idx) => (
                <div key={idx} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden flex flex-col">
                  {it.image && (
                    <div className="h-44 overflow-hidden bg-[#F3F1EA]">
                      <SafeHotelImage src={it.image} alt={it.title} className="w-full h-full object-cover" />
                    </div>
                  )}
                  <div className="p-5 space-y-2 flex-1">
                    {it.subtitle && <div className="text-xs font-medium text-[#1B6BB0]">{it.subtitle}</div>}
                    <h3 className="text-lg font-semibold text-[#18201B]">{it.title}</h3>
                    <p className="text-xs text-[#525C56] leading-relaxed">{it.body}</p>
                    {it.route && (
                      <button type="button" onClick={() => nav(it.route!)} className="text-xs font-medium text-[#1B6BB0] hover:underline pt-1 cursor-pointer">
                        Explore →
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'gallery':
      case 'gallery_grid': {
        const imgs = (rawContent.images as { url: string; title?: string; caption?: string }[]) ||
          media.slice(0, 6).map((m) => ({ url: m.url, title: m.title, caption: m.caption }));
        return (
          <div className="space-y-5">
            {c.heading && renderEditableText('heading', '', 'h2', `${headClass} font-semibold text-[#18201B]`)}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {imgs.map((img, i) => (
                <button
                  key={`${img.url}-${i}`}
                  type="button"
                  onClick={() => onOpenLightbox?.(imgs, i)}
                  className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden text-left group cursor-pointer"
                >
                  <div className="h-48 overflow-hidden bg-[#F3F1EA]">
                    <SafeHotelImage src={img.url} alt={img.title || 'Hotel gallery'} className="w-full h-full object-cover group-hover:scale-105 transition-transform" />
                  </div>
                  {img.title && <div className="p-3 text-xs font-medium text-[#18201B]">{img.title}</div>}
                </button>
              ))}
            </div>
          </div>
        );
      }

      case 'carousel': {
        const slides = (rawContent.images as { url: string; title?: string; caption?: string }[]) ||
          media.slice(0, 5).map((m) => ({ url: m.url, title: m.title, caption: m.caption }));
        const current = slides[carouselIdx % Math.max(1, slides.length)];
        return (
          <div className="space-y-3">
            {c.heading && <h3 className="text-xl font-semibold text-[#18201B]">{c.heading}</h3>}
            {current && (
              <div className="relative h-80 rounded-xl overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA]">
                <SafeHotelImage src={current.url} alt={current.title || 'Slide'} className="w-full h-full object-cover" />
                {slides.length > 1 && (
                  <>
                    <button
                      type="button"
                      onClick={() => setCarouselIdx((p) => (p - 1 + slides.length) % slides.length)}
                      className="absolute left-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/90 border border-[#E2E0D6] cursor-pointer"
                    >
                      <ChevronLeft className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => setCarouselIdx((p) => (p + 1) % slides.length)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-2 rounded-full bg-white/90 border border-[#E2E0D6] cursor-pointer"
                    >
                      <ChevronRight className="w-4 h-4" />
                    </button>
                  </>
                )}
                {current.title && (
                  <div className="absolute bottom-3 left-3 px-3 py-1.5 rounded bg-black/70 text-white text-xs">
                    {current.title}
                  </div>
                )}
              </div>
            )}
          </div>
        );
      }

      case 'accordion':
      case 'faq': {
        const items = (rawContent.items as { q: string; a: string }[]) || [];
        return (
          <div className="space-y-4">
            {c.heading && renderEditableText('heading', '', 'h2', `${headClass} font-semibold text-[#18201B]`)}
            <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
              {items.map((item, idx) => (
                <div key={idx} className="p-4">
                  <button
                    type="button"
                    onClick={() => setOpenAccIdx(openAccIdx === idx ? null : idx)}
                    className="w-full flex items-center justify-between text-left text-sm font-semibold text-[#18201B] cursor-pointer"
                  >
                    <span>{item.q}</span>
                    <ChevronDown className={`w-4 h-4 transition-transform ${openAccIdx === idx ? 'rotate-180' : ''}`} />
                  </button>
                  {openAccIdx === idx && <p className="text-xs text-[#525C56] mt-2 leading-relaxed">{item.a}</p>}
                </div>
              ))}
            </div>
          </div>
        );
      }

      case 'tabs': {
        const items = (rawContent.items as { label: string; body: string }[]) || [
          { label: 'Pashupatinath Darshan', body: 'Easy ~450m walk from Hotel Ananda Pashupati alongside Tilganga.' },
          { label: 'Parikar Pure Veg', body: 'Strict vegetarian Nepalese, Indian & Satvik dining with zero non-veg.' },
        ];
        const active = items[activeTabIdx % Math.max(1, items.length)];
        return (
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
            <div className="flex flex-wrap gap-2 border-b border-[#E2E0D6] pb-3">
              {items.map((t, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => setActiveTabIdx(idx)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                    activeTabIdx === idx ? 'bg-[#38A333] text-white' : 'bg-[#FAFAF7] border border-[#E2E0D6] text-[#525C56]'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
            {active && <p className="text-sm text-[#525C56] leading-relaxed">{active.body}</p>}
          </div>
        );
      }

      case 'room_cards':
        return (
          <div className="space-y-6">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-xs font-medium text-[#1B6BB0]">{c.kicker || 'Official Accommodation'}</p>
                {renderEditableText('heading', 'Sanctuary Rooms & Suites', 'h2', `${headClass} font-semibold text-[#18201B]`)}
              </div>
              {onOpenCompare && (
                <button type="button" onClick={onOpenCompare} className="text-xs font-medium text-[#1B6BB0] hover:underline cursor-pointer">
                  Compare Rooms →
                </button>
              )}
            </div>
            <div className="grid md:grid-cols-3 gap-6">
              {roomTypes.slice(0, Number(rawContent.limit || 5)).map((rt) => (
                <article key={rt.id} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden flex flex-col">
                  <div className="h-48 bg-[#F3F1EA] relative overflow-hidden">
                    <SafeHotelImage src={rt.images[0]} alt={pickLocalized(rt.name, lang)} className="w-full h-full object-cover" />
                    {rt.images.length > 1 && (
                      <button
                        type="button"
                        onClick={() => onOpenLightbox?.(rt.images.map((u, idx) => ({ url: u, title: `${pickLocalized(rt.name, lang)} · ${idx + 1}` })), 0)}
                        className="absolute bottom-2 right-2 px-2 py-1 rounded bg-black/70 text-white text-[11px] flex items-center gap-1 cursor-pointer"
                      >
                        <Expand className="w-3 h-3" /> {rt.images.length}
                      </button>
                    )}
                  </div>
                  <div className="p-5 flex-1 flex flex-col justify-between space-y-4">
                    <div>
                      <div className="text-xs text-[#525C56]">
                        {rt.has_ac ? 'AC' : 'Non-AC'} · Max {rt.max_occupancy} guests
                      </div>
                      <h3 className="text-lg font-semibold text-[#18201B] mt-1">{pickLocalized(rt.name, lang)}</h3>
                      <p className="text-xs text-[#525C56] line-clamp-2 mt-1">{pickLocalized(rt.description, lang)}</p>
                    </div>
                    <div className="pt-3 border-t border-[#E2E0D6] flex items-center justify-between">
                      <span className="font-mono font-semibold text-sm tabular-nums">NPR {rt.base_rate_npr.toLocaleString()}/nt</span>
                      <button
                        type="button"
                        onClick={() => nav('booking', { roomTypeId: rt.id })}
                        className="px-3 py-1.5 rounded bg-[#38A333] text-white text-xs font-medium cursor-pointer"
                      >
                        Select
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>
        );

      case 'room_comparison':
        return (
          <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto p-5 space-y-3">
            <h3 className="text-lg font-semibold text-[#18201B]">{c.heading || 'Room Category Comparison'}</h3>
            <table className="w-full text-xs text-left">
              <thead className="border-b border-[#E2E0D6] text-[#525C56]">
                <tr>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 px-3">Climate</th>
                  <th className="py-2 px-3">Max Guests</th>
                  <th className="py-2 px-3">Beds</th>
                  <th className="py-2 pl-3 text-right">Reference Rate (NPR)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E2E0D6] tabular-nums">
                {roomTypes.map((rt) => (
                  <tr key={rt.id}>
                    <td className="py-2 pr-3 font-medium text-[#18201B]">{pickLocalized(rt.name, lang)}</td>
                    <td className="py-2 px-3">{rt.has_ac ? 'Air Conditioned' : 'Non-AC'}</td>
                    <td className="py-2 px-3">{rt.max_occupancy}</td>
                    <td className="py-2 px-3">{rt.bed_configuration}</td>
                    <td className="py-2 pl-3 text-right font-mono">{rt.base_rate_npr.toLocaleString()}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );

      case 'booking_widget':
        return (
          <div className="bg-white border border-[#E2E0D6] rounded-xl p-5 grid sm:grid-cols-4 gap-4 items-end">
            <div>
              <label className="block text-xs text-[#525C56] mb-1">Check-In</label>
              <input type="date" value={widgetIn} onChange={(e) => setWidgetIn(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums" />
            </div>
            <div>
              <label className="block text-xs text-[#525C56] mb-1">Check-Out</label>
              <input type="date" value={widgetOut} onChange={(e) => setWidgetOut(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums" />
            </div>
            <div>
              <div className="text-xs text-[#525C56] mb-1">Direct Desk</div>
              <div className="text-xs font-mono py-2">{hotel?.phone_primary || '+977-9802321916'}</div>
            </div>
            <button
              type="button"
              onClick={() => nav('booking', { checkIn: widgetIn, checkOut: widgetOut })}
              className="w-full py-2.5 px-4 rounded-md bg-[#38A333] text-white text-sm font-medium cursor-pointer"
            >
              {c.ctaLabel || 'Search Availability'}
            </button>
          </div>
        );

      case 'restaurant':
        return (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-2xl font-semibold text-[#18201B]">{c.heading || 'Parikar Pure Vegetarian Restaurant'}</h3>
              <button type="button" onClick={() => nav('restaurant-parikar')} className="text-xs text-[#1B6BB0] hover:underline cursor-pointer">
                Full Menu →
              </button>
            </div>
            <div className="grid md:grid-cols-2 gap-4">
              {menu.slice(0, 4).map((m) => (
                <div key={m.id} className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex justify-between gap-3 text-xs">
                  <div>
                    <div className="font-semibold text-[#18201B]">{pickLocalized(m.name, lang)}</div>
                    <div className="text-[#525C56] mt-0.5">{pickLocalized(m.description, lang)}</div>
                  </div>
                  <div className="font-mono font-semibold shrink-0 tabular-nums">NPR {m.price_npr}</div>
                </div>
              ))}
            </div>
          </div>
        );

      case 'spa':
      case 'yoga':
        return (
          <div className="space-y-4">
            <h3 className="text-2xl font-semibold text-[#18201B]">
              {c.heading || (section.block_type === 'yoga' ? 'Yoga & Meditation Center' : 'Parikar Spa & Sauna')}
            </h3>
            <div className="grid md:grid-cols-2 gap-4">
              {spaServices
                .filter((s) => (section.block_type === 'yoga' ? s.category === 'yoga' || s.category === 'meditation' : true))
                .slice(0, 4)
                .map((s) => (
                  <div key={s.id} className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex justify-between gap-4 text-xs">
                    <div>
                      <div className="font-semibold text-[#18201B]">{pickLocalized(s.name, lang)}</div>
                      <p className="text-[#525C56] mt-1">{pickLocalized(s.description, lang)}</p>
                      <div className="text-[11px] text-[#525C56] mt-1">{s.duration_minutes} mins</div>
                    </div>
                    <div className="font-mono font-semibold shrink-0 tabular-nums">
                      {s.price_npr > 0 ? `NPR ${s.price_npr.toLocaleString()}` : 'On Request'}
                    </div>
                  </div>
                ))}
            </div>
          </div>
        );

      case 'banquet':
      case 'boardroom':
        return (
          <div className="space-y-4">
            <h3 className="text-2xl font-semibold text-[#18201B]">{c.heading || 'Banquet Hall & Executive Boardroom'}</h3>
            <div className="grid md:grid-cols-3 gap-5">
              {banquetVenues.map((v) => (
                <div key={v.id} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden">
                  <div className="h-40 bg-[#F3F1EA]">
                    <SafeHotelImage src={v.image_url} alt={pickLocalized(v.name, lang)} className="w-full h-full object-cover" />
                  </div>
                  <div className="p-4 space-y-1.5 text-xs">
                    <div className="font-semibold text-sm text-[#18201B]">{pickLocalized(v.name, lang)}</div>
                    <div className="text-[#525C56]">
                      {v.capacity_theater > 0 ? `Up to ${v.capacity_theater} guests` : 'Custom Seating'}
                      {v.base_rate_full_day_npr > 0 ? ` · NPR ${v.base_rate_full_day_npr.toLocaleString()}` : ''}
                    </div>
                    <button type="button" onClick={() => nav('banquet')} className="text-[#1B6BB0] font-medium hover:underline cursor-pointer">
                      Request Proposal →
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        );

      case 'offers':
        return (
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#1B6BB0]">Direct Booking Benefits</p>
              <h3 className="text-xl font-semibold text-[#18201B]">{c.heading || 'Direct Booking Offers · hotelanand.com'}</h3>
              <p className="text-xs text-[#525C56] mt-1">{c.body || 'All promotional discounts are verified in CMS & Staff Rate Plans.'}</p>
            </div>
            <button type="button" onClick={() => nav('offers')} className="px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium cursor-pointer">
              View Active Offers
            </button>
          </div>
        );

      case 'testimonials': {
        const items = (rawContent.items as { author: string; origin: string; quote: string }[]) || [];
        return (
          <div className="space-y-5">
            <h3 className="text-2xl font-semibold text-[#18201B]">{c.heading || 'Verified Guest Testimonials'}</h3>
            <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-4">
              {items.map((it, idx) => (
                <blockquote key={idx} className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-col justify-between space-y-3">
                  <p className="text-xs text-[#18201B] leading-relaxed">“{it.quote}”</p>
                  <footer className="text-[11px] text-[#525C56] pt-2 border-t border-[#E2E0D6]">
                    <strong className="text-[#18201B]">{it.author}</strong> · {it.origin}
                  </footer>
                </blockquote>
              ))}
            </div>
          </div>
        );
      }

      case 'map':
      case 'contact':
        return (
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 grid md:grid-cols-2 gap-6 items-center">
            <div className="space-y-2.5 text-xs text-[#525C56]">
              <h3 className="text-xl font-semibold text-[#18201B]">{c.heading || 'Hotel Ananda Pashupati · Tilganga-08'}</h3>
              <p className="flex items-start gap-2"><MapPin className="w-4 h-4 text-[#38A333] shrink-0" />{hotel?.address || 'Tilganga-08, Pashupatinath Area (Beside Tilganga Eye Hospital)'}</p>
              <p className="flex items-center gap-2 font-mono"><Phone className="w-4 h-4 text-[#1B6BB0] shrink-0" />{hotel?.phone_primary || '+977-9802321916'} / {hotel?.phone_front_desk || '+977-9802311758'}</p>
              <a href={`https://wa.me/${(hotel?.whatsapp || '+9779802321916').replace(/[^0-9]/g, '')}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1.5 text-[#257521] font-medium hover:underline">
                <MessageCircle className="w-4 h-4" /> WhatsApp Direct Concierge
              </a>
            </div>
            <div className="p-4 rounded-md bg-[#FAFAF7] border border-[#E2E0D6] text-xs space-y-1">
              <div className="font-semibold text-[#18201B]">Verified Distance Matrix</div>
              <div><Check className="inline w-3.5 h-3.5 text-[#38A333] mr-1" />Pashupatinath Temple Complex: ~{hotel?.pashupatinath_distance_m || 450} m walk</div>
              <div><Check className="inline w-3.5 h-3.5 text-[#38A333] mr-1" />Tribhuvan International Airport (KTM): ~{hotel?.airport_distance_km || 1} km</div>
            </div>
          </div>
        );

      case 'newsletter':
      case 'social_links':
        return (
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div>
              <div className="font-semibold text-sm text-[#18201B]">{c.heading || 'Stay Connected with Hotel Ananda Pashupati'}</div>
              <div className="text-[#525C56] mt-0.5">{c.body || 'Direct pilgrimage packages & Parikar updates · Official website: hotelanand.com'}</div>
            </div>
            <button type="button" onClick={() => nav('contact')} className="px-4 py-2 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
              Contact Front Desk
            </button>
          </div>
        );

      default:
        return (
          <div className="bg-white border border-[#E2E0D6] rounded-lg p-5">
            {c.heading && <h3 className="text-lg font-semibold text-[#18201B]">{c.heading}</h3>}
            {c.body && <p className="text-xs text-[#525C56] mt-1">{c.body}</p>}
          </div>
        );
    }
  };

  return (
    <section
      onClick={onSelectSection}
      style={wrapperInlineStyle}
      className={`${visClasses} ${padYClass} ${padXClass} ${radClass} ${borderClass} ${shadowClass} ${fontClass} ${style.customClass || ''} ${
        isBuilderPreview ? 'relative transition-all cursor-pointer' : ''
      } ${isSelected ? 'ring-2 ring-[#1B6BB0] ring-offset-2' : ''}`}
    >
      <div className={`${maxWClass} mx-auto`}>{renderInner()}</div>
    </section>
  );
};
