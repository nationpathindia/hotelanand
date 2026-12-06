import { db } from './db.ts';
import type { LanguageCode, SeoAuditReport, SeoConfigSettings, SeoPageAuditItem } from '../src/types/hospitality.ts';

function readKv(key: string): string {
  try {
    const row = db.prepare(`SELECT value FROM app_kv_settings WHERE key = ?`).get(key) as { value: string } | undefined;
    return row?.value?.trim() || '';
  } catch {
    return '';
  }
}

function writeKv(key: string, value: string): void {
  db.prepare(`
    INSERT INTO app_kv_settings (key, value, updated_at) VALUES (?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = CURRENT_TIMESTAMP
  `).run(key, value.trim());
}

export function getSeoConfig(fallbackBaseUrl = 'https://hotelanand.com'): SeoConfigSettings {
  return {
    site_url: readKv('seo_site_url') || (process.env.APP_URL || '').trim() || fallbackBaseUrl,
    default_og_image: readKv('seo_og_default_image') || '/assets/hotel/exterior/hero-facade-1.png',
    google_site_verification: readKv('seo_google_verification'),
    bing_site_verification: readKv('seo_bing_verification'),
    ga4_measurement_id: readKv('seo_ga4_measurement_id'),
    facebook_page_url: readKv('seo_facebook_page_url'),
    instagram_url: readKv('seo_instagram_url'),
    price_range: readKv('seo_price_range') || 'NPR 1,500 - NPR 12,000',
  };
}

export function saveSeoConfig(updates: Partial<SeoConfigSettings>): SeoConfigSettings {
  if (updates.site_url !== undefined) writeKv('seo_site_url', updates.site_url.replace(/\/+$/, ''));
  if (updates.default_og_image !== undefined) writeKv('seo_og_default_image', updates.default_og_image);
  if (updates.google_site_verification !== undefined) writeKv('seo_google_verification', updates.google_site_verification);
  if (updates.bing_site_verification !== undefined) writeKv('seo_bing_verification', updates.bing_site_verification);
  if (updates.ga4_measurement_id !== undefined) writeKv('seo_ga4_measurement_id', updates.ga4_measurement_id);
  if (updates.facebook_page_url !== undefined) writeKv('seo_facebook_page_url', updates.facebook_page_url);
  if (updates.instagram_url !== undefined) writeKv('seo_instagram_url', updates.instagram_url);
  if (updates.price_range !== undefined) writeKv('seo_price_range', updates.price_range);
  return getSeoConfig();
}

