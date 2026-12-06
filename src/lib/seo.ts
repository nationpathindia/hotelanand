import { pickLocalized } from './i18n';
import type { CmsPage, LanguageCode, RoomType } from '../types/hospitality';

function upsertMeta(attrName: 'name' | 'property', key: string, content: string): void {
  if (typeof document === 'undefined') return;
  let el = document.head.querySelector(`meta[${attrName}="${key}"]`) as HTMLMetaElement | null;
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attrName, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function upsertLink(rel: string, href: string, hreflang?: string): void {
  if (typeof document === 'undefined') return;
  const selector = hreflang
    ? `link[rel="${rel}"][hreflang="${hreflang}"]`
    : `link[rel="${rel}"]:not([hreflang])`;
  let el = document.head.querySelector(selector) as HTMLLinkElement | null;
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', rel);
    if (hreflang) el.setAttribute('hreflang', hreflang);
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

export function syncClientSeoHead(params: {
  mode: 'public' | 'admin';
  route: string;
  lang: LanguageCode;
  cmsPages: CmsPage[];
  roomTypes: RoomType[];
  selectedRoomTypeId?: string;
}): void {
  if (typeof document === 'undefined' || typeof window === 'undefined') return;

  document.documentElement.lang = params.lang;

  if (params.mode === 'admin') {
    document.title = 'HMS Login | Hotel Ananda Pashupati';
    upsertMeta('name', 'robots', 'noindex, nofollow');
    return;
  }

  const origin = window.location.origin;
  const routePath =
    params.route === 'home'
      ? '/'
      : params.route === 'room-detail' && params.selectedRoomTypeId
        ? `/rooms/${params.selectedRoomTypeId}`
        : `/${params.route}`;

  const canonicalUrl = `${origin}${routePath === '/' ? '/' : routePath}`;

  const slugMap: Record<string, string> = {
    rooms: 'accommodation',
    dining: 'restaurant-parikar',
    events: 'banquet',
    spiritual: 'spiritual-guide',
    legal: 'privacy',
  };
  const lookupSlug = slugMap[params.route] || params.route;
  const safePages = Array.isArray(params.cmsPages) ? params.cmsPages : [];
  const safeRoomTypes = Array.isArray(params.roomTypes) ? params.roomTypes : [];
  const pageMeta = safePages.find((p) => p.slug === lookupSlug);

  let title = 'Best Pure Veg Hotel in Nepal | Hotels in Nepal — Hotel Ananda Pashupati';
  let description =
    'Top-rated pure vegetarian hotel in Nepal, 450m from Pashupatinath Temple in Kathmandu. 100% Satvik dining at Parikar Restaurant, peaceful rooms, spa, yoga & direct Google booking.';

  if (params.route === 'room-detail' && params.selectedRoomTypeId) {
    const rt = safeRoomTypes.find((r) => r.id === params.selectedRoomTypeId);
    if (rt) {
      title = `${pickLocalized(rt.name, params.lang)} | Hotel Ananda Pashupati Kathmandu`;
      description = `${pickLocalized(rt.subtitle, params.lang)} — Starting from NPR ${rt.base_rate_npr.toLocaleString()}/night beside sacred Pashupatinath Temple.`;
    }
  } else if (params.route === 'my-stays') {
    title =
      params.lang === 'ne'
        ? 'मेरो बसाइ र लोयल्टी पोर्टल | होटल आनन्द पशुपति'
        : params.lang === 'hi'
          ? 'मेरे प्रवास एवं लॉयल्टी पोर्टल | होटल आनंद पशुपति'
          : 'My Stays & Guest Loyalty Portal | Hotel Ananda Pashupati';
    description =
      'Access your upcoming and past stays, folio invoices, Parikar table bookings, Satvik preferences, and repeat guest loyalty tier at Hotel Ananda Pashupati.';
  } else if (pageMeta) {
    title = pickLocalized(pageMeta.seo_title, params.lang) || title;
    description = pickLocalized(pageMeta.seo_description, params.lang) || description;
  }

  document.title = title;
  upsertMeta('name', 'description', description);
  upsertMeta('name', 'robots', params.route === 'booking-confirmation' ? 'noindex, nofollow' : 'index, follow, max-image-preview:large');
  upsertMeta('property', 'og:title', title);
  upsertMeta('property', 'og:description', description);
  upsertMeta('property', 'og:url', canonicalUrl);
  upsertMeta('property', 'og:locale', params.lang === 'ne' ? 'ne_NP' : params.lang === 'hi' ? 'hi_IN' : 'en_US');
  upsertMeta('name', 'twitter:title', title);
  upsertMeta('name', 'twitter:description', description);

  upsertLink('canonical', canonicalUrl);
  upsertLink('alternate', `${canonicalUrl}?lang=en`, 'en');
  upsertLink('alternate', `${canonicalUrl}?lang=ne`, 'ne');
  upsertLink('alternate', `${canonicalUrl}?lang=hi`, 'hi');
  upsertLink('alternate', canonicalUrl, 'x-default');
}
