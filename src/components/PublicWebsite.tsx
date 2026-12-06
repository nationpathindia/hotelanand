import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowRight,
  BedDouble,
  Calendar,
  Car,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns,
  Compass,
  Expand,
  ExternalLink,
  MapPin,
  MessageCircle,
  MessageSquareReply,
  Phone,
  ShieldCheck,
  Sparkles,
  Star,
  Utensils,
  Wifi,
  X,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { pickLocalized, ROUTE_LABELS, UI_COPY } from '../lib/i18n';
import type {
  AnnouncementItem,
  BanquetVenue,
  CmsPage,
  CmsSection,
  GuestReview,
  HotelSettings,
  LanguageCode,
  MediaAsset,
  RestaurantMenuItem,
  ReviewSummary,
  RoomType,
  SpaService,
} from '../types/hospitality';
import { CmsVisualSectionRenderer } from './CmsVisualSectionRenderer';
import { LightboxGallery, SafeHotelImage } from './LightboxGallery';
import { LocationExplorer } from './LocationExplorer';
import { EASE_ANANDA, PageHeaderMotion, RevealBlock, RevealCard } from './MotionPrimitives';
import { RoomComparisonModal } from './RoomComparisonModal';

export type PublicRoute =
  | 'home'
  | 'about'
  | 'accommodation'
  | 'rooms'
  | 'room-detail'
  | 'restaurant-parikar'
  | 'dining'
  | 'dining-food'
  | 'parikar-spa'
  | 'yoga'
  | 'facilities'
  | 'services'
  | 'gallery'
  | 'offers'
  | 'banquet'
  | 'boardroom'
  | 'meetings'
  | 'events'
  | 'group-accommodation'
  | 'spiritual-guide'
  | 'spiritual'
  | 'pashupatinath-experiences'
  | 'local-attractions'
  | 'location'
  | 'reviews'
  | 'faq'
  | 'contact'
  | 'booking'
  | 'booking-confirmation'
  | 'privacy'
  | 'terms'
  | 'cancellation'
  | 'lookup'
  | 'my-stays'
  | 'qr'
  | 'legal';

interface PublicWebsiteProps {
  route: PublicRoute | string;
  lang: LanguageCode;
  onNavigate: (route: string, opts?: { roomTypeId?: string; checkIn?: string; checkOut?: string; promoCode?: string }) => void;
  hotel: HotelSettings | null;
  roomTypes: RoomType[];
  menu: RestaurantMenuItem[];
  cmsSections: CmsSection[];
  cmsPages?: CmsPage[];
  media: MediaAsset[];
  announcements: AnnouncementItem[];
  spaServices?: SpaService[];
  banquetVenues?: BanquetVenue[];
  selectedRoomTypeId?: string;
  reviews?: GuestReview[];
  reviewSummary?: ReviewSummary | null;
  reviewInviteContext?: Record<string, unknown> | null;
  onReviewSubmitted?: () => void;
}

