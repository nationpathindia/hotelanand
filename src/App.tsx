import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BedDouble, CalendarCheck, ChevronDown, Home, Menu, MessageCircle, QrCode, UtensilsCrossed, X } from 'lucide-react';
import { AnimatePresence, motion, MotionConfig } from 'motion/react';
import { AdminHmsPortal } from './components/AdminHmsPortal';
import { BookingEngineUI } from './components/BookingEngineUI';
import { GuestPortalView, type RebookGuestPayload } from './components/GuestPortalView';
import { EASE_ANANDA } from './components/MotionPrimitives';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { PublicWebsite, type PublicRoute } from './components/PublicWebsite';
import { QrGuestHub } from './components/QrGuestHub';
import { apiRequest } from './lib/api';
import { pickLocalized, ROUTE_LABELS, UI_COPY } from './lib/i18n';
import { syncClientSeoHead } from './lib/seo';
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
  SiteChromeConfig,
  SpaService,
} from './types/hospitality';

const KNOWN_ROUTES: Record<string, PublicRoute> = {
  '/about': 'about',
  '/accommodation': 'accommodation',
  '/rooms': 'accommodation',
  '/restaurant-parikar': 'restaurant-parikar',
  '/dining': 'restaurant-parikar',
  '/dining-food': 'dining-food',
  '/parikar-spa': 'parikar-spa',
  '/yoga': 'yoga',
  '/facilities': 'facilities',
  '/services': 'services',
  '/gallery': 'gallery',
  '/offers': 'offers',
  '/banquet': 'banquet',
  '/boardroom': 'boardroom',
  '/meetings': 'meetings',
  '/events': 'events',
  '/group-accommodation': 'group-accommodation',
  '/spiritual-guide': 'spiritual-guide',
  '/spiritual': 'spiritual-guide',
  '/pashupatinath-experiences': 'pashupatinath-experiences',
  '/local-attractions': 'local-attractions',
  '/location': 'location',
  '/reviews': 'reviews',
  '/faq': 'faq',
  '/contact': 'contact',
  '/booking': 'booking',
  '/booking-confirmation': 'booking-confirmation',
  '/privacy': 'privacy',
  '/terms': 'terms',
  '/cancellation': 'cancellation',
  '/qr': 'qr',
  '/lookup': 'lookup',
  '/my-stays': 'my-stays',
};

const INTERNAL_TEMPLATE_SLUGS = new Set(['home', 'room-detail', 'booking-confirmation']);

