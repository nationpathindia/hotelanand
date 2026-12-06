import { db } from './db.ts';

function xmlEscape(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildOpenApiSpec(baseUrl: string) {
  return {
    openapi: '3.1.0',
    info: {
      title: 'Hotel Ananda Pashupati — Hospitality & Booking Engine API',
      version: '1.2.0',
      description:
        'Independent API-first booking engine, availability search, rate lookup, CMS pages & media assets, Parikar table reservations, Guest Loyalty Portal, QR guest service queue, and internal HMS/PMS operations API for Hotel Ananda Pashupati, Kathmandu, Nepal.',
      contact: {
        name: 'Hotel Ananda Pashupati',
        email: 'info@hotelanand.com',
        url: 'https://hotelanand.com',
      },
    },
    servers: [{ url: baseUrl || 'http://localhost:3000', description: 'Active Environment' }],
    paths: {
      '/api/v1/health': { get: { summary: 'Health & DB readiness probe', tags: ['System'] } },
      '/api/v1/hotel': { get: { summary: 'Get verified property settings & metadata', tags: ['Public Property'] } },
      '/api/v1/pages': { get: { summary: 'List all CMS pages & multilingual SEO metadata', tags: ['Public Property'] } },
      '/api/v1/announcements': { get: { summary: 'List active hotel announcements', tags: ['Public Property'] } },
      '/api/v1/room-types': { get: { summary: 'List room categories, occupancy rules & verified photo galleries', tags: ['Booking Engine'] } },
      '/api/v1/availability': {
        get: {
          summary: 'Real-time availability & dynamic rate quote search',
          tags: ['Booking Engine'],
          parameters: [
            { name: 'check_in', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'check_out', in: 'query', required: true, schema: { type: 'string', format: 'date' } },
            { name: 'adults', in: 'query', schema: { type: 'integer', default: 2 } },
            { name: 'children', in: 'query', schema: { type: 'integer', default: 0 } },
            { name: 'rooms', in: 'query', schema: { type: 'integer', default: 1 } },
            { name: 'promo_code', in: 'query', schema: { type: 'string' } },
          ],
        },
      },
      '/api/v1/rates': { get: { summary: 'List active rate plans, seasonal overrides & promotions', tags: ['Booking Engine'] } },
      '/api/v1/inventory': { get: { summary: 'Summary inventory counts by room category', tags: ['Booking Engine'] } },
      '/api/v1/promotions/validate': { post: { summary: 'Validate promotion code against stay length, dates & usage limits', tags: ['Booking Engine'] } },
      '/api/v1/bookings': { post: { summary: 'Create reservation atomically (supports Idempotency-Key header)', tags: ['Booking Engine'] } },
      '/api/v1/bookings/{reference}': {
        get: { summary: 'Retrieve booking details & room image (requires email verification or staff Bearer token)', tags: ['Booking Engine'] },
        patch: { summary: 'Modify special requests or dates with inventory revalidation', tags: ['Booking Engine'] },
      },
      '/api/v1/bookings/{reference}/cancel': { post: { summary: 'Cancel reservation and release room inventory', tags: ['Booking Engine'] } },
      '/api/v1/guest-portal/lookup': { post: { summary: 'Sign in regular/booked guest for Loyalty Tier, Stays, Folios & Table Reservations', tags: ['Guest Portal'] } },
      '/api/v1/guest-portal/preferences': { patch: { summary: 'Update verified guest stay & Satvik dining preferences', tags: ['Guest Portal'] } },
      '/api/v1/restaurant/table-bookings': { post: { summary: 'Reserve a 100% Pure Vegetarian dining table at Parikar Restaurant', tags: ['Dining'] } },
      '/api/v1/guests': { post: { summary: 'Register or update guest profile for pre-arrival check-in', tags: ['Guest CRM'] } },
      '/api/v1/qr/requests': { post: { summary: 'Create live guest service or Wi-Fi connectivity issue request from room QR scan', tags: ['Guest Services'] } },
      '/api/v1/public/wifi-for-room': {
        get: {
          summary: 'Resolve floor-matched Wi-Fi SSID, password, and scan-to-connect QR string for an assigned room',
          tags: ['Guest Services'],
          parameters: [{ name: 'room', in: 'query', required: true, schema: { type: 'string', default: '303' } }],
        },
      },
      '/api/v1/admin/wifi/overview': { get: { summary: 'List floor-by-floor Wi-Fi zones, event passes, rotation logs & controller sync settings (Bearer auth)', tags: ['Internal HMS'] } },
      '/api/v1/inquiries': { post: { summary: 'Submit Banquet, Boardroom, Group Accommodation, or Contact inquiry', tags: ['Events & Inquiries'] } },
      '/api/v1/newsletter': { post: { summary: 'Subscribe email to Hotel Ananda Pashupati updates', tags: ['Public Property'] } },
      '/api/v1/integrations/webhooks/{providerId}': {
        post: { summary: 'Receive HMAC-verified webhook events with replay protection', tags: ['Integrations'] },
      },
    },
  };
}

export function buildSitemapXml(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  const today = new Date().toISOString().slice(0, 10);

  const staticPaths = [
    '/', '/about', '/accommodation', '/rooms',
    '/rooms/pashupati-suite', '/rooms/kutumba-family', '/rooms/namah-deluxe', '/rooms/om-non-ac', '/rooms/ashram-dorm',
    '/restaurant-parikar', '/dining-food', '/parikar-spa', '/yoga',
    '/facilities', '/services', '/gallery', '/offers',
    '/banquet', '/boardroom', '/meetings', '/group-accommodation',
    '/spiritual-guide', '/pashupatinath-experiences', '/local-attractions', '/location',
    '/reviews', '/faq', '/contact', '/booking', '/my-stays', '/lookup',
    '/privacy', '/terms', '/cancellation', '/qr',
  ];

  // Pull published CMS page timestamps & room/media images dynamically from SQLite
  const pageDates = new Map<string, string>();
  const pathImages = new Map<string, { loc: string; title: string }[]>();

  try {
    const pages = db.prepare(`SELECT slug, updated_at, status FROM cms_pages`).all() as {
      slug: string;
      updated_at: string;
      status: string;
    }[];
    const publishedSet = new Set<string>();
    for (const p of pages) {
      if (p.status === 'published') {
        publishedSet.add(p.slug);
        const routePath = p.slug === 'home' ? '/' : `/${p.slug}`;
        pageDates.set(routePath, String(p.updated_at || today).slice(0, 10));
      }
    }

    const roomRows = db.prepare(`SELECT id, name_json, images_json FROM room_types`).all() as {
      id: string;
      name_json: string;
      images_json: string;
    }[];
    for (const r of roomRows) {
      const name = (JSON.parse(r.name_json || '{}') as { en?: string }).en || r.id;
      const imgs = JSON.parse(r.images_json || '[]') as string[];
      if (imgs.length > 0) {
        pathImages.set(
          `/rooms/${r.id}`,
          imgs.slice(0, 5).map((u) => ({
            loc: u.startsWith('http') ? u : `${cleanBase}${u}`,
            title: `${name} — Hotel Ananda Pashupati Kathmandu`,
          }))
        );
      }
    }

    const featuredMedia = db.prepare(`
      SELECT url, alt_text, category FROM media_library
      WHERE is_featured = 1 OR category IN ('A. Hotel exterior', 'J. Restaurant and dining', 'L. Spa', 'N. Banquet')
      ORDER BY sort_order ASC LIMIT 24
    `).all() as { url: string; alt_text: string; category: string }[];

    const addImgs = (routePath: string, cats: string[]) => {
      const matches = featuredMedia.filter((m) => cats.includes(m.category)).slice(0, 4);
      if (matches.length > 0) {
        pathImages.set(
          routePath,
          matches.map((m) => ({
            loc: m.url.startsWith('http') ? m.url : `${cleanBase}${m.url}`,
            title: m.alt_text || 'Hotel Ananda Pashupati, Kathmandu',
          }))
        );
      }
    };
    addImgs('/', ['A. Hotel exterior', 'J. Restaurant and dining']);
    addImgs('/restaurant-parikar', ['J. Restaurant and dining']);
    addImgs('/parikar-spa', ['L. Spa']);
    addImgs('/banquet', ['N. Banquet']);
    addImgs('/gallery', ['A. Hotel exterior', 'J. Restaurant and dining', 'L. Spa', 'N. Banquet']);
  } catch {
    // Graceful fallback if DB is temporarily locked
  }

  const priorityMap: Record<string, string> = {
    '/': '1.0',
    '/booking': '0.95',
    '/accommodation': '0.95',
    '/rooms': '0.9',
    '/rooms/pashupati-suite': '0.9',
    '/rooms/kutumba-family': '0.9',
    '/rooms/namah-deluxe': '0.9',
    '/restaurant-parikar': '0.9',
    '/pashupatinath-experiences': '0.85',
    '/banquet': '0.85',
    '/parikar-spa': '0.85',
    '/my-stays': '0.75',
    '/privacy': '0.4',
    '/terms': '0.4',
    '/cancellation': '0.4',
  };

  const urls = staticPaths
    .map((p) => {
      const loc = `${cleanBase}${p === '/' ? '' : p}`;
      const lastmod = pageDates.get(p) || today;
      const priority = priorityMap[p] || '0.8';
      const changefreq = p === '/' || p === '/booking' || p === '/offers' || p === '/reviews' ? 'daily' : 'weekly';
      const imgs = pathImages.get(p) || [];
      const imgTags = imgs
        .map(
          (im) =>
            `    <image:image>\n      <image:loc>${xmlEscape(im.loc)}</image:loc>\n      <image:title>${xmlEscape(im.title)}</image:title>\n    </image:image>`
        )
        .join('\n');

      return `  <url>
    <loc>${xmlEscape(loc || cleanBase + '/')}</loc>
    <lastmod>${lastmod}</lastmod>
    <changefreq>${changefreq}</changefreq>
    <priority>${priority}</priority>
    <xhtml:link rel="alternate" hreflang="en" href="${xmlEscape(`${loc || cleanBase + '/'}?lang=en`)}" />
    <xhtml:link rel="alternate" hreflang="ne" href="${xmlEscape(`${loc || cleanBase + '/'}?lang=ne`)}" />
    <xhtml:link rel="alternate" hreflang="hi" href="${xmlEscape(`${loc || cleanBase + '/'}?lang=hi`)}" />
    <xhtml:link rel="alternate" hreflang="x-default" href="${xmlEscape(loc || cleanBase + '/')}" />
${imgTags ? imgTags + '\n' : ''}  </url>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9"
        xmlns:xhtml="http://www.w3.org/1999/xhtml"
        xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls}
</urlset>`;
}

export function buildRobotsTxt(baseUrl: string): string {
  const cleanBase = baseUrl.replace(/\/+$/, '');
  return `User-agent: *
Allow: /
Disallow: /admin
Disallow: /booking-confirmation
Disallow: /api/v1/admin

Sitemap: ${cleanBase}/sitemap.xml
`;
}