export const PublicWebsite: React.FC<PublicWebsiteProps> = ({
  route,
  lang,
  onNavigate,
  hotel,
  roomTypes,
  menu,
  cmsSections,
  cmsPages = [],
  media,
  announcements,
  spaServices = [],
  banquetVenues = [],
  selectedRoomTypeId,
  reviews = [],
  reviewSummary = null,
  reviewInviteContext = null,
  onReviewSubmitted,
}) => {
  const t = UI_COPY[lang];
  const rLabels = ROUTE_LABELS[lang];

  const today = new Date();
  const [quickIn, setQuickIn] = useState(new Date(today.getTime() + 86400000).toISOString().slice(0, 10));
  const [quickOut, setQuickOut] = useState(new Date(today.getTime() + 3 * 86400000).toISOString().slice(0, 10));
  const [dietFilter, setDietFilter] = useState<'all' | 'satvik'>('all');
  const [galleryCategory, setGalleryCategory] = useState<string>('all');
  const [openFaq, setOpenFaq] = useState<number | null>(0);
  const [compareOpen, setCompareOpen] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    images: { url: string; title?: string; caption?: string }[];
    index: number;
  } | null>(null);

  // Motion Hero Slideshow & Scroll-Floating Booking Widget
  const [heroIndex, setHeroIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);
  const [showFloatingBar, setShowFloatingBar] = useState(false);
  const [floatingBarDismissed, setFloatingBarDismissed] = useState(false);

  // Guest Reviews Interactive State
  const urlSearch = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const [revRoomFilter, setRevRoomFilter] = useState<string>('all');
  const [revMinStars, setRevMinStars] = useState<number>(0);
  const [revGuestName, setRevGuestName] = useState(String(reviewInviteContext?.guest_name || ''));
  const [revGuestEmail, setRevGuestEmail] = useState('');
  const [revOrigin, setRevOrigin] = useState(String(reviewInviteContext?.origin || 'Kathmandu, Nepal'));
  const [revRef, setRevRef] = useState(String(reviewInviteContext?.booking_reference || urlSearch.get('ref') || ''));
  const [revRoomType, setRevRoomType] = useState(String(reviewInviteContext?.room_type_id || ''));
  const [revOverall, setRevOverall] = useState(5);
  const [revClean, setRevClean] = useState(5);
  const [revStaff, setRevStaff] = useState(5);
  const [revDining, setRevDining] = useState(5);
  const [revLoc, setRevLoc] = useState(5);
  const [revTitle, setRevTitle] = useState('');
  const [revComment, setRevComment] = useState('');
  const [revSubmitting, setRevSubmitting] = useState(false);
  const [revMsg, setRevMsg] = useState<string | null>(null);
  const [revError, setRevError] = useState<string | null>(null);

  useEffect(() => {
    if (!reviewInviteContext) return;
    if (reviewInviteContext.guest_name && !revGuestName) {
      setRevGuestName(String(reviewInviteContext.guest_name));
    }
    if (reviewInviteContext.origin && revOrigin === 'Kathmandu, Nepal') {
      setRevOrigin(String(reviewInviteContext.origin));
    }
    if (reviewInviteContext.booking_reference && !revRef) {
      setRevRef(String(reviewInviteContext.booking_reference));
    }
    if (reviewInviteContext.room_type_id && !revRoomType) {
      setRevRoomType(String(reviewInviteContext.room_type_id));
    }
  }, [reviewInviteContext, revGuestName, revOrigin, revRef, revRoomType]);

  // Inquiry Form State
  const [inqType, setInqType] = useState<'banquet' | 'boardroom' | 'meeting' | 'group_accommodation' | 'contact'>('banquet');
  const [inqName, setInqName] = useState('');
  const [inqOrg, setInqOrg] = useState('');
  const [inqEmail, setInqEmail] = useState('');
  const [inqPhone, setInqPhone] = useState('');
  const [inqDate, setInqDate] = useState('');
  const [inqGuests, setInqGuests] = useState(25);
  const [inqRooms, setInqRooms] = useState(0);
  const [inqNotes, setInqNotes] = useState('');
  const [inqSent, setInqSent] = useState(false);
  const [inqError, setInqError] = useState<string | null>(null);

  // Newsletter State
  const [newsEmail, setNewsEmail] = useState('');
  const [newsSaved, setNewsSaved] = useState(false);

  // Live Offers & Dynamic Yield Perks State
  const [liveRatesData, setLiveRatesData] = useState<{
    promotions: { id: number; code: string; title: string; discount_percent: number; valid_from: string; valid_to: string; min_nights: number }[];
    yield_rules: { id: number; name: string; rule_type: string; adjustment_type: string; adjustment_value: number; min_nights: number | null; badge_text: string }[];
  } | null>(null);

  useEffect(() => {
    if (route !== 'offers' || liveRatesData) return;
    apiRequest<{
      promotions?: { id: number; code: string; title: string; discount_percent: number; valid_from: string; valid_to: string; min_nights: number }[];
      yield_rules?: { id: number; name: string; rule_type: string; adjustment_type: string; adjustment_value: number; min_nights: number | null; badge_text: string }[];
    }>('/api/v1/rates')
      .then((res) => {
        setLiveRatesData({
          promotions: Array.isArray(res.promotions) ? res.promotions : [],
          yield_rules: Array.isArray(res.yield_rules) ? res.yield_rules : [],
        });
      })
      .catch(() => {
        // Fallback rendered gracefully below
      });
  }, [route, liveRatesData]);

  // Parikar Table Reservation State
  const [tblName, setTblName] = useState('');
  const [tblPhone, setTblPhone] = useState('');
  const [tblEmail, setTblEmail] = useState('');
  const [tblDate, setTblDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [tblSlot, setTblSlot] = useState('19:30');
  const [tblParty, setTblParty] = useState(2);
  const [tblDiet, setTblDiet] = useState<'pure_veg' | 'no_onion_garlic' | 'jain_satvik' | 'vegan'>('pure_veg');
  const [tblNotes, setTblNotes] = useState('');
  const [tblSubmitting, setTblSubmitting] = useState(false);
  const [tblError, setTblError] = useState<string | null>(null);
  const [tblConfirmed, setTblConfirmed] = useState<Record<string, unknown> | null>(null);

  const handleBookTable = async (e: React.FormEvent) => {
    e.preventDefault();
    setTblSubmitting(true);
    setTblError(null);
    try {
      const res = await apiRequest<{ data: Record<string, unknown> }>('/api/v1/restaurant/table-bookings', {
        method: 'POST',
        body: JSON.stringify({
          guest_name: tblName.trim(),
          guest_phone: tblPhone.trim(),
          guest_email: tblEmail.trim(),
          reservation_date: tblDate,
          time_slot: tblSlot,
          party_size: Number(tblParty) || 2,
          dietary_preference: tblDiet,
          special_notes: tblNotes.trim(),
          lang,
        }),
      });
      setTblConfirmed(res.data);
      setTblNotes('');
    } catch (err) {
      setTblError(err instanceof Error ? err.message : 'Unable to reserve table');
    } finally {
      setTblSubmitting(false);
    }
  };

  const getSection = (id: string) =>
    cmsSections.find((s) => s.id === id)?.content?.[lang] ||
    cmsSections.find((s) => s.id === id)?.content?.en ||
    {};

  const heroData = getSection('home-hero') as Record<string, string>;
  const aboutData = getSection('home-about') as Record<string, string>;
  const testimonialData = getSection('home-testimonials') as { items?: { author: string; origin: string; quote: string }[] };
  const faqData = getSection('home-faq') as { items?: { q: string; a: string }[] };

  const heroSlides = useMemo(() => {
    const primary = heroData.image || '/assets/hotel/exterior/hero-facade-1.png';
    const slides = [
      {
        url: primary,
        title: t.officialPhotoBadge,
        caption: hotel?.address || 'Tilganga-08, Pashupatinath Area, Kathmandu',
      },
      {
        url: '/assets/hotel/rooms/suite-1.jpg',
        title: lang === 'ne' ? 'पशुपति सुइट र डिलक्स आवास' : lang === 'hi' ? 'पशुपति सुइट एवं डीलक्स आवास' : 'Pashupati Suite & Deluxe Sanctuary',
        caption: lang === 'ne' ? 'शान्त र आरामदायी बसाइ' : lang === 'hi' ? 'शांत एवं आरामदायक प्रवास' : 'Quiet spacious comfort near Sacred Temple',
      },
      {
        url: '/assets/hotel/parikar/parikar-1.jpg',
        title: t.tileDiningTitle,
        caption: t.pureVegBadge,
      },
      {
        url: '/assets/hotel/rooftop/rooftop-1.jpg',
        title: lang === 'ne' ? 'रूफटप दृश्य र बागमती परिसर' : lang === 'hi' ? 'रूफटॉप दृश्य व काठमांडू परिदृश्य' : 'Rooftop Panoramic Sanctuary View',
        caption: lang === 'ne' ? 'पशुपतिनाथ मन्दिर नजिक' : lang === 'hi' ? 'पशुपतिनाथ मंदिर के समीप' : '450m walk to Pashupatinath Temple',
      },
      {
        url: '/assets/hotel/spa/spa-1.jpeg',
        title: t.tileSpaTitle,
        caption: t.tileYogaTitle,
      },
    ];
    return slides;
  }, [heroData.image, hotel?.address, lang, t]);

  useEffect(() => {
    if (route !== 'home' || heroPaused) return;
    const timer = window.setInterval(() => {
      setHeroIndex((prev) => (prev + 1) % heroSlides.length);
    }, 5500);
    return () => window.clearInterval(timer);
  }, [route, heroPaused, heroSlides.length]);

  useEffect(() => {
    if (route !== 'home') {
      setShowFloatingBar(false);
      return;
    }
    const handleScroll = () => {
      const y = window.scrollY;
      setShowFloatingBar(y > 540);
      if (y < 320 && floatingBarDismissed) {
        setFloatingBarDismissed(false);
      }
    };
    window.addEventListener('scroll', handleScroll, { passive: true });
    handleScroll();
    return () => window.removeEventListener('scroll', handleScroll);
  }, [route, floatingBarDismissed]);

  // Dynamic per-page custom CMS blocks authored by admin for the current route
  const extraPageBlocks = useMemo(
    () =>
      cmsSections
        .filter(
          (s) =>
            s.page_slug === route &&
            s.visible &&
            s.status === 'published' &&
            !['home-hero', 'home-about', 'home-testimonials', 'home-faq'].includes(s.id)
        )
        .sort((a, b) => a.sort_order - b.sort_order),
    [cmsSections, route]
  );

  const mediaCategories = useMemo(
    () => Array.from(new Set(media.map((m) => m.category))).sort(),
    [media]
  );

  const openLightbox = (images: { url: string; title?: string; caption?: string }[], index = 0) => {
    if (images.length > 0) setLightboxState({ images, index });
  };

  const submitInquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setInqError(null);
    setInqSent(false);
    try {
      await apiRequest('/api/v1/inquiries', {
        method: 'POST',
        body: JSON.stringify({
          inquiry_type: inqType,
          contact_name: inqName,
          organization: inqOrg,
          email: inqEmail,
          phone: inqPhone,
          event_date: inqDate || null,
          guest_count: inqGuests,
          rooms_required: inqRooms,
          food_requirements: '100% Pure Vegetarian / Satvik options',
          notes: inqNotes,
        }),
      });
      setInqSent(true);
      setInqName('');
      setInqEmail('');
      setInqPhone('');
      setInqNotes('');
    } catch (err) {
      setInqError(err instanceof Error ? err.message : 'Unable to send inquiry');
    }
  };

  const submitNewsletter = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newsEmail.trim()) return;
    try {
      await apiRequest('/api/v1/newsletter', {
        method: 'POST',
        body: JSON.stringify({ email: newsEmail.trim(), lang }),
      });
      setNewsSaved(true);
      setNewsEmail('');
    } catch {
      // keep silent error clean
    }
  };

  const renderModals = () => (
    <>
      {lightboxState && (
        <LightboxGallery
          images={lightboxState.images}
          initialIndex={lightboxState.index}
          onClose={() => setLightboxState(null)}
        />
      )}
      {compareOpen && (
        <RoomComparisonModal
          roomTypes={roomTypes}
          lang={lang}
          onClose={() => setCompareOpen(false)}
          onSelectRoom={(id) => {
            setCompareOpen(false);
            onNavigate('booking', { roomTypeId: id });
          }}
        />
      )}
    </>
  );

  // Direct Phone Utility Row + Prominent Saffron-Orange "Manage Booking" CTA
  const renderUtilityStrip = () => {
    const p1 = hotel?.phone_primary || '+977-9802321916';
    const p2 = hotel?.phone_secondary || '+977-9802311738';
    const fd = hotel?.phone_front_desk || '+977-9802311758';
    return (
      <div className="bg-[#F3F1EA] border-b border-[#E2E0D6] print:hidden">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-3 text-xs text-[#525C56]">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-semibold text-[#257521] flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-[#38A333]" />
              {t.pureVegBadge}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono">
              {t.reservationsLabel}:{' '}
              <a href={`tel:${p1.replace(/[^0-9+]/g, '')}`} className="hover:text-[#18201B] underline-offset-2 hover:underline">
                {p1}
              </a>{' '}
              /{' '}
              <a href={`tel:${p2.replace(/[^0-9+]/g, '')}`} className="hover:text-[#18201B] underline-offset-2 hover:underline">
                {p2}
              </a>
            </span>
            <span aria-hidden="true" className="hidden sm:inline">·</span>
            <span className="hidden sm:inline font-mono">
              {t.frontDeskLabel}:{' '}
              <a href={`tel:${fd.replace(/[^0-9+]/g, '')}`} className="hover:text-[#18201B] underline-offset-2 hover:underline">
                {fd}
              </a>
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('lookup')}
              className="px-3.5 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#C2410C] text-white font-semibold text-xs shadow-sm transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" />
              {t.bookingLookup}
            </button>
          </div>
        </div>
        {announcements.length > 0 && (
          <div className="bg-[#1B6BB0] text-white text-xs">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-1.5 flex items-center justify-between gap-4">
              <span>
                <strong className="font-semibold">{pickLocalized(announcements[0].title, lang)}</strong>
                {' — '}
                {pickLocalized(announcements[0].body, lang)}
              </span>
              <button
                type="button"
                onClick={() => onNavigate((announcements[0].cta_route as PublicRoute) || 'offers')}
                className="underline font-medium whitespace-nowrap shrink-0 cursor-pointer"
              >
                {t.detailsLabel}
              </button>
            </div>
          </div>
        )}
      </div>
    );
  };

  // Room Card renderer (clean production presentation — zero internal CMS draft strings)
  const renderRoomCard = (rt: RoomType, idx = 0) => (
    <motion.article
      key={rt.id}
      initial={{ opacity: 0, y: 18 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.08 }}
      transition={{ duration: 0.42, delay: Math.min(idx * 0.07, 0.24), ease: EASE_ANANDA }}
      whileHover={{ y: -3, transition: { duration: 0.22, ease: EASE_ANANDA } }}
      className="bg-white border border-[#E2E0D6] rounded-xl overflow-hidden flex flex-col hover:shadow-md hover:border-[#38A333]/50 transition-shadow"
    >
      <div className="h-56 bg-[#F3F1EA] relative overflow-hidden group">
        <SafeHotelImage
          src={rt.images[0]}
          alt={pickLocalized(rt.name, lang)}
          fallbackTitle={pickLocalized(rt.name, lang)}
          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
        />
        {rt.images.length > 1 && (
          <button
            type="button"
            onClick={() => openLightbox(rt.images.map((url, idxPhoto) => ({ url, title: `${pickLocalized(rt.name, lang)} · ${idxPhoto + 1}` })), 0)}
            className="absolute bottom-3 right-3 px-2.5 py-1 rounded bg-black/70 text-white text-[11px] font-medium flex items-center gap-1 hover:bg-black/90 cursor-pointer"
          >
            <Expand className="w-3 h-3" /> {rt.images.length} {t.photosCount}
          </button>
        )}
      </div>
      <div className="p-6 flex-1 flex flex-col justify-between space-y-5">
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#525C56]">
            <span>{rt.has_ac ? t.airConditioned : t.nonAcFan}</span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {t.maxGuestsLabel} {rt.max_occupancy} {t.guestsUnit}
            </span>
            {rt.area_verified && rt.area_sqm > 0 && (
              <>
                <span aria-hidden="true">·</span>
                <span className="tabular-nums">{rt.area_sqm} m²</span>
              </>
            )}
          </div>
          <h3 className="text-2xl font-semibold text-[#18201B]">{pickLocalized(rt.name, lang)}</h3>
          <p className="text-xs font-medium text-[#1B6BB0]">{pickLocalized(rt.subtitle, lang)}</p>
          <p className="text-sm text-[#525C56] leading-relaxed line-clamp-3">
            {pickLocalized(rt.description, lang)}
          </p>
        </div>

        <div className="pt-4 border-t border-[#E2E0D6] space-y-3">
          <div className="flex items-baseline justify-between gap-2">
            <div>
              <div className="text-[11px] text-[#525C56]">{t.directNightlyRate}</div>
              <div className="text-lg font-semibold font-mono tabular-nums text-[#18201B]">
                NPR {rt.base_rate_npr.toLocaleString()}{' '}
                <span className="text-xs font-normal text-[#525C56]">{t.perNight}</span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('booking', { roomTypeId: rt.id })}
              className="px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t.selectRate}
            </button>
          </div>
          <div className="flex items-center justify-between text-xs pt-1">
            <button
              type="button"
              onClick={() => onNavigate('room-detail', { roomTypeId: rt.id })}
              className="text-[#1B6BB0] font-medium hover:underline cursor-pointer"
            >
              {t.viewDetails} →
            </button>
          </div>
        </div>
      </div>
    </motion.article>
  );

  const renderDynamicCmsBlocks = () =>
    extraPageBlocks.map((block) => (
      <CmsVisualSectionRenderer
        key={block.id}
        section={block}
        lang={lang}
        hotel={hotel}
        roomTypes={roomTypes}
        menu={menu}
        media={media}
        spaServices={spaServices}
        banquetVenues={banquetVenues}
        onNavigate={onNavigate}
        onOpenLightbox={openLightbox}
        onOpenCompare={() => setCompareOpen(true)}
      />
    ));

  // ==========================================================
  // 1. INDIVIDUAL ROOM DETAIL PAGE (FULL MULTI-PHOTO GALLERY)
  // ==========================================================
  if (route === 'room-detail') {
    const rt = roomTypes.find((r) => r.id === selectedRoomTypeId) || roomTypes[0];
    if (!rt) return null;

    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-10 space-y-10">
          <PageHeaderMotion className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E0D6] pb-6">
            <div>
              <button
                type="button"
                onClick={() => onNavigate('accommodation')}
                className="text-xs font-medium text-[#1B6BB0] hover:underline cursor-pointer"
              >
                ← {t.backToRooms}
              </button>
              <h1 className="text-4xl font-semibold text-[#18201B] mt-2">{pickLocalized(rt.name, lang)}</h1>
              <p className="text-sm text-[#525C56] mt-1">{pickLocalized(rt.subtitle, lang)}</p>
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setCompareOpen(true)}
                className="px-4 py-2.5 rounded-md border border-[#E2E0D6] bg-white text-xs font-medium text-[#18201B] hover:bg-[#F3F1EA] flex items-center gap-2 cursor-pointer transition-colors"
              >
                <Columns className="w-3.5 h-3.5" /> {t.compareRooms}
              </button>
              <button
                type="button"
                onClick={() => onNavigate('booking', { roomTypeId: rt.id })}
                className="px-5 py-2.5 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] active:scale-[0.98] transition-all cursor-pointer"
              >
                {t.bookThisRoom} {pickLocalized(rt.name, lang)}
              </button>
            </div>
          </PageHeaderMotion>

          {/* Multi-photo Gallery Strip */}
          <RevealBlock delay={0.05} className="grid lg:grid-cols-12 gap-4">
            <div
              onClick={() => openLightbox(rt.images.map((url, idx) => ({ url, title: `${pickLocalized(rt.name, lang)} · ${idx + 1}` })), 0)}
              className="lg:col-span-8 h-[380px] rounded-xl overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA] relative cursor-pointer group"
            >
              <SafeHotelImage
                src={rt.images[0]}
                alt={pickLocalized(rt.name, lang)}
                className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-500"
              />
              <span className="absolute bottom-3 right-3 px-3 py-1.5 rounded bg-black/75 text-white text-xs font-medium flex items-center gap-1.5">
                <Expand className="w-3.5 h-3.5" /> {t.openFullscreenGallery} ({rt.images.length})
              </span>
            </div>
            <div className="lg:col-span-4 grid grid-cols-2 gap-3 content-start">
              {rt.images.slice(1, 5).map((url, i) => (
                <button
                  key={`${url}-${i}`}
                  type="button"
                  onClick={() => openLightbox(rt.images.map((u, idx) => ({ url: u, title: `${pickLocalized(rt.name, lang)} · ${idx + 1}` })), i + 1)}
                  className="h-[184px] rounded-lg overflow-hidden border border-[#E2E0D6] bg-[#F3F1EA] cursor-pointer group"
                >
                  <SafeHotelImage
                    src={url}
                    alt={`${pickLocalized(rt.name, lang)} view ${i + 2}`}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </button>
              ))}
            </div>
          </RevealBlock>

          <RevealBlock delay={0.08} className="grid lg:grid-cols-3 gap-8">
            <div className="lg:col-span-2 space-y-6">
              <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4">
                <h2 className="text-2xl font-semibold text-[#18201B]">{t.roomOverviewTitle}</h2>
                <p className="text-sm text-[#525C56] leading-relaxed">{pickLocalized(rt.description, lang)}</p>
                <div className="grid sm:grid-cols-2 gap-4 pt-3 border-t border-[#E2E0D6] text-sm">
                  <div>
                    <div className="text-xs text-[#525C56]">{t.bedConfigLabel}</div>
                    <div className="font-medium text-[#18201B]">{rt.bed_configuration}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[#525C56]">{t.maxOccupancyLabel}</div>
                    <div className="font-medium tabular-nums text-[#18201B]">
                      {rt.max_occupancy} {t.guestsUnit} ({rt.max_adults} {t.adults} · {rt.max_children} {t.children})
                    </div>
                  </div>
                  <div>
                    <div className="text-xs text-[#525C56]">{t.bathroomLabel}</div>
                    <div className="font-medium text-[#18201B]">{rt.bathroom_features || 'Private attached bathroom'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[#525C56]">{t.seatingAreaLabel}</div>
                    <div className="font-medium text-[#18201B]">{rt.seating_area || '—'}</div>
                  </div>
                  <div>
                    <div className="text-xs text-[#525C56]">{t.connectivityLabel}</div>
                    <div className="font-medium text-[#18201B]">{rt.entertainment || 'Complimentary Wi-Fi'}</div>
                  </div>
                  {rt.area_verified && rt.area_sqm > 0 && (
                    <div>
                      <div className="text-xs text-[#525C56]">{t.exactAreaLabel}</div>
                      <div className="font-medium text-[#18201B] tabular-nums">{rt.area_sqm} m²</div>
                    </div>
                  )}
                </div>
                <div className="pt-3 border-t border-[#E2E0D6]">
                  <h3 className="text-sm font-semibold text-[#18201B] mb-2">{t.verifiedFeaturesLabel}</h3>
                  <div className="grid sm:grid-cols-2 gap-2">
                    {rt.amenities.map((am) => (
                      <div key={am} className="flex items-center gap-2 text-xs text-[#525C56]">
                        <Check className="w-3.5 h-3.5 text-[#38A333]" /> {am}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            <aside className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-5 h-fit">
              <div>
                <div className="text-xs text-[#525C56]">{t.directNightlyRate}</div>
                <div className="text-3xl font-semibold font-mono tabular-nums text-[#18201B] mt-1">
                  NPR {rt.base_rate_npr.toLocaleString()} <span className="text-xs font-normal text-[#525C56]">{t.perNight}</span>
                </div>
              </div>
              <div className="space-y-2 text-xs text-[#525C56] border-t border-[#E2E0D6] pt-4">
                <div>{t.checkinTimePrefix}: {hotel?.checkin_time || '14:00'} · {t.checkoutTimePrefix}: {hotel?.checkout_time || '12:00'}</div>
                <div>{t.extraAdultLabel}: NPR {rt.extra_adult_npr} · {t.extraChildLabel}: NPR {rt.extra_child_npr}</div>
                <div>{t.pureVegStayNote}</div>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('booking', { roomTypeId: rt.id })}
                className="w-full py-2.5 px-4 rounded-md bg-[#38A333] text-white text-sm font-medium hover:bg-[#257521] cursor-pointer"
              >
                {t.checkLiveDatesReserve}
              </button>
              <a
                href={`https://wa.me/${(hotel?.whatsapp || '+9779802321916').replace(/[^0-9]/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="block w-full text-center py-2.5 px-4 rounded-md border border-[#E2E0D6] text-xs font-medium text-[#18201B] hover:bg-[#F3F1EA]"
              >
                {t.confirmViaWhatsapp}
              </a>
            </aside>
          </RevealBlock>
        </div>
      </div>
    );
  }

  // ==========================================================
  // 2. ACCOMMODATION LISTING (/accommodation & /rooms)
  // ==========================================================
  if (route === 'accommodation' || route === 'rooms') {
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="flex flex-wrap items-end justify-between gap-4 border-b border-[#E2E0D6] pb-6">
            <div>
              <p className="text-xs font-medium text-[#1B6BB0]">{t.accommKicker}</p>
              <h1 className="text-4xl font-semibold text-[#18201B] mt-1">{t.accommHeading}</h1>
              <p className="text-sm text-[#525C56] mt-2 max-w-2xl">{t.accommSubtitle}</p>
            </div>
            <button
              type="button"
              onClick={() => setCompareOpen(true)}
              className="px-4 py-2.5 rounded-md border border-[#E2E0D6] bg-white text-xs font-medium text-[#18201B] hover:bg-[#F3F1EA] flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Columns className="w-3.5 h-3.5" /> {t.compareRooms}
            </button>
          </PageHeaderMotion>
          <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-6">
            {roomTypes.map((rt, i) => renderRoomCard(rt, i))}
          </div>
          {renderDynamicCmsBlocks()}
        </div>
      </div>
    );
  }

  // ==========================================================
  // 3. PARIKAR DINING & SATVIK FOOD
  // ==========================================================
  if (route === 'restaurant-parikar' || route === 'dining' || route === 'dining-food') {
    const filtered = dietFilter === 'satvik' ? menu.filter((m) => m.no_onion_garlic) : menu;
    const diningPhotos = media.filter((m) => m.category.includes('Restaurant') || m.category.includes('Food'));
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="grid lg:grid-cols-12 gap-8 items-stretch border-b border-[#E2E0D6] pb-10">
            <div className="lg:col-span-6 space-y-4 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#257521]">{t.pureVegIdentityKicker}</p>
              <h1 className="text-4xl font-semibold text-[#18201B]">
                {route === 'dining-food' ? t.satvikFoodTitle : t.parikarTitle}
              </h1>
              <p className="text-sm text-[#525C56] leading-relaxed">{t.parikarIntro}</p>
              <p className="text-xs font-medium text-[#1B6BB0]">{t.dailyDiningHours}</p>
              <div className="flex flex-wrap items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDietFilter('all')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${dietFilter === 'all' ? 'bg-[#18201B] text-white' : 'bg-white border border-[#E2E0D6] text-[#525C56]'}`}
                >
                  {t.allPureVegDishes}
                </button>
                <button
                  type="button"
                  onClick={() => setDietFilter('satvik')}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer transition-colors ${dietFilter === 'satvik' ? 'bg-[#38A333] text-white' : 'bg-white border border-[#E2E0D6] text-[#525C56]'}`}
                >
                  {t.strictSatvik}
                </button>
              </div>
            </div>
            <div className="lg:col-span-6 grid grid-cols-2 gap-3">
              {(diningPhotos.length > 0 ? diningPhotos.slice(0, 4) : [
                { url: '/assets/hotel/parikar/parikar-1.jpg', title: 'Parikar Dining Hall' },
                { url: '/assets/hotel/parikar/parikar-2.jpg', title: 'Parikar Seating' },
                { url: '/assets/hotel/parikar/parikar-3.jpg', title: 'Parikar Buffet' },
                { url: '/assets/hotel/parikar/parikar-4.jpg', title: 'Parikar Tables' },
              ]).map((img, i) => (
                <button
                  key={`${img.url}-${i}`}
                  type="button"
                  onClick={() => openLightbox(diningPhotos.map((p) => ({ url: p.url, title: p.title, caption: p.caption })), i)}
                  className="h-44 rounded-lg overflow-hidden border border-[#E2E0D6] cursor-pointer group"
                >
                  <SafeHotelImage src={img.url} alt={img.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
              ))}
            </div>
          </PageHeaderMotion>

          <div className="grid md:grid-cols-2 gap-5">
            {filtered.map((item, idx) => (
              <RevealCard
                key={item.id}
                index={idx}
                className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex gap-4 justify-between hover:shadow-sm transition-shadow"
              >
                <div className="w-24 h-24 rounded-md overflow-hidden border border-[#E2E0D6] shrink-0">
                  <SafeHotelImage src={item.image_url} alt={pickLocalized(item.name, lang)} />
                </div>
                <div className="flex-1 space-y-1">
                  <div className="flex items-center gap-2 text-xs text-[#525C56]">
                    <span>{item.category}</span>
                    {item.no_onion_garlic && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#257521] font-medium">{t.noOnionGarlicTag}</span>
                      </>
                    )}
                  </div>
                  <h3 className="font-semibold text-[#18201B]">{pickLocalized(item.name, lang)}</h3>
                  <p className="text-xs text-[#525C56]">{pickLocalized(item.description, lang)}</p>
                  <div className="text-[11px] text-[#525C56]">
                    {item.timing} · {t.allergensLabel}: {item.allergens.join(', ') || t.askStaff}
                  </div>
                </div>
                <div className="text-right shrink-0">
                  <div className="font-mono font-semibold tabular-nums text-[#18201B]">NPR {item.price_npr}</div>
                </div>
              </RevealCard>
            ))}
          </div>

          {/* Interactive Online Parikar Table Reservation */}
          <RevealBlock>
          <section className="bg-white border border-[#E2E0D6] rounded-xl p-6 sm:p-8 shadow-xs space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E0D6] pb-4">
              <div>
                <p className="text-xs font-medium text-[#257521]">
                  {lang === 'ne' ? 'तत्काल टेबल बुकिङ · १००% शुद्ध शाकाहारी' : lang === 'hi' ? 'तत्काल टेबल आरक्षण · १००% शुद्ध शाकाहारी' : 'Instant Table Reservation · 100% Pure Vegetarian'}
                </p>
                <h2 className="text-2xl font-semibold text-[#18201B] mt-0.5">
                  {lang === 'ne' ? 'परिकर रेस्टुरेन्टमा टेबल आरक्षित गर्नुहोस्' : lang === 'hi' ? 'परिकर रेस्तरां में टेबल बुक करें' : 'Reserve a Table at Parikar Dining Hall'}
                </h2>
              </div>
              <div className="text-xs text-[#525C56] font-mono">
                06:30 – 22:00 NPT · Table Allocation Included
              </div>
            </div>

            {tblConfirmed ? (
              <div className="bg-[#F2FBF1] border border-[#38A333]/40 rounded-lg p-5 space-y-2 text-xs">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="font-semibold text-sm text-[#1E5E1A]">
                    {lang === 'ne' ? 'टेबल बुकिङ प्राप्त भयो' : lang === 'hi' ? 'टेबल आरक्षण प्राप्त हुआ' : 'Parikar Table Reservation Received'}
                  </span>
                  <span className="font-mono font-bold px-2.5 py-1 rounded bg-white border border-[#38A333]/30 text-[#18201B]">
                    {String(tblConfirmed.booking_ref)}
                  </span>
                </div>
                <p className="text-[#18201B]">
                  {String(tblConfirmed.guest_name)} · {String(tblConfirmed.party_size)} guests · {String(tblConfirmed.reservation_date)} at {String(tblConfirmed.time_slot)}
                  {tblConfirmed.table_number ? ` · Suggested Table ${String(tblConfirmed.table_number)}` : ''}
                </p>
                <p className="text-[#525C56]">
                  Our Parikar dining desk has been notified. {tblConfirmed.guest_email ? 'A confirmation email has also been sent.' : ''}
                </p>
                <button
                  type="button"
                  onClick={() => setTblConfirmed(null)}
                  className="mt-1 px-3 py-1.5 rounded bg-white border border-[#E2E0D6] text-[#18201B] font-medium cursor-pointer"
                >
                  Book Another Table
                </button>
              </div>
            ) : (
              <form onSubmit={handleBookTable} className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 text-xs">
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Guest Full Name *</label>
                  <input
                    required
                    value={tblName}
                    onChange={(e) => setTblName(e.target.value)}
                    placeholder="Sita Sharma"
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Phone / WhatsApp *</label>
                  <input
                    required
                    value={tblPhone}
                    onChange={(e) => setTblPhone(e.target.value)}
                    placeholder="+977-98..."
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Email (for confirmation)</label>
                  <input
                    type="email"
                    value={tblEmail}
                    onChange={(e) => setTblEmail(e.target.value)}
                    placeholder="guest@example.com"
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Dining Date *</label>
                  <input
                    type="date"
                    required
                    min={new Date().toISOString().slice(0, 10)}
                    value={tblDate}
                    onChange={(e) => setTblDate(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  />
                </div>
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Preferred Time Slot</label>
                  <select
                    value={tblSlot}
                    onChange={(e) => setTblSlot(e.target.value)}
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  >
                    <option value="07:30">07:30 · Satvik Breakfast</option>
                    <option value="09:00">09:00 · Morning Breakfast</option>
                    <option value="12:30">12:30 · Pure-Veg Lunch</option>
                    <option value="13:30">13:30 · Afternoon Thali</option>
                    <option value="18:30">18:30 · Early Prasad Dinner</option>
                    <option value="19:30">19:30 · Evening Dinner</option>
                    <option value="20:30">20:30 · Late Dinner</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Guests (Pax)</label>
                  <select
                    value={tblParty}
                    onChange={(e) => setTblParty(Number(e.target.value))}
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  >
                    {[1, 2, 3, 4, 5, 6, 8, 10, 12, 16].map((n) => (
                      <option key={n} value={n}>{n} {n === 1 ? 'Guest' : 'Guests'}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Kitchen Preference</label>
                  <select
                    value={tblDiet}
                    onChange={(e) => setTblDiet(e.target.value as typeof tblDiet)}
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  >
                    <option value="pure_veg">100% Pure Vegetarian</option>
                    <option value="no_onion_garlic">Strict Satvik (No Onion / Garlic)</option>
                    <option value="jain_satvik">Jain Satvik Thali</option>
                    <option value="vegan">Plant-Based / Vegan</option>
                  </select>
                </div>
                <div>
                  <label className="block font-medium text-[#18201B] mb-1">Occasion / Notes</label>
                  <input
                    value={tblNotes}
                    onChange={(e) => setTblNotes(e.target.value)}
                    placeholder="High chair, fasting meal, family table..."
                    className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md bg-[#FAFAF7]"
                  />
                </div>
                {tblError && (
                  <div className="sm:col-span-2 lg:col-span-4 text-red-700 bg-red-50 border border-red-200 rounded px-3 py-2">
                    {tblError}
                  </div>
                )}
                <div className="sm:col-span-2 lg:col-span-4 flex justify-end">
                  <button
                    type="submit"
                    disabled={tblSubmitting}
                    className="px-6 py-2.5 rounded-md bg-[#38A333] hover:bg-[#257521] disabled:opacity-50 text-white font-semibold cursor-pointer"
                  >
                    {tblSubmitting ? 'Reserving Table...' : 'Confirm Table Request'}
                  </button>
                </div>
              </form>
            )}
          </section>
          </RevealBlock>

          {renderDynamicCmsBlocks()}
        </div>
      </div>
    );
  }

  // ==========================================================
  // 4. SPA, YOGA, FACILITIES & SERVICES
  // ==========================================================
  if (route === 'parikar-spa' || route === 'yoga' || route === 'facilities' || route === 'services') {
    const spaPhotos = media.filter((m) => m.category.includes('Spa'));
    const yogaPhotos = media.filter((m) => m.category.includes('Yoga'));
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-12">
          <PageHeaderMotion className="border-b border-[#E2E0D6] pb-6">
            <p className="text-xs font-medium text-[#1B6BB0]">{t.wellnessKicker}</p>
            <h1 className="text-4xl font-semibold text-[#18201B] mt-1">
              {route === 'parikar-spa'
                ? t.spa
                : route === 'yoga'
                  ? t.yoga
                  : route === 'services'
                    ? t.services
                    : t.wellnessFacilitiesHeading}
            </h1>
          </PageHeaderMotion>

          <div className="grid md:grid-cols-2 gap-8">
            <RevealCard index={0} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden hover:shadow-md transition-shadow">
              <div className="h-64 grid grid-cols-2 gap-0.5 bg-[#E2E0D6]">
                <button type="button" onClick={() => openLightbox(spaPhotos, 0)} className="overflow-hidden cursor-pointer group">
                  <SafeHotelImage src={spaPhotos[0]?.url || '/assets/hotel/spa/spa-1.jpeg'} alt={t.spaCenterTitle} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
                <button type="button" onClick={() => openLightbox(spaPhotos, 1)} className="overflow-hidden cursor-pointer group">
                  <SafeHotelImage src={spaPhotos[1]?.url || '/assets/hotel/spa/spa-2.jpeg'} alt={t.spa} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
              </div>
              <div className="p-6 space-y-3">
                <h2 className="text-2xl font-semibold text-[#18201B]">{t.spaCenterTitle}</h2>
                <p className="text-sm text-[#525C56] leading-relaxed">{t.spaCenterDesc}</p>
                <p className="text-xs text-[#257521] font-medium">{t.spaBookHint}</p>
              </div>
            </RevealCard>

            <RevealCard index={1} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden hover:shadow-md transition-shadow">
              <div className="h-64 grid grid-cols-2 gap-0.5 bg-[#E2E0D6]">
                <button type="button" onClick={() => openLightbox(yogaPhotos, 0)} className="overflow-hidden cursor-pointer group">
                  <SafeHotelImage src={yogaPhotos[0]?.url || '/assets/hotel/yoga/yoga-1.jpeg'} alt={t.yogaCenterTitle} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
                <button type="button" onClick={() => openLightbox(yogaPhotos, 2)} className="overflow-hidden cursor-pointer group">
                  <SafeHotelImage src={yogaPhotos[2]?.url || '/assets/hotel/yoga/meditation-1.jpg'} alt={t.yoga} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
              </div>
              <div className="p-6 space-y-3">
                <h2 className="text-2xl font-semibold text-[#18201B]">{t.yogaCenterTitle}</h2>
                <p className="text-sm text-[#525C56] leading-relaxed">{t.yogaCenterDesc}</p>
                <p className="text-xs text-[#525C56]">{t.yogaGroupHint}</p>
              </div>
            </RevealCard>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {[
              { icon: Utensils, title: t.parikarRestaurant, desc: t.tileDiningDesc },
              { icon: Car, title: lang === 'ne' ? 'नि:शुल्क पार्किङ र एयरपोर्ट सेवा' : lang === 'hi' ? 'निःशुल्क पार्किंग व एयरपोर्ट ट्रांसफर' : 'Free Private Parking & Airport Transfers', desc: lang === 'ne' ? 'तिलगङ्गा आँखा अस्पताल नजिक पार्किङ तथा त्रिभुवन विमानस्थल (~१ कि.मि.) पिकअप सहायता।' : lang === 'hi' ? 'तिलगंगा नेत्र अस्पताल के पास पार्किंग और त्रिभुवन एयरपोर्ट (~1 कि.मी.) पिकअप सहायता।' : 'On-site parking beside Tilganga Eye Hospital, plus Tribhuvan International Airport pickup/drop assistance (~1 km).' },
              { icon: Wifi, title: lang === 'ne' ? 'नि:शुल्क वाइफाइ र २४ घण्टे रिसेप्सन' : lang === 'hi' ? 'निःशुल्क वाई-फाई व 24-घंटे फ्रंट डेस्क' : 'Complimentary Wi-Fi & 24h Front Desk', desc: lang === 'ne' ? 'कोठा तथा सार्वजनिक क्षेत्रमा उच्च गतिको वाइफाइ र QR अतिथि सेवा।' : lang === 'hi' ? 'कमरों व लॉबी में हाई-स्पीड वाई-फाई और 24-घंटे QR अतिथि सेवा।' : 'High-speed Wi-Fi across rooms and common spaces with 24-hour reception assistance and QR Guest Hub.' },
              { icon: Compass, title: lang === 'ne' ? 'तीर्थयात्रा र ट्राभल डेस्क' : lang === 'hi' ? 'तीर्थ यात्रा व ट्रैवल डेस्क' : 'Tirtha Yatra & Travel Desk', desc: lang === 'ne' ? 'मुक्तिनाथ, जनकपुर, लुम्बिनी र काठमाडौं भ्रमणका लागि यात्रा समन्वय।' : lang === 'hi' ? 'मुक्तिनाथ, जनकपुर, लुम्बिनी एवं काठमांडू दर्शन हेतु यात्रा व्यवस्था।' : 'Domestic & international ticketing, Muktinath / Janakpur / Lumbini pilgrimage arrangements, and sightseeing tours.' },
              { icon: BedDouble, title: lang === 'ne' ? 'रूफटप टेरेस र दृश्य' : lang === 'hi' ? 'रूफटॉप टेरेस व दृश्य' : 'Rooftop Terrace & Views', desc: lang === 'ne' ? 'काठमाडौं र पशुपतिनाथ आसपासको सुन्दर दृश्य देखिने खुला छत।' : lang === 'hi' ? 'काठमांडू शहर व आसपास के शांत परिदृश्य का खुला रूफटॉप क्षेत्र।' : 'Open-sky rooftop area offering views over Kathmandu and serene evening ambience.' },
              { icon: Clock, title: lang === 'ne' ? 'लन्ड्री, सरसफाइ र लिफ्ट' : lang === 'hi' ? 'लॉन्ड्री, हाउसकीपिंग व लिफ्ट' : 'Laundry, Housekeeping & Lift', desc: lang === 'ne' ? 'दैनिक सरसफाइ, QR बाट लन्ड्री सेवा र सहज लिफ्ट पहुँच।' : lang === 'hi' ? 'दैनिक स्वच्छता, QR द्वारा लॉन्ड्री पिकअप व लिफ्ट सुविधा।' : 'Daily sanitization, laundry pickup via QR concierge, elevator access, and responsive maintenance.' },
            ].map((item, idx) => (
              <RevealCard key={item.title} index={idx} className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-2 hover:shadow-sm transition-shadow">
                <item.icon className="w-5 h-5 text-[#38A333]" />
                <h3 className="font-semibold text-[#18201B]">{item.title}</h3>
                <p className="text-xs text-[#525C56] leading-relaxed">{item.desc}</p>
              </RevealCard>
            ))}
          </div>

          {spaServices.length > 0 && (
            <RevealBlock className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-2xl font-semibold text-[#18201B]">{t.wellnessProgramsTitle}</h2>
                <span className="text-xs text-[#525C56]">{t.bookableViaDesk}</span>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                {spaServices.map((svc) => (
                  <div key={svc.id} className="p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] flex justify-between gap-4 text-xs">
                    <div>
                      <div className="font-semibold text-sm text-[#18201B]">{pickLocalized(svc.name, lang)}</div>
                      <p className="text-[#525C56] mt-1">{pickLocalized(svc.description, lang)}</p>
                      <div className="text-[11px] text-[#525C56] mt-1 tabular-nums">
                        {svc.duration_minutes} {t.minsLabel}
                      </div>
                    </div>
                    <div className="font-mono font-semibold text-[#18201B] shrink-0 tabular-nums">
                      {svc.price_npr > 0 ? `NPR ${svc.price_npr.toLocaleString()}` : t.onRequestRate}
                    </div>
                  </div>
                ))}
              </div>
            </RevealBlock>
          )}

          {renderDynamicCmsBlocks()}
        </div>
      </div>
    );
  }

  // ==========================================================
  // 5. EVENTS, BANQUET, BOARDROOM, MEETINGS & GROUP STAYS
  // ==========================================================
  if (
    route === 'banquet' ||
    route === 'boardroom' ||
    route === 'meetings' ||
    route === 'events' ||
    route === 'group-accommodation'
  ) {
    const banquetPhotos = media.filter((m) => m.category.includes('Banquet'));
    const boardPhotos = media.filter((m) => m.category.includes('Boardroom'));

    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="border-b border-[#E2E0D6] pb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#1B6BB0]">{t.eventsKicker}</p>
              <h1 className="text-4xl font-semibold text-[#18201B] mt-1">
                {route === 'banquet'
                  ? t.banquet
                  : route === 'boardroom'
                    ? t.boardroom
                    : route === 'meetings'
                      ? t.meetings
                      : route === 'group-accommodation'
                        ? t.groupAccommodation
                        : t.eventsDefaultHeading}
              </h1>
            </div>
            <div className="flex flex-wrap gap-2 text-xs">
              {(['banquet', 'boardroom', 'meetings', 'group-accommodation'] as PublicRoute[]).map((sub) => (
                <button
                  key={sub}
                  type="button"
                  onClick={() => onNavigate(sub)}
                  className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                    route === sub ? 'bg-[#18201B] text-white' : 'bg-white border border-[#E2E0D6] text-[#525C56]'
                  }`}
                >
                  {rLabels[sub] || sub.replace('-', ' ')}
                </button>
              ))}
            </div>
          </PageHeaderMotion>

          <div className="grid lg:grid-cols-12 gap-8">
            <div className="lg:col-span-6 space-y-6">
              <RevealCard index={0} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden hover:shadow-md transition-shadow">
                <div className="h-56 grid grid-cols-2 gap-0.5 bg-[#E2E0D6]">
                  <button type="button" onClick={() => openLightbox(banquetPhotos, 0)} className="overflow-hidden cursor-pointer group">
                    <SafeHotelImage src={banquetPhotos[0]?.url || '/assets/hotel/banquet/banquet-1.jpeg'} alt={t.grandBanquetTitle} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  </button>
                  <button type="button" onClick={() => openLightbox(banquetPhotos, 1)} className="overflow-hidden cursor-pointer group">
                    <SafeHotelImage src={banquetPhotos[1]?.url || '/assets/hotel/banquet/banquet-2.jpeg'} alt={t.banquet} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  </button>
                </div>
                <div className="p-6 space-y-2">
                  <h2 className="text-2xl font-semibold text-[#18201B]">{t.grandBanquetTitle}</h2>
                  <p className="text-sm text-[#525C56] leading-relaxed">{t.grandBanquetDesc}</p>
                </div>
              </RevealCard>

              <RevealCard index={1} className="bg-white border border-[#E2E0D6] rounded-lg overflow-hidden hover:shadow-md transition-shadow">
                <div className="h-56 grid grid-cols-2 gap-0.5 bg-[#E2E0D6]">
                  <button type="button" onClick={() => openLightbox(boardPhotos, 0)} className="overflow-hidden cursor-pointer group">
                    <SafeHotelImage src={boardPhotos[0]?.url || '/assets/hotel/boardroom/boardroom-1.jpg'} alt={t.boardroomGroupTitle} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  </button>
                  <button type="button" onClick={() => openLightbox(boardPhotos, 1)} className="overflow-hidden cursor-pointer group">
                    <SafeHotelImage src={boardPhotos[1]?.url || '/assets/hotel/boardroom/boardroom-2.jpg'} alt={t.boardroom} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                  </button>
                </div>
                <div className="p-6 space-y-2">
                  <h2 className="text-2xl font-semibold text-[#18201B]">{t.boardroomGroupTitle}</h2>
                  <p className="text-sm text-[#525C56] leading-relaxed">{t.boardroomGroupDesc}</p>
                </div>
              </RevealCard>

              {banquetVenues.length > 0 && (
                <RevealBlock className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-[#18201B]">{t.configuredVenuesTitle}</h3>
                  <div className="divide-y divide-[#E2E0D6] text-xs">
                    {banquetVenues.map((v) => (
                      <div key={v.id} className="py-2.5 flex items-center justify-between gap-2">
                        <div>
                          <div className="font-semibold text-[#18201B]">{pickLocalized(v.name, lang)}</div>
                          <div className="text-[#525C56] tabular-nums">
                            {v.capacity_theater > 0 ? `${v.capacity_theater} ${t.guestsUnit}` : t.onRequestRate}
                            {v.base_rate_full_day_npr > 0 ? ` · NPR ${v.base_rate_full_day_npr.toLocaleString()}` : ''}
                          </div>
                        </div>
                        <span className="font-mono text-[#1B6BB0] capitalize shrink-0">{v.venue_type}</span>
                      </div>
                    ))}
                  </div>
                </RevealBlock>
              )}
            </div>

            <RevealBlock delay={0.08} className="lg:col-span-6 h-fit">
            <form onSubmit={submitInquiry} className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4">
              <h2 className="text-2xl font-semibold text-[#18201B]">{t.requestProposalTitle}</h2>
              {inqSent && (
                <div className="p-3 rounded-md bg-[#EEF7EE] border border-[#38A333]/30 text-xs text-[#257521]">
                  {t.proposalSavedMsg}
                </div>
              )}
              {inqError && <p className="text-xs text-red-700">{inqError}</p>}

              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.inquiryTypeLabel}</label>
                  <select
                    value={inqType}
                    onChange={(e) => setInqType(e.target.value as typeof inqType)}
                    className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
                  >
                    <option value="banquet">{t.banquet}</option>
                    <option value="boardroom">{t.boardroom}</option>
                    <option value="meeting">{t.meetings}</option>
                    <option value="group_accommodation">{t.groupAccommodation}</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.preferredDateLabel}</label>
                  <input type="date" value={inqDate} onChange={(e) => setInqDate(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.contactNameLabel}</label>
                  <input required value={inqName} onChange={(e) => setInqName(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.orgFamilyLabel}</label>
                  <input value={inqOrg} onChange={(e) => setInqOrg(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.emailLabel}</label>
                  <input required type="email" value={inqEmail} onChange={(e) => setInqEmail(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.phoneWhatsappLabel}</label>
                  <input required value={inqPhone} onChange={(e) => setInqPhone(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                </div>
              </div>
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.estimatedGuestsLabel}</label>
                  <input type="number" min={1} value={inqGuests} onChange={(e) => setInqGuests(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-[#525C56] mb-1">{t.roomsNeededLabel}</label>
                  <input type="number" min={0} value={inqRooms} onChange={(e) => setInqRooms(Number(e.target.value))} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums" />
                </div>
              </div>
              <div>
                <label className="block text-xs font-medium text-[#525C56] mb-1">{t.requirementsNotesLabel}</label>
                <textarea rows={3} value={inqNotes} onChange={(e) => setInqNotes(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
              </div>
              <button type="submit" className="w-full py-2.5 px-4 rounded-md bg-[#38A333] text-white text-sm font-medium hover:bg-[#257521] cursor-pointer">
                {t.submitProposalBtn}
              </button>
            </form>
            </RevealBlock>
          </div>
          {renderDynamicCmsBlocks()}
        </div>
      </div>
    );
  }

  // ==========================================================
  // 6. GALLERY
  // ==========================================================
  if (route === 'gallery') {
    const shown = galleryCategory === 'all' ? media : media.filter((m) => m.category === galleryCategory);
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
          <PageHeaderMotion className="border-b border-[#E2E0D6] pb-6">
            <p className="text-xs font-medium text-[#1B6BB0]">{t.galleryKicker}</p>
            <h1 className="text-4xl font-semibold text-[#18201B] mt-1">{t.gallery}</h1>
            <p className="text-xs text-[#525C56] mt-2">
              {t.showingPhotosPrefix} {shown.length} {t.photosShownSuffix}
            </p>
          </PageHeaderMotion>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => setGalleryCategory('all')}
              className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                galleryCategory === 'all' ? 'bg-[#18201B] text-white' : 'bg-white border border-[#E2E0D6] text-[#525C56]'
              }`}
            >
              {t.allLabel} ({media.length})
            </button>
            {mediaCategories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setGalleryCategory(cat)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium cursor-pointer transition-colors ${
                  galleryCategory === cat ? 'bg-[#38A333] text-white' : 'bg-white border border-[#E2E0D6] text-[#525C56]'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {shown.map((m, i) => (
              <motion.button
                key={m.id}
                type="button"
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.08 }}
                transition={{ duration: 0.38, delay: Math.min((i % 6) * 0.05, 0.22), ease: EASE_ANANDA }}
                whileHover={{ y: -3, transition: { duration: 0.22, ease: EASE_ANANDA } }}
                onClick={() => openLightbox(shown.map((x) => ({ url: x.url, title: x.title, caption: x.caption })), i)}
                className="text-left bg-white border border-[#E2E0D6] rounded-lg overflow-hidden group cursor-pointer hover:shadow-md transition-shadow"
              >
                <div className="h-56 overflow-hidden bg-[#F3F1EA]">
                  <SafeHotelImage
                    src={m.url}
                    alt={m.alt_text || m.title}
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                  />
                </div>
                <div className="p-4">
                  <div className="text-xs text-[#1B6BB0]">{m.category}</div>
                  <div className="font-semibold text-[#18201B] mt-0.5">{m.title}</div>
                  {m.caption && <div className="text-xs text-[#525C56] mt-1">{m.caption}</div>}
                </div>
              </motion.button>
            ))}
          </div>
        </div>
      </div>
    );
  }

  // ==========================================================
  // 7. SPIRITUAL GUIDE & LOCAL ATTRACTIONS
  // ==========================================================
  if (route === 'spiritual-guide' || route === 'spiritual' || route === 'pashupatinath-experiences' || route === 'local-attractions') {
    const spPhotos = media.filter((m) => m.category.includes('Spiritual') || m.category.includes('Rooftop'));
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="grid lg:grid-cols-12 gap-8 items-stretch border-b border-[#E2E0D6] pb-10">
            <div className="lg:col-span-6 space-y-4 flex flex-col justify-center">
              <p className="text-xs font-medium text-[#1B6BB0]">{t.spiritualKicker}</p>
              <h1 className="text-4xl font-semibold text-[#18201B]">
                {route === 'pashupatinath-experiences'
                  ? t.pashupatiExpHeading
                  : route === 'local-attractions'
                    ? t.localAttrHeading
                    : t.spiritualDefaultHeading}
              </h1>
              <p className="text-sm text-[#525C56] leading-relaxed">{t.spiritualIntro}</p>
              <button
                type="button"
                onClick={() => onNavigate('booking')}
                className="w-fit px-5 py-2.5 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] active:scale-[0.98] transition-all cursor-pointer"
              >
                {t.reservePilgrimStay}
              </button>
            </div>
            <div className="lg:col-span-6 grid grid-cols-2 gap-3">
              {(spPhotos.length > 0 ? spPhotos.slice(0, 4) : [
                { url: '/assets/hotel/spiritual/pashupati-1.png', title: 'Pashupatinath Temple' },
                { url: '/assets/hotel/spiritual/pashupati-2.jpeg', title: 'Pashupatinath Heritage' },
                { url: '/assets/hotel/spiritual/tirtha-1.jpeg', title: 'Tirtha Yatra Tours' },
                { url: '/assets/hotel/spiritual/travel-1.jpeg', title: 'Travel & Transfers' },
              ]).map((img, i) => (
                <button
                  key={`${img.url}-${i}`}
                  type="button"
                  onClick={() => openLightbox(spPhotos, i)}
                  className="h-44 rounded-lg overflow-hidden border border-[#E2E0D6] cursor-pointer group"
                >
                  <SafeHotelImage src={img.url} alt={img.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
              ))}
            </div>
          </PageHeaderMotion>

          <div className="grid md:grid-cols-3 gap-6">
            {[
              {
                title: lang === 'ne' ? 'पशुपतिनाथ मन्दिर र बागमती आरती' : lang === 'hi' ? 'पशुपतिनाथ मंदिर व बागमती आरती' : 'Pashupatinath Temple & Bagmati Aarati',
                meta: t.heroWalkValue,
                body: lang === 'ne' ? 'बिहानको अभिषेक, मुख्य मन्दिर दर्शन र साँझको बागमती गंगा आरतीमा सहज पैदल पहुँच।' : lang === 'hi' ? 'प्रातःकालीन अभिषेक, मुख्य गर्भगृह दर्शन तथा संध्याकालीन बागमती आरती तक पैदल पहुँच।' : 'Early morning Abhishekam, main sanctum Darshan, and the nightly Bagmati River evening Aarati ritual.',
              },
              {
                title: lang === 'ne' ? 'गुह्येश्वरी र बौद्धनाथ स्तूप' : lang === 'hi' ? 'गुह्येश्वरी व बौद्धनाथ स्तूप' : 'Guheshwori & Boudhanath Stupa',
                meta: '~2.5 km',
                body: lang === 'ne' ? 'पशुपति क्षेत्रको गुह्येश्वरी शक्तिपीठ र विश्व सम्पदा बौद्धनाथ स्तूपको दर्शन।' : lang === 'hi' ? 'पशुपति क्षेत्र स्थित गुह्येश्वरी शक्तिपीठ एवं यूनेस्को विश्व धरोहर बौद्धनाथ स्तूप।' : 'Visit Guheshwori Shakti Peeth adjacent to Pashupati and UNESCO-listed Boudhanath Stupa.',
              },
              {
                title: lang === 'ne' ? 'तीर्थयात्रा र ट्राभल सहायता' : lang === 'hi' ? 'तीर्थ यात्रा व ट्रैवल सहायता' : 'Tirtha Yatra & Travel Assistance',
                meta: t.reservationsLabel,
                body: lang === 'ne' ? 'मुक्तिनाथ, जनकपुर, लुम्बिनी यात्रा तथा एयरपोर्ट पिकअप-ड्रप समन्वय।' : lang === 'hi' ? 'मुक्तिनाथ, जनकपुर, लुम्बिनी यात्रा व एयरपोर्ट पिकअप-ड्रॉप की पूरी व्यवस्था।' : 'Arrangements for Muktinath, Janakpur, Lumbini, and Kathmandu valley heritage excursions plus airport transfers.',
              },
            ].map((card, idx) => (
              <RevealCard key={card.title} index={idx} className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-2 hover:shadow-sm transition-shadow">
                <div className="text-xs font-medium text-[#1B6BB0]">{card.meta}</div>
                <h3 className="text-xl font-semibold text-[#18201B]">{card.title}</h3>
                <p className="text-sm text-[#525C56] leading-relaxed">{card.body}</p>
              </RevealCard>
            ))}
          </div>
          {renderDynamicCmsBlocks()}
        </div>
      </div>
    );
  }

  // ==========================================================
  // 8. OFFERS, REVIEWS, ABOUT, LOCATION, CONTACT, FAQ, LEGAL
  // ==========================================================
  if (route === 'offers') {
    const promoCards =
      liveRatesData && liveRatesData.promotions.length > 0
        ? liveRatesData.promotions.map((p) => ({
            code: p.code,
            title:
              p.code === 'ANANDA10'
                ? t.offerDirectTitle
                : p.code === 'PILGRIM15'
                  ? t.offerPilgrimTitle
                  : `${p.title} (${p.discount_percent}%)`,
            desc:
              p.code === 'ANANDA10'
                ? t.offerDirectDesc
                : p.code === 'PILGRIM15'
                  ? t.offerPilgrimDesc
                  : `${p.discount_percent}% direct savings · Min ${p.min_nights || 1} night(s)${p.valid_to ? ` · Valid until ${p.valid_to}` : ''}`,
            minNights: p.min_nights || 1,
          }))
        : [
            { code: 'ANANDA10', title: t.offerDirectTitle, desc: t.offerDirectDesc, minNights: 1 },
            { code: 'PILGRIM15', title: t.offerPilgrimTitle, desc: t.offerPilgrimDesc, minNights: 3 },
          ];
    const autoPerks = (liveRatesData?.yield_rules || []).filter((r) => Number(r.adjustment_value) < 0);

    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        <div className="max-w-5xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="border-b border-[#E2E0D6] pb-6">
            <p className="text-xs font-medium text-[#1B6BB0]">{t.offersKicker}</p>
            <h1 className="text-4xl font-semibold text-[#18201B] mt-1">{t.offers}</h1>
            <p className="text-sm text-[#525C56] mt-2">{t.offersSubtitle}</p>
          </PageHeaderMotion>

          <div className="grid md:grid-cols-2 gap-6">
            {promoCards.map((o, idx) => (
              <RevealCard key={o.code} index={idx} className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-3 hover:shadow-md transition-shadow">
                <div className="text-xs font-mono font-semibold text-[#257521]">
                  CODE: {o.code} · MIN {o.minNights}N
                </div>
                <h3 className="text-xl font-semibold text-[#18201B]">{o.title}</h3>
                <p className="text-sm text-[#525C56]">{o.desc}</p>
                <button
                  type="button"
                  onClick={() => onNavigate('booking', { promoCode: o.code })}
                  className="px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] active:scale-[0.98] transition-all cursor-pointer"
                >
                  {t.applyInBooking}
                </button>
              </RevealCard>
            ))}
          </div>

          {autoPerks.length > 0 && (
            <RevealBlock className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E0D6] pb-3">
                <div>
                  <div className="text-xs font-medium text-[#1B6BB0]">
                    {lang === 'ne' ? 'स्वचालित डाइनामिक दर लाभ' : lang === 'hi' ? 'स्वचालित डायनामिक दर लाभ' : 'Automatic Dynamic Rate Perks'}
                  </div>
                  <h2 className="text-xl font-semibold text-[#18201B]">
                    {lang === 'ne'
                      ? 'प्रोमो कोड बिना नै स्वतः लागू हुने छुटहरू'
                      : lang === 'hi'
                        ? 'प्रोमो कोड के बिना स्वतः लागू होने वाली छूट'
                        : 'Applied Automatically in Real-Time Availability'}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('booking')}
                  className="px-4 py-2 rounded-md border border-[#1B6BB0] text-[#1B6BB0] text-xs font-medium hover:bg-[#1B6BB0] hover:text-white transition-colors cursor-pointer"
                >
                  {t.searchAvailability}
                </button>
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {autoPerks.map((perk) => (
                  <div key={perk.id} className="p-4 rounded-lg bg-[#FAFAF7] border border-[#E2E0D6] space-y-1.5">
                    <div className="text-xs font-mono font-semibold text-[#257521]">
                      {perk.adjustment_type === 'percent' ? `${perk.adjustment_value}%` : `NPR ${perk.adjustment_value}`} · {perk.badge_text || perk.rule_type.replace('_', ' ')}
                    </div>
                    <div className="text-sm font-semibold text-[#18201B]">{perk.name}</div>
                    <div className="text-[11px] text-[#525C56]">
                      {perk.min_nights ? `Min ${perk.min_nights} night(s) stay` : 'Evaluated automatically on eligible dates'}
                    </div>
                  </div>
                ))}
              </div>
            </RevealBlock>
          )}
        </div>
      </div>
    );
  }

  if (route === 'reviews') {
    const filteredReviews = reviews.filter((r) => {
      if (revRoomFilter !== 'all' && r.room_type_id !== revRoomFilter) return false;
      if (revMinStars > 0 && r.rating_overall < revMinStars) return false;
      return true;
    });

    const handleReviewSubmit = async (e: React.FormEvent) => {
      e.preventDefault();
      setRevSubmitting(true);
      setRevError(null);
      setRevMsg(null);
      const tokenParam = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') || '' : '';
      try {
        const res = await apiRequest<{ message: string; verified_stay: boolean }>('/api/v1/reviews', {
          method: 'POST',
          body: JSON.stringify({
            guest_name: revGuestName || String(reviewInviteContext?.guest_name || ''),
            guest_email: revGuestEmail,
            origin: revOrigin,
            booking_reference: revRef,
            review_token: tokenParam,
            room_type_id: revRoomType,
            rating_overall: revOverall,
            rating_cleanliness: revClean,
            rating_staff: revStaff,
            rating_dining: revDining,
            rating_location: revLoc,
            title: revTitle,
            comment: revComment,
            lang,
          }),
        });
        setRevMsg(res.message);
        setRevTitle('');
        setRevComment('');
        onReviewSubmitted?.();
      } catch (err) {
        setRevError(err instanceof Error ? err.message : 'Unable to submit review');
      } finally {
        setRevSubmitting(false);
      }
    };

    const avgScore = reviewSummary?.average_rating ?? 5.0;
    const totalPublished = reviewSummary?.total_published ?? reviews.length;

    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="border-b border-[#E2E0D6] pb-6 flex flex-wrap items-end justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-[#1B6BB0]">{t.reviewsKicker}</p>
              <h1 className="text-4xl font-semibold text-[#18201B] mt-1">{t.reviews}</h1>
            </div>
            <div className="flex items-center gap-3 bg-white border border-[#E2E0D6] rounded-lg px-4 py-2.5">
              <div className="text-3xl font-semibold font-mono text-[#18201B] tabular-nums">{avgScore.toFixed(1)}</div>
              <div>
                <div className="flex items-center gap-0.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <Star key={s} className={`w-3.5 h-3.5 ${s <= Math.round(avgScore) ? 'fill-amber-500 text-amber-500' : 'text-gray-300'}`} />
                  ))}
                </div>
                <div className="text-[11px] text-[#525C56]">
                  {totalPublished} {t.publishedReviewsLabel} · {reviewSummary?.verified_count ?? totalPublished} {t.verifiedStaysLabel}
                </div>
              </div>
            </div>
          </PageHeaderMotion>

          {/* Score Breakdown & Category Ratings */}
          {reviewSummary && (
            <RevealBlock className="grid md:grid-cols-12 gap-6 bg-white border border-[#E2E0D6] rounded-lg p-6">
              <div className="md:col-span-5 space-y-2">
                <div className="text-xs font-semibold text-[#18201B] mb-2">{t.ratingDistTitle}</div>
                {[5, 4, 3, 2, 1].map((stars) => {
                  const count = reviewSummary.distribution[stars] || 0;
                  const pct = totalPublished > 0 ? Math.round((count / totalPublished) * 100) : 0;
                  return (
                    <div key={stars} className="flex items-center gap-2 text-xs">
                      <span className="w-8 font-mono text-[#525C56]">{stars}★</span>
                      <div className="flex-1 h-2 bg-[#F3F1EA] rounded overflow-hidden">
                        <motion.div
                          initial={{ width: 0 }}
                          whileInView={{ width: `${pct}%` }}
                          viewport={{ once: true, amount: 0.2 }}
                          transition={{ duration: 0.6, ease: EASE_ANANDA }}
                          className="h-full bg-[#38A333]"
                        />
                      </div>
                      <span className="w-8 text-right font-mono text-[#525C56]">{count}</span>
                    </div>
                  );
                })}
              </div>
              <div className="md:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-4 items-center">
                {[
                  { label: t.cleanlinessLabel, val: reviewSummary.category_averages.cleanliness },
                  { label: t.staffServiceLabel, val: reviewSummary.category_averages.staff },
                  { label: t.parikarVegDiningLabel, val: reviewSummary.category_averages.dining },
                  { label: t.pashupatiLocLabel, val: reviewSummary.category_averages.location },
                ].map((cat) => (
                  <div key={cat.label} className="bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg p-3.5 text-center">
                    <div className="text-xl font-semibold font-mono text-[#1B6BB0]">{cat.val.toFixed(1)}</div>
                    <div className="text-[11px] text-[#525C56] mt-1">{cat.label}</div>
                  </div>
                ))}
              </div>
            </RevealBlock>
          )}

          <div className="grid lg:grid-cols-12 gap-8 items-start">
            {/* Review List */}
            <div className="lg:col-span-7 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap gap-2 text-xs">
                  <select
                    value={revRoomFilter}
                    onChange={(e) => setRevRoomFilter(e.target.value)}
                    className="px-3 py-1.5 bg-white border border-[#E2E0D6] rounded"
                  >
                    <option value="all">{t.allRoomCatsFilter}</option>
                    {roomTypes.map((rt) => (
                      <option key={rt.id} value={rt.id}>{pickLocalized(rt.name, lang)}</option>
                    ))}
                  </select>
                  <select
                    value={revMinStars}
                    onChange={(e) => setRevMinStars(Number(e.target.value))}
                    className="px-3 py-1.5 bg-white border border-[#E2E0D6] rounded"
                  >
                    <option value={0}>{t.allRatingsFilter}</option>
                    <option value={5}>{t.fiveStarsOnly}</option>
                    <option value={4}>{t.fourPlusStars}</option>
                  </select>
                </div>
                <span className="text-xs text-[#525C56]">
                  {t.showingReviewsPrefix} {filteredReviews.length} {t.reviewsUnit}
                </span>
              </div>

              {filteredReviews.length === 0 ? (
                <div className="bg-white border border-[#E2E0D6] rounded-lg p-6 text-sm text-[#525C56]">
                  {t.noMatchingReviews}
                </div>
              ) : (
                filteredReviews.map((rev, idx) => (
                  <RevealCard key={rev.id} index={idx} hoverLift={false} className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-3 hover:shadow-sm transition-shadow">
                    <article className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <div className="flex items-center gap-0.5">
                            {[1, 2, 3, 4, 5].map((s) => (
                              <Star key={s} className={`w-3.5 h-3.5 ${s <= rev.rating_overall ? 'fill-amber-500 text-amber-500' : 'text-gray-300'}`} />
                            ))}
                          </div>
                          {rev.verified_stay && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-[#257521] bg-[#EEF7EE] px-2 py-0.5 rounded">
                              <ShieldCheck className="w-3 h-3" /> {t.verifiedStayBadge}
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-[#525C56]">
                          {rev.room_type_name ? `${rev.room_type_name} · ` : ''}{rev.created_at.slice(0, 10)}
                        </span>
                      </div>
                      {rev.title && <h3 className="text-base font-semibold text-[#18201B]">{rev.title}</h3>}
                      <p className="text-sm text-[#334139] leading-relaxed">“{rev.comment}”</p>
                      <div className="text-xs text-[#525C56] pt-2 border-t border-[#E2E0D6] flex flex-wrap justify-between gap-2">
                        <span><strong className="text-[#18201B]">{rev.guest_name}</strong> · {rev.origin}</span>
                        <span className="font-mono text-[11px]">
                          {t.cleanlinessLabel} {rev.rating_cleanliness} · {t.staffServiceLabel} {rev.rating_staff}
                        </span>
                      </div>
                      {rev.staff_reply && (
                        <div className="mt-3 p-3.5 rounded-md bg-[#FAFAF7] border-l-2 border-[#38A333] text-xs space-y-1">
                          <div className="font-semibold text-[#257521] flex items-center gap-1.5">
                            <MessageSquareReply className="w-3.5 h-3.5" />
                            {t.hotelResponseFrom} ({rev.replied_by || 'Management'})
                          </div>
                          <p className="text-[#334139]">{rev.staff_reply}</p>
                        </div>
                      )}
                    </article>
                  </RevealCard>
                ))
              )}
            </div>

            {/* Interactive Review Submission Form */}
            <RevealBlock delay={0.08} className="lg:col-span-5">
            <form onSubmit={handleReviewSubmit} className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4">
              <div>
                <p className="text-xs font-medium text-[#38A333]">{t.shareExpKicker}</p>
                <h2 className="text-2xl font-semibold text-[#18201B] mt-0.5">{t.shareExpTitle}</h2>
                {Boolean(reviewInviteContext?.valid) && (
                  <div className="mt-2 p-2.5 rounded bg-[#EEF7EE] border border-[#38A333]/30 text-xs text-[#257521]">
                    {t.bookingRefOptional}: <strong>{String(reviewInviteContext?.booking_reference)}</strong> ({String(reviewInviteContext?.check_in)} → {String(reviewInviteContext?.check_out)}).
                  </div>
                )}
              </div>

              {revMsg && <div className="p-3 rounded bg-[#EEF7EE] border border-[#38A333]/30 text-xs text-[#257521]">{revMsg}</div>}
              {revError && <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-700">{revError}</div>}

              <div>
                <label className="block text-xs font-medium text-[#525C56] mb-1.5">{t.overallRatingLabel}</label>
                <div className="flex items-center gap-1.5">
                  {[1, 2, 3, 4, 5].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setRevOverall(s)}
                      className="p-1 cursor-pointer"
                      aria-label={`Rate ${s} stars`}
                    >
                      <Star className={`w-6 h-6 ${s <= revOverall ? 'fill-amber-500 text-amber-500' : 'text-gray-300'}`} />
                    </button>
                  ))}
                  <span className="ml-2 text-xs font-mono text-[#18201B]">{revOverall} / 5</span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 text-xs">
                {[
                  { label: t.cleanlinessLabel, val: revClean, set: setRevClean },
                  { label: t.staffServiceLabel, val: revStaff, set: setRevStaff },
                  { label: t.parikarVegDiningLabel, val: revDining, set: setRevDining },
                  { label: t.pashupatiLocLabel, val: revLoc, set: setRevLoc },
                ].map((sub) => (
                  <div key={sub.label}>
                    <label className="block text-[11px] text-[#525C56] mb-0.5">{sub.label}</label>
                    <select value={sub.val} onChange={(e) => sub.set(Number(e.target.value))} className="w-full px-2 py-1.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded">
                      {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} / 5</option>)}
                    </select>
                  </div>
                ))}
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[#525C56] mb-1">{t.fullNameReq}</label>
                  <input required value={revGuestName || String(reviewInviteContext?.guest_name || '')} onChange={(e) => setRevGuestName(e.target.value)} className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">{t.cityCountryLabel}</label>
                  <input value={revOrigin} onChange={(e) => setRevOrigin(e.target.value)} className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">{t.bookingRefOptional}</label>
                  <input value={revRef} onChange={(e) => setRevRef(e.target.value.toUpperCase())} placeholder="HAP-2026-..." className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded font-mono uppercase" />
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">{t.emailVerifiesStay}</label>
                  <input type="email" value={revGuestEmail} onChange={(e) => setRevGuestEmail(e.target.value)} placeholder="guest@example.com" className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded" />
                </div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block text-[#525C56] mb-1">{t.roomCategoryStayed}</label>
                  <select value={revRoomType} onChange={(e) => setRevRoomType(e.target.value)} className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded">
                    <option value="">{t.generalStayDining}</option>
                    {roomTypes.map((rt) => (
                      <option key={rt.id} value={rt.id}>{pickLocalized(rt.name, lang)}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[#525C56] mb-1">{t.reviewHeadlineLabel}</label>
                  <input value={revTitle} onChange={(e) => setRevTitle(e.target.value)} className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded" />
                </div>
              </div>

              <div className="text-xs">
                <label className="block text-[#525C56] mb-1">{t.yourReviewReq}</label>
                <textarea
                  required
                  minLength={10}
                  rows={4}
                  value={revComment}
                  onChange={(e) => setRevComment(e.target.value)}
                  className="w-full px-3 py-2 bg-[#FAFAF7] border border-[#E2E0D6] rounded"
                />
              </div>

              <button
                type="submit"
                disabled={revSubmitting}
                className="w-full py-2.5 px-4 rounded-md bg-[#38A333] text-white text-sm font-medium hover:bg-[#257521] cursor-pointer"
              >
                {revSubmitting ? t.submittingReview : t.submitReviewBtn}
              </button>
            </form>
            </RevealBlock>
          </div>
        </div>
      </div>
    );
  }

  if (route === 'about') {
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="grid lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-6 space-y-4">
              <p className="text-xs font-medium text-[#1B6BB0]">{t.aboutKicker}</p>
              <h1 className="text-4xl font-semibold text-[#18201B]">{aboutData.heading || t.aboutDefaultHeading}</h1>
              <p className="text-sm text-[#525C56] leading-relaxed">{aboutData.body}</p>
            </div>
            <div className="lg:col-span-6 grid grid-cols-2 gap-3">
              {['/assets/hotel/exterior/hero-facade-1.png', '/assets/hotel/exterior/exterior-building-2.jpg', '/assets/hotel/lobby/lobby-main-1.jpg', '/assets/hotel/rooftop/rooftop-1.jpg'].map((u, idx) => (
                <button key={u} type="button" onClick={() => openLightbox(media.slice(0, 6), idx)} className="h-44 rounded-lg overflow-hidden border border-[#E2E0D6] cursor-pointer group">
                  <SafeHotelImage src={u} alt="Hotel Ananda Pashupati" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
                </button>
              ))}
            </div>
          </PageHeaderMotion>
          {renderDynamicCmsBlocks()}
        </div>
      </div>
    );
  }

  if (route === 'location' || route === 'contact') {
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 space-y-10">
          <PageHeaderMotion className="border-b border-[#E2E0D6] pb-6">
            <p className="text-xs font-medium text-[#1B6BB0]">{t.locationKicker}</p>
            <h1 className="text-4xl font-semibold text-[#18201B] mt-1">
              {route === 'location' ? t.location : t.contactReceptionHeading}
            </h1>
          </PageHeaderMotion>

          <RevealBlock className="grid lg:grid-cols-12 gap-8">
            <div className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4 h-fit">
              <h2 className="text-2xl font-semibold text-[#18201B]">{t.verifiedContactsTitle}</h2>
              <div className="space-y-3 text-sm text-[#525C56]">
                <p className="flex items-start gap-2.5"><MapPin className="w-4 h-4 text-[#38A333] shrink-0 mt-0.5" /><span>{hotel?.address || 'Tilganga-08, Pashupatinath Area (Beside Tilganga Eye Hospital)'}, Kathmandu, Nepal</span></p>
                <p className="flex items-center gap-2.5 font-mono text-xs"><Phone className="w-4 h-4 text-[#1B6BB0] shrink-0" /><span>{t.reservationsLabel}: {hotel?.phone_primary || '+977-9802321916'} / {hotel?.phone_secondary || '+977-9802311738'}</span></p>
                <p className="flex items-center gap-2.5 font-mono text-xs"><Phone className="w-4 h-4 text-[#1B6BB0] shrink-0" /><span>{t.frontDeskLabel}: {hotel?.phone_front_desk || '+977-9802311758'}</span></p>
                <p className="text-xs font-mono">Email: {hotel?.email || 'info@hotelanand.com'}</p>
                <p className="text-xs">{t.checkinTimePrefix}: {hotel?.checkin_time || '14:00'} · {t.checkoutTimePrefix}: {hotel?.checkout_time || '12:00'}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <a
                  href={`https://wa.me/${(hotel?.whatsapp || '+9779802321916').replace(/[^0-9]/g, '')}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] transition-colors"
                >
                  <MessageCircle className="w-4 h-4" /> {t.messageWhatsappBtn}
                </a>
                <a
                  href="https://www.google.com/maps/search/?api=1&query=Hotel+Ananda+Pashupati+Tilganga+Kathmandu"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md border border-[#E2E0D6] text-[#18201B] text-xs font-medium hover:bg-[#F3F1EA] transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" /> {t.openGoogleMaps}
                </a>
              </div>
              <div className="pt-4 border-t border-[#E2E0D6] space-y-1 text-xs text-[#525C56]">
                <div className="font-semibold text-[#18201B]">{t.keyLandmarksTitle}</div>
                <div>· {t.heroWalkLabel}: ~{hotel?.pashupatinath_distance_m || 450} m</div>
                <div>· Tilganga Eye Hospital: ~100 m</div>
                <div>· {t.heroAirportLabel}: ~{hotel?.airport_distance_km || 1} km</div>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                setInqType('contact');
                submitInquiry(e);
              }}
              className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4"
            >
              <h2 className="text-2xl font-semibold text-[#18201B]">{t.sendInquiryTitle}</h2>
              {inqSent && <div className="p-3 rounded bg-[#EEF7EE] text-xs text-[#257521]">{t.inquiryReceivedMsg}</div>}
              {inqError && <p className="text-xs text-red-700">{inqError}</p>}
              <div className="grid sm:grid-cols-2 gap-4">
                <input required placeholder={t.contactNameLabel} value={inqName} onChange={(e) => setInqName(e.target.value)} className="px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
                <input required type="email" placeholder={t.emailLabel} value={inqEmail} onChange={(e) => setInqEmail(e.target.value)} className="px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
              </div>
              <input required placeholder={t.phoneWhatsappLabel} value={inqPhone} onChange={(e) => setInqPhone(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
              <textarea required rows={4} placeholder={t.requirementsNotesLabel} value={inqNotes} onChange={(e) => setInqNotes(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md" />
              <button type="submit" className="px-5 py-2.5 rounded-md bg-[#1B6BB0] text-white text-xs font-medium hover:bg-[#124C80] active:scale-[0.98] transition-all cursor-pointer">
                {t.sendMessageBtn}
              </button>
            </form>
          </RevealBlock>

          {/* Interactive Google Maps Platform & Three.js 3D Campus Explorer */}
          <RevealBlock delay={0.08}>
            <LocationExplorer lang={lang} hotel={hotel} />
          </RevealBlock>
        </div>
      </div>
    );
  }

  if (route === 'faq') {
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-6">
          <PageHeaderMotion>
            <h1 className="text-4xl font-semibold text-[#18201B]">{t.faq}</h1>
          </PageHeaderMotion>
          <RevealBlock className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
            {(faqData.items || []).map((item, idx) => (
              <div key={idx} className="p-5">
                <button
                  type="button"
                  onClick={() => setOpenFaq(openFaq === idx ? null : idx)}
                  className="w-full flex items-center justify-between text-left font-semibold text-[#18201B] cursor-pointer"
                >
                  <span>{item.q}</span>
                  <ChevronDown className={`w-4 h-4 transition-transform duration-300 ${openFaq === idx ? 'rotate-180' : ''}`} />
                </button>
                <AnimatePresence initial={false}>
                  {openFaq === idx && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.24, ease: EASE_ANANDA }}
                      className="overflow-hidden"
                    >
                      <p className="text-sm text-[#525C56] mt-3 leading-relaxed">{item.a}</p>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            ))}
          </RevealBlock>
        </div>
      </div>
    );
  }

  if (route === 'privacy' || route === 'terms' || route === 'cancellation' || route === 'legal') {
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        <div className="max-w-4xl mx-auto px-4 sm:px-6 py-12 space-y-8">
          <PageHeaderMotion className="flex flex-wrap gap-2 text-xs">
            {(['privacy', 'terms', 'cancellation'] as PublicRoute[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => onNavigate(p)}
                className={`px-3 py-1.5 rounded-md font-medium cursor-pointer transition-colors ${
                  route === p || (route === 'legal' && p === 'privacy') ? 'bg-[#18201B] text-white' : 'bg-white border border-[#E2E0D6] text-[#525C56]'
                }`}
              >
                {p === 'privacy' ? t.privacyPolicy : p === 'terms' ? t.terms : t.cancellationPolicy}
              </button>
            ))}
          </PageHeaderMotion>
          <RevealBlock className="bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-5 text-sm text-[#525C56]">
            <h1 className="text-3xl font-semibold text-[#18201B]">
              {route === 'cancellation' ? t.cancellationPolicy : route === 'terms' ? t.terms : t.privacyHouseRulesTitle}
            </h1>
            <p>
              <strong>{t.checkinRulesLabel}:</strong> {t.checkinTimePrefix} {hotel?.checkin_time || '14:00'} · {t.checkoutTimePrefix} {hotel?.checkout_time || '12:00'}.{' '}
              {lang === 'ne' ? 'चेक-इनमा मान्य सरकारी परिचयपत्र वा पासपोर्ट आवश्यक हुन्छ।' : lang === 'hi' ? 'चेक-इन के समय वैध फोटो पहचान पत्र या पासपोर्ट अनिवार्य है।' : 'Valid government photo ID or passport is required at Front Desk check-in.'}
            </p>
            <p>
              <strong>{t.pureVegPolicyLabel}:</strong>{' '}
              {lang === 'ne' ? 'होटल आनन्द पशुपति १००% शुद्ध शाकाहारी प्रतिष्ठान हो; होटल परिसर भित्र मांसाहारी भोजन तथा मदिरा निषेधित छ।' : lang === 'hi' ? 'होटल आनंद पशुपति पूर्णतः 100% शुद्ध शाकाहारी परिसर है; होटल के भीतर मांसाहार एवं मदिरा वर्जित है।' : 'Hotel Ananda Pashupati is strictly a 100% pure vegetarian establishment; non-vegetarian food and alcohol are not permitted inside hotel premises.'}
            </p>
            <p>
              <strong>{t.cancellationPolicyLabel}:</strong>{' '}
              {lang === 'ne' ? 'लचिलो दरका बुकिङहरू आगमन पूर्व फ्रन्ट डेस्क (+९७७-९८०२३११७५८) वा अनलाइनमार्फत परिमार्जन/रद्द गर्न सकिन्छ। नन-रिफन्डेबल सेभर दरमा १०% अग्रिम छुट लागू हुन्छ।' : lang === 'hi' ? 'लचीली दर वाली बुकिंग आगमन से पूर्व ऑनलाइन या फ्रंट डेस्क (+977-9802311758) के माध्यम से संशोधित/रद्द की जा सकती है। नॉन-रिफंडेबल सेवर दर पर 10% विशेष छूट लागू है।' : 'Flexible bookings may be modified or cancelled online prior to arrival or by contacting Front Desk (+977-9802311758). Advance Saver rates carry preferential 10% savings and are non-refundable unless approved by management.'}
            </p>
            <p>
              <strong>{t.dataPrivacyLabel}:</strong>{' '}
              {lang === 'ne' ? 'अतिथि विवरण केवल बसाइ व्यवस्थापन, आतिथ्य सेवा र नेपाल पर्यटन नियमअनुसार प्रयोग गरिन्छ।' : lang === 'hi' ? 'अतिथि विवरण केवल प्रवास समन्वय, आतिथ्य सेवा एवं नेपाल पर्यटन नियमों के अनुपालन हेतु सुरक्षित रखा जाता है।' : 'Guest reservation details are collected solely for stay coordination, hospitality operations, and statutory Nepal tourism registration.'}
            </p>
          </RevealBlock>
        </div>
      </div>
    );
  }

  // ==========================================================
  // 8B. CUSTOM CMS-CREATED DYNAMIC PAGES
  // ==========================================================
  const customPage =
    route !== 'home'
      ? cmsPages.find(
          (p) =>
            p.slug === route &&
            p.status === 'published' &&
            ![
              'about', 'accommodation', 'rooms', 'room-detail', 'restaurant-parikar', 'dining', 'dining-food',
              'parikar-spa', 'yoga', 'facilities', 'services', 'gallery', 'offers', 'banquet', 'boardroom',
              'meetings', 'events', 'group-accommodation', 'spiritual-guide', 'spiritual',
              'pashupatinath-experiences', 'local-attractions', 'location', 'reviews', 'faq', 'contact',
              'privacy', 'terms', 'cancellation', 'legal',
            ].includes(route)
        )
      : undefined;

  if (customPage) {
    return (
      <div className="bg-[#FAFAF7]">
        {renderUtilityStrip()}
        {renderModals()}
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-8">
          <PageHeaderMotion className="border-b border-[#E2E0D6] pb-6">
            <p className="text-xs font-medium text-[#1B6BB0]">Hotel Ananda Pashupati</p>
            <h1 className="text-4xl font-semibold text-[#18201B] mt-1">{pickLocalized(customPage.title, lang)}</h1>
          </PageHeaderMotion>
          {extraPageBlocks.length > 0 && <RevealBlock className="space-y-6">{renderDynamicCmsBlocks()}</RevealBlock>}
        </div>
      </div>
    );
  }

  // ==========================================================
  // 9. DEFAULT: HOMEPAGE — FULL-WIDTH MOTION HERO + SCROLL-FLOATING SEARCH BAR
  // ==========================================================
  const featuredRooms = roomTypes.slice(0, 3);
  const exteriorPhotos = media.filter((m) => m.category.includes('exterior') || m.category.includes('lobby'));
  const activeSlide = heroSlides[heroIndex % heroSlides.length];

  return (
    <div className="bg-[#FAFAF7]">
      {renderUtilityStrip()}
      {renderModals()}

      {/* Scroll-Reactive Floating Quick Booking Bar (Desktop top dock below header / Mobile bottom compact dock) */}
      <AnimatePresence>
        {showFloatingBar && !floatingBarDismissed && (
          <motion.div
            initial={{ y: -24, opacity: 0 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: -24, opacity: 0 }}
            transition={{ type: 'spring', stiffness: 280, damping: 26 }}
            className="fixed bottom-0 md:bottom-auto md:top-16 left-0 right-0 z-30 bg-white/95 backdrop-blur-md border-t md:border-t-0 md:border-b border-[#E2E0D6] shadow-lg print:hidden"
          >
            <div className="max-w-7xl mx-auto px-3 sm:px-6 py-2.5 flex flex-wrap md:flex-nowrap items-center justify-between gap-2.5">
              <div className="hidden lg:flex items-center gap-2 text-xs font-semibold text-[#18201B] shrink-0">
                <Calendar className="w-3.5 h-3.5 text-[#38A333]" />
                {t.quickDatesToggle}
              </div>
              <div className="flex flex-1 items-center gap-2 min-w-0">
                <div className="flex-1 min-w-[120px]">
                  <label className="sr-only">{t.checkIn}</label>
                  <input
                    type="date"
                    value={quickIn}
                    onChange={(e) => setQuickIn(e.target.value)}
                    aria-label={t.checkIn}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums"
                  />
                </div>
                <span className="text-xs text-[#525C56]">→</span>
                <div className="flex-1 min-w-[120px]">
                  <label className="sr-only">{t.checkOut}</label>
                  <input
                    type="date"
                    value={quickOut}
                    onChange={(e) => setQuickOut(e.target.value)}
                    aria-label={t.checkOut}
                    className="w-full px-2.5 py-1.5 text-xs bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums"
                  />
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => onNavigate('booking', { checkIn: quickIn, checkOut: quickOut })}
                  className="px-4 py-1.5 rounded-md bg-[#38A333] hover:bg-[#257521] text-white text-xs font-semibold whitespace-nowrap cursor-pointer shadow-sm"
                >
                  {t.searchAvailability}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('lookup')}
                  className="hidden sm:inline-flex px-3 py-1.5 rounded-md bg-[#EA580C] hover:bg-[#C2410C] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  {t.bookingLookup}
                </button>
                <button
                  type="button"
                  onClick={() => setFloatingBarDismissed(true)}
                  aria-label={t.collapseBar}
                  className="p-1.5 rounded-md border border-[#E2E0D6] text-[#525C56] hover:text-[#18201B] cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Full-Width Motion Hero Showcase */}
      <section
        className="relative w-full overflow-hidden bg-[#121915]"
        onMouseEnter={() => setHeroPaused(true)}
        onMouseLeave={() => setHeroPaused(false)}
      >
        <div className="relative min-h-[540px] sm:min-h-[600px] lg:min-h-[650px] flex items-center">
          {/* Animated Background Slides with Ken Burns Motion */}
          <AnimatePresence mode="sync">
            <motion.div
              key={activeSlide.url}
              initial={{ opacity: 0, scale: 1.07 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0 }}
              transition={{ opacity: { duration: 0.9 }, scale: { duration: 6.2, ease: 'easeOut' } }}
              className="absolute inset-0"
            >
              <SafeHotelImage
                src={activeSlide.url}
                alt={activeSlide.title}
                loading="eager"
                className="w-full h-full object-cover"
              />
            </motion.div>
          </AnimatePresence>

          {/* WCAG AA Contrast Gradient Scrim */}
          <div className="absolute inset-0 bg-gradient-to-r from-[#0F1712]/90 via-[#0F1712]/68 to-[#0F1712]/35 pointer-events-none" />
          <div className="absolute inset-0 bg-gradient-to-t from-[#0F1712]/80 via-transparent to-[#0F1712]/25 pointer-events-none" />

          {/* Foreground Content */}
          <div className="relative z-10 max-w-7xl mx-auto w-full px-4 sm:px-6 pt-12 pb-24 sm:pb-28">
            <motion.div
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.65 }}
              className="max-w-3xl space-y-6"
            >
              <p className="text-xs sm:text-sm font-medium text-[#86EFAC] tracking-wide">
                {heroData.kicker || 'Tilganga-08, Pashupatinath Area · Beside Tilganga Eye Hospital · Kathmandu'}
              </p>
              <h1 className="text-3xl sm:text-5xl lg:text-[3.4rem] font-semibold text-white leading-[1.08] tracking-tight">
                {heroData.title || 'Nepal’s First 100% Pure Vegetarian Hotel Beside Sacred Pashupatinath'}
              </h1>
              <p className="text-sm sm:text-base text-white/90 leading-relaxed max-w-2xl">
                {heroData.subtitle || 'Spacious rooms, Parikar pure vegetarian restaurant, wellness spa, yoga & meditation hall, banquet and boardroom.'}
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-1">
                <button
                  type="button"
                  onClick={() => onNavigate('booking')}
                  className="px-6 py-3 rounded-md bg-[#38A333] hover:bg-[#257521] text-white text-sm font-semibold transition-all shadow-lg flex items-center gap-2 cursor-pointer"
                >
                  {heroData.ctaLabel || t.bookStay} <ArrowRight className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('accommodation')}
                  className="px-5 py-3 rounded-md bg-white/15 hover:bg-white/25 backdrop-blur-sm border border-white/30 text-sm font-medium text-white transition-colors cursor-pointer"
                >
                  {t.exploreAllRooms}
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('lookup')}
                  className="px-5 py-3 rounded-md bg-[#EA580C] hover:bg-[#C2410C] text-sm font-semibold text-white transition-colors shadow-md cursor-pointer"
                >
                  {t.bookingLookup}
                </button>
              </div>

              <div className="grid grid-cols-3 gap-4 sm:gap-8 pt-5 border-t border-white/20 text-xs max-w-xl">
                <div>
                  <div className="font-mono font-semibold tabular-nums text-white text-sm">{t.heroWalkValue}</div>
                  <div className="text-white/75">{t.heroWalkLabel}</div>
                </div>
                <div>
                  <div className="font-mono font-semibold tabular-nums text-white text-sm">{t.heroAirportValue}</div>
                  <div className="text-white/75">{t.heroAirportLabel}</div>
                </div>
                <div>
                  <div className="font-mono font-semibold tabular-nums text-[#86EFAC] text-sm">{t.heroVegValue}</div>
                  <div className="text-white/75">{t.heroVegLabel}</div>
                </div>
              </div>
            </motion.div>
          </div>

          {/* Slide Navigation Controls & Photo Credit Bar */}
          <div className="absolute bottom-14 sm:bottom-16 right-4 sm:right-8 z-20 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setHeroIndex((prev) => (prev - 1 + heroSlides.length) % heroSlides.length)}
              aria-label="Previous Hero Slide"
              className="p-2 rounded-md bg-black/45 hover:bg-black/75 text-white border border-white/20 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <div className="hidden sm:flex items-center gap-1.5 px-2">
              {heroSlides.map((s, idx) => (
                <button
                  key={s.url + idx}
                  type="button"
                  onClick={() => setHeroIndex(idx)}
                  aria-label={`Slide ${idx + 1}`}
                  className={`h-1.5 rounded-full transition-all cursor-pointer ${
                    idx === heroIndex ? 'w-6 bg-[#EA580C]' : 'w-2 bg-white/45 hover:bg-white/75'
                  }`}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={() => setHeroIndex((prev) => (prev + 1) % heroSlides.length)}
              aria-label="Next Hero Slide"
              className="p-2 rounded-md bg-black/45 hover:bg-black/75 text-white border border-white/20 cursor-pointer"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => openLightbox(exteriorPhotos.map((m) => ({ url: m.url, title: m.title, caption: m.caption })), 0)}
              className="px-3 py-2 rounded-md bg-black/50 hover:bg-black/80 text-white border border-white/20 text-xs font-medium flex items-center gap-1.5 cursor-pointer"
            >
              <Expand className="w-3.5 h-3.5" /> {t.openGalleryBtn}
            </button>
          </div>
        </div>
      </section>

      {/* Overlapping Quick Availability Bar Anchored at Base of Hero */}
      <div className="max-w-7xl mx-auto px-4 sm:px-6 -mt-10 relative z-20 pb-8">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.5, delay: 0.15 }}
          className="bg-white border border-[#E2E0D6] rounded-xl shadow-xl p-4 sm:p-5 grid sm:grid-cols-4 gap-4 items-end"
        >
          <div>
            <label className="block text-xs font-medium text-[#525C56] mb-1 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#38A333]" /> {t.checkIn}
            </label>
            <input type="date" value={quickIn} onChange={(e) => setQuickIn(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums" />
          </div>
          <div>
            <label className="block text-xs font-medium text-[#525C56] mb-1 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#1B6BB0]" /> {t.checkOut}
            </label>
            <input type="date" value={quickOut} onChange={(e) => setQuickOut(e.target.value)} className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md tabular-nums" />
          </div>
          <div>
            <div className="text-xs text-[#525C56] mb-1">{t.directReservationLabel}</div>
            <div className="text-xs text-[#18201B] py-2 font-mono">
              {hotel?.phone_primary || '+977-9802321916'} / {hotel?.phone_front_desk || '+977-9802311758'}
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('booking', { checkIn: quickIn, checkOut: quickOut })}
            className="w-full py-2.5 px-4 rounded-md bg-[#38A333] text-white text-sm font-semibold hover:bg-[#257521] transition-colors cursor-pointer whitespace-nowrap shrink-0 shadow-sm"
          >
            {t.searchAvailability}
          </button>
        </motion.div>
      </div>

      {/* Featured Room Categories */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 border-t border-[#E2E0D6] space-y-6">
        <RevealBlock className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#1B6BB0]">{t.featuredKicker}</p>
            <h2 className="text-3xl font-semibold text-[#18201B] mt-1">{t.featuredHeading}</h2>
          </div>
          <div className="flex items-center gap-4">
            <button type="button" onClick={() => setCompareOpen(true)} className="text-xs font-medium text-[#18201B] hover:underline cursor-pointer">
              {t.compareRooms}
            </button>
            <button type="button" onClick={() => onNavigate('accommodation')} className="text-xs font-medium text-[#1B6BB0] hover:underline cursor-pointer">
              {t.viewAll5Rooms} →
            </button>
          </div>
        </RevealBlock>
        <div className="grid md:grid-cols-3 gap-6">{featuredRooms.map((rt, i) => renderRoomCard(rt, i))}</div>
      </section>

      {/* Dining, Wellness & Events Highlights */}
      <section className="bg-white border-y border-[#E2E0D6] py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 grid md:grid-cols-4 gap-6">
          {[
            { route: 'restaurant-parikar' as PublicRoute, img: '/assets/hotel/parikar/parikar-1.jpg', kicker: t.tileDiningKicker, title: t.tileDiningTitle, desc: t.tileDiningDesc },
            { route: 'parikar-spa' as PublicRoute, img: '/assets/hotel/spa/spa-1.jpeg', kicker: t.tileSpaKicker, title: t.tileSpaTitle, desc: t.tileSpaDesc },
            { route: 'yoga' as PublicRoute, img: '/assets/hotel/yoga/yoga-1.jpeg', kicker: t.tileYogaKicker, title: t.tileYogaTitle, desc: t.tileYogaDesc },
            { route: 'banquet' as PublicRoute, img: '/assets/hotel/banquet/banquet-1.jpeg', kicker: t.tileBanquetKicker, title: t.tileBanquetTitle, desc: t.tileBanquetDesc },
          ].map((tile, idx) => (
            <motion.button
              key={tile.title}
              type="button"
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.08 }}
              whileHover={{ y: -3, transition: { duration: 0.22, ease: EASE_ANANDA } }}
              transition={{ duration: 0.4, delay: idx * 0.06, ease: EASE_ANANDA }}
              onClick={() => onNavigate(tile.route)}
              className="text-left bg-[#FAFAF7] border border-[#E2E0D6] rounded-lg overflow-hidden hover:border-[#1B6BB0] hover:shadow-md transition-shadow cursor-pointer group"
            >
              <div className="h-44 overflow-hidden">
                <SafeHotelImage src={tile.img} alt={tile.title} className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500" />
              </div>
              <div className="p-4 space-y-1">
                <div className="text-xs font-medium text-[#1B6BB0]">{tile.kicker}</div>
                <h3 className="text-lg font-semibold text-[#18201B]">{tile.title}</h3>
                <p className="text-xs text-[#525C56] leading-relaxed">{tile.desc}</p>
              </div>
            </motion.button>
          ))}
        </div>
      </section>

      {/* Live Verified Guest Reviews & Testimonials */}
      <section className="max-w-7xl mx-auto px-4 sm:px-6 py-12 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#1B6BB0]">
              {t.verifiedTestimonialsKicker} · {reviewSummary ? `${reviewSummary.average_rating.toFixed(1)}★ (${reviewSummary.total_published} ${t.reviewsUnit})` : 'hotelanand.com'}
            </p>
            <h2 className="text-3xl font-semibold text-[#18201B] mt-1">{t.wordsFromGuests}</h2>
          </div>
          <div className="flex items-center gap-3">
            <button type="button" onClick={() => onNavigate('reviews')} className="px-3.5 py-1.5 rounded-md bg-[#38A333] text-white text-xs font-medium hover:bg-[#257521] cursor-pointer">
              {t.writeReview}
            </button>
            <button type="button" onClick={() => onNavigate('reviews')} className="text-xs font-medium text-[#1B6BB0] hover:underline cursor-pointer">
              {t.viewAllReviews} →
            </button>
          </div>
        </div>
        <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-5">
          {(reviews.length > 0 ? reviews.slice(0, 4) : (testimonialData.items || []).slice(0, 4).map((item, idx) => ({
            id: idx,
            guest_name: item.author,
            origin: item.origin,
            comment: item.quote,
            rating_overall: 5,
            verified_stay: true,
            staff_reply: '',
          }))).map((item, idx) => (
            <motion.blockquote
              key={item.id}
              initial={{ opacity: 0, y: 14 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.15 }}
              transition={{ duration: 0.4, delay: idx * 0.06 }}
              className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-col justify-between space-y-4 hover:shadow-sm transition-shadow"
            >
              <div className="space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-0.5">
                    {[1, 2, 3, 4, 5].map((s) => (
                      <Star key={s} className={`w-3.5 h-3.5 ${s <= item.rating_overall ? 'fill-amber-500 text-amber-500' : 'text-gray-300'}`} />
                    ))}
                  </div>
                  {item.verified_stay && (
                    <span className="text-[10px] font-medium text-[#257521] bg-[#EEF7EE] px-1.5 py-0.5 rounded">{t.verifiedBadge}</span>
                  )}
                </div>
                <p className="text-xs text-[#18201B] leading-relaxed">“{item.comment}”</p>
              </div>
              <footer className="text-[11px] text-[#525C56] pt-2 border-t border-[#E2E0D6]">
                <strong className="text-[#18201B]">{item.guest_name}</strong> · {item.origin}
              </footer>
            </motion.blockquote>
          ))}
        </div>
      </section>

      {/* Admin-Inserted Custom Homepage Visual CMS Blocks */}
      {extraPageBlocks.length > 0 && (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
          {renderDynamicCmsBlocks()}
        </div>
      )}

      {/* Newsletter Signup Band */}
      <RevealBlock className="max-w-7xl mx-auto px-4 sm:px-6 pb-8">
        <form
          onSubmit={submitNewsletter}
          className="bg-white border border-[#E2E0D6] rounded-xl p-6 flex flex-wrap items-center justify-between gap-4"
        >
          <div>
            <h3 className="text-xl font-semibold text-[#18201B]">{t.newsletterTitle}</h3>
            <p className="text-xs text-[#525C56] mt-0.5">{t.newsletterDesc}</p>
          </div>
          <div className="flex items-center gap-2">
            {newsSaved ? (
              <span className="text-xs font-medium text-[#257521]">{t.newsletterSubscribed}</span>
            ) : (
              <>
                <input
                  required
                  type="email"
                  placeholder="guest@example.com"
                  value={newsEmail}
                  onChange={(e) => setNewsEmail(e.target.value)}
                  className="px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md w-60"
                />
                <button
                  type="submit"
                  className="px-4 py-2 rounded-md bg-[#1B6BB0] text-white text-xs font-medium hover:bg-[#124C80] active:scale-[0.98] transition-all cursor-pointer whitespace-nowrap shrink-0"
                >
                  {t.newsletterButton}
                </button>
              </>
            )}
          </div>
        </form>
      </RevealBlock>
    </div>
  );
};