function routeFromPathname(pathname: string): string {
  const clean = pathname.replace(/\/+$/, '') || '/';
  if (clean === '/') return 'home';
  if (clean.startsWith('/rooms/')) return 'room-detail';
  if (KNOWN_ROUTES[clean]) return KNOWN_ROUTES[clean];
  return clean.replace(/^\//, '');
}

export default function App() {
  const params = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
  const initialLang = (['en', 'ne', 'hi'].includes(params.get('lang') || '') ? params.get('lang') : 'en') as LanguageCode;
  const initialView = params.get('view');
  const initialRoom = params.get('room') || '303';
  const initialTable = params.get('table') || '';
  const pathRoute = typeof window !== 'undefined' ? routeFromPathname(window.location.pathname) : 'home';
  const pathRoomSlug =
    typeof window !== 'undefined' && window.location.pathname.startsWith('/rooms/')
      ? window.location.pathname.replace('/rooms/', '').split('/')[0]
      : undefined;

  const initialSourceRaw = (params.get('source') || params.get('utm_source') || '').trim().toLowerCase();
  const initialBookingSource = ['google_hotels', 'google_maps', 'google_search'].includes(initialSourceRaw)
    ? initialSourceRaw
    : initialSourceRaw.includes('google')
      ? 'google_search'
      : 'direct_web';
  const initialParamCheckIn = params.get('checkin') || params.get('check_in') || undefined;
  const initialParamCheckOut = params.get('checkout') || params.get('check_out') || undefined;
  const initialParamAdults = Math.max(1, Number(params.get('adults') || 2) || 2);
  const initialParamChildren = Math.max(0, Number(params.get('children') || 0) || 0);
  const initialParamRooms = Math.max(1, Number(params.get('rooms') || 1) || 1);
  const initialParamRoomType = params.get('room') || pathRoomSlug;
  const initialParamPromo = (params.get('promo') || params.get('promo_code') || '').trim().toUpperCase() || undefined;

  const [mode, setMode] = useState<'public' | 'admin'>(initialView === 'admin' ? 'admin' : 'public');
  const [route, setRoute] = useState<string>(
    initialView === 'qr' ? 'qr' : initialView === 'booking' ? 'booking' : pathRoute
  );
  const [lang, setLang] = useState<LanguageCode>(initialLang);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);

  const [selectedRoomTypeId, setSelectedRoomTypeId] = useState<string | undefined>(initialParamRoomType);
  const [bookingPromoCode, setBookingPromoCode] = useState<string | undefined>(initialParamPromo);
  const [bookingDates, setBookingDates] = useState<{ checkIn?: string; checkOut?: string }>({
    checkIn: initialParamCheckIn,
    checkOut: initialParamCheckOut,
  });
  const [rebookGuest, setRebookGuest] = useState<RebookGuestPayload | null>(null);

  // Live backend data
  const [hotel, setHotel] = useState<HotelSettings | null>(null);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);
  const [menu, setMenu] = useState<RestaurantMenuItem[]>([]);
  const [cmsSections, setCmsSections] = useState<CmsSection[]>([]);
  const [cmsPages, setCmsPages] = useState<CmsPage[]>([]);
  const [announcements, setAnnouncements] = useState<AnnouncementItem[]>([]);
  const [media, setMedia] = useState<MediaAsset[]>([]);
  const [siteChrome, setSiteChrome] = useState<SiteChromeConfig | null>(null);
  const [spaServices, setSpaServices] = useState<SpaService[]>([]);
  const [banquetVenues, setBanquetVenues] = useState<BanquetVenue[]>([]);
  const [guestReviews, setGuestReviews] = useState<GuestReview[]>([]);
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary | null>(null);
  const [reviewInviteContext, setReviewInviteContext] = useState<Record<string, unknown> | null>(null);

  const loadPublicData = useCallback(async () => {
    try {
      const searchParams = new URLSearchParams(typeof window !== 'undefined' ? window.location.search : '');
      const refQ = searchParams.get('ref') || '';
      const tokQ = searchParams.get('token') || '';
      const reviewsUrl = refQ && tokQ
        ? `/api/v1/reviews?ref=${encodeURIComponent(refQ)}&token=${encodeURIComponent(tokQ)}`
        : '/api/v1/reviews';

      const [h, rts, m, cms, med, pgs, ann, chromeRes, spaRes, venRes, revRes] = await Promise.all([
        apiRequest<HotelSettings>('/api/v1/hotel').catch(() => null),
        apiRequest<{ data: RoomType[] }>('/api/v1/room-types').catch(() => null),
        apiRequest<{ data: RestaurantMenuItem[] }>('/api/v1/restaurant/menu').catch(() => null),
        apiRequest<{ data: CmsSection[] }>('/api/v1/cms/sections').catch(() => null),
        apiRequest<{ data: MediaAsset[] }>('/api/v1/media').catch(() => null),
        apiRequest<{ data: CmsPage[] }>('/api/v1/pages').catch(() => null),
        apiRequest<{ data: AnnouncementItem[] }>('/api/v1/announcements').catch(() => null),
        apiRequest<{ data: SiteChromeConfig }>('/api/v1/cms/chrome').catch(() => null),
        apiRequest<{ data: SpaService[] }>('/api/v1/spa/services').catch(() => null),
        apiRequest<{ data: BanquetVenue[] }>('/api/v1/venues').catch(() => null),
        apiRequest<{ data: GuestReview[]; summary: ReviewSummary; invite_context: Record<string, unknown> | null }>(reviewsUrl).catch(() => null),
      ]);
      if (h && typeof h === 'object' && 'name' in h) setHotel(h);
      if (Array.isArray(rts?.data)) setRoomTypes(rts.data);
      if (Array.isArray(m?.data)) setMenu(m.data);
      if (Array.isArray(cms?.data)) setCmsSections(cms.data);
      if (Array.isArray(med?.data)) setMedia(med.data);
      if (Array.isArray(pgs?.data)) setCmsPages(pgs.data);
      if (Array.isArray(ann?.data)) setAnnouncements(ann.data);
      if (chromeRes?.data && typeof chromeRes.data === 'object') setSiteChrome(chromeRes.data);
      if (Array.isArray(spaRes?.data)) setSpaServices(spaRes.data);
      if (Array.isArray(venRes?.data)) setBanquetVenues(venRes.data);
      if (revRes && Array.isArray(revRes.data)) {
        setGuestReviews(revRes.data);
        setReviewSummary(revRes.summary || null);
        setReviewInviteContext(revRes.invite_context || null);
      }
    } catch {
      // Offline / transient fallback handled gracefully
    }
  }, []);

  useEffect(() => {
    loadPublicData();
  }, [loadPublicData]);

  // Google Maps Demo Key quota-exceeded global event listener (Section 8 Case A)
  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  // Dynamic per-page SEO meta, canonical, hreflang & OG tags
  useEffect(() => {
    syncClientSeoHead({
      mode,
      route,
      lang,
      cmsPages,
      roomTypes,
      selectedRoomTypeId,
    });
  }, [route, mode, lang, cmsPages, roomTypes, selectedRoomTypeId]);

  const handleLangChange = (nextLang: LanguageCode) => {
    setLang(nextLang);
    const url = new URL(window.location.href);
    url.searchParams.set('lang', nextLang);
    window.history.replaceState({}, '', url.toString());
  };

  const navigate = (
    nextRoute: string,
    opts?: { roomTypeId?: string; checkIn?: string; checkOut?: string; promoCode?: string }
  ) => {
    setRoute(nextRoute);
    setSelectedRoomTypeId(opts?.roomTypeId);
    if (opts?.promoCode !== undefined) {
      setBookingPromoCode(opts.promoCode.trim().toUpperCase() || undefined);
    } else if (nextRoute !== 'booking' && nextRoute !== 'booking-confirmation') {
      setBookingPromoCode(undefined);
    }
    if (nextRoute !== 'booking' && nextRoute !== 'booking-confirmation') {
      setRebookGuest(null);
    }
    if (opts?.checkIn || opts?.checkOut) {
      setBookingDates({ checkIn: opts.checkIn, checkOut: opts.checkOut });
    }
    setMobileMenuOpen(false);
    setOpenDropdownId(null);
    const targetPath =
      nextRoute === 'home'
        ? '/'
        : nextRoute === 'room-detail' && opts?.roomTypeId
          ? `/rooms/${opts.roomTypeId}`
          : `/${nextRoute}`;
    try {
      const url = new URL(window.location.href);
      url.pathname = targetPath;
      url.searchParams.set('lang', lang);
      if (opts?.promoCode) {
        url.searchParams.set('promo', opts.promoCode.trim().toUpperCase());
      } else if (nextRoute !== 'booking') {
        url.searchParams.delete('promo');
      }
      window.history.pushState({}, '', url.toString());
    } catch {
      // ignore sandbox history errors
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  if (mode === 'admin') {
    return (
      <MotionConfig reducedMotion="user">
        <AdminHmsPortal
          onExitToPublic={() => {
            setMode('public');
            loadPublicData();
          }}
          onRefreshPublicData={loadPublicData}
        />
        <OfflineIndicator />
      </MotionConfig>
    );
  }

  const t = UI_COPY[lang];
  const rLabels = ROUTE_LABELS[lang];
  const headerCfg = siteChrome?.header;
  const footerCfg = siteChrome?.footer;
  const rawNavItems = Array.isArray(headerCfg?.navItems)
    ? headerCfg.navItems
    : [
        { id: 'nav-home', route: 'home', label: { en: 'Home', ne: 'गृहपृष्ठ', hi: 'होम' }, visible: true },
        { id: 'nav-acc', route: 'accommodation', label: { en: 'Accommodation', ne: 'कोठाहरू', hi: 'आवास' }, visible: true },
        { id: 'nav-rest', route: 'restaurant-parikar', label: { en: 'Restaurant', ne: 'परिकार', hi: 'रेस्तरां' }, visible: true },
        { id: 'nav-exp', route: 'facilities', label: { en: 'Experiences', ne: 'सुविधाहरू', hi: 'अनुभव' }, visible: true },
        { id: 'nav-gal', route: 'gallery', label: { en: 'Gallery', ne: 'ग्यालरी', hi: 'गैलरी' }, visible: true },
        { id: 'nav-con', route: 'contact', label: { en: 'Contact', ne: 'सम्पर्क', hi: 'संपर्क' }, visible: true },
      ];
  const visibleNavItems = rawNavItems.filter((item) => Boolean(item?.visible));

  const safeCmsPages = Array.isArray(cmsPages) ? cmsPages : [];
  const safeRoomTypes = Array.isArray(roomTypes) ? roomTypes : [];
  const customPublishedPages = safeCmsPages.filter(
    (p) =>
      p?.status === 'published' &&
      !INTERNAL_TEMPLATE_SLUGS.has(p.slug) &&
      !Object.values(KNOWN_ROUTES).includes(p.slug as PublicRoute)
  );

  const whatsappNum = (hotel?.whatsapp || '+9779802321916').replace(/[^0-9]/g, '');
  const whatsappUrl = `https://wa.me/${whatsappNum}?text=${encodeURIComponent(
    lang === 'ne'
      ? 'नमस्ते होटल आनन्द पशुपति, कोठा उपलब्धता र बसाइ बारे जानकारी चाहिएको छ।'
      : lang === 'hi'
        ? 'नमस्ते होटल आनंद पशुपति, मुझे कमरों की उपलब्धता और बुकिंग के बारे में जानकारी चाहिए।'
        : 'Namaste Hotel Ananda Pashupati, I would like to check room availability & rates.'
  )}`;

  return (
    <MotionConfig reducedMotion="user">
    <div className="min-h-screen flex flex-col bg-[#FAFAF7] text-[#18201B] pb-16 md:pb-0">
      {gmpQuotaExceeded && (
        <div className="sticky top-0 z-50 bg-amber-50 border-b border-amber-300 px-4 py-2 text-xs text-amber-950 flex flex-wrap items-center justify-between gap-2 print:hidden">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0" />
            <span>
              Google Maps Platform preview quota reached (100 calls/day limit on AI Studio demo key).{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="underline font-semibold text-amber-900"
              >
                Connect your Google Cloud billing key
              </a>
              .
            </span>
          </div>
          <button
            type="button"
            onClick={() => setGmpQuotaExceeded(false)}
            className="px-2 py-0.5 rounded border border-amber-300 bg-white text-[11px] font-medium hover:bg-amber-100 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}
      {/* CMS-Configurable Sticky Header (Logo | Concise Nav + Dropdown | Lang + CTA) */}
      <header
        style={{
          backgroundColor: headerCfg?.bgColor || '#FFFFFF',
          color: headerCfg?.textColor || '#18201B',
        }}
        className={`${headerCfg?.sticky !== false ? 'sticky top-0 z-40' : ''} border-b border-[#E2E0D6] backdrop-blur-md print:hidden`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-6">
          <button
            type="button"
            onClick={() => navigate('home')}
            className="flex items-center whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none"
          >
            <img
              src={headerCfg?.logoUrl || '/ananda-logo.png'}
              alt={pickLocalized(headerCfg?.brandName || { en: 'Hotel Ananda Pashupati', ne: 'होटल आनन्द पशुपति', hi: 'होटल आनंद पशुपति' }, lang)}
              className="h-10 w-auto object-contain"
            />
          </button>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-medium text-[#525C56]">
            {visibleNavItems.map((item) => {
              const isAcc = item.route === 'accommodation' || (item.children && item.children.length > 0);
              const isActive =
                route === item.route ||
                (isAcc && ['accommodation', 'rooms', 'room-detail'].includes(route)) ||
                (item.route === 'restaurant-parikar' && ['dining', 'dining-food'].includes(route)) ||
                (item.route === 'facilities' && ['parikar-spa', 'yoga', 'services', 'banquet', 'boardroom'].includes(route));

              if (isAcc) {
                const subLinks =
                  item.children && item.children.length > 0
                    ? item.children
                    : roomTypes.map((rt) => ({
                        id: rt.id,
                        route: 'room-detail',
                        roomTypeId: rt.id,
                        label: rt.name,
                      }));
                return (
                  <div
                    key={item.id}
                    className="relative"
                    onMouseEnter={() => setOpenDropdownId(item.id)}
                    onMouseLeave={() => setOpenDropdownId(null)}
                  >
                    <button
                      type="button"
                      onClick={() => navigate(item.route)}
                      className={`inline-flex items-center gap-1 hover:text-[#18201B] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isActive ? 'text-[#18201B] underline underline-offset-4' : ''
                      }`}
                    >
                      <span>{pickLocalized(item.label, lang)}</span>
                      <ChevronDown className="w-3.5 h-3.5" />
                    </button>
                    {openDropdownId === item.id && (
                      <div className="absolute left-0 top-full pt-2 w-60 z-50">
                        <div className="bg-white border border-[#E2E0D6] rounded-lg shadow-lg py-2 text-xs">
                          <button
                            type="button"
                            onClick={() => navigate('accommodation')}
                            className="w-full text-left px-4 py-2 font-semibold text-[#18201B] hover:bg-[#F3F1EA] cursor-pointer"
                          >
                            {t.allRoomCategories}
                          </button>
                          <div className="my-1 border-t border-[#E2E0D6]" />
                          {subLinks.map((sub) => (
                            <button
                              key={sub.id}
                              type="button"
                              onClick={() => navigate(sub.route, sub.roomTypeId ? { roomTypeId: sub.roomTypeId } : undefined)}
                              className="w-full text-left px-4 py-1.5 text-[#525C56] hover:bg-[#F3F1EA] hover:text-[#18201B] cursor-pointer"
                            >
                              {pickLocalized(sub.label, lang)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => navigate(item.route)}
                  className={`hover:text-[#18201B] transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    isActive ? 'text-[#18201B] underline underline-offset-4' : ''
                  }`}
                >
                  {pickLocalized(item.label, lang)}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2.5 shrink-0">
            {headerCfg?.showLanguageSwitcher !== false && (
              <div className="hidden sm:flex items-center bg-[#FAFAF7] border border-[#E2E0D6] rounded-md p-0.5">
                {(['en', 'ne', 'hi'] as LanguageCode[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => handleLangChange(code)}
                    className={`px-2 py-1 text-[11px] font-medium rounded transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      lang === code ? 'bg-[#38A333] text-white' : 'text-[#525C56] hover:text-[#18201B]'
                    }`}
                  >
                    {code === 'en' ? 'EN' : code === 'ne' ? 'नेपाली' : 'हिन्दी'}
                  </button>
                ))}
              </div>
            )}
            <div className="hidden md:inline-flex">
              <PWAInstallButton lang={lang} variant="accent" compact alwaysShowGuideFallback />
            </div>
            <button
              type="button"
              onClick={() => navigate(headerCfg?.ctaRoute || 'booking')}
              style={{ backgroundColor: headerCfg?.ctaColor || '#38A333' }}
              className="px-3.5 sm:px-4 py-2 text-xs font-medium rounded-md text-white hover:opacity-95 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
            >
              {pickLocalized(headerCfg?.ctaLabel || { en: t.bookStay, ne: t.bookStay, hi: t.bookStay }, lang)}
            </button>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
              aria-label={t.toggleMenu}
              className="lg:hidden p-2 text-[#18201B] border border-[#E2E0D6] rounded-md"
            >
              {mobileMenuOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Mobile Drawer covering clean curated routes + custom CMS pages */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22, ease: EASE_ANANDA }}
              className="lg:hidden overflow-hidden border-t border-[#E2E0D6] bg-white"
            >
              <div className="px-4 py-4 space-y-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-[#E2E0D6]">
                  {headerCfg?.showLanguageSwitcher !== false && (
                    <div className="flex items-center gap-1">
                      {(['en', 'ne', 'hi'] as LanguageCode[]).map((code) => (
                        <button
                          key={code}
                          type="button"
                          onClick={() => handleLangChange(code)}
                          className={`px-2.5 py-1.5 text-[11px] font-medium rounded ${
                            lang === code ? 'bg-[#38A333] text-white' : 'bg-[#FAFAF7] text-[#525C56]'
                          }`}
                        >
                          {code === 'en' ? 'EN' : code === 'ne' ? 'नेपाली' : 'हिन्दी'}
                        </button>
                      ))}
                    </div>
                  )}
                  <PWAInstallButton lang={lang} variant="accent" compact alwaysShowGuideFallback />
                </div>
                <div className="grid grid-cols-2 gap-1">
                  {(
                    [
                      'about', 'accommodation', 'restaurant-parikar', 'parikar-spa', 'yoga',
                      'facilities', 'banquet', 'boardroom', 'group-accommodation',
                      'spiritual-guide', 'location', 'gallery', 'offers', 'reviews',
                      'faq', 'contact', 'booking', 'lookup', 'my-stays', 'qr',
                      'privacy', 'terms', 'cancellation',
                    ] as PublicRoute[]
                  ).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => navigate(r)}
                      className="text-left py-2 px-2 rounded hover:bg-[#F3F1EA]"
                    >
                      {rLabels[r] || r.replace(/-/g, ' ')}
                    </button>
                  ))}
                  {customPublishedPages
                    .filter((p) => p.nav_visible)
                    .map((p) => (
                      <button
                        key={p.slug}
                        type="button"
                        onClick={() => navigate(p.slug)}
                        className="text-left py-2 px-2 rounded hover:bg-[#F3F1EA]"
                      >
                        {pickLocalized(p.title, lang)}
                      </button>
                    ))}
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setMode('admin');
                    }}
                    className="col-span-2 text-left py-2 px-2 rounded text-[#1B6BB0] font-medium"
                  >
                    {t.staffPortal}
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      <main className="flex-1 overflow-x-clip">
        <AnimatePresence mode="wait">
          <motion.div
            key={`${route}-${selectedRoomTypeId || ''}-${lang}`}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.24, ease: EASE_ANANDA }}
          >
            {route === 'booking' || route === 'lookup' || route === 'booking-confirmation' ? (
              <BookingEngineUI
                lang={lang}
                hotel={hotel}
                initialCheckIn={bookingDates.checkIn}
                initialCheckOut={bookingDates.checkOut}
                initialRoomTypeId={selectedRoomTypeId}
                initialPromoCode={bookingPromoCode}
                initialGuestInfo={rebookGuest}
                initialAdults={initialParamAdults}
                initialChildren={initialParamChildren}
                initialRooms={initialParamRooms}
                bookingSource={initialBookingSource}
                mode={route === 'lookup' ? 'lookup' : route === 'booking-confirmation' ? 'confirmation' : 'book'}
                onLeaveReview={(ref) => {
                  try {
                    const url = new URL(window.location.href);
                    url.pathname = '/reviews';
                    url.searchParams.set('ref', ref);
                    window.history.pushState({}, '', url.toString());
                  } catch {
                    // ignore
                  }
                  navigate('reviews');
                }}
              />
            ) : route === 'my-stays' ? (
              <GuestPortalView
                lang={lang}
                initialRef={params.get('ref') || ''}
                onRebook={(payload) => {
                  setRebookGuest(payload);
                  navigate('booking', payload.roomTypeId ? { roomTypeId: payload.roomTypeId } : undefined);
                }}
                onNavigate={navigate}
              />
            ) : route === 'qr' ? (
              <QrGuestHub lang={lang} hotel={hotel} menu={menu} initialRoom={initialRoom} initialTable={initialTable} onReviewSubmitted={loadPublicData} />
            ) : (
              <PublicWebsite
                route={route}
                lang={lang}
                onNavigate={navigate}
                hotel={hotel}
                roomTypes={roomTypes}
                menu={menu}
                cmsSections={cmsSections}
                cmsPages={cmsPages}
                media={media}
                announcements={announcements}
                spaServices={spaServices}
                banquetVenues={banquetVenues}
                selectedRoomTypeId={selectedRoomTypeId}
                reviews={guestReviews}
                reviewSummary={reviewSummary}
                reviewInviteContext={reviewInviteContext}
                onReviewSubmitted={loadPublicData}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      {/* Curated Luxury 4-Column Hospitality Footer (Zero Duplication) */}
      <footer
        style={{
          backgroundColor: footerCfg?.bgColor || '#FFFFFF',
          color: footerCfg?.textColor || '#525C56',
        }}
        className="border-t border-[#E2E0D6] mt-16 print:hidden"
      >
        <motion.div
          initial={{ opacity: 0, y: 16 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true, amount: 0.08 }}
          transition={{ duration: 0.45, ease: EASE_ANANDA }}
          className="max-w-7xl mx-auto px-4 sm:px-6 py-12 grid sm:grid-cols-2 lg:grid-cols-12 gap-8 lg:gap-10 text-xs"
        >
          {/* Brand Sanctuary & Direct Desk */}
          <div className="lg:col-span-4 space-y-3.5">
            <img src={headerCfg?.logoUrl || '/ananda-logo.png'} alt="Hotel Ananda Pashupati" className="h-9 w-auto object-contain" />
            <p className="leading-relaxed max-w-sm">
              {footerCfg?.description
                ? pickLocalized(footerCfg.description, lang)
                : `${hotel?.address || 'Tilganga-08, Pashupatinath Area (Beside Tilganga Eye Hospital)'}, Kathmandu, Nepal — steps from Pashupatinath Temple.`}
            </p>
            <div className="font-mono space-y-1 text-[11px] text-[#334139]">
              <div>
                {t.reservationsLabel}:{' '}
                <a href={`tel:${(hotel?.phone_primary || '+9779802321916').replace(/[^0-9+]/g, '')}`} className="hover:text-[#18201B] hover:underline">
                  {hotel?.phone_primary || '+977-9802321916'}
                </a>{' '}
                /{' '}
                <a href={`tel:${(hotel?.phone_secondary || '+9779802311738').replace(/[^0-9+]/g, '')}`} className="hover:text-[#18201B] hover:underline">
                  {hotel?.phone_secondary || '+977-9802311738'}
                </a>
              </div>
              <div>
                {t.frontDeskLabel}:{' '}
                <a href={`tel:${(hotel?.phone_front_desk || '+9779802311758').replace(/[^0-9+]/g, '')}`} className="hover:text-[#18201B] hover:underline">
                  {hotel?.phone_front_desk || '+977-9802311758'}
                </a>
              </div>
              <div>
                <a href={`mailto:${hotel?.email || 'info@hotelanand.com'}`} className="hover:text-[#18201B] hover:underline">
                  {hotel?.email || 'info@hotelanand.com'}
                </a>
              </div>
            </div>
            <div className="pt-1">
              <PWAInstallButton lang={lang} variant="accent" compact alwaysShowGuideFallback />
            </div>
          </div>

          {/* Column 1: Stay & Dining */}
          <div className="lg:col-span-3 space-y-2">
            <div className="font-semibold text-[#18201B] tracking-wide uppercase text-[11px] mb-2.5">
              {footerCfg?.columns?.[0] ? pickLocalized(footerCfg.columns[0].title, lang) : t.colRoomsDining}
            </div>
            <button type="button" onClick={() => navigate('accommodation')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.allAccommodations}
            </button>
            {safeRoomTypes.slice(0, 3).map((rt) => (
              <button
                key={rt.id}
                type="button"
                onClick={() => navigate('room-detail', { roomTypeId: rt.id })}
                className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer"
              >
                {pickLocalized(rt.name, lang)}
              </button>
            ))}
            <button type="button" onClick={() => navigate('restaurant-parikar')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.parikarRestaurant}
            </button>
            <button type="button" onClick={() => navigate('offers')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.offers}
            </button>
          </div>

          {/* Column 2: Wellness, Events & Guide */}
          <div className="lg:col-span-3 space-y-2">
            <div className="font-semibold text-[#18201B] tracking-wide uppercase text-[11px] mb-2.5">
              {footerCfg?.columns?.[1] ? pickLocalized(footerCfg.columns[1].title, lang) : t.colWellnessEvents}
            </div>
            <button type="button" onClick={() => navigate('parikar-spa')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.spa}
            </button>
            <button type="button" onClick={() => navigate('facilities')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.hotelFacilities}
            </button>
            <button type="button" onClick={() => navigate('banquet')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.banquet} &amp; {t.boardroom}
            </button>
            <button type="button" onClick={() => navigate('spiritual-guide')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.spiritualGuide}
            </button>
            <button type="button" onClick={() => navigate('location')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.location}
            </button>
            <button type="button" onClick={() => navigate('gallery')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.gallery}
            </button>
            {customPublishedPages.map((p) => (
              <button
                key={p.slug}
                type="button"
                onClick={() => navigate(p.slug)}
                className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer"
              >
                {pickLocalized(p.title, lang)}
              </button>
            ))}
          </div>

          {/* Column 3: Bookings & Guest Portals */}
          <div className="lg:col-span-2 space-y-2">
            <div className="font-semibold text-[#18201B] tracking-wide uppercase text-[11px] mb-2.5">
              {footerCfg?.columns?.[2] ? pickLocalized(footerCfg.columns[2].title, lang) : t.colBookingsPortals}
            </div>
            <button type="button" onClick={() => navigate('booking')} className="block font-semibold text-[#257521] hover:underline cursor-pointer">
              {t.bookDirect}
            </button>
            <button type="button" onClick={() => navigate('lookup')} className="block text-[#EA580C] font-semibold hover:underline cursor-pointer">
              {t.bookingLookup}
            </button>
            <button type="button" onClick={() => navigate('my-stays')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {rLabels['my-stays'] || 'My Stays & Loyalty'}
            </button>
            <button type="button" onClick={() => navigate('reviews')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.reviews}
            </button>
            <button type="button" onClick={() => navigate('about')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.about}
            </button>
            <button type="button" onClick={() => navigate('faq')} className="block hover:text-[#18201B] hover:translate-x-0.5 transition-all cursor-pointer">
              {t.faq}
            </button>
            <button type="button" onClick={() => navigate('qr')} className="block text-[#1B6BB0] font-medium hover:underline cursor-pointer">
              {t.guestPortal}
            </button>
            <div className="pt-1.5 border-t border-[#E2E0D6]">
              <button type="button" onClick={() => setMode('admin')} className="block text-[#525C56] hover:text-[#18201B] font-medium hover:underline cursor-pointer">
                {t.staffPortal}
              </button>
            </div>
          </div>
        </motion.div>

        <div className="border-t border-[#E2E0D6] py-4 px-4 sm:px-6 text-xs text-[#525C56]">
          <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-3">
            <div className="text-center sm:text-left space-y-0.5">
              <div>
                {footerCfg?.copyright
                  ? pickLocalized(footerCfg.copyright, lang)
                  : `© ${new Date().getFullYear()} Hotel Ananda Pashupati, Kathmandu, Nepal`}
              </div>
              {!(footerCfg?.copyright && pickLocalized(footerCfg.copyright, lang).includes('Trident Ad Media')) && (
                <div className="text-[11px] text-[#525C56]">
                  Developed by Trident Ad Media &amp; Tech Solution, Kathmandu Nepal
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center justify-center gap-4 text-[11px]">
              <button type="button" onClick={() => navigate('privacy')} className="hover:text-[#18201B] hover:underline cursor-pointer">
                {t.privacyPolicy}
              </button>
              <span aria-hidden="true">·</span>
              <button type="button" onClick={() => navigate('terms')} className="hover:text-[#18201B] hover:underline cursor-pointer">
                {t.terms}
              </button>
              <span aria-hidden="true">·</span>
              <button type="button" onClick={() => navigate('cancellation')} className="hover:text-[#18201B] hover:underline cursor-pointer">
                {t.cancellationPolicy}
              </button>
            </div>
          </div>
        </div>
      </footer>

      {/* One-Tap Floating WhatsApp Reservations Concierge */}
      <a
        href={whatsappUrl}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={t.whatsappConcierge}
        className="fixed bottom-20 md:bottom-6 right-4 sm:right-6 z-40 print:hidden inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-[#257521] hover:bg-[#1E5E1A] text-white text-xs font-semibold shadow-lg transition-transform hover:scale-[1.03]"
      >
        <MessageCircle className="w-4 h-4 shrink-0" />
        <span className="hidden sm:inline">{t.whatsappConcierge}</span>
      </a>

      {/* Mobile App Sticky Bottom Navigation Bar */}
      <nav
        aria-label="Mobile Quick Navigation"
        className="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur-md border-t border-[#E2E0D6] print:hidden pb-[env(safe-area-inset-bottom)]"
      >
        <div className="grid grid-cols-5 h-14 text-[10px] font-medium">
          <button
            type="button"
            onClick={() => navigate('home')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${route === 'home' ? 'text-[#257521] font-semibold' : 'text-[#525C56]'}`}
          >
            <Home className="w-4 h-4" />
            <span>{lang === 'ne' ? 'गृह' : lang === 'hi' ? 'होम' : 'Home'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('accommodation')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${['accommodation', 'rooms', 'room-detail'].includes(route) ? 'text-[#257521] font-semibold' : 'text-[#525C56]'}`}
          >
            <BedDouble className="w-4 h-4" />
            <span>{lang === 'ne' ? 'कोठा' : lang === 'hi' ? 'कमरे' : 'Rooms'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('booking')}
            className="flex flex-col items-center justify-center gap-0.5 text-white bg-[#38A333] font-semibold cursor-pointer"
          >
            <CalendarCheck className="w-4 h-4" />
            <span>{lang === 'ne' ? 'बुक' : lang === 'hi' ? 'बुक' : 'Book'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('restaurant-parikar')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${['restaurant-parikar', 'dining', 'dining-food'].includes(route) ? 'text-[#257521] font-semibold' : 'text-[#525C56]'}`}
          >
            <UtensilsCrossed className="w-4 h-4" />
            <span>{lang === 'ne' ? 'परिकार' : lang === 'hi' ? 'परिकर' : 'Dining'}</span>
          </button>
          <button
            type="button"
            onClick={() => navigate('qr')}
            className={`flex flex-col items-center justify-center gap-0.5 cursor-pointer ${route === 'qr' || route === 'my-stays' ? 'text-[#1B6BB0] font-semibold' : 'text-[#525C56]'}`}
          >
            <QrCode className="w-4 h-4" />
            <span>{lang === 'ne' ? 'QR सेवा' : lang === 'hi' ? 'QR सेवा' : 'QR / Stays'}</span>
          </button>
        </div>
      </nav>

      <OfflineIndicator />
    </div>
    </MotionConfig>
  );
}