function escapeHtmlAttr(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function absolutizeUrl(urlPath: string, origin: string): string {
  if (!urlPath) return origin;
  if (urlPath.startsWith('http://') || urlPath.startsWith('https://')) return urlPath;
  return `${origin.replace(/\/+$/, '')}${urlPath.startsWith('/') ? '' : '/'}${urlPath}`;
}

export function resolveRouteSeoPayload(
  rawUrlPath: string,
  lang: LanguageCode,
  requestOrigin: string
): {
  title: string;
  description: string;
  canonicalUrl: string;
  ogImage: string;
  ogType: string;
  noindex: boolean;
  schemas: Record<string, unknown>[];
  altUrls: { lang: string; href: string }[];
  config: SeoConfigSettings;
} {
  const cfg = getSeoConfig(requestOrigin);
  const origin = (process.env.APP_URL || cfg.site_url || requestOrigin || 'https://hotelanand.com').replace(/\/+$/, '');
  const cleanPath = (rawUrlPath.split('?')[0] || '/').replace(/\/+$/, '') || '/';
  const slug = cleanPath === '/' ? 'home' : cleanPath.replace(/^\//, '');

  const noindex =
    cleanPath.startsWith('/admin') ||
    cleanPath.startsWith('/booking-confirmation') ||
    cleanPath.startsWith('/api');

  const hotel = db.prepare(`SELECT * FROM hotel_settings WHERE id = 1`).get() as Record<string, unknown> | undefined;
  const hotelName = String(hotel?.name || 'Hotel Ananda Pashupati');
  const address = String(hotel?.address || 'Tilganga-08, Pashupatinath Area, Kathmandu, Nepal');
  const phone = String(hotel?.phone_front_desk || '+977-9802311758');
  const email = String(hotel?.email || 'info@hotelanand.com');

  const revAgg = db.prepare(`
    SELECT COUNT(*) as c, ROUND(AVG(rating_overall), 2) as avg_rating
    FROM guest_reviews WHERE status = 'published'
  `).get() as { c: number; avg_rating: number | null };
  const reviewCount = Math.max(1, Number(revAgg?.c || 0));
  const avgRating = Number(revAgg?.avg_rating || 5.0);

  const publishedReviews = db.prepare(`
    SELECT guest_name, rating_overall, comment, created_at
    FROM guest_reviews
    WHERE status = 'published'
    ORDER BY featured DESC, id DESC LIMIT 4
  `).all() as { guest_name: string; rating_overall: number; comment: string; created_at: string }[];

  // Base Hotel JSON-LD
  const hotelSchema: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Hotel',
    '@id': `${origin}/#hotel`,
    name: hotelName,
    description:
      'Best pure veg hotel in Nepal near Pashupatinath Temple (450m) & Kathmandu Airport (1km). Book hotels in Nepal direct for 100% Satvik vegetarian dining at Parikar, spa, yoga & peaceful AC/Non-AC stays.',
    url: origin,
    telephone: phone,
    email,
    image: absolutizeUrl(cfg.default_og_image, origin),
    priceRange: cfg.price_range || 'NPR 1,500 - NPR 12,000',
    sameAs: [cfg.facebook_page_url, cfg.instagram_url].filter(Boolean),
    address: {
      '@type': 'PostalAddress',
      streetAddress: address,
      addressLocality: 'Kathmandu',
      addressRegion: 'Bagmati',
      postalCode: '44600',
      addressCountry: 'NP',
    },
    geo: {
      '@type': 'GeoCoordinates',
      latitude: 27.7076,
      longitude: 85.3496,
    },
    checkinTime: String(hotel?.checkin_time || '14:00'),
    checkoutTime: String(hotel?.checkout_time || '11:00'),
    aggregateRating: {
      '@type': 'AggregateRating',
      ratingValue: avgRating,
      bestRating: 5,
      worstRating: 1,
      reviewCount,
    },
    review: publishedReviews.map((rv) => ({
      '@type': 'Review',
      author: { '@type': 'Person', name: rv.guest_name },
      reviewRating: { '@type': 'Rating', ratingValue: rv.rating_overall, bestRating: 5 },
      reviewBody: rv.comment,
    })),
    amenityFeature: [
      { '@type': 'LocationFeatureSpecification', name: '100% Pure Vegetarian Restaurant (Parikar)', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Satvik No-Onion No-Garlic Kitchen', value: true },
      { '@type': 'LocationFeatureSpecification', name: '450m Walk to Pashupatinath Temple', value: true },
      { '@type': 'LocationFeatureSpecification', name: '1 km from Tribhuvan International Airport (KTM)', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Free Wi-Fi & Private Parking', value: true },
      { '@type': 'LocationFeatureSpecification', name: 'Parikar Spa, Sauna, Steam & Yoga Hall', value: true },
    ],
    potentialAction: {
      '@type': 'ReserveAction',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${origin}/booking?source=google_hotels&checkin={check_in}&checkout={check_out}&adults={adults}`,
        inLanguage: lang,
        actionPlatform: ['http://schema.org/DesktopWebPlatform', 'http://schema.org/MobileWebPlatform'],
      },
      result: {
        '@type': 'LodgingReservation',
        name: `Book Direct at ${hotelName} — Best Pure Veg Hotel in Nepal`,
      },
    },
  };

  let title = 'Best Pure Veg Hotel in Nepal | Hotels in Nepal — Hotel Ananda Pashupati';
  let description =
    'Book top-rated pure vegetarian hotels in Nepal directly. Hotel Ananda Pashupati sits 450m from Pashupatinath Temple & 1km from Kathmandu Airport with Parikar Satvik dining, spa & yoga.';
  let ogImage = absolutizeUrl(cfg.default_og_image, origin);
  let ogType = 'website';
  const schemas: Record<string, unknown>[] = [hotelSchema];

  // Check Room Detail Page
  if (cleanPath.startsWith('/rooms/')) {
    const rtId = cleanPath.replace('/rooms/', '').split('/')[0];
    const rt = db.prepare(`SELECT * FROM room_types WHERE id = ?`).get(rtId) as Record<string, unknown> | undefined;
    if (rt) {
      const nameMap = JSON.parse(String(rt.name_json || '{}')) as Record<string, string>;
      const descMap = JSON.parse(String(rt.description_json || '{}')) as Record<string, string>;
      const rtName = nameMap[lang] || nameMap.en || rtId;
      const rtDesc = descMap[lang] || descMap.en || '';
      const imgs = JSON.parse(String(rt.images_json || '[]')) as string[];
      if (imgs[0]) ogImage = absolutizeUrl(imgs[0], origin);
      title = `${rtName} | Book Direct at ${hotelName}, Kathmandu`;
      description = `${rtDesc.slice(0, 125)} Direct rate NPR ${Number(rt.base_rate_npr).toLocaleString()}/night near Pashupatinath Temple.`;
      ogType = 'product';
      schemas.push({
        '@context': 'https://schema.org',
        '@type': 'HotelRoom',
        name: rtName,
        description: rtDesc,
        image: ogImage,
        bed: String(rt.bed_configuration || ''),
        occupancy: { '@type': 'QuantitativeValue', maxValue: Number(rt.max_occupancy || 2) },
        offers: {
          '@type': 'Offer',
          price: Number(rt.base_rate_npr || 0),
          priceCurrency: 'NPR',
          availability: 'https://schema.org/InStock',
          url: `${origin}/booking?room=${rtId}`,
        },
      });
    }
  } else {
    const slugAliases: Record<string, string> = {
      rooms: 'accommodation',
      dining: 'restaurant-parikar',
      events: 'banquet',
      spiritual: 'spiritual-guide',
    };
    const lookupSlug = slugAliases[slug] || slug;
    const page = db.prepare(`SELECT * FROM cms_pages WHERE slug = ?`).get(lookupSlug) as Record<string, unknown> | undefined;
    if (page) {
      const seoTitleMap = JSON.parse(String(page.seo_title_json || '{}')) as Record<string, string>;
      const seoDescMap = JSON.parse(String(page.seo_description_json || '{}')) as Record<string, string>;
      const titleMap = JSON.parse(String(page.title_json || '{}')) as Record<string, string>;
      title = seoTitleMap[lang] || seoTitleMap.en || titleMap[lang] || title;
      description = seoDescMap[lang] || seoDescMap.en || description;
      if (page.og_image) ogImage = absolutizeUrl(String(page.og_image), origin);
    } else if (cleanPath === '/my-stays') {
      title = `My Stays & Guest Loyalty Portal | ${hotelName}`;
      description = 'Access your upcoming and past stays, folio invoices, Parikar table bookings, and VIP guest loyalty perks at Hotel Ananda Pashupati.';
    }
  }

  // Enrich page-specific Schema.org
  if (cleanPath === '/' || cleanPath === '/faq') {
    try {
      const faqRow = db.prepare(`SELECT content_json FROM cms_sections WHERE id = 'home-faq'`).get() as { content_json: string } | undefined;
      if (faqRow) {
        const c = JSON.parse(faqRow.content_json) as Record<string, { items?: { q: string; a: string }[] }>;
        const items = c[lang]?.items || c.en?.items || [];
        if (items.length > 0) {
          schemas.push({
            '@context': 'https://schema.org',
            '@type': 'FAQPage',
            mainEntity: items.map((it) => ({
              '@type': 'Question',
              name: it.q,
              acceptedAnswer: { '@type': 'Answer', text: it.a },
            })),
          });
        }
      }
    } catch {
      // ignore malformed faq JSON
    }
  }

  if (cleanPath.includes('restaurant') || cleanPath.includes('dining')) {
    const dishes = db.prepare(`SELECT name_json, description_json, price_npr FROM restaurant_menu_items WHERE available = 1 LIMIT 12`).all() as {
      name_json: string;
      description_json: string;
      price_npr: number;
    }[];
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'Restaurant',
      name: 'Parikar Pure Vegetarian Restaurant',
      servesCuisine: ['Pure Vegetarian', 'Satvik (No Onion No Garlic)', 'Nepalese', 'North Indian'],
      priceRange: '$$',
      telephone: phone,
      address: {
        '@type': 'PostalAddress',
        streetAddress: address,
        addressLocality: 'Kathmandu',
        addressCountry: 'NP',
      },
      hasMenu: {
        '@type': 'Menu',
        name: 'Parikar 100% Pure Vegetarian & Satvik Menu',
        hasMenuSection: {
          '@type': 'MenuSection',
          name: 'Featured Satvik & Nepalese Dishes',
          hasMenuItem: dishes.map((d) => {
            const nm = JSON.parse(d.name_json || '{}') as Record<string, string>;
            const ds = JSON.parse(d.description_json || '{}') as Record<string, string>;
            return {
              '@type': 'MenuItem',
              name: nm.en || 'Dish',
              description: ds.en || '',
              offers: { '@type': 'Offer', price: d.price_npr, priceCurrency: 'NPR' },
            };
          }),
        },
      },
    });
  }

  if (cleanPath === '/banquet' || cleanPath === '/boardroom' || cleanPath === '/meetings') {
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'EventVenue',
      name: `${hotelName} — Banquet Hall & Executive Boardroom`,
      address: {
        '@type': 'PostalAddress',
        streetAddress: address,
        addressLocality: 'Kathmandu',
        addressCountry: 'NP',
      },
    });
  }

  if (cleanPath !== '/') {
    const parts = cleanPath.split('/').filter(Boolean);
    schemas.push({
      '@context': 'https://schema.org',
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: 'Home', item: origin },
        ...parts.map((part, idx) => ({
          '@type': 'ListItem',
          position: idx + 2,
          name: part.replace(/-/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          item: `${origin}/${parts.slice(0, idx + 1).join('/')}`,
        })),
      ],
    });
  }

  const canonicalBase = `${origin}${cleanPath === '/' ? '' : cleanPath}`;
  const canonicalUrl = lang === 'en' ? canonicalBase || origin : `${canonicalBase}?lang=${lang}`;
  const altUrls = [
    { lang: 'en', href: canonicalBase || origin },
    { lang: 'ne', href: `${canonicalBase || origin}?lang=ne` },
    { lang: 'hi', href: `${canonicalBase || origin}?lang=hi` },
    { lang: 'x-default', href: canonicalBase || origin },
  ];

  return {
    title,
    description,
    canonicalUrl,
    ogImage,
    ogType,
    noindex,
    schemas,
    altUrls,
    config: cfg,
  };
}

export function injectSeoIntoHtml(
  html: string,
  rawUrlPath: string,
  lang: LanguageCode,
  requestOrigin: string
): string {
  const seo = resolveRouteSeoPayload(rawUrlPath, lang, requestOrigin);
  const safeTitle = escapeHtmlAttr(seo.title);
  const safeDesc = escapeHtmlAttr(seo.description);
  const safeCanonical = escapeHtmlAttr(seo.canonicalUrl);
  const safeImg = escapeHtmlAttr(seo.ogImage);

  let out = html
    .replace(/<html lang="[^"]*"/i, `<html lang="${lang}"`)
    .replace(/<title>[\s\S]*?<\/title>/i, `<title>${safeTitle}</title>`)
    .replace(/<meta\s+name="description"[\s\S]*?\/?>/i, `<meta name="description" content="${safeDesc}" />`)
    .replace(/<meta\s+property="og:type"[\s\S]*?\/?>/i, `<meta property="og:type" content="${seo.ogType}" />`)
    .replace(/<meta\s+property="og:title"[\s\S]*?\/?>/i, `<meta property="og:title" content="${safeTitle}" />`)
    .replace(/<meta\s+property="og:description"[\s\S]*?\/?>/i, `<meta property="og:description" content="${safeDesc}" />`)
    .replace(/<meta\s+name="twitter:title"[\s\S]*?\/?>/i, `<meta name="twitter:title" content="${safeTitle}" />`)
    .replace(/<meta\s+name="twitter:description"[\s\S]*?\/?>/i, `<meta name="twitter:description" content="${safeDesc}" />`)
    .replace(/<script\s+type="application\/ld\+json">[\s\S]*?<\/script>/gi, '');

  const extraHead: string[] = [
    `<link rel="canonical" href="${safeCanonical}" />`,
    ...seo.altUrls.map((a) => `<link rel="alternate" hreflang="${a.lang}" href="${escapeHtmlAttr(a.href)}" />`),
    `<meta property="og:url" content="${safeCanonical}" />`,
    `<meta property="og:image" content="${safeImg}" />`,
    `<meta name="twitter:image" content="${safeImg}" />`,
  ];

  if (seo.noindex) {
    extraHead.push(`<meta name="robots" content="noindex,nofollow" />`);
  } else {
    extraHead.push(`<meta name="robots" content="index,follow,max-image-preview:large" />`);
  }

  if (seo.config.google_site_verification) {
    extraHead.push(`<meta name="google-site-verification" content="${escapeHtmlAttr(seo.config.google_site_verification)}" />`);
  }
  if (seo.config.bing_site_verification) {
    extraHead.push(`<meta name="msvalidate.01" content="${escapeHtmlAttr(seo.config.bing_site_verification)}" />`);
  }
  if (seo.config.ga4_measurement_id && /^G-[A-Z0-9]+$/i.test(seo.config.ga4_measurement_id)) {
    const gaId = escapeHtmlAttr(seo.config.ga4_measurement_id);
    extraHead.push(
      `<script async src="https://www.googletagmanager.com/gtag/js?id=${gaId}"></script>`,
      `<script>window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}gtag('js',new Date());gtag('config','${gaId}');</script>`
    );
  }

  for (const schema of seo.schemas) {
    extraHead.push(`<script type="application/ld+json">${JSON.stringify(schema)}</script>`);
  }

  return out.replace('</head>', `  ${extraHead.join('\n  ')}\n</head>`);
}

export function runSeoAudit(baseUrl: string): SeoAuditReport {
  const cfg = getSeoConfig(baseUrl);
  const pagesRows = db.prepare(`SELECT * FROM cms_pages ORDER BY slug ASC`).all() as Record<string, unknown>[];
  const roomCount = (db.prepare(`SELECT COUNT(*) as c FROM room_types`).get() as { c: number }).c;
  const revAgg = db.prepare(`SELECT COUNT(*) as c, ROUND(AVG(rating_overall), 2) as avg_rating FROM guest_reviews WHERE status = 'published'`).get() as {
    c: number;
    avg_rating: number | null;
  };

  const pageItems: SeoPageAuditItem[] = pagesRows.map((p) => {
    const seoTitle = JSON.parse(String(p.seo_title_json || '{}')) as Record<string, string>;
    const seoDesc = JSON.parse(String(p.seo_description_json || '{}')) as Record<string, string>;
    const titleEn = String(seoTitle.en || '').trim();
    const descEn = String(seoDesc.en || '').trim();
    const hasNe = Boolean(seoTitle.ne?.trim() && seoDesc.ne?.trim());
    const hasHi = Boolean(seoTitle.hi?.trim() && seoDesc.hi?.trim());
    const ogImg = String(p.og_image || '').trim();
    const issues: string[] = [];

    let score = 100;
    if (titleEn.length < 30 || titleEn.length > 65) {
      issues.push(`Title length (${titleEn.length} chars; target 30–60)`);
      score -= 15;
    }
    if (descEn.length < 110 || descEn.length > 165) {
      issues.push(`Description length (${descEn.length} chars; target 120–160)`);
      score -= 15;
    }
    if (!hasNe) {
      issues.push('Missing Nepali (NE) SEO meta');
      score -= 10;
    }
    if (!hasHi) {
      issues.push('Missing Hindi (HI) SEO meta');
      score -= 10;
    }
    if (!ogImg) {
      issues.push('No custom OpenGraph image (using hotel default)');
      score -= 5;
    }

    const slug = String(p.slug);
    return {
      slug,
      url: slug === 'home' ? '/' : `/${slug}`,
      seo_title: titleEn,
      seo_description: descEn,
      title_en: titleEn,
      title_length: titleEn.length,
      description_en: descEn,
      description_length: descEn.length,
      has_ne: hasNe,
      has_hi: hasHi,
      has_og_image: Boolean(ogImg),
      og_image: ogImg || cfg.default_og_image,
      status: String(p.status || 'published'),
      score: Math.max(0, score),
      issues,
    };
  });

  const mediaTotalRow = db.prepare(`SELECT COUNT(*) as c FROM media_library`).get() as { c: number };
  const mediaMissingAlt = db.prepare(`
    SELECT id, title, category, url, alt_text
    FROM media_library
    WHERE TRIM(alt_text) = '' OR LENGTH(TRIM(alt_text)) < 10
    ORDER BY id DESC LIMIT 40
  `).all() as { id: number; title: string; category: string; url: string; alt_text: string }[];
  const mediaMissingTotal = (db.prepare(`SELECT COUNT(*) as c FROM media_library WHERE TRIM(alt_text) = '' OR LENGTH(TRIM(alt_text)) < 10`).get() as { c: number }).c;

  const avgPageScore =
    pageItems.length > 0 ? Math.round(pageItems.reduce((s, p) => s + p.score, 0) / pageItems.length) : 85;
  const altPenalty = Math.min(15, mediaMissingTotal * 2);
  const overallScore = Math.max(40, avgPageScore - altPenalty);
  const publishedPagesCount = pagesRows.filter((p) => String(p.status) === 'published').length;
  const pagesMissingMeta = pageItems.filter((p) => p.issues.length > 0).length;

  return {
    overall_score: overallScore,
    config: cfg,
    sitemap_url: `${baseUrl}/sitemap.xml`,
    robots_url: `${baseUrl}/robots.txt`,
    sitemap_url_count: publishedPagesCount + roomCount + 2,
    published_pages: publishedPagesCount,
    total_pages: pagesRows.length,
    pages_missing_meta: pagesMissingMeta,
    media_stats: {
      total: Number(mediaTotalRow?.c || 0),
      missing_alt: Number(mediaMissingTotal || 0),
    },
    aggregate_rating: Number(revAgg?.avg_rating || 5.0),
    review_count: Math.max(1, Number(revAgg?.c || 0)),
    pages: pageItems,
    media_missing_alt_count: Number(mediaMissingTotal || 0),
    media_missing_alt: mediaMissingAlt,
    schemas_active: ['Hotel + AggregateRating + ReserveAction (Google Booking)', 'HotelRoom + Offer', 'Restaurant + Menu', 'FAQPage', 'EventVenue', 'BreadcrumbList'],
  };
}
