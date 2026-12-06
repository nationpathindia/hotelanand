import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  BarChart3,
  BedDouble,
  Bell,
  Bot,
  Building2,
  CalendarCheck,
  CheckCheck,
  ChefHat,
  ClipboardList,
  CreditCard,
  FileText,
  KeyRound,
  LogOut,
  Mail,
  Plane,
  Plus,
  Printer,
  RefreshCw,
  Shield,
  Smartphone,
  Sparkles,
  Star,
  Users,
  Utensils,
  Wifi,
  Wrench,
} from 'lucide-react';
import { apiRequest, getAuthToken, setAuthToken } from '../lib/api';
import type {
  BanquetVenue,
  ChecklistPhase,
  EmailStatusInfo,
  FolioEntry,
  GuestAutocompleteMatch,
  GuestIdType,
  GuestServiceRequest,
  HotelSettings,
  HousekeepingChecklistItem,
  IntegrationProvider,
  MaintenanceTicket,
  PromotionItem,
  RatePlan,
  RestaurantMenuItem,
  RoomType,
  SpaService,
  StaffNotificationItem,
  StaffRole,
  StaffSession,
} from '../types/hospitality';
import { AutomationCenterPanel } from './admin/AutomationCenterPanel';
import { CheckInKycModal } from './admin/CheckInKycModal';
import { CmsMediaSuite } from './admin/CmsMediaSuite';
import { DynamicYieldPanel } from './admin/DynamicYieldPanel';
import { EmailNotificationsPanel } from './admin/EmailNotificationsPanel';
import { FinanceShiftAndQrPanel } from './admin/FinanceShiftAndQrPanel';
import { GuestAutocompleteInput, LoyaltyBadge } from './admin/GuestAutocompleteInput';
import { GuestCrmPanel } from './admin/GuestCrmPanel';
import { GuestReviewsPanel } from './admin/GuestReviewsPanel';
import { KitchenMonitorPanel } from './admin/KitchenMonitorPanel';
import { OwnerReviewChecklistPanel } from './admin/OwnerReviewChecklistPanel';
import { ReportsAnalyticsPanel } from './admin/ReportsAnalyticsPanel';
import { ReservationDetailDrawer } from './admin/ReservationDetailDrawer';
import { RestaurantPosPanel } from './admin/RestaurantPosPanel';
import { RoomInventoryHub } from './admin/RoomInventoryHub';
import { SpaEventsPanel } from './admin/SpaEventsPanel';
import { StaffMobileOps } from './admin/StaffMobileOps';
import { AirportTransfersPanel } from './admin/AirportTransfersPanel';
import { WiFiNetworkPanel } from './admin/WiFiNetworkPanel';

type AdminModule =
  | 'frontdesk'
  | 'reservations'
  | 'transfers'
  | 'rooms'
  | 'rates'
  | 'housekeeping'
  | 'maintenance'
  | 'wifi'
  | 'services'
  | 'guests'
  | 'reviews'
  | 'restaurant'
  | 'kitchen'
  | 'events'
  | 'finance'
  | 'reports'
  | 'automation'
  | 'cms'
  | 'emails'
  | 'integrations'
  | 'staff'
  | 'api_checklist';

interface AdminHmsPortalProps {
  onExitToPublic: () => void;
  onRefreshPublicData: () => void;
}

const ROLE_DESCRIPTIONS: Record<string, string> = {
  super_admin: 'Unrestricted access across all HMS, PMS, Finance, CMS, Integrations, API keys, and Staff RBAC.',
  owner: 'Property owner access across revenue, reservations, CMS, and RBAC governance (API & Owner Review reserved for SuperAdmin).',
  manager: 'General manager operations across Front Desk, HK, Parikar, KDS, Spa/Banquet, Finance, Rates & CMS.',
  front_office_manager: 'Front Office Manager: full Check-In/Out, Room Rack, Airport Transfers, Refunds/Adjustments & Cashier Shift Control.',
  reception: 'Junior Reception: Arrivals/Departures, Check-In KYC & Guest Services (refunds/voids/rates restricted).',
  booking_manager: 'Reservations, seasonal rate plans, group/banquet inquiries, guest CRM, and reviews.',
  housekeeping: 'Room readiness statuses, cleaning checklists, turnover routing, and lost & found.',
  maintenance: 'Engineering tickets, Out-of-Service room flags, and repair logs.',
  restaurant_manager: 'Restaurant Manager: Parikar POS, Menu & CSV Bulk Rates, Kitchen Monitor, Voids & Table Bookings.',
  kitchen_head: 'Kitchen Head (Chef): Parikar KDS tickets, Cook/Ready stages, Quick 86 dish stock & Kitchen queue (no billing/voids).',
  restaurant_junior: 'Junior Kitchen / Waiter / Runner: Take table/room/delivery orders, print KOT & mark dishes delivered (no voids/menu/cash).',
  accountant: 'Immutable folio ledger, Split Folio A/B invoices, shift close, night audit, and financial settlements.',
  content_editor: 'Visual CMS page builder, multilingual copy, SEO Rank Cockpit, and Parikar menu copy.',
  marketing: 'SEO & Rank Cockpit, promotions, offers, reviews, and guest campaign content.',
  viewer: 'Read-only live occupancy dashboard and operational summary.',
};

function hasClientPerm(session: StaffSession | null, required: string | string[]): boolean {
  if (!session) return false;
  if (session.role === 'super_admin') return true;
  const reqs = Array.isArray(required) ? required : [required];
  return reqs.some((r) => session.permissions.includes(r));
}

function getModuleRequiredPerm(mod: AdminModule, role?: string): string | string[] {
  switch (mod) {
    case 'frontdesk':
      return role === 'viewer' ? 'hms:read' : ['frontdesk:write', 'reservations:write'];
    case 'reservations':
      return ['reservations:write', 'frontdesk:write'];
    case 'transfers':
      return ['frontdesk:write', 'services:write', 'reservations:write'];
    case 'rooms':
      return 'rooms:write';
    case 'rates':
      return 'rates:write';
    case 'housekeeping':
      return 'housekeeping:write';
    case 'maintenance':
      return 'maintenance:write';
    case 'wifi':
      return ['wifi:manage', 'frontdesk:write', 'maintenance:write', 'events:write'];
    case 'services':
      return 'services:write';
    case 'guests':
      return 'guests:read';
    case 'reviews':
      return 'reviews:write';
    case 'restaurant':
      return ['restaurant:write', 'restaurant:order'];
    case 'kitchen':
      return ['kitchen:read', 'kitchen:write', 'restaurant:order', 'restaurant:write'];
    case 'events':
      return 'events:write';
    case 'finance':
      return 'finance:read';
    case 'reports':
      return role === 'viewer' ? 'hms:read' : ['finance:read', 'settings:manage'];
    case 'automation':
      return ['settings:manage', 'integrations:manage'];
    case 'cms':
      return 'cms:write';
    case 'emails':
      return ['settings:manage', 'reservations:write', 'cms:write'];
    case 'integrations':
      return 'integrations:manage';
    case 'staff':
      return 'staff:manage';
    case 'api_checklist':
      return 'api_keys:manage';
    default:
      return 'hms:read';
  }
}

const ALL_MODULE_IDS: AdminModule[] = [
  'frontdesk',
  'reservations',
  'transfers',
  'rooms',
  'rates',
  'housekeeping',
  'maintenance',
  'wifi',
  'services',
  'guests',
  'reviews',
  'restaurant',
  'kitchen',
  'events',
  'finance',
  'reports',
  'automation',
  'cms',
  'emails',
  'integrations',
  'staff',
  'api_checklist',
];

const PHASES_CHECKLIST: ChecklistPhase[] = [
  {
    phase: 'Phase A',
    title: 'Architecture & Database Foundation',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: 'Normalized SQLite WAL relational schema + single unified DB', done: true, verified: true },
      { label: 'Supabase / PostgreSQL DDL + RLS migration script exported', done: true, verified: true },
      { label: 'Server security: scrypt hashing, AES-256-GCM secrets, rate limiting', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase B',
    title: 'Public Website, 28 Pages & Multilingual CMS',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: '56 verified official hotel photographs + zero AI placeholders', done: true, verified: true },
      { label: 'All 28+ public routes, Room Detail pages, Comparison & Lightbox', done: true, verified: true },
      { label: '3-Panel Elementor/Webflow Visual Builder + Header/Footer Builder + EN/NE/HI Revisions', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase C',
    title: 'Internal HMS / PMS Operations',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: 'Front desk arrivals, departures, walk-ins, Group Check-In & 14-day Calendar Matrix', done: true, verified: true },
      { label: 'Modify Stay (extend, shorten, early/late, adjust rate) & Immutable Folio Ledger', done: true, verified: true },
      { label: 'Room rack filters, block/unblock reasons & Lost and Found workflow', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase D',
    title: 'Independent API-First Booking Engine',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: '7-step Booking UI + atomic BEGIN IMMEDIATE inventory locks', done: true, verified: true },
      { label: 'Promo code usage enforcement, Idempotency-Key & cancellation', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase E',
    title: 'Third-Party PMS / OTA Integration Framework',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: 'Canonical adapter interface, SSRF guard & AES-256-GCM secrets', done: true, verified: true },
      { label: 'Honest connection tester & HMAC-verified webhook replay protection', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase F',
    title: 'Finance, Parikar Dining, Spa & Banquet Revenue',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: 'Immutable folio ledger (adjustments/reversals), printable invoices & PDF/CSV Reports', done: true, verified: true },
      { label: 'Parikar Dining, Spa/Yoga & Banquet venue billing synced to guest folios', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase G',
    title: 'Guest Mobile Experience, PWA & Staff Ops',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: 'PWA manifest, service worker, offline support & Room QR hub', done: true, verified: true },
      { label: 'Staff Mobile Ops touch view for quick room & request updates', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase H',
    title: 'Resend Transactional Email, SEO & Multilingual System',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: 'Dynamic per-route SEO meta, JSON-LD, /sitemap.xml & robots.txt', done: true, verified: true },
      { label: 'Server-side Resend outbox queue, idempotency, retries & 14+ EN/NE/HI templates', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase I',
    title: 'Security, Configurable RBAC, Media Guard & Owner Checklist',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: '12-role configurable RBAC, session revocation, password reset & audit trail', done: true, verified: true },
      { label: 'Media Library (A–T), sanitized SVG, crop/focal point, in-use delete guard & Owner Checklist', done: true, verified: true },
    ],
  },
  {
    phase: 'Phase J',
    title: 'Guest Reviews Reputation & HMS Automation Engine',
    status: 'Completed',
    test_status: 'Tested',
    owner_review: 'Owner Review Required',
    items: [
      { label: 'Verified post-checkout review links, star/category ratings, moderation & official replies', done: true, verified: true },
      { label: '60s scheduled automation engine: room auto-assign, QR SLA escalation, HK routing & Night Audit', done: true, verified: true },
    ],
  },
];

export const AdminHmsPortal: React.FC<AdminHmsPortalProps> = ({ onExitToPublic, onRefreshPublicData }) => {
  const [authLoading, setAuthLoading] = useState(true);
  const [authStatus, setAuthStatus] = useState<{ claimed: boolean; env_passcode_active: boolean } | null>(null);
  const [staff, setStaff] = useState<StaffSession | null>(null);

  // Login / Claim state
  const [claimName, setClaimName] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  // Module & View state
  const [activeMod, setActiveMod] = useState<AdminModule>('frontdesk');
  const [mobileOpsMode, setMobileOpsMode] = useState(false);

  const [dashData, setDashData] = useState<Record<string, unknown> | null>(null);
  const [reservations, setReservations] = useState<Record<string, unknown>[]>([]);
  const [calendarData, setCalendarData] = useState<{
    from: string;
    to: string;
    rooms: Record<string, unknown>[];
    reservations: Record<string, unknown>[];
  } | null>(null);
  const [resViewMode, setResViewMode] = useState<'table' | 'calendar'>('table');

  const [rooms, setRooms] = useState<Record<string, unknown>[]>([]);
  const [roomTypes, setRoomTypes] = useState<RoomType[]>([]);

  const [ratesFull, setRatesFull] = useState<{
    rate_plans: RatePlan[];
    overrides: Record<string, unknown>[];
    promotions: PromotionItem[];
    history: Record<string, unknown>[];
  } | null>(null);

  const [hkData, setHkData] = useState<{ tasks: Record<string, unknown>[]; lost_and_found: Record<string, unknown>[] }>({
    tasks: [],
    lost_and_found: [],
  });
  const [maintTickets, setMaintTickets] = useState<MaintenanceTicket[]>([]);
  const [guestServices, setGuestServices] = useState<GuestServiceRequest[]>([]);
  const [menuItems, setMenuItems] = useState<RestaurantMenuItem[]>([]);
  const [ratePlans, setRatePlans] = useState<RatePlan[]>([]);
  const [spaServices, setSpaServices] = useState<SpaService[]>([]);
  const [banquetVenues, setBanquetVenues] = useState<BanquetVenue[]>([]);
  const [finance, setFinance] = useState<Record<string, unknown> | null>(null);
  const [hotelSettings, setHotelSettings] = useState<HotelSettings | null>(null);
  const [integrations, setIntegrations] = useState<{
    providers: IntegrationProvider[];
    mappings: Record<string, unknown>[];
    jobs: Record<string, unknown>[];
    logs: Record<string, unknown>[];
  } | null>(null);
  const [staffMgmt, setStaffMgmt] = useState<{
    users: Record<string, unknown>[];
    audits: Record<string, unknown>[];
    api_keys: Record<string, unknown>[];
    notification_outbox: Record<string, unknown>[];
  } | null>(null);
  const [activeSessions, setActiveSessions] = useState<Record<string, unknown>[]>([]);
  const [rbacRoles, setRbacRoles] = useState<Record<string, string[]>>({});
  const [rbacAllPerms, setRbacAllPerms] = useState<string[]>([]);
  const [rbacSelectedRole, setRbacSelectedRole] = useState<StaffRole>('reception');

  const [bannerMsg, setBannerMsg] = useState<string | null>(null);
  const [notifications, setNotifications] = useState<StaffNotificationItem[]>([]);
  const [unreadNotifCount, setUnreadNotifCount] = useState(0);
  const [notifDrawerOpen, setNotifDrawerOpen] = useState(false);
  const [resFilter, setResFilter] = useState('all');
  const [resQuery, setResQuery] = useState('');

  // Check-In KYC & Reservation Detail Drawer
  const [checkInKycResId, setCheckInKycResId] = useState<number | null>(null);
  const [detailResId, setDetailResId] = useState<number | null>(null);

  // Walk-in Reservation Modal (Upgraded with Guest Autocomplete, Rate Plan, Payment Method & KYC)
  const [showWalkIn, setShowWalkIn] = useState(false);
  const [wiGuestId, setWiGuestId] = useState<number | null>(null);
  const [wiSelectedMatch, setWiSelectedMatch] = useState<GuestAutocompleteMatch | null>(null);
  const [wiGuestName, setWiGuestName] = useState('');
  const [wiGuestEmail, setWiGuestEmail] = useState('');
  const [wiGuestPhone, setWiGuestPhone] = useState('');
  const [wiGuestCountry, setWiGuestCountry] = useState('Nepal');
  const [wiRoomType, setWiRoomType] = useState('namah-deluxe');
  const [wiRatePlan, setWiRatePlan] = useState('room-only');
  const [wiCheckIn, setWiCheckIn] = useState(new Date().toISOString().slice(0, 10));
  const [wiCheckOut, setWiCheckOut] = useState(new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [wiAdults, setWiAdults] = useState(2);
  const [wiChildren, setWiChildren] = useState(0);
  const [wiRoomsCount, setWiRoomsCount] = useState(1);
  const [wiPaid, setWiPaid] = useState(0);
  const [wiPayMethod, setWiPayMethod] = useState<'cash' | 'card' | 'online' | 'bank' | 'pay_at_hotel'>('cash');
  const [wiTxnRef, setWiTxnRef] = useState('');
  const [wiIdType, setWiIdType] = useState<GuestIdType>('citizenship');
  const [wiIdNumber, setWiIdNumber] = useState('');
  const [wiAddress, setWiAddress] = useState('');
  const [wiPreferences, setWiPreferences] = useState('');
  const [wiSpecialReq, setWiSpecialReq] = useState('');
  const [wiOpenKycAfter, setWiOpenKycAfter] = useState(false);

  // Modify Stay / Folio Modal
  const [modStayRes, setModStayRes] = useState<Record<string, unknown> | null>(null);
  const [modCheckOut, setModCheckOut] = useState('');
  const [modFee, setModFee] = useState(500);
  const [modCustomTotal, setModCustomTotal] = useState(0);
  const [modNotes, setModNotes] = useState('');
  const [folioData, setFolioData] = useState<{ reservation: Record<string, unknown>; payments: Record<string, unknown>[] } | null>(null);
  const [folioEntries, setFolioEntries] = useState<FolioEntry[]>([]);
  const [folioBucketFilter, setFolioBucketFilter] = useState<'ALL' | 'A' | 'B'>('ALL');
  const [invoiceCompanyName, setInvoiceCompanyName] = useState('');
  const [invoicePanVat, setInvoicePanVat] = useState('');
  const [adjType, setAdjType] = useState<'extra' | 'adjustment' | 'reversal'>('extra');
  const [adjDesc, setAdjDesc] = useState('');
  const [adjAmt, setAdjAmt] = useState(500);

  // Rate Override, Room Tariff, Rate Plan & Promo Forms
  const [ovRoomType, setOvRoomType] = useState('pashupati-suite');
  const [ovStart, setOvStart] = useState(new Date().toISOString().slice(0, 10));
  const [ovEnd, setOvEnd] = useState(new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10));
  const [ovRate, setOvRate] = useState(13500);
  const [ovLabel, setOvLabel] = useState('Seasonal / Festival Tariff');
  const [ovWeekend, setOvWeekend] = useState(false);

  const [rateDrafts, setRateDrafts] = useState<Record<string, { base: number; extraAdult: number; extraChild: number }>>({});
  const [planDrafts, setPlanDrafts] = useState<Record<string, { nameEn: string; multiplier: number; addon: number; minStay: number; refundable: boolean; active: boolean }>>({});

  const [promoCode, setPromoCode] = useState('');
  const [promoTitle, setPromoTitle] = useState('');
  const [promoPct, setPromoPct] = useState(10);
  const [promoMinNights, setPromoMinNights] = useState(1);
  const [promoLimit, setPromoLimit] = useState<string>('');

  // Housekeeping + Lost & Found Forms
  const [hkRoomId, setHkRoomId] = useState('');
  const [hkType, setHkType] = useState<'turnover' | 'stayover' | 'deep_clean' | 'inspection'>('turnover');
  const [hkAssigned, setHkAssigned] = useState('Housekeeping Team');
  const [lfRoom, setLfRoom] = useState('101');
  const [lfItem, setLfItem] = useState('');
  const [lfFoundBy, setLfFoundBy] = useState('Room Attendant');

  // Maintenance Form
  const [mRoomId, setMRoomId] = useState<string>('');
  const [mLoc, setMLoc] = useState('Room / Lobby');
  const [mCat, setMCat] = useState('Plumbing');
  const [mDesc, setMDesc] = useState('');
  const [mOos, setMOos] = useState(false);
  const [mImageUrl, setMImageUrl] = useState('');
  const [verifyNotesByTicket, setVerifyNotesByTicket] = useState<Record<number, string>>({});

  // Payment Form State
  const [payResId, setPayResId] = useState<number>(0);
  const [payAmount, setPayAmount] = useState<number>(1000);
  const [payMethod, setPayMethod] = useState<'cash' | 'bank' | 'card' | 'online'>('cash');
  const [payType, setPayType] = useState<'payment' | 'advance' | 'refund'>('payment');

  // Integration Config State
  const [intProviderId, setIntProviderId] = useState('generic-ota-cm');
  const [intBaseUrl, setIntBaseUrl] = useState('');
  const [intApiKey, setIntApiKey] = useState('');
  const [intWebhookSecret, setIntWebhookSecret] = useState('');

  // Staff / API Key Form
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('reception');
  const [newStaffPass, setNewStaffPass] = useState('');
  const [resetPassMap, setResetPassMap] = useState<Record<number, string>>({});
  const [createdApiKey, setCreatedApiKey] = useState<string | null>(null);

  const notify = useCallback((msg: string) => {
    setBannerMsg(msg);
    setTimeout(() => setBannerMsg(null), 5000);
  }, []);

  const checkSession = useCallback(async () => {
    setAuthLoading(true);
    try {
      const status = await apiRequest<{ claimed: boolean; env_passcode_active: boolean }>('/api/v1/auth/status');
      setAuthStatus(status);
      if (getAuthToken()) {
        const me = await apiRequest<{ staff: StaffSession }>('/api/v1/auth/me');
        setStaff(me.staff);
      }
    } catch {
      setAuthToken(null);
      setStaff(null);
    } finally {
      setAuthLoading(false);
    }
  }, []);

  useEffect(() => {
    checkSession();
  }, [checkSession]);

  const loadModuleData = useCallback(
    async (mod: AdminModule) => {
      if (!staff) return;
      try {
        const [dash, rms, rts, rps, hSet] = await Promise.all([
          apiRequest<Record<string, unknown>>('/api/v1/admin/dashboard'),
          apiRequest<{ data: Record<string, unknown>[] }>('/api/v1/admin/rooms'),
          apiRequest<{ data: RoomType[] }>('/api/v1/room-types'),
          apiRequest<{ rate_plans?: RatePlan[] }>('/api/v1/rates'),
          apiRequest<HotelSettings>('/api/v1/hotel'),
        ]);
        setDashData(dash);
        setRooms(rms.data);
        setRoomTypes(rts.data);
        setRatePlans(rps.rate_plans || []);
        setHotelSettings(hSet);
        if (!hkRoomId && rms.data[0]) setHkRoomId(String(rms.data[0].id));

        if (mod === 'reservations' || mod === 'transfers' || mod === 'finance' || mod === 'frontdesk' || mod === 'restaurant' || mod === 'events' || mobileOpsMode) {
          const resList = await apiRequest<{ data: Record<string, unknown>[] }>(
            `/api/v1/admin/reservations?status=${encodeURIComponent(resFilter)}&q=${encodeURIComponent(resQuery)}`
          );
          setReservations(resList.data);
          if (resList.data.length > 0 && !payResId) {
            setPayResId(Number(resList.data[0].id));
          }
        }
        if (mod === 'reservations') {
          setCalendarData(await apiRequest('/api/v1/admin/reservations/calendar'));
        }
        if (mod === 'rates') {
          setRatesFull(await apiRequest('/api/v1/admin/rates/full'));
        }
        if (mod === 'housekeeping' || mobileOpsMode) {
          setHkData(await apiRequest('/api/v1/admin/housekeeping'));
        }
        if (mod === 'maintenance' || mobileOpsMode) {
          const m = await apiRequest<{ data: MaintenanceTicket[] }>('/api/v1/admin/maintenance');
          setMaintTickets(m.data);
        }
        if (mod === 'services' || mobileOpsMode) {
          const s = await apiRequest<{ data: GuestServiceRequest[] }>('/api/v1/admin/guest-services');
          setGuestServices(s.data);
        }
        if (mod === 'restaurant') {
          const m = await apiRequest<{ data: RestaurantMenuItem[] }>('/api/v1/restaurant/menu');
          setMenuItems(m.data);
        }
        if (mod === 'finance') {
          setFinance(await apiRequest('/api/v1/admin/finance'));
        }
        if (mod === 'cms') {
          const [mRes, sRes, vRes] = await Promise.all([
            apiRequest<{ data: RestaurantMenuItem[] }>('/api/v1/restaurant/menu'),
            apiRequest<{ data: SpaService[] }>('/api/v1/spa/services'),
            apiRequest<{ data: BanquetVenue[] }>('/api/v1/venues'),
          ]);
          setMenuItems(mRes.data || []);
          setSpaServices(sRes.data || []);
          setBanquetVenues(vRes.data || []);
        }
        if (mod === 'integrations') {
          setIntegrations(await apiRequest('/api/v1/admin/integrations'));
        }
        if (mod === 'staff') {
          if (staff.permissions.includes('staff:manage')) {
            const [sData, sessRes, rbacRes] = await Promise.all([
              apiRequest<{
                users: Record<string, unknown>[];
                audits: Record<string, unknown>[];
                api_keys: Record<string, unknown>[];
                notification_outbox: Record<string, unknown>[];
              }>('/api/v1/admin/staff'),
              apiRequest<{ data: Record<string, unknown>[] }>('/api/v1/admin/sessions'),
              apiRequest<{ all_permissions: string[]; roles: Record<string, string[]> }>('/api/v1/admin/rbac/permissions'),
            ]);
            setStaffMgmt(sData);
            setActiveSessions(sessRes.data);
            setRbacAllPerms(rbacRes.all_permissions || []);
            setRbacRoles(rbacRes.roles || {});
          }
        }
      } catch (err) {
        setBannerMsg(err instanceof Error ? err.message : 'Unable to load module data');
      }
    },
    [staff, resFilter, resQuery, payResId, hkRoomId, mobileOpsMode]
  );

  const loadNotifications = useCallback(async () => {
    if (!staff) return;
    try {
      const res = await apiRequest<{ data: StaffNotificationItem[]; unread_count: number }>(
        '/api/v1/admin/notifications?limit=40'
      );
      setNotifications(res.data || []);
      setUnreadNotifCount(res.unread_count || 0);
    } catch {
      // non-fatal poll failure
    }
  }, [staff]);

  useEffect(() => {
    if (!staff) return;
    void loadModuleData(activeMod);
    void loadNotifications();
    const timer = window.setInterval(() => {
      void loadNotifications();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [staff, activeMod, mobileOpsMode, loadModuleData, loadNotifications]);

  useEffect(() => {
    if (!staff) return;
    const allowed = ALL_MODULE_IDS.filter((id) => {
      if (id === 'api_checklist') return staff.role === 'super_admin';
      return hasClientPerm(staff, getModuleRequiredPerm(id, staff.role));
    });
    const fallback = allowed[0] || 'frontdesk';
    if (!allowed.includes(activeMod) && activeMod !== fallback) {
      setActiveMod(fallback);
    }
  }, [staff, activeMod]);

  const handleBootstrap = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string; staff: StaffSession }>('/api/v1/auth/bootstrap', {
        method: 'POST',
        body: JSON.stringify({ full_name: claimName, email: loginEmail, password: loginPassword }),
      });
      setAuthToken(res.token);
      setStaff(res.staff);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Setup failed');
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    try {
      const res = await apiRequest<{ token: string; staff: StaffSession }>('/api/v1/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: loginEmail || undefined, password: loginPassword }),
      });
      setAuthToken(res.token);
      setStaff(res.staff);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed');
    }
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/v1/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setStaff(null);
  };

  const doResAction = async (id: number, action: string, roomId?: number) => {
    try {
      await apiRequest(`/api/v1/admin/reservations/${id}/action`, {
        method: 'POST',
        body: JSON.stringify({ action, room_id: roomId }),
      });
      notify(`Reservation updated: ${action.replace('_', ' ')}`);
      await loadModuleData(activeMod);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Action failed');
    }
  };

  const resetWalkInForm = () => {
    setWiGuestId(null);
    setWiSelectedMatch(null);
    setWiGuestName('');
    setWiGuestEmail('');
    setWiGuestPhone('');
    setWiGuestCountry('Nepal');
    setWiPaid(0);
    setWiTxnRef('');
    setWiIdType('citizenship');
    setWiIdNumber('');
    setWiAddress('');
    setWiPreferences('');
    setWiSpecialReq('');
    setWiOpenKycAfter(false);
  };

  const prefillWalkInFromGuest = (g: GuestAutocompleteMatch) => {
    setWiGuestId(g.id);
    setWiSelectedMatch(g);
    setWiGuestName(g.full_name);
    setWiGuestEmail(g.email);
    setWiGuestPhone(g.phone);
    setWiGuestCountry(g.country || 'Nepal');
    setWiIdType((g.id_type as GuestIdType) || 'citizenship');
    setWiIdNumber(String(g.id_number || ''));
    setWiAddress(String(g.address || ''));
    setWiPreferences(String(g.preferences || ''));
    if (g.last_room_type) setWiRoomType(g.last_room_type);
  };

  const handleCreateWalkIn = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const todayIso = new Date().toISOString().slice(0, 10);
      const shouldConfirmOnly = wiOpenKycAfter || wiCheckIn !== todayIso;
      const created = await apiRequest<{ data: { id: number; reference: string } }>('/api/v1/admin/reservations', {
        method: 'POST',
        body: JSON.stringify({
          room_type_id: wiRoomType,
          rate_plan_id: wiRatePlan,
          check_in: wiCheckIn,
          check_out: wiCheckOut,
          adults: wiAdults,
          children: wiChildren,
          rooms_count: wiRoomsCount,
          guest_id: wiGuestId ?? undefined,
          guest_name: wiGuestName,
          guest_email: wiGuestEmail,
          guest_phone: wiGuestPhone,
          guest_country: wiGuestCountry || 'Nepal',
          guest_id_type: wiIdType,
          guest_id_number: wiIdNumber.trim(),
          guest_address: wiAddress.trim(),
          guest_preferences: wiPreferences.trim(),
          special_requests: wiSpecialReq.trim(),
          booking_source: 'front_desk',
          booking_type: wiSelectedMatch?.vip_status === 'corporate' ? 'corporate' : 'walk_in',
          payment_method: wiPayMethod,
          payment_txn_ref: wiTxnRef.trim(),
          initial_paid_npr: wiPaid,
          status_override: shouldConfirmOnly ? 'confirmed' : 'checked_in',
        }),
      });
      const openKyc = wiOpenKycAfter && created?.data?.id;
      setShowWalkIn(false);
      resetWalkInForm();
      notify(`Walk-in / manual reservation ${created?.data?.reference || ''} created.`);
      await loadModuleData(activeMod);
      if (openKyc) {
        setCheckInKycResId(Number(created.data.id));
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Creation failed');
    }
  };

  const openFolio = async (ref: string) => {
    try {
      const res = await apiRequest<{ data: Record<string, unknown>; payments: Record<string, unknown>[] }>(
        `/api/v1/bookings/${encodeURIComponent(ref)}`
      );
      setFolioData({ reservation: res.data, payments: res.payments });
      if (res.data?.id) {
        try {
          const full = await apiRequest<{ entries: FolioEntry[] }>(`/api/v1/admin/folio/${res.data.id}`);
          setFolioEntries(full.entries || []);
        } catch {
          setFolioEntries([]);
        }
      }
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to open folio');
    }
  };

  const exportCsv = () => {
    const rows = reservations.map((r) => [
      r.reference,
      r.guest_name,
      r.check_in,
      r.check_out,
      r.status,
      r.total_npr,
      r.paid_npr,
      r.payment_status,
    ]);
    const csv = ['Reference,Guest,CheckIn,CheckOut,Status,TotalNPR,PaidNPR,PaymentStatus', ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ananda-reservations-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  if (authLoading) {
    return <div className="min-h-screen flex items-center justify-center text-sm text-[#525C56]">Loading HMS Portal...</div>;
  }

  // First-Run Super Admin Claim OR Staff Login Gate
  if (!staff) {
    const showBootstrap = authStatus && !authStatus.claimed && !authStatus.env_passcode_active;
    return (
      <div className="min-h-screen bg-[#FAFAF7] flex items-center justify-center p-4">
        <div className="w-full max-w-md bg-white border border-[#E2E0D6] rounded-lg p-7 space-y-5">
          <div className="flex items-center justify-between">
            <img src="/ananda-logo.png" alt="Hotel Ananda Pashupati" className="h-10 w-auto object-contain" />
            <button type="button" onClick={onExitToPublic} className="text-xs text-[#1B6BB0] hover:underline cursor-pointer">
              ← Public Site
            </button>
          </div>
          <div>
            <p className="text-xs font-medium text-[#1B6BB0]">Hotel Ananda Pashupati · HMS Login</p>
            <h1 className="text-2xl font-semibold text-[#18201B] mt-1">
              {showBootstrap ? 'HMS Login — Initial SuperAdmin Setup' : 'HMS Login'}
            </h1>
            <p className="text-xs text-[#525C56] mt-1 leading-relaxed">
              {showBootstrap
                ? 'First-run setup: create your default SuperAdmin account (super_admin role). Once created, this setup locks automatically.'
                : 'Sign in with your SuperAdmin or Staff email & password.'}
            </p>
          </div>

          {authError && (
            <div className="p-3 rounded-md bg-red-50 border border-red-200 text-xs text-red-700">{authError}</div>
          )}

          <form onSubmit={showBootstrap ? handleBootstrap : handleLogin} className="space-y-3.5">
            {showBootstrap && (
              <div>
                <label className="block text-xs font-medium text-[#525C56] mb-1">Administrator Full Name</label>
                <input
                  type="text"
                  required
                  value={claimName}
                  onChange={(e) => setClaimName(e.target.value)}
                  placeholder="Super Admin"
                  className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
                />
              </div>
            )}
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">
                Staff / SuperAdmin Email {authStatus?.env_passcode_active ? '(Optional with Passcode)' : ''}
              </label>
              <input
                type="email"
                required={!authStatus?.env_passcode_active}
                value={loginEmail}
                onChange={(e) => setLoginEmail(e.target.value)}
                placeholder="superadmin@hotelanand.com"
                className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#525C56] mb-1">Password (min 8 chars)</label>
              <input
                type="password"
                required
                minLength={showBootstrap ? 8 : 1}
                value={loginPassword}
                onChange={(e) => setLoginPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full px-3 py-2 text-sm bg-[#FAFAF7] border border-[#E2E0D6] rounded-md"
              />
            </div>
            <button
              type="submit"
              className="w-full py-2.5 px-4 text-sm font-medium rounded-md bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer"
            >
              {showBootstrap ? 'Create SuperAdmin & Enter HMS' : 'HMS Login'}
            </button>
          </form>
        </div>
      </div>
    );
  }

  const metrics = (dashData?.metrics || {}) as Record<string, number>;
  const arrivals = (dashData?.arrivals_today || []) as Record<string, unknown>[];
  const departures = (dashData?.departures_today || []) as Record<string, unknown>[];
  const inHouse = (dashData?.in_house_guests || []) as Record<string, unknown>[];

  const allNavItems: { id: AdminModule; label: string; icon: React.ReactNode }[] = [
    { id: 'frontdesk', label: 'Front Desk', icon: <Activity className="w-4 h-4" /> },
    { id: 'reservations', label: 'Reservations', icon: <CalendarCheck className="w-4 h-4" /> },
    { id: 'transfers', label: 'Airport & Transfers', icon: <Plane className="w-4 h-4" /> },
    { id: 'rooms', label: 'Room Rack', icon: <BedDouble className="w-4 h-4" /> },
    { id: 'rates', label: 'Rates & Plans', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'housekeeping', label: 'Housekeeping', icon: <ClipboardList className="w-4 h-4" /> },
    { id: 'maintenance', label: 'Maintenance', icon: <Wrench className="w-4 h-4" /> },
    { id: 'wifi', label: 'Wi-Fi & Network', icon: <Wifi className="w-4 h-4" /> },
    { id: 'services', label: 'QR Services', icon: <Users className="w-4 h-4" /> },
    { id: 'guests', label: 'Guest CRM', icon: <Users className="w-4 h-4" /> },
    { id: 'reviews', label: 'Guest Reviews', icon: <Star className="w-4 h-4" /> },
    { id: 'restaurant', label: 'Parikar POS & Menu', icon: <Utensils className="w-4 h-4" /> },
    { id: 'kitchen', label: 'Kitchen KDS & Delivery', icon: <ChefHat className="w-4 h-4" /> },
    { id: 'events', label: 'Spa, Yoga & Banquet', icon: <Building2 className="w-4 h-4" /> },
    { id: 'finance', label: 'Finance Ledger', icon: <CreditCard className="w-4 h-4" /> },
    { id: 'reports', label: 'Reports & KPIs', icon: <BarChart3 className="w-4 h-4" /> },
    { id: 'automation', label: 'Automation & Audit', icon: <Bot className="w-4 h-4" /> },
    { id: 'cms', label: 'Visual CMS & Media', icon: <FileText className="w-4 h-4" /> },
    { id: 'emails', label: 'Email & Resend', icon: <Mail className="w-4 h-4" /> },
    { id: 'integrations', label: 'Integrations', icon: <RefreshCw className="w-4 h-4" /> },
    { id: 'staff', label: 'Staff & RBAC', icon: <Shield className="w-4 h-4" /> },
    { id: 'api_checklist', label: 'API & Owner Review', icon: <KeyRound className="w-4 h-4" /> },
  ];

  const permittedNavItems = allNavItems.filter((item) => {
    if (item.id === 'api_checklist') {
      return staff?.role === 'super_admin';
    }
    return hasClientPerm(staff, getModuleRequiredPerm(item.id, staff?.role));
  });
  const navItems = permittedNavItems.length > 0 ? permittedNavItems : [allNavItems[0]];

  const canFrontDesk = hasClientPerm(staff, 'frontdesk:write');
  const canWalkIn = hasClientPerm(staff, ['reservations:write', 'frontdesk:write']);
  const canFinanceWrite = hasClientPerm(staff, 'finance:write');
  const canAutomationRun = hasClientPerm(staff, 'reservations:write');

  const calDates: string[] = [];
  if (calendarData?.from) {
    const startMs = new Date(`${calendarData.from}T00:00:00Z`).getTime();
    for (let i = 0; i < 14; i += 1) {
      calDates.push(new Date(startMs + i * 86400000).toISOString().slice(0, 10));
    }
  }

  return (
    <div className="min-h-screen bg-[#FAFAF7] flex flex-col lg:flex-row">
      {/* 260px Sidebar */}
      {!mobileOpsMode && (
        <aside className="lg:w-[260px] shrink-0 bg-white border-b lg:border-b-0 lg:border-r border-[#E2E0D6] flex flex-col justify-between">
          <div>
            <div className="p-4 border-b border-[#E2E0D6] flex items-center justify-between">
              <img src="/ananda-logo.png" alt="Hotel Ananda Pashupati" className="h-8 w-auto object-contain" />
              <button type="button" onClick={onExitToPublic} className="text-xs text-[#1B6BB0] hover:underline cursor-pointer">
                Public Site
              </button>
            </div>
            <nav className="p-2 grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-1 gap-1">
              {navItems.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveMod(item.id)}
                  className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                    activeMod === item.id
                      ? 'bg-[#EEF7EE] text-[#257521]'
                      : 'text-[#525C56] hover:bg-[#F3F1EA] hover:text-[#18201B]'
                  }`}
                >
                  {item.icon}
                  <span>{item.label}</span>
                </button>
              ))}
            </nav>
          </div>

          <div className="p-4 border-t border-[#E2E0D6] text-xs space-y-2">
            <div className="font-medium text-[#18201B] truncate">{staff.full_name}</div>
            <div className="text-[#525C56] font-mono">{staff.role}</div>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex items-center gap-1.5 text-red-700 hover:underline cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </aside>
      )}

      {/* Main Content */}
      <main className="flex-1 min-w-0">
        <header className="bg-white border-b border-[#E2E0D6] px-6 py-3.5 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3 text-xs text-[#525C56]">
            {mobileOpsMode && (
              <img src="/ananda-logo.png" alt="Hotel Ananda Pashupati" className="h-7 w-auto object-contain" />
            )}
            <span>
              Hotel Ananda Pashupati <span aria-hidden="true">/</span>{' '}
              <span className="font-semibold text-[#18201B] capitalize">
                {mobileOpsMode ? 'Staff Mobile Ops' : activeMod.replace('_', ' ')}
              </span>
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2 relative">
            <button
              type="button"
              onClick={() => setNotifDrawerOpen((v) => !v)}
              className="relative inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#E2E0D6] text-[#18201B] hover:bg-[#F3F1EA] cursor-pointer"
            >
              <Bell className="w-3.5 h-3.5" />
              <span>Alerts</span>
              {unreadNotifCount > 0 && (
                <span className="px-1.5 py-0.5 rounded bg-[#EA580C] text-white font-mono text-[10px] font-bold">
                  {unreadNotifCount}
                </span>
              )}
            </button>

            {notifDrawerOpen && (
              <div className="absolute right-0 top-full mt-2 w-96 max-w-[92vw] bg-white border border-[#E2E0D6] rounded-xl shadow-xl z-50 overflow-hidden">
                <div className="px-4 py-3 border-b border-[#E2E0D6] flex items-center justify-between bg-[#FAFAF7]">
                  <div>
                    <div className="text-xs font-semibold text-[#18201B]">Live Operations Alerts</div>
                    <div className="text-[11px] text-[#525C56]">{unreadNotifCount} unread events</div>
                  </div>
                  <button
                    type="button"
                    onClick={async () => {
                      const res = await apiRequest<{ data: StaffNotificationItem[]; unread_count: number }>(
                        '/api/v1/admin/notifications/read',
                        { method: 'POST', body: JSON.stringify({ mark_all: true }) }
                      );
                      setNotifications(res.data || []);
                      setUnreadNotifCount(res.unread_count || 0);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] text-[#1B6BB0] hover:underline cursor-pointer"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    Mark All Read
                  </button>
                </div>
                <div className="max-h-96 overflow-y-auto divide-y divide-[#E2E0D6]">
                  {notifications.length === 0 ? (
                    <div className="p-4 text-xs text-[#525C56]">No operational alerts recorded yet.</div>
                  ) : (
                    notifications.map((n) => (
                      <button
                        key={n.id}
                        type="button"
                        onClick={async () => {
                          if (!n.is_read) {
                            const res = await apiRequest<{ data: StaffNotificationItem[]; unread_count: number }>(
                              '/api/v1/admin/notifications/read',
                              { method: 'POST', body: JSON.stringify({ id: n.id }) }
                            );
                            setNotifications(res.data || []);
                            setUnreadNotifCount(res.unread_count || 0);
                          }
                          const target = n.target_module as AdminModule;
                          if (navItems.some((item) => item.id === target)) {
                            setMobileOpsMode(false);
                            setActiveMod(target);
                          }
                          setNotifDrawerOpen(false);
                        }}
                        className={`w-full text-left p-3 hover:bg-[#FAFAF7] transition-colors cursor-pointer ${
                          !n.is_read ? 'bg-[#FFFDF6]' : 'bg-white'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-[11px]">
                          <span
                            className={`px-1.5 py-0.5 rounded font-mono uppercase ${
                              n.severity === 'critical' || n.severity === 'high'
                                ? 'bg-amber-100 text-amber-900'
                                : 'bg-[#F3F1EA] text-[#525C56]'
                            }`}
                          >
                            {n.category}
                          </span>
                          <span className="text-[#525C56] font-mono">{String(n.created_at).slice(11, 16)}</span>
                        </div>
                        <div className="text-xs font-semibold text-[#18201B] mt-1">{n.title}</div>
                        <div className="text-[11px] text-[#525C56] mt-0.5">{n.message}</div>
                      </button>
                    ))
                  )}
                </div>
              </div>
            )}

            <button
              type="button"
              onClick={() => setMobileOpsMode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 cursor-pointer ${
                mobileOpsMode
                  ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]'
                  : 'border-[#E2E0D6] text-[#18201B] hover:bg-[#F3F1EA]'
              }`}
            >
              <Smartphone className="w-3.5 h-3.5" />
              {mobileOpsMode ? 'Exit Mobile Ops' : 'Staff Mobile Ops'}
            </button>
            {canWalkIn && (
              <button
                type="button"
                onClick={() => setShowWalkIn(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium rounded-md bg-[#38A333] text-white hover:bg-[#257521] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Walk-In Booking
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                void loadModuleData(activeMod);
                void loadNotifications();
              }}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
            >
              Refresh
            </button>
          </div>
        </header>

        <div className="p-6 space-y-6 max-w-7xl">
          {bannerMsg && (
            <div className="p-3 rounded-md bg-[#EEF7EE] border border-[#38A333]/30 text-xs text-[#257521] font-medium">
              {bannerMsg}
            </div>
          )}

          {/* STAFF MOBILE OPS MODE */}
          {mobileOpsMode && (
            <StaffMobileOps
              staff={staff}
              onNotify={notify}
              onOpenFolio={openFolio}
              onOpenWalkIn={() => setShowWalkIn(true)}
              onOpenCheckInKyc={(resId) => setCheckInKycResId(resId)}
              onDoResAction={doResAction}
              onRefreshParent={() => {
                void loadModuleData(activeMod);
                onRefreshPublicData();
              }}
            />
          )}

          {/* CHECK-IN KYC & ID SCAN MODAL */}
          {checkInKycResId !== null && (
            <CheckInKycModal
              reservationId={checkInKycResId}
              hotelSettings={hotelSettings}
              onClose={() => setCheckInKycResId(null)}
              onNotify={notify}
              onCheckedIn={() => {
                void loadModuleData(activeMod);
                onRefreshPublicData();
              }}
            />
          )}

          {/* UNIFIED RESERVATION DETAIL DRAWER */}
          {detailResId !== null && (
            <ReservationDetailDrawer
              reservationId={detailResId}
              onClose={() => setDetailResId(null)}
              onNotify={notify}
              onOpenCheckInKyc={(resId) => setCheckInKycResId(resId)}
              onOpenFolio={openFolio}
              onOpenModifyStay={(r) => {
                setModStayRes(r);
                setModCheckOut(String(r.check_out));
                setModCustomTotal(Number(r.total_npr));
                setModNotes(String(r.internal_notes || ''));
              }}
              onDoResAction={doResAction}
              onRefreshParent={() => {
                void loadModuleData(activeMod);
                onRefreshPublicData();
              }}
            />
          )}

          {/* Upgraded Walk-In Reservation Modal */}
          {showWalkIn && (
            <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 overflow-y-auto">
              <form onSubmit={handleCreateWalkIn} className="w-full max-w-2xl bg-white border border-[#E2E0D6] rounded-xl p-6 space-y-4 my-4 max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
                  <div>
                    <h3 className="text-lg font-semibold text-[#18201B]">Create Walk-In / Manual Reservation</h3>
                    <div className="text-xs text-[#525C56]">Search returning guests by Name, Phone, Email, or ID Number to auto-fill KYC &amp; VIP status</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowWalkIn(false);
                      resetWalkInForm();
                    }}
                    className="text-xs px-2.5 py-1 border border-[#E2E0D6] rounded text-[#525C56] cursor-pointer"
                  >
                    Close
                  </button>
                </div>

                {wiSelectedMatch && (
                  <div className="p-3 rounded-lg bg-[#EDF4FA] border border-[#1B6BB0]/30 text-xs flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>Returning Guest Linked:</strong>
                      <LoyaltyBadge tier={wiSelectedMatch.vip_status} stays={wiSelectedMatch.total_stays} />
                      <span className="font-mono text-[#525C56]">
                        Spend NPR {Number(wiSelectedMatch.lifetime_spend_npr || 0).toLocaleString()}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setWiGuestId(null);
                        setWiSelectedMatch(null);
                      }}
                      className="text-[#1B6BB0] hover:underline cursor-pointer"
                    >
                      Unlink
                    </button>
                  </div>
                )}

                <div className="grid sm:grid-cols-2 gap-3 text-xs">
                  <div className="sm:col-span-2">
                    <label className="block text-[#525C56] mb-1">Guest Name (Live Search Returning / VIP Guests) *</label>
                    <GuestAutocompleteInput
                      value={wiGuestName}
                      onChange={(val) => {
                        setWiGuestName(val);
                        if (wiGuestId) setWiGuestId(null);
                      }}
                      onSelectGuest={prefillWalkInFromGuest}
                    />
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Email *</label>
                    <input type="email" required value={wiGuestEmail} onChange={(e) => setWiGuestEmail(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md text-sm" />
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Phone *</label>
                    <input type="tel" required value={wiGuestPhone} onChange={(e) => setWiGuestPhone(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md text-sm font-mono" />
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Nationality / Country</label>
                    <input type="text" value={wiGuestCountry} onChange={(e) => setWiGuestCountry(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md text-sm" />
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Room Category</label>
                    <select value={wiRoomType} onChange={(e) => setWiRoomType(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md text-sm bg-white">
                      {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name.en} (NPR {rt.base_rate_npr})</option>)}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Rate Plan</label>
                    <select value={wiRatePlan} onChange={(e) => setWiRatePlan(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md text-sm bg-white">
                      {ratePlans.length > 0
                        ? ratePlans.map((rp) => <option key={rp.id} value={rp.id}>{rp.name.en} ({rp.multiplier}x{rp.flat_addon_npr ? ` + NPR ${rp.flat_addon_npr}` : ''})</option>)
                        : <option value="room-only">Room Only</option>}
                    </select>
                  </div>
                  <div className="grid grid-cols-3 gap-2">
                    <div>
                      <label className="block text-[#525C56] mb-1">Adults</label>
                      <input type="number" min={1} max={20} value={wiAdults} onChange={(e) => setWiAdults(Number(e.target.value))} className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded-md font-mono" />
                    </div>
                    <div>
                      <label className="block text-[#525C56] mb-1">Children</label>
                      <input type="number" min={0} max={20} value={wiChildren} onChange={(e) => setWiChildren(Number(e.target.value))} className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded-md font-mono" />
                    </div>
                    <div>
                      <label className="block text-[#525C56] mb-1">Rooms</label>
                      <input type="number" min={1} max={10} value={wiRoomsCount} onChange={(e) => setWiRoomsCount(Number(e.target.value))} className="w-full px-2.5 py-2 border border-[#E2E0D6] rounded-md font-mono" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Arrival</label>
                    <input type="date" value={wiCheckIn} onChange={(e) => setWiCheckIn(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md text-sm" />
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Departure</label>
                    <input type="date" value={wiCheckOut} onChange={(e) => setWiCheckOut(e.target.value)} className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md text-sm" />
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">ID Type &amp; Number (Quick KYC)</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <select value={wiIdType} onChange={(e) => setWiIdType(e.target.value as GuestIdType)} className="px-2 py-2 border border-[#E2E0D6] rounded-md bg-white">
                        <option value="citizenship">Citizenship</option>
                        <option value="passport">Passport</option>
                        <option value="national_id">National ID</option>
                        <option value="driving_license">License</option>
                      </select>
                      <input value={wiIdNumber} onChange={(e) => setWiIdNumber(e.target.value)} placeholder="ID Number" className="px-2.5 py-2 border border-[#E2E0D6] rounded-md font-mono" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Home Address</label>
                    <input value={wiAddress} onChange={(e) => setWiAddress(e.target.value)} placeholder="City / Street" className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md" />
                  </div>

                  <div>
                    <label className="block text-[#525C56] mb-1">Advance Collected (NPR) &amp; Method</label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <input type="number" min={0} value={wiPaid} onChange={(e) => setWiPaid(Number(e.target.value))} className="px-2.5 py-2 border border-[#E2E0D6] rounded-md font-mono" />
                      <select value={wiPayMethod} onChange={(e) => setWiPayMethod(e.target.value as typeof wiPayMethod)} className="px-2 py-2 border border-[#E2E0D6] rounded-md bg-white">
                        <option value="cash">Cash</option>
                        <option value="online">Nepal QR</option>
                        <option value="card">Card</option>
                        <option value="bank">Bank</option>
                        <option value="pay_at_hotel">Pay Later</option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">QR / Card Reference (Optional)</label>
                    <input value={wiTxnRef} onChange={(e) => setWiTxnRef(e.target.value)} placeholder="Txn ref #" className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md font-mono" />
                  </div>

                  <div>
                    <label className="block text-[#525C56] mb-1">Guest Preferences</label>
                    <input value={wiPreferences} onChange={(e) => setWiPreferences(e.target.value)} placeholder="Satvik / floor pref..." className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md" />
                  </div>
                  <div>
                    <label className="block text-[#525C56] mb-1">Special Requests</label>
                    <input value={wiSpecialReq} onChange={(e) => setWiSpecialReq(e.target.value)} placeholder="Extra bed / airport pickup..." className="w-full px-3 py-2 border border-[#E2E0D6] rounded-md" />
                  </div>
                </div>

                <label className="flex items-center gap-2 text-xs text-[#18201B] cursor-pointer">
                  <input type="checkbox" checked={wiOpenKycAfter} onChange={(e) => setWiOpenKycAfter(e.target.checked)} />
                  Open Full Check-In KYC Photo Capture &amp; Printable Registration Card (GRC) right after saving
                </label>

                <button type="submit" className="w-full py-2.5 text-sm font-medium rounded-md bg-[#38A333] text-white hover:bg-[#257521] cursor-pointer">
                  Confirm &amp; Allocate Room
                </button>
              </form>
            </div>
          )}

          {/* Modify Stay Modal */}
          {modStayRes && (
            <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
              <div className="w-full max-w-lg bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4 text-xs">
                <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
                  <h3 className="text-base font-semibold text-[#18201B]">Modify Stay — {String(modStayRes.reference)}</h3>
                  <button type="button" onClick={() => setModStayRes(null)} className="text-[#525C56] cursor-pointer">Close</button>
                </div>

                <div className="space-y-3">
                  <div className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded space-y-2">
                    <div className="font-semibold">Extend / Shorten Departure Date (Current In: {String(modStayRes.check_in)})</div>
                    <div className="flex gap-2">
                      <input type="date" value={modCheckOut} onChange={(e) => setModCheckOut(e.target.value)} className="flex-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white" />
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await apiRequest(`/api/v1/admin/reservations/${modStayRes.id}/modify-stay`, {
                              method: 'POST',
                              body: JSON.stringify({ action: modCheckOut > String(modStayRes.check_out) ? 'extend_stay' : 'shorten_stay', new_check_out: modCheckOut }),
                            });
                            notify('Departure date & folio recalculated.');
                            setModStayRes(null);
                            loadModuleData(activeMod);
                          } catch (err) {
                            notify(err instanceof Error ? err.message : 'Unable to change dates');
                          }
                        }}
                        className="px-3 py-1.5 rounded bg-[#38A333] text-white cursor-pointer"
                      >
                        Update Dates
                      </button>
                    </div>
                  </div>

                  <div className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded space-y-2">
                    <div className="font-semibold">Early Check-In / Late Check-Out Fee (NPR)</div>
                    <div className="flex gap-2">
                      <input type="number" min={0} value={modFee} onChange={(e) => setModFee(Number(e.target.value))} className="w-28 px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono" />
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/reservations/${modStayRes.id}/modify-stay`, {
                            method: 'POST',
                            body: JSON.stringify({ action: 'early_check_in', fee_npr: modFee }),
                          });
                          notify('Early check-in recorded.');
                          setModStayRes(null);
                          loadModuleData(activeMod);
                        }}
                        className="px-3 py-1.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
                      >
                        + Early Check-In
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/reservations/${modStayRes.id}/modify-stay`, {
                            method: 'POST',
                            body: JSON.stringify({ action: 'late_check_out', fee_npr: modFee }),
                          });
                          notify('Late check-out recorded.');
                          setModStayRes(null);
                          loadModuleData(activeMod);
                        }}
                        className="px-3 py-1.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
                      >
                        + Late Check-Out
                      </button>
                    </div>
                  </div>

                  <div className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded space-y-2">
                    <div className="font-semibold">Custom Folio Total Adjustment (NPR)</div>
                    <div className="flex gap-2">
                      <input type="number" min={0} value={modCustomTotal} onChange={(e) => setModCustomTotal(Number(e.target.value))} className="flex-1 px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white font-mono" />
                      <button
                        type="button"
                        onClick={async () => {
                          await apiRequest(`/api/v1/admin/reservations/${modStayRes.id}/modify-stay`, {
                            method: 'POST',
                            body: JSON.stringify({ action: 'adjust_rate', custom_total_npr: modCustomTotal }),
                          });
                          notify('Folio total adjusted.');
                          setModStayRes(null);
                          loadModuleData(activeMod);
                        }}
                        className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white cursor-pointer"
                      >
                        Adjust Rate
                      </button>
                    </div>
                  </div>

                  <div className="p-3 bg-[#FAFAF7] border border-[#E2E0D6] rounded space-y-2">
                    <div className="font-semibold">Internal Staff Notes</div>
                    <textarea rows={2} value={modNotes} onChange={(e) => setModNotes(e.target.value)} className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-white" />
                    <button
                      type="button"
                      onClick={async () => {
                        await apiRequest(`/api/v1/admin/reservations/${modStayRes.id}/modify-stay`, {
                          method: 'POST',
                          body: JSON.stringify({ action: 'update_notes', internal_notes: modNotes }),
                        });
                        notify('Internal notes saved.');
                        setModStayRes(null);
                        loadModuleData(activeMod);
                      }}
                      className="px-3 py-1.5 rounded border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer"
                    >
                      Save Notes
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Printable Guest Folio / Immutable Ledger Modal */}
          {folioData && (
            <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4">
              <div className="w-full max-w-2xl bg-white border border-[#E2E0D6] rounded-lg p-6 space-y-4 text-xs max-h-[90vh] overflow-y-auto">
                <div className="flex items-center justify-between border-b border-[#E2E0D6] pb-3">
                  <div className="flex items-center gap-3">
                    <img src="/ananda-logo.png" alt="Hotel Ananda Pashupati" className="h-8 w-auto" />
                    <div>
                      <div className="font-semibold text-sm text-[#18201B]">Immutable Guest Stay Folio &amp; Invoice</div>
                      <div className="text-[#525C56]">Tilganga-08, Pashupatinath Area, Kathmandu</div>
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 px-3 py-1.5 rounded bg-[#1B6BB0] text-white cursor-pointer">
                      <Printer className="w-3.5 h-3.5" />
                      Print Folio
                    </button>
                    <button type="button" onClick={() => setFolioData(null)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded cursor-pointer">Close</button>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-3 bg-[#FAFAF7] p-3 rounded border border-[#E2E0D6] tabular-nums">
                  <div><span className="text-[#525C56]">Reference:</span> <strong className="font-mono">{String(folioData.reservation.reference)}</strong></div>
                  <div><span className="text-[#525C56]">Guest:</span> <strong>{String(folioData.reservation.guest_name)}</strong></div>
                  <div><span className="text-[#525C56]">Room:</span> {String(folioData.reservation.assigned_room_number || 'Unassigned')}</div>
                  <div><span className="text-[#525C56]">Dates:</span> {String(folioData.reservation.check_in)} → {String(folioData.reservation.check_out)} ({String(folioData.reservation.nights)} nights)</div>
                  {invoiceCompanyName && (
                    <div><span className="text-[#525C56]">Company / Bill To:</span> <strong>{invoiceCompanyName}</strong></div>
                  )}
                  {invoicePanVat && (
                    <div><span className="text-[#525C56]">PAN / VAT #:</span> <strong className="font-mono">{invoicePanVat}</strong></div>
                  )}
                </div>

                {/* Split Folio Filter & Corporate PAN/VAT Controls */}
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FAFAF7] p-2.5 rounded border border-[#E2E0D6] print:hidden">
                  <div className="flex items-center gap-1">
                    {(['ALL', 'A', 'B'] as const).map((b) => (
                      <button
                        key={b}
                        type="button"
                        onClick={() => setFolioBucketFilter(b)}
                        className={`px-2.5 py-1 rounded text-[11px] font-medium cursor-pointer ${
                          folioBucketFilter === b ? 'bg-[#18201B] text-white' : 'bg-white border border-[#E2E0D6] text-[#525C56]'
                        }`}
                      >
                        {b === 'ALL' ? 'Combined Folio' : b === 'A' ? 'Folio A (Company / Room)' : 'Folio B (Guest Extras)'}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      value={invoiceCompanyName}
                      onChange={(e) => setInvoiceCompanyName(e.target.value)}
                      placeholder="Corporate Bill-To (Optional)"
                      className="px-2 py-1 border border-[#E2E0D6] rounded bg-white text-[11px]"
                    />
                    <input
                      type="text"
                      value={invoicePanVat}
                      onChange={(e) => setInvoicePanVat(e.target.value)}
                      placeholder="Guest PAN/VAT #"
                      className="w-28 px-2 py-1 border border-[#E2E0D6] rounded bg-white font-mono text-[11px]"
                    />
                  </div>
                </div>

                {(() => {
                  const getBucket = (fe: FolioEntry) =>
                    fe.folio_bucket || (['restaurant', 'spa', 'extra'].includes(fe.entry_type) ? 'B' : 'A');
                  const visibleEntries = folioEntries.filter((fe) =>
                    folioBucketFilter === 'ALL' ? true : getBucket(fe) === folioBucketFilter
                  );
                  const splitTotal = visibleEntries.reduce((sum, fe) => sum + Number(fe.amount_npr || 0), 0);

                  return (
                    <>
                      <div className="divide-y divide-[#E2E0D6] tabular-nums">
                        <div className="py-2 flex justify-between"><span>Room Subtotal</span><span className="font-mono">NPR {Number(folioData.reservation.subtotal_npr).toLocaleString()}</span></div>
                        <div className="py-2 flex justify-between"><span>Discount</span><span className="font-mono">-NPR {Number(folioData.reservation.discount_npr).toLocaleString()}</span></div>
                        <div className="py-2 flex justify-between"><span>Extras (Dining / Spa / Events / Adjustments)</span><span className="font-mono">NPR {Number(folioData.reservation.extras_npr).toLocaleString()}</span></div>
                        <div className="py-2 flex justify-between"><span>Service Charge</span><span className="font-mono">NPR {Number(folioData.reservation.service_charge_npr).toLocaleString()}</span></div>
                        <div className="py-2 flex justify-between"><span>Taxes</span><span className="font-mono">NPR {Number(folioData.reservation.tax_npr).toLocaleString()}</span></div>
                        <div className="py-2.5 flex justify-between font-semibold text-sm"><span>Total Folio</span><span className="font-mono">NPR {Number(folioData.reservation.total_npr).toLocaleString()}</span></div>
                        <div className="py-2 flex justify-between text-[#257521]"><span>Paid to Date</span><span className="font-mono">NPR {Number(folioData.reservation.paid_npr).toLocaleString()}</span></div>
                        <div className="py-2 flex justify-between font-semibold"><span>Balance Due</span><span className="font-mono">NPR {(Number(folioData.reservation.total_npr) - Number(folioData.reservation.paid_npr)).toLocaleString()}</span></div>
                      </div>
                      {folioEntries.length > 0 && (
                        <div className="pt-2 border-t border-[#E2E0D6] space-y-1.5">
                          <div className="flex items-center justify-between font-semibold text-[#18201B]">
                            <span>
                              Append-Only Ledger ({visibleEntries.length}
                              {folioBucketFilter !== 'ALL' ? ` in Folio ${folioBucketFilter}` : ''})
                            </span>
                            {folioBucketFilter !== 'ALL' && (
                              <span className="font-mono text-[#1B6BB0]">
                                Folio {folioBucketFilter} Net: NPR {splitTotal.toLocaleString()}
                              </span>
                            )}
                          </div>
                          <div className="max-h-40 overflow-y-auto divide-y divide-[#E2E0D6] font-mono text-[11px]">
                            {visibleEntries.map((fe) => {
                              const bucket = getBucket(fe);
                              return (
                                <div key={fe.id} className="py-1 flex items-center justify-between gap-2">
                                  <div className="flex items-center gap-1.5 min-w-0">
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        const nextB = bucket === 'A' ? 'B' : 'A';
                                        try {
                                          await apiRequest(`/api/v1/admin/folio/entries/${fe.id}/bucket`, {
                                            method: 'PATCH',
                                            body: JSON.stringify({ folio_bucket: nextB }),
                                          });
                                          notify(`Moved folio entry #${fe.id} to Folio ${nextB}.`);
                                          await openFolio(String(folioData.reservation.reference));
                                        } catch (err) {
                                          notify(err instanceof Error ? err.message : 'Unable to switch folio bucket');
                                        }
                                      }}
                                      title="Click to split between Folio A and Folio B"
                                      className={`px-1.5 py-0.2 rounded text-[10px] font-bold shrink-0 cursor-pointer print:border-none ${
                                        bucket === 'A'
                                          ? 'bg-[#EDF4FA] text-[#1B6BB0] border border-[#1B6BB0]/30'
                                          : 'bg-amber-50 text-amber-800 border border-amber-300'
                                      }`}
                                    >
                                      {bucket}
                                    </button>
                                    <span className="truncate">#{fe.id} [{fe.entry_type}] {fe.description}</span>
                                  </div>
                                  <span className={fe.amount_npr < 0 ? 'text-red-700 font-semibold shrink-0' : 'text-[#18201B] shrink-0'}>
                                    {fe.amount_npr >= 0 ? '+' : ''}NPR {fe.amount_npr.toLocaleString()}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      )}
                    </>
                  );
                })()}
                {folioData.payments.length > 0 && (
                  <div className="pt-2 border-t border-[#E2E0D6]">
                    <div className="font-semibold mb-1.5">Recorded Payments</div>
                    {folioData.payments.map((p) => (
                      <div key={String(p.id)} className="flex justify-between font-mono text-[#525C56] py-0.5">
                        <span>{String(p.invoice_number)} ({String(p.method)})</span>
                        <span>NPR {Number(p.amount_npr).toLocaleString()}</span>
                      </div>
                    ))}
                  </div>
                )}
                {staff.permissions.includes('finance:write') && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiRequest(`/api/v1/admin/folio/${folioData.reservation.id}/adjust`, {
                          method: 'POST',
                          body: JSON.stringify({
                            entry_type: adjType,
                            description: adjDesc,
                            amount_npr: adjAmt,
                            folio_bucket: folioBucketFilter === 'A' ? 'A' : 'B',
                          }),
                        });
                        setAdjDesc('');
                        notify('Immutable folio adjustment recorded.');
                        await openFolio(String(folioData.reservation.reference));
                        loadModuleData(activeMod);
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Folio adjustment failed');
                      }
                    }}
                    className="pt-3 border-t border-[#E2E0D6] grid sm:grid-cols-12 gap-2 items-center print:hidden"
                  >
                    <select value={adjType} onChange={(e) => setAdjType(e.target.value as typeof adjType)} className="sm:col-span-3 px-2 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]">
                      <option value="extra">Extra Charge</option>
                      <option value="adjustment">Adjustment</option>
                      <option value="reversal">Reversal (Negative)</option>
                    </select>
                    <input required value={adjDesc} onChange={(e) => setAdjDesc(e.target.value)} placeholder="Description (e.g. Airport transfer / discount)" className="sm:col-span-5 px-2 py-1.5 border border-[#E2E0D6] rounded" />
                    <input type="number" required value={adjAmt} onChange={(e) => setAdjAmt(Number(e.target.value))} className="sm:col-span-2 px-2 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                    <button type="submit" className="sm:col-span-2 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer">
                      Post Entry
                    </button>
                  </form>
                )}
              </div>
            </div>
          )}

          {/* STANDARD DESKTOP MODULES */}
          {!mobileOpsMode && (
            <>
              {/* 1. FRONT DESK COMMAND CENTER */}
              {activeMod === 'frontdesk' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-4">
                    {[
                      { label: 'Occupancy', value: `${metrics.occupancy_percent ?? 0}%`, sub: `${metrics.occupied_rooms ?? 0} / ${metrics.total_rooms ?? 0} rooms`, target: 'rooms' as AdminModule },
                      { label: 'Available / Ready', value: String(metrics.available_rooms ?? 0), sub: `${metrics.maintenance_rooms ?? 0} maint · ${metrics.unassigned_reservations ?? 0} unassigned`, target: 'rooms' as AdminModule },
                      { label: 'Outstanding Balance', value: `NPR ${(metrics.outstanding_npr ?? 0).toLocaleString()}`, sub: `Collected NPR ${(metrics.total_collected_npr ?? 0).toLocaleString()}`, target: 'finance' as AdminModule },
                      { label: 'Open Requests & Tasks', value: String((metrics.open_guest_requests ?? 0) + (metrics.open_housekeeping_tasks ?? 0)), sub: `${metrics.open_guest_requests ?? 0} QR · ${metrics.open_housekeeping_tasks ?? 0} HK`, target: 'services' as AdminModule },
                      { label: 'Guest Reputation', value: `${Number(metrics.average_rating ?? 5).toFixed(1)}★`, sub: `${metrics.pending_reviews_count ?? 0} pending moderation`, target: 'reviews' as AdminModule },
                      { label: 'Automation & Leads', value: `${metrics.automation_enabled_count ?? 9} Rules`, sub: `${metrics.open_inquiries_count ?? 0} open inquiries`, target: 'automation' as AdminModule },
                    ].map((kpi) => (
                      <button
                        key={kpi.label}
                        type="button"
                        onClick={() => setActiveMod(kpi.target)}
                        className="text-left bg-white border border-[#E2E0D6] rounded-lg p-4 hover:border-[#1B6BB0] transition-colors cursor-pointer"
                      >
                        <div className="text-xs text-[#525C56]">{kpi.label}</div>
                        <div className="text-xl font-semibold font-mono tabular-nums text-[#18201B] mt-1">{kpi.value}</div>
                        <div className="text-[11px] text-[#525C56] mt-1 tabular-nums">{kpi.sub}</div>
                      </button>
                    ))}
                  </div>

                  {/* Action Bar for Quick Operational Sweeps */}
                  <div className="bg-white border border-[#E2E0D6] rounded-lg px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex flex-wrap items-center gap-3 text-[#525C56]">
                      <span className="font-semibold text-[#18201B]">Live Automation:</span>
                      <span>{(dashData?.last_night_audit as Record<string, unknown> | null)?.audit_date ? `Last Night Audit: ${(dashData?.last_night_audit as Record<string, unknown>).audit_date}` : 'Night Audit ready to close today'}</span>
                      <span>·</span>
                      <span>ADR: <strong className="font-mono text-[#18201B]">NPR {(metrics.adr_npr ?? 0).toLocaleString()}</strong></span>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {canAutomationRun && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const out = await apiRequest<{ summary: string }>('/api/v1/admin/automation/rules/auto_assign_arrivals/run', { method: 'POST' });
                              notify(out.summary);
                              loadModuleData('frontdesk');
                            } catch (err) {
                              notify(err instanceof Error ? err.message : 'Auto-assign failed');
                            }
                          }}
                          className="px-3 py-1.5 rounded border border-[#1B6BB0]/30 bg-[#EDF4FA] text-[#1B6BB0] font-medium hover:bg-[#1B6BB0] hover:text-white cursor-pointer"
                        >
                          Auto-Assign Clean Rooms
                        </button>
                      )}
                      {navItems.some((item) => item.id === 'automation') && (
                        <button
                          type="button"
                          onClick={() => setActiveMod('automation')}
                          className="px-3 py-1.5 rounded bg-[#18201B] text-white font-medium hover:bg-black cursor-pointer"
                        >
                          Open Automation &amp; Night Audit →
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid lg:grid-cols-3 gap-6">
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
                      <h2 className="text-lg font-semibold text-[#18201B]">Today’s Arrivals ({arrivals.length})</h2>
                      {arrivals.length === 0 ? <p className="text-xs text-[#525C56]">No pending arrivals for today.</p> : arrivals.map((a) => {
                        const cleanMatchingRooms = rooms.filter(
                          (rm) => !rm.is_blocked && ['available', 'inspected'].includes(String(rm.status)) && String(rm.room_type_id) === String(a.room_type_id)
                        );
                        return (
                          <div key={String(a.id)} className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] space-y-2 text-xs">
                            <div className="flex items-start justify-between gap-2">
                              <div className="space-y-1">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <button type="button" onClick={() => setDetailResId(Number(a.id))} className="font-semibold text-[#18201B] hover:text-[#1B6BB0] hover:underline cursor-pointer">
                                    {String(a.guest_name)}
                                  </button>
                                  <LoyaltyBadge tier={String(a.guest_vip_status || 'standard')} stays={Number(a.guest_total_stays || 0)} />
                                </div>
                                <div className="font-mono text-[#525C56]">
                                  <button type="button" onClick={() => setDetailResId(Number(a.id))} className="text-[#1B6BB0] hover:underline cursor-pointer">
                                    {String(a.reference)}
                                  </button> · Rm {String(a.assigned_room_number || 'Unassigned')}
                                  {a.guest_id_number ? ' · ID ✓' : ''}
                                </div>
                              </div>
                              {canFrontDesk && (
                                <button
                                  type="button"
                                  onClick={() => setCheckInKycResId(Number(a.id))}
                                  className="px-2.5 py-1.5 rounded font-medium bg-[#38A333] text-white hover:bg-[#257521] shrink-0 cursor-pointer"
                                >
                                  Check In + KYC
                                </button>
                              )}
                            </div>
                            {canFrontDesk && !a.assigned_room_id && (
                              <select
                                defaultValue=""
                                onChange={(e) => {
                                  if (e.target.value) void doResAction(Number(a.id), 'assign_room', Number(e.target.value));
                                }}
                                className="w-full px-2 py-1 text-[11px] bg-white border border-[#E2E0D6] rounded font-mono"
                              >
                                <option value="">Quick-assign clean room before check-in...</option>
                                {cleanMatchingRooms.map((rm) => (
                                  <option key={String(rm.id)} value={String(rm.id)}>
                                    Room {String(rm.room_number)} ({String(rm.status)})
                                  </option>
                                ))}
                              </select>
                            )}
                          </div>
                        );
                      })}
                    </div>

                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
                      <h2 className="text-lg font-semibold text-[#18201B]">Today’s Departures ({departures.length})</h2>
                      {departures.length === 0 ? <p className="text-xs text-[#525C56]">No departures scheduled today.</p> : departures.map((d) => (
                        <div key={String(d.id)} className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] flex items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="font-semibold text-[#18201B]">{String(d.guest_name)}</div>
                            <div className="font-mono text-[#525C56]">Rm {String(d.assigned_room_number)} · Bal NPR {(Number(d.total_npr) - Number(d.paid_npr)).toLocaleString()}</div>
                          </div>
                          <div className="flex gap-1.5">
                            <button type="button" onClick={() => openFolio(String(d.reference))} className="px-2 py-1.5 rounded border border-[#E2E0D6] bg-white cursor-pointer">
                              Folio
                            </button>
                            <button type="button" onClick={() => doResAction(Number(d.id), 'check_out')} className="px-2.5 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
                              Check Out
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
                      <h2 className="text-lg font-semibold text-[#18201B]">In-House Guests ({inHouse.length})</h2>
                      {inHouse.length === 0 ? <p className="text-xs text-[#525C56]">No guests currently checked in.</p> : inHouse.map((g) => (
                        <div key={String(g.id)} className="p-3 rounded bg-[#FAFAF7] border border-[#E2E0D6] flex items-center justify-between gap-2 text-xs">
                          <div>
                            <div className="flex flex-wrap items-center gap-1.5">
                              <button type="button" onClick={() => setDetailResId(Number(g.id))} className="font-semibold text-[#18201B] hover:text-[#1B6BB0] hover:underline cursor-pointer">
                                Rm {String(g.assigned_room_number)} · {String(g.guest_name)}
                              </button>
                              <LoyaltyBadge tier={String(g.guest_vip_status || 'standard')} />
                            </div>
                            <div className="font-mono text-[#525C56]">Out {String(g.check_out)} · {String(g.payment_status)}</div>
                          </div>
                          <div className="flex gap-1.5">
                            <button type="button" onClick={() => setDetailResId(Number(g.id))} className="px-2 py-1.5 rounded border border-[#E2E0D6] text-[#18201B] hover:bg-[#F3F1EA] cursor-pointer">
                              Details
                            </button>
                            <button type="button" onClick={() => openFolio(String(g.reference))} className="px-2 py-1.5 rounded border border-[#E2E0D6] text-[#1B6BB0] hover:bg-[#EDF4FA] cursor-pointer">
                              Folio
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  {/* Operational Snapshot: Recent Bookings, Open Inquiries, Spa/Banquet & Resend Status */}
                  <div className="grid lg:grid-cols-12 gap-6">
                    <div className="lg:col-span-7 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
                      <div className="flex items-center justify-between">
                        <h2 className="text-base font-semibold text-[#18201B]">Recent Bookings Feed</h2>
                        <span className="text-xs font-mono text-[#525C56]">Pending / Inquiry: {metrics.pending_reservations ?? 0}</span>
                      </div>
                      {((dashData?.recent_bookings || []) as Record<string, unknown>[]).length === 0 ? (
                        <p className="text-xs text-[#525C56]">No reservations recorded yet.</p>
                      ) : (
                        <div className="divide-y divide-[#E2E0D6] text-xs">
                          {((dashData?.recent_bookings || []) as Record<string, unknown>[]).map((b) => (
                            <div key={String(b.id)} className="py-2 flex items-center justify-between gap-2">
                              <div>
                                <button type="button" onClick={() => setDetailResId(Number(b.id))} className="font-mono font-semibold text-[#1B6BB0] hover:underline cursor-pointer">
                                  {String(b.reference)}
                                </button> · {String(b.guest_name)}
                                <div className="text-[#525C56] font-mono">{String(b.check_in)} → {String(b.check_out)} · {String(b.status)}</div>
                              </div>
                              <div className="flex gap-1.5">
                                <button type="button" onClick={() => setDetailResId(Number(b.id))} className="px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer">
                                  Detail
                                </button>
                                <button type="button" onClick={() => openFolio(String(b.reference))} className="px-2.5 py-1 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer">
                                  Folio
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="lg:col-span-5 space-y-4">
                      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 text-xs">
                        <div className="flex items-center justify-between">
                          <h3 className="font-semibold text-sm text-[#18201B]">Open Inquiries &amp; Leads ({((dashData?.pending_inquiries || []) as Record<string, unknown>[]).length})</h3>
                          <button type="button" onClick={() => setActiveMod('events')} className="text-[#1B6BB0] hover:underline cursor-pointer">
                            Manage All →
                          </button>
                        </div>
                        {((dashData?.pending_inquiries || []) as Record<string, unknown>[]).length === 0 ? (
                          <p className="text-[#525C56]">All website &amp; banquet inquiries are resolved.</p>
                        ) : (
                          <div className="divide-y divide-[#E2E0D6]">
                            {((dashData?.pending_inquiries || []) as Record<string, unknown>[]).slice(0, 4).map((inq) => (
                              <div key={String(inq.id)} className="py-2 flex items-center justify-between gap-2">
                                <div>
                                  <div className="font-medium text-[#18201B]">{String(inq.contact_name)} · {String(inq.inquiry_type)}</div>
                                  <div className="font-mono text-[11px] text-[#525C56]">
                                    {inq.event_date ? String(inq.event_date) : 'Flexible'} · {String(inq.guest_count)} guests
                                  </div>
                                </div>
                                <span className="px-2 py-0.5 rounded bg-amber-100 text-amber-900 font-mono text-[11px]">{String(inq.status)}</span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 grid grid-cols-2 gap-3 text-xs">
                        <div>
                          <div className="text-[#525C56]">Spa Appointments Today</div>
                          <div className="text-xl font-semibold font-mono text-[#18201B] mt-1">{metrics.spa_appointments_today ?? 0}</div>
                        </div>
                        <div>
                          <div className="text-[#525C56]">Upcoming Banquet Events</div>
                          <div className="text-xl font-semibold font-mono text-[#18201B] mt-1">{metrics.upcoming_events ?? 0}</div>
                        </div>
                      </div>
                      {Boolean(dashData?.email_status) && (() => {
                        const es = dashData!.email_status as EmailStatusInfo;
                        return (
                          <div className={`border rounded-lg p-4 text-xs space-y-2 ${es.configured ? 'bg-[#EEF7EE] border-[#38A333]/30' : 'bg-amber-50 border-amber-300'}`}>
                            <div className="flex items-center justify-between">
                              <strong className="text-[#18201B]">Resend Email: {es.status_label}</strong>
                              <button type="button" onClick={() => setActiveMod('emails')} className="text-[#1B6BB0] hover:underline cursor-pointer">
                                Open Console →
                              </button>
                            </div>
                            <div className="font-mono text-[#525C56]">
                              Sent: {es.summary.sent} · Awaiting: {es.summary.awaiting_credentials} · Failed: {es.summary.failed}
                            </div>
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              )}

              {/* GUEST REVIEWS & REPUTATION */}
              {activeMod === 'reviews' && (
                <GuestReviewsPanel
                  roomTypes={roomTypes}
                  onNotify={notify}
                  onRefreshPublicData={() => {
                    loadModuleData('frontdesk');
                    onRefreshPublicData();
                  }}
                />
              )}

              {/* SERVER AUTOMATION ENGINE & NIGHT AUDIT */}
              {activeMod === 'automation' && (
                <AutomationCenterPanel
                  onNotify={notify}
                  onRefreshDashboard={() => loadModuleData('frontdesk')}
                />
              )}

              {/* FLOOR-BY-FLOOR WI-FI & NETWORK OPS */}
              {activeMod === 'wifi' && (
                <WiFiNetworkPanel
                  onNotify={notify}
                  canManageWifi={hasClientPerm(staff, 'wifi:manage')}
                  canIssueVouchers={hasClientPerm(staff, ['wifi:manage', 'frontdesk:write', 'events:write'])}
                />
              )}

              {/* 2. RESERVATIONS LEDGER & 14-DAY CALENDAR MATRIX */}
              {activeMod === 'reservations' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <input
                        type="text"
                        value={resQuery}
                        onChange={(e) => setResQuery(e.target.value)}
                        placeholder="Search reference, guest, email..."
                        className="px-3 py-1.5 text-xs bg-white border border-[#E2E0D6] rounded-md w-64"
                      />
                      <select value={resFilter} onChange={(e) => setResFilter(e.target.value)} className="px-3 py-1.5 text-xs bg-white border border-[#E2E0D6] rounded-md">
                        <option value="all">All Statuses</option>
                        <option value="confirmed">Confirmed</option>
                        <option value="checked_in">Checked In</option>
                        <option value="checked_out">Checked Out</option>
                        <option value="cancelled">Cancelled</option>
                      </select>
                      <button
                        type="button"
                        onClick={() => setResViewMode('table')}
                        className={`px-3 py-1.5 text-xs rounded border cursor-pointer ${resViewMode === 'table' ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'bg-white border-[#E2E0D6]'}`}
                      >
                        Table View
                      </button>
                      <button
                        type="button"
                        onClick={() => setResViewMode('calendar')}
                        className={`px-3 py-1.5 text-xs rounded border cursor-pointer ${resViewMode === 'calendar' ? 'bg-[#1B6BB0] text-white border-[#1B6BB0]' : 'bg-white border-[#E2E0D6]'}`}
                      >
                        14-Day Calendar Matrix
                      </button>
                    </div>
                    <button type="button" onClick={exportCsv} className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#E2E0D6] bg-white hover:bg-[#F3F1EA] cursor-pointer">
                      Export CSV
                    </button>
                  </div>

                  {resViewMode === 'table' ? (
                    <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto">
                      <table className="w-full text-xs text-left">
                        <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56]">
                          <tr>
                            <th className="py-2.5 px-3">Reference</th>
                            <th className="py-2.5 px-3">Guest</th>
                            <th className="py-2.5 px-3">Dates</th>
                            <th className="py-2.5 px-3">Room</th>
                            <th className="py-2.5 px-3">Status</th>
                            <th className="py-2.5 px-3 text-right">Total / Paid (NPR)</th>
                            <th className="py-2.5 px-3 text-right">Actions</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E0D6] tabular-nums">
                          {reservations.map((r) => (
                            <tr key={String(r.id)} className="hover:bg-[#FAFAF7]">
                              <td className="py-2.5 px-3 font-mono font-medium">
                                <button
                                  type="button"
                                  onClick={() => setDetailResId(Number(r.id))}
                                  className="text-[#1B6BB0] hover:underline cursor-pointer"
                                >
                                  {String(r.reference)}
                                </button>
                                {Boolean(r.payment_txn_ref) && !r.qr_verified_at && Number(r.paid_npr) < Number(r.total_npr) && (
                                  <div className="text-[10px] text-amber-800 font-semibold">QR Verify Due</div>
                                )}
                              </td>
                              <td className="py-2.5 px-3">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span className="font-medium text-[#18201B]">{String(r.guest_name)}</span>
                                  <LoyaltyBadge tier={String(r.guest_vip_status || 'standard')} />
                                </div>
                                <div className="text-[#525C56]">
                                  {String(r.guest_phone)} {r.guest_id_number ? '· KYC ✓' : ''}
                                </div>
                              </td>
                              <td className="py-2.5 px-3 font-mono">{String(r.check_in)} → {String(r.check_out)}</td>
                              <td className="py-2.5 px-3">
                                <select
                                  aria-label="Assign room"
                                  value={String(r.assigned_room_id || '')}
                                  onChange={(e) => e.target.value && doResAction(Number(r.id), r.status === 'checked_in' ? 'room_move' : 'assign_room', Number(e.target.value))}
                                  className="px-2 py-1 border border-[#E2E0D6] rounded bg-white font-mono"
                                >
                                  <option value="">Unassigned</option>
                                  {rooms.filter((rm) => rm.room_type_id === r.room_type_id).map((rm) => (
                                    <option
                                      key={String(rm.id)}
                                      value={String(rm.id)}
                                      disabled={Boolean(rm.is_blocked) || ['maintenance', 'out_of_service'].includes(String(rm.status))}
                                    >
                                      Rm {String(rm.room_number)} ({String(rm.status).replace(/_/g, ' ')})
                                    </option>
                                  ))}
                                </select>
                              </td>
                              <td className="py-2.5 px-3 capitalize font-medium">{String(r.status).replace('_', ' ')}</td>
                              <td className="py-2.5 px-3 text-right font-mono">
                                {Number(r.total_npr).toLocaleString()} / {Number(r.paid_npr).toLocaleString()}
                              </td>
                                <td className="py-2.5 px-3 text-right space-x-2 whitespace-nowrap">
                                  {canFrontDesk && r.status === 'confirmed' && (
                                    <button type="button" onClick={() => setCheckInKycResId(Number(r.id))} className="text-[#38A333] font-medium hover:underline cursor-pointer">Check In + KYC</button>
                                  )}
                                  {canFrontDesk && r.status === 'confirmed' && (r.booking_type === 'group' || Number(r.rooms_count) > 1) && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          const count = Math.max(1, Number(r.rooms_count) || 1);
                                          const candidateIds = rooms
                                            .filter((rm) => rm.room_type_id === r.room_type_id && !rm.is_blocked && (rm.status === 'available' || rm.status === 'inspected' || Number(rm.id) === Number(r.assigned_room_id)))
                                            .slice(0, count)
                                            .map((rm) => Number(rm.id));
                                          const roomIds = candidateIds.length > 0 ? candidateIds : r.assigned_room_id ? [Number(r.assigned_room_id)] : [];
                                          await apiRequest(`/api/v1/admin/reservations/${r.id}/group-checkin`, {
                                            method: 'POST',
                                            body: JSON.stringify({ action: 'check_in', room_ids: roomIds }),
                                          });
                                          notify(`Group check-in completed (${roomIds.length} room(s)).`);
                                          loadModuleData('reservations');
                                        } catch (err) {
                                          notify(err instanceof Error ? err.message : 'Group check-in failed');
                                        }
                                      }}
                                      className="text-[#257521] font-medium hover:underline cursor-pointer"
                                    >
                                      Group Check-In
                                    </button>
                                  )}
                                  {r.status === 'checked_in' && (r.booking_type === 'group' || Number(r.rooms_count) > 1) && (
                                    <button
                                      type="button"
                                      onClick={async () => {
                                        try {
                                          await apiRequest(`/api/v1/admin/reservations/${r.id}/group-checkin`, {
                                            method: 'POST',
                                            body: JSON.stringify({ action: 'check_out' }),
                                          });
                                          notify('Group check-out completed.');
                                          loadModuleData('reservations');
                                        } catch (err) {
                                          notify(err instanceof Error ? err.message : 'Group check-out failed');
                                        }
                                      }}
                                      className="text-[#1B6BB0] font-medium hover:underline cursor-pointer"
                                    >
                                      Group Out
                                    </button>
                                  )}
                                  {r.status === 'checked_in' && (
                                    <button type="button" onClick={() => doResAction(Number(r.id), 'check_out')} className="text-[#1B6BB0] font-medium hover:underline cursor-pointer">Check Out</button>
                                  )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setModStayRes(r);
                                    setModCheckOut(String(r.check_out));
                                    setModCustomTotal(Number(r.total_npr));
                                    setModNotes(String(r.internal_notes || ''));
                                  }}
                                  className="text-[#18201B] hover:underline cursor-pointer"
                                >
                                  Modify
                                </button>
                                <button type="button" onClick={() => openFolio(String(r.reference))} className="text-[#1B6BB0] hover:underline cursor-pointer">
                                  Folio
                                </button>
                                {!['cancelled', 'checked_out'].includes(String(r.status)) && (
                                  <button type="button" onClick={() => doResAction(Number(r.id), 'cancel')} className="text-red-700 hover:underline cursor-pointer">Cancel</button>
                                )}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  ) : calendarData && (
                    <div className="bg-white border border-[#E2E0D6] rounded-lg overflow-x-auto">
                      <table className="w-full text-[11px] text-left">
                        <thead className="bg-[#F3F1EA] border-b border-[#E2E0D6] text-[#525C56] font-mono">
                          <tr>
                            <th className="py-2 px-3 sticky left-0 bg-[#F3F1EA]">Room</th>
                            {calDates.map((d) => (
                              <th key={d} className="py-2 px-2 text-center">{d.slice(5)}</th>
                            ))}
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#E2E0D6] font-mono">
                          {calendarData.rooms.map((rm) => (
                            <tr key={String(rm.id)}>
                              <td className="py-2 px-3 font-semibold sticky left-0 bg-white border-r border-[#E2E0D6] whitespace-nowrap">
                                Rm {String(rm.room_number)} ({String(rm.room_type_code)})
                              </td>
                              {calDates.map((day) => {
                                const hit = calendarData.reservations.find(
                                  (res) =>
                                    Number(res.assigned_room_id) === Number(rm.id) &&
                                    String(res.check_in) <= day &&
                                    String(res.check_out) > day
                                );
                                return (
                                  <td
                                    key={day}
                                    title={hit ? `${String(hit.guest_name)} (${String(hit.reference)})` : 'Available'}
                                    className={`py-2 px-1 text-center border-r border-[#E2E0D6]/50 ${
                                      rm.is_blocked
                                        ? 'bg-red-50 text-red-700'
                                        : hit
                                          ? hit.status === 'checked_in'
                                            ? 'bg-[#EEF7EE] text-[#257521] font-semibold'
                                            : 'bg-[#EDF4FA] text-[#1B6BB0]'
                                          : ''
                                    }`}
                                  >
                                    {rm.is_blocked ? 'BLK' : hit ? String(hit.guest_name).split(' ')[0].slice(0, 6) : '·'}
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </div>
              )}

              {/* 3. SYNCHRONIZED ROOM INVENTORY, FORECAST & TAPE CHART */}
              {activeMod === 'rooms' && (
                <RoomInventoryHub
                  roomTypes={roomTypes}
                  onNotify={notify}
                  onOpenFolio={openFolio}
                  onDoResAction={doResAction}
                  onRefreshParent={() => {
                    void loadModuleData('rooms');
                    onRefreshPublicData();
                  }}
                />
              )}

              {/* 4. RATES, RATE PLANS, OVERRIDES, PROMOTIONS & PRICE HISTORY */}
              {activeMod === 'rates' && (
                <div className="space-y-6">
                  <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
                    <div className="p-4 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="font-semibold text-sm text-[#18201B]">Room Category Tariffs &amp; Extra Guest Charges (NPR)</div>
                        <div className="text-[11px] text-[#525C56]">
                          Published NPR tariffs sync live to Public Room Pages, Direct Booking Engine &amp; Google Hotels feed.
                        </div>
                      </div>
                    </div>
                    {roomTypes.map((rt) => {
                      const d = rateDrafts[rt.id] || {
                        base: rt.base_rate_npr,
                        extraAdult: rt.extra_adult_npr,
                        extraChild: rt.extra_child_npr,
                      };
                      return (
                        <div key={rt.id} className="p-4 flex flex-wrap items-center justify-between gap-4">
                          <div>
                            <div className="font-semibold text-[#18201B]">{rt.name.en}</div>
                            <div className="text-xs text-[#525C56]">
                              Max {rt.max_occupancy} guests · Base NPR {rt.base_rate_npr.toLocaleString()} · Extra Adult NPR {rt.extra_adult_npr.toLocaleString()}
                            </div>
                          </div>
                          <div className="flex flex-wrap items-end gap-2 text-xs">
                            <label className="block">
                              <span className="block text-[10px] text-[#525C56] mb-0.5">Base NPR</span>
                              <input
                                type="number"
                                min={100}
                                value={d.base}
                                onChange={(e) =>
                                  setRateDrafts((prev) => ({ ...prev, [rt.id]: { ...d, base: Number(e.target.value) } }))
                                }
                                className="w-24 px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded"
                              />
                            </label>
                            <label className="block">
                              <span className="block text-[10px] text-[#525C56] mb-0.5">Extra Adult</span>
                              <input
                                type="number"
                                min={0}
                                value={d.extraAdult}
                                onChange={(e) =>
                                  setRateDrafts((prev) => ({ ...prev, [rt.id]: { ...d, extraAdult: Number(e.target.value) } }))
                                }
                                className="w-24 px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded"
                              />
                            </label>
                            <label className="block">
                              <span className="block text-[10px] text-[#525C56] mb-0.5">Extra Child</span>
                              <input
                                type="number"
                                min={0}
                                value={d.extraChild}
                                onChange={(e) =>
                                  setRateDrafts((prev) => ({ ...prev, [rt.id]: { ...d, extraChild: Number(e.target.value) } }))
                                }
                                className="w-24 px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={async () => {
                                if (d.base < 100) return;
                                await apiRequest(`/api/v1/admin/room-types/${rt.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    base_rate_npr: d.base,
                                    extra_adult_npr: d.extraAdult,
                                    extra_child_npr: d.extraChild,
                                    rate_verified: true,
                                    requires_confirmation: false,
                                  }),
                                });
                                notify(`${rt.name.en} tariff saved (NPR ${d.base.toLocaleString()}).`);
                                onRefreshPublicData();
                                loadModuleData('rates');
                              }}
                              className="px-3 py-1.5 rounded bg-[#38A333] text-white font-medium hover:bg-[#257521] cursor-pointer"
                            >
                              Save Rate
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Rate Plans & Meal Package Add-ons */}
                  <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
                    <div className="p-4">
                      <div className="font-semibold text-sm text-[#18201B]">Rate Plans &amp; Meal Add-ons (RO / BB / Advance Saver)</div>
                      <div className="text-[11px] text-[#525C56]">
                        Adjust plan multiplier, Parikar pure-veg breakfast add-on (NPR/night), min stay &amp; active availability.
                      </div>
                    </div>
                    {(ratesFull?.rate_plans || ratePlans).map((rp) => {
                      const pd = planDrafts[rp.id] || {
                        nameEn: rp.name.en,
                        multiplier: rp.multiplier,
                        addon: rp.flat_addon_npr,
                        minStay: rp.min_stay,
                        refundable: rp.refundable,
                        active: rp.active,
                      };
                      return (
                        <div key={rp.id} className="p-4 flex flex-wrap items-end justify-between gap-3 text-xs">
                          <div className="min-w-[220px] flex-1">
                            <div className="font-mono text-[10px] text-[#1B6BB0] font-semibold uppercase">{rp.code} · {rp.id}</div>
                            <input
                              type="text"
                              value={pd.nameEn}
                              onChange={(e) => setPlanDrafts((p) => ({ ...p, [rp.id]: { ...pd, nameEn: e.target.value } }))}
                              className="mt-1 w-full max-w-xs px-2.5 py-1.5 font-medium border border-[#E2E0D6] rounded"
                            />
                          </div>
                          <div className="flex flex-wrap items-end gap-2">
                            <label className="block">
                              <span className="block text-[10px] text-[#525C56] mb-0.5">Multiplier</span>
                              <input
                                type="number"
                                step="0.05"
                                min="0.5"
                                max="2"
                                value={pd.multiplier}
                                onChange={(e) => setPlanDrafts((p) => ({ ...p, [rp.id]: { ...pd, multiplier: Number(e.target.value) } }))}
                                className="w-20 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded"
                              />
                            </label>
                            <label className="block">
                              <span className="block text-[10px] text-[#525C56] mb-0.5">Meal Add-on NPR</span>
                              <input
                                type="number"
                                min={0}
                                value={pd.addon}
                                onChange={(e) => setPlanDrafts((p) => ({ ...p, [rp.id]: { ...pd, addon: Number(e.target.value) } }))}
                                className="w-24 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded"
                              />
                            </label>
                            <label className="block">
                              <span className="block text-[10px] text-[#525C56] mb-0.5">Min Nights</span>
                              <input
                                type="number"
                                min={1}
                                value={pd.minStay}
                                onChange={(e) => setPlanDrafts((p) => ({ ...p, [rp.id]: { ...pd, minStay: Number(e.target.value) } }))}
                                className="w-16 px-2 py-1.5 font-mono border border-[#E2E0D6] rounded"
                              />
                            </label>
                            <label className="inline-flex items-center gap-1.5 px-2 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={pd.refundable}
                                onChange={(e) => setPlanDrafts((p) => ({ ...p, [rp.id]: { ...pd, refundable: e.target.checked } }))}
                              />
                              Refundable
                            </label>
                            <label className="inline-flex items-center gap-1.5 px-2 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={pd.active}
                                onChange={(e) => setPlanDrafts((p) => ({ ...p, [rp.id]: { ...pd, active: e.target.checked } }))}
                              />
                              Active
                            </label>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/v1/admin/rate-plans/${rp.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({
                                    name_en: pd.nameEn,
                                    multiplier: pd.multiplier,
                                    flat_addon_npr: pd.addon,
                                    min_stay: pd.minStay,
                                    refundable: pd.refundable,
                                    active: pd.active,
                                  }),
                                });
                                notify(`Rate plan ${rp.code} updated.`);
                                onRefreshPublicData();
                                loadModuleData('rates');
                              }}
                              className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer"
                            >
                              Save Plan
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="grid lg:grid-cols-2 gap-6">
                    {/* Rate Overrides */}
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
                      <h3 className="font-semibold text-sm text-[#18201B]">Seasonal & Weekend Rate Overrides</h3>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await apiRequest('/api/v1/admin/rate-overrides', {
                            method: 'POST',
                            body: JSON.stringify({
                              room_type_id: ovRoomType,
                              start_date: ovStart,
                              end_date: ovEnd,
                              override_rate_npr: ovRate,
                              label: ovLabel,
                              is_weekend_only: ovWeekend,
                            }),
                          });
                          notify('Rate override added.');
                          loadModuleData('rates');
                        }}
                        className="grid sm:grid-cols-2 gap-2 text-xs"
                      >
                        <select value={ovRoomType} onChange={(e) => setOvRoomType(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded">
                          {roomTypes.map((rt) => <option key={rt.id} value={rt.id}>{rt.name.en}</option>)}
                        </select>
                        <input type="text" required value={ovLabel} onChange={(e) => setOvLabel(e.target.value)} placeholder="Label" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                        <input type="date" value={ovStart} onChange={(e) => setOvStart(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                        <input type="date" value={ovEnd} onChange={(e) => setOvEnd(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                        <input type="number" min={100} value={ovRate} onChange={(e) => setOvRate(Number(e.target.value))} className="px-2.5 py-1.5 font-mono border border-[#E2E0D6] rounded" />
                        <label className="flex items-center gap-1.5 px-2">
                          <input type="checkbox" checked={ovWeekend} onChange={(e) => setOvWeekend(e.target.checked)} />
                          Fri/Sat Weekend Only
                        </label>
                        <button type="submit" className="sm:col-span-2 py-2 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">
                          Add Seasonal Override
                        </button>
                      </form>
                      <div className="divide-y divide-[#E2E0D6] text-xs">
                        {(ratesFull?.overrides || []).map((ov) => (
                          <div key={String(ov.id)} className="py-2 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-medium">{String(ov.label)} ({String(ov.room_type_id)})</div>
                              <div className="font-mono text-[#525C56]">{String(ov.start_date)} → {String(ov.end_date)} · NPR {Number(ov.override_rate_npr).toLocaleString()}</div>
                            </div>
                            <button
                              type="button"
                              onClick={async () => {
                                await apiRequest(`/api/v1/admin/rate-overrides/${ov.id}`, { method: 'DELETE' });
                                loadModuleData('rates');
                              }}
                              className="text-red-700 hover:underline cursor-pointer"
                            >
                              Remove
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Promotions CRUD */}
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4">
                      <h3 className="font-semibold text-sm text-[#18201B]">Promo Codes & Direct Offers</h3>
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await apiRequest('/api/v1/admin/promotions', {
                            method: 'POST',
                            body: JSON.stringify({
                              code: promoCode,
                              title: promoTitle,
                              discount_percent: promoPct,
                              valid_from: new Date().toISOString().slice(0, 10),
                              valid_to: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10),
                              min_nights: promoMinNights,
                              usage_limit: promoLimit ? Number(promoLimit) : null,
                            }),
                          });
                          setPromoCode('');
                          setPromoTitle('');
                          notify('Promo code created.');
                          loadModuleData('rates');
                        }}
                        className="grid sm:grid-cols-2 gap-2 text-xs"
                      >
                        <input required type="text" value={promoCode} onChange={(e) => setPromoCode(e.target.value)} placeholder="Code (e.g. DIRECT10)" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono uppercase" />
                        <input required type="text" value={promoTitle} onChange={(e) => setPromoTitle(e.target.value)} placeholder="Offer Title" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                        <input type="number" min={1} max={90} value={promoPct} onChange={(e) => setPromoPct(Number(e.target.value))} placeholder="Discount %" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                        <input type="number" min={1} value={promoMinNights} onChange={(e) => setPromoMinNights(Number(e.target.value))} placeholder="Min Nights" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                        <input type="number" min={1} value={promoLimit} onChange={(e) => setPromoLimit(e.target.value)} placeholder="Usage Limit (optional)" className="sm:col-span-2 px-2.5 py-1.5 border border-[#E2E0D6] rounded font-mono" />
                        <button type="submit" className="sm:col-span-2 py-2 rounded bg-[#38A333] text-white font-medium cursor-pointer">
                          Create Promo Code
                        </button>
                      </form>
                      <div className="divide-y divide-[#E2E0D6] text-xs">
                        {(ratesFull?.promotions || []).map((p) => (
                          <div key={p.id} className="py-2 flex items-center justify-between gap-2">
                            <div>
                              <div className="font-mono font-semibold text-[#1B6BB0]">{p.code} · {p.discount_percent}% OFF</div>
                              <div className="text-[#525C56]">{p.title} · Used {p.used_count}{p.usage_limit ? `/${p.usage_limit}` : ''}</div>
                            </div>
                            <div className="flex gap-2">
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/v1/admin/promotions/${p.id}`, { method: 'PATCH', body: JSON.stringify({ active: !p.active }) });
                                  loadModuleData('rates');
                                }}
                                className="px-2 py-1 border border-[#E2E0D6] rounded cursor-pointer"
                              >
                                {p.active ? 'Active' : 'Paused'}
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/v1/admin/promotions/${p.id}`, { method: 'DELETE' });
                                  loadModuleData('rates');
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
                  </div>

                  {/* Dynamic Yield & Rate Fluctuation Rules Engine */}
                  <DynamicYieldPanel
                    roomTypes={roomTypes}
                    onNotify={notify}
                    onRateMutated={() => {
                      onRefreshPublicData();
                      void loadModuleData('rates');
                    }}
                  />

                  {/* Rate Change History */}
                  {ratesFull && ratesFull.history.length > 0 && (
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-2">
                      <h3 className="font-semibold text-sm text-[#18201B]">Price Change Audit Log</h3>
                      <div className="divide-y divide-[#E2E0D6] text-xs font-mono">
                        {ratesFull.history.slice(0, 10).map((h) => (
                          <div key={String(h.id)} className="py-2 flex justify-between">
                            <span>{String(h.room_type_id)}: NPR {Number(h.previous_rate_npr).toLocaleString()} → NPR {Number(h.new_rate_npr).toLocaleString()} ({String(h.reason)})</span>
                            <span className="text-[#525C56]">{String(h.changed_by)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* 5. HOUSEKEEPING & LOST/FOUND (ALIGNED WITH ROOM RACK & CHECKLISTS) */}
              {activeMod === 'housekeeping' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-8 space-y-4">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        if (!hkRoomId) return;
                        await apiRequest('/api/v1/admin/housekeeping', {
                          method: 'POST',
                          body: JSON.stringify({ room_id: Number(hkRoomId), task_type: hkType, priority: 'high', assigned_to: hkAssigned }),
                        });
                        notify('Housekeeping task created & room rack synced.');
                        loadModuleData('housekeeping');
                      }}
                      className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-wrap items-center justify-between gap-2 text-xs"
                    >
                      <div className="flex flex-wrap items-center gap-2">
                        <select value={hkRoomId} onChange={(e) => setHkRoomId(e.target.value)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded">
                          {rooms.map((rm) => <option key={String(rm.id)} value={String(rm.id)}>Room {String(rm.room_number)} ({String(rm.status)})</option>)}
                        </select>
                        <select value={hkType} onChange={(e) => setHkType(e.target.value as typeof hkType)} className="px-2.5 py-1.5 border border-[#E2E0D6] rounded">
                          <option value="turnover">Turnover</option>
                          <option value="stayover">Stayover</option>
                          <option value="deep_clean">Deep Clean</option>
                          <option value="inspection">Inspection</option>
                        </select>
                        <input type="text" value={hkAssigned} onChange={(e) => setHkAssigned(e.target.value)} placeholder="Assignee" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                        <button type="submit" className="px-3 py-1.5 rounded bg-[#38A333] text-white font-medium cursor-pointer">+ Create Task</button>
                      </div>
                      <button
                        type="button"
                        onClick={async () => {
                          const res = await apiRequest<{ created_count: number }>('/api/v1/admin/housekeeping/sync-dirty', { method: 'POST' });
                          notify(res.created_count > 0 ? `Synced ${res.created_count} dirty room(s).` : 'All dirty rooms already tracked.');
                          loadModuleData('housekeeping');
                        }}
                        className="px-3 py-1.5 rounded border border-[#E2E0D6] bg-[#FAFAF7] hover:bg-[#F3F1EA] font-medium cursor-pointer"
                      >
                        Sync Dirty Rooms
                      </button>
                    </form>

                    <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
                      <div className="p-4 font-semibold text-sm text-[#18201B]">Housekeeping Workflow (Dirty → Cleaning → Inspection → Ready)</div>
                      {hkData.tasks.map((task) => {
                        const checklist = (task.checklist || []) as HousekeepingChecklistItem[];
                        return (
                          <div key={String(task.id)} className="p-4 space-y-2.5 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-4">
                              <div>
                                <div className="font-semibold text-[#18201B] font-mono">
                                  Room {String(task.room_number)} · {String(task.task_type)} · <span className="uppercase">{String(task.priority)}</span>
                                </div>
                                <div className="text-[#525C56]">Assigned: {String(task.assigned_to)} · Room State: {String(task.room_status)} · {String(task.notes)}</div>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                {(['dirty', 'cleaning', 'inspection', 'ready'] as const).map((st) => (
                                  <button
                                    key={st}
                                    type="button"
                                    onClick={async () => {
                                      await apiRequest(`/api/v1/admin/housekeeping/${task.id}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ status: st }),
                                      });
                                      notify(`Room ${task.room_number} housekeeping: ${st} (Room Rack synced)`);
                                      loadModuleData('housekeeping');
                                    }}
                                    className={`px-2.5 py-1 rounded border text-xs capitalize cursor-pointer ${
                                      task.status === st ? 'bg-[#38A333] text-white border-[#38A333]' : 'border-[#E2E0D6] text-[#525C56]'
                                    }`}
                                  >
                                    {st}
                                  </button>
                                ))}
                              </div>
                            </div>
                            {checklist.length > 0 && (
                              <div className="flex flex-wrap gap-3 pt-1 text-[11px] text-[#525C56]">
                                {checklist.map((item, idx) => (
                                  <label key={item.label} className="inline-flex items-center gap-1.5 cursor-pointer">
                                    <input
                                      type="checkbox"
                                      checked={item.done}
                                      onChange={async () => {
                                        const next = checklist.map((c, i) => (i === idx ? { ...c, done: !c.done } : c));
                                        await apiRequest(`/api/v1/admin/housekeeping/${task.id}`, {
                                          method: 'PATCH',
                                          body: JSON.stringify({ checklist: next }),
                                        });
                                        loadModuleData('housekeeping');
                                      }}
                                    />
                                    <span className={item.done ? 'line-through' : ''}>{item.label}</span>
                                  </label>
                                ))}
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  <div className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-4 space-y-3 h-fit">
                    <div className="font-semibold text-sm text-[#18201B]">Lost &amp; Found Log</div>
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await apiRequest('/api/v1/admin/lost-and-found', {
                          method: 'POST',
                          body: JSON.stringify({ room_number: lfRoom, item_description: lfItem, found_by: lfFoundBy }),
                        });
                        setLfItem('');
                        notify('Lost & Found item logged.');
                        loadModuleData('housekeeping');
                      }}
                      className="space-y-2 text-xs pb-3 border-b border-[#E2E0D6]"
                    >
                      <div className="grid grid-cols-2 gap-2">
                        <input required type="text" value={lfRoom} onChange={(e) => setLfRoom(e.target.value)} placeholder="Room / Area" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                        <input required type="text" value={lfFoundBy} onChange={(e) => setLfFoundBy(e.target.value)} placeholder="Found by" className="px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                      </div>
                      <input required type="text" value={lfItem} onChange={(e) => setLfItem(e.target.value)} placeholder="Item description..." className="w-full px-2.5 py-1.5 border border-[#E2E0D6] rounded" />
                      <button type="submit" className="w-full py-1.5 rounded bg-[#1B6BB0] text-white font-medium cursor-pointer">Log Found Item</button>
                    </form>
                    {hkData.lost_and_found.length === 0 ? <p className="text-xs text-[#525C56]">No items logged yet.</p> : hkData.lost_and_found.map((l) => (
                      <div key={String(l.id)} className="p-2.5 bg-[#FAFAF7] border border-[#E2E0D6] rounded text-xs space-y-1.5">
                        <div className="font-medium">Rm {String(l.room_number)}: {String(l.item_description)}</div>
                        <div className="flex items-center justify-between text-[#525C56]">
                          <span>By {String(l.found_by)}</span>
                          <select
                            aria-label="Lost and found status"
                            value={String(l.status)}
                            onChange={async (e) => {
                              await apiRequest(`/api/v1/admin/lost-and-found/${l.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({ status: e.target.value }),
                              });
                              loadModuleData('housekeeping');
                            }}
                            className="px-1.5 py-0.5 border border-[#E2E0D6] rounded bg-white"
                          >
                            <option value="found">Found</option>
                            <option value="held">Held</option>
                            <option value="claimed">Claimed</option>
                            <option value="disposed">Disposed</option>
                          </select>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 6. MAINTENANCE */}
              {activeMod === 'maintenance' && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      await apiRequest('/api/v1/admin/maintenance', {
                        method: 'POST',
                        body: JSON.stringify({
                          room_id: mRoomId ? Number(mRoomId) : null,
                          location: mLoc,
                          category: mCat,
                          description: mDesc,
                          takes_room_out_of_service: mOos,
                          image_url: mImageUrl || null,
                        }),
                      });
                      setMDesc('');
                      setMImageUrl('');
                      notify('Maintenance ticket logged.');
                      loadModuleData('maintenance');
                    }}
                    className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
                  >
                    <h3 className="font-semibold text-sm">Report Maintenance Issue</h3>
                    <select value={mRoomId} onChange={(e) => setMRoomId(e.target.value)} className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded">
                      <option value="">Common Area / Non-Room</option>
                      {rooms.map((rm) => <option key={String(rm.id)} value={String(rm.id)}>Room {String(rm.room_number)}</option>)}
                    </select>
                    <input type="text" value={mLoc} onChange={(e) => setMLoc(e.target.value)} placeholder="Location" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                    <input type="text" value={mCat} onChange={(e) => setMCat(e.target.value)} placeholder="Category (Electrical, Plumbing, AC)" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                    <input type="text" value={mImageUrl} onChange={(e) => setMImageUrl(e.target.value)} placeholder="Optional Photo Path / URL" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                    <textarea required rows={3} value={mDesc} onChange={(e) => setMDesc(e.target.value)} placeholder="Describe issue..." className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                    <label className="flex items-center gap-2 text-xs text-[#525C56]">
                      <input type="checkbox" checked={mOos} onChange={(e) => setMOos(e.target.checked)} />
                      Mark room Out of Service / Maintenance
                    </label>
                    <button type="submit" className="w-full py-2 text-xs font-medium rounded bg-[#1B6BB0] text-white cursor-pointer">Submit Ticket</button>
                  </form>

                  <div className="lg:col-span-8 bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
                    {maintTickets.map((tk) => (
                      <div key={tk.id} className="p-4 space-y-2 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-4">
                          <div>
                            <div className="font-semibold text-[#18201B]">{tk.location} · {tk.category}</div>
                            <p className="text-[#525C56] mt-0.5">{tk.description}</p>
                            {tk.verified_by && <div className="text-[#257521] mt-0.5">Verified by {tk.verified_by}: {tk.resolution_notes}</div>}
                          </div>
                          <select
                            value={tk.status}
                            onChange={async (e) => {
                              await apiRequest(`/api/v1/admin/maintenance/${tk.id}`, {
                                method: 'PATCH',
                                body: JSON.stringify({
                                  status: e.target.value,
                                  resolution_notes: verifyNotesByTicket[tk.id] || undefined,
                                }),
                              });
                              notify('Ticket status updated.');
                              loadModuleData('maintenance');
                            }}
                            className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                          >
                            {['reported', 'assigned', 'in_progress', 'completed', 'verified'].map((st) => (
                              <option key={st} value={st}>{st.replace('_', ' ')}</option>
                            ))}
                          </select>
                        </div>
                        <input
                          type="text"
                          value={verifyNotesByTicket[tk.id] ?? tk.resolution_notes ?? ''}
                          onChange={(e) => setVerifyNotesByTicket((p) => ({ ...p, [tk.id]: e.target.value }))}
                          placeholder="Resolution / verification notes..."
                          className="w-full px-2.5 py-1 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                        />
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 7. QR GUEST SERVICES QUEUE */}
              {activeMod === 'services' && (
                <div className="space-y-4">
                  <div className="bg-white border border-[#E2E0D6] rounded-lg p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div>
                      <strong className="text-[#18201B]">In-Room QR Hub URL Pattern:</strong>{' '}
                      <span className="font-mono text-[#1B6BB0]">/qr/101</span>, <span className="font-mono text-[#1B6BB0]">/qr/201</span>, <span className="font-mono text-[#1B6BB0]">/qr/301</span>
                    </div>
                    <a href="/qr/101" target="_blank" rel="noreferrer" className="px-3 py-1.5 rounded border border-[#E2E0D6] hover:bg-[#F3F1EA]">
                      Preview Room 101 QR Hub
                    </a>
                  </div>
                  <div className="bg-white border border-[#E2E0D6] rounded-lg divide-y divide-[#E2E0D6]">
                    {guestServices.map((gs) => (
                      <div key={gs.id} className="p-4 flex flex-wrap items-center justify-between gap-4 text-xs">
                        <div>
                          <div className="font-semibold text-[#18201B] font-mono">
                            Room {gs.room_number} · {gs.category.replace('_', ' ')} ({gs.source.toUpperCase()})
                          </div>
                          <div className="text-[#525C56] mt-0.5">{gs.guest_name} — {gs.details || 'Standard request'}</div>
                        </div>
                        <select
                          value={gs.status}
                          onChange={async (e) => {
                            await apiRequest(`/api/v1/admin/guest-services/${gs.id}`, {
                              method: 'PATCH',
                              body: JSON.stringify({ status: e.target.value }),
                            });
                            notify('Guest service request updated.');
                            loadModuleData('services');
                          }}
                          className="px-2.5 py-1.5 border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                        >
                          <option value="pending">Pending</option>
                          <option value="in_progress">In Progress</option>
                          <option value="completed">Completed</option>
                          <option value="cancelled">Cancelled</option>
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* 8. GUEST CRM & KYC HISTORY */}
              {activeMod === 'guests' && (
                <GuestCrmPanel
                  onNotify={notify}
                  onOpenFolio={openFolio}
                  onBookForGuest={(g) => {
                    prefillWalkInFromGuest(g);
                    setShowWalkIn(true);
                  }}
                />
              )}

              {/* 9. PARIKAR RESTAURANT FULL POS & MENU */}
              {activeMod === 'restaurant' && (
                <RestaurantPosPanel
                  menuItems={menuItems}
                  reservations={reservations}
                  hotelSettings={hotelSettings}
                  onNotify={notify}
                  onRefreshParent={() => {
                    void loadModuleData('restaurant');
                    onRefreshPublicData();
                  }}
                />
              )}

              {/* 9B. KITCHEN DISPLAY MONITOR (KDS) & RUNNER DELIVERY */}
              {activeMod === 'kitchen' && (
                <KitchenMonitorPanel
                  staff={staff}
                  onNotify={notify}
                  onRefreshParent={() => {
                    void loadModuleData('restaurant');
                    onRefreshPublicData();
                  }}
                />
              )}

              {/* 9C. AIRPORT TRANSFERS & DARSHAN SHUTTLE DISPATCH */}
              {activeMod === 'transfers' && (
                <AirportTransfersPanel
                  reservations={reservations}
                  onNotify={notify}
                  onRefreshParent={() => void loadModuleData('frontdesk')}
                />
              )}

              {/* 10. SPA, YOGA, BANQUET, BOARDROOM & GROUPS */}
              {activeMod === 'events' && (
                <SpaEventsPanel
                  reservations={reservations}
                  roomTypes={roomTypes}
                  hotelSettings={hotelSettings}
                  onNotify={notify}
                  onRefreshParent={() => void loadModuleData('events')}
                />
              )}

              {/* 11. FINANCE LEDGER, QR VERIFY & SHIFT CLOSE */}
              {activeMod === 'finance' && (
                <div className="space-y-6">
                  <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
                      <div className="text-xs text-[#525C56]">ADR (Average Daily Rate)</div>
                      <div className="text-2xl font-semibold font-mono tabular-nums mt-1">NPR {(metrics.adr_npr ?? 0).toLocaleString()}</div>
                    </div>
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
                      <div className="text-xs text-[#525C56]">RevPAR</div>
                      <div className="text-2xl font-semibold font-mono tabular-nums mt-1">NPR {(metrics.revpar_npr ?? 0).toLocaleString()}</div>
                    </div>
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
                      <div className="text-xs text-[#525C56]">Total Collected</div>
                      <div className="text-2xl font-semibold font-mono tabular-nums mt-1 text-[#257521]">NPR {(metrics.total_collected_npr ?? 0).toLocaleString()}</div>
                    </div>
                    <div className="bg-white border border-[#E2E0D6] rounded-lg p-4">
                      <div className="text-xs text-[#525C56]">Outstanding Receivable</div>
                      <div className="text-2xl font-semibold font-mono tabular-nums mt-1">NPR {(metrics.outstanding_npr ?? 0).toLocaleString()}</div>
                    </div>
                  </div>

                  <FinanceShiftAndQrPanel
                    onNotify={notify}
                    onOpenDetail={(resId) => setDetailResId(resId)}
                    onRefreshParent={() => void loadModuleData('finance')}
                  />

                  <div className="grid lg:grid-cols-12 gap-6">
                    {canFinanceWrite && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          await apiRequest('/api/v1/admin/payments', {
                            method: 'POST',
                            body: JSON.stringify({
                              reservation_id: payResId,
                              amount_npr: payAmount,
                              payment_type: payType,
                              method: payMethod,
                            }),
                          });
                          notify('Payment entry recorded.');
                          loadModuleData('finance');
                        }}
                        className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
                      >
                        <h3 className="font-semibold text-sm">Record Payment / Refund</h3>
                        <select value={payResId} onChange={(e) => setPayResId(Number(e.target.value))} className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded">
                          {reservations.map((r) => (
                            <option key={String(r.id)} value={String(r.id)}>
                              {String(r.reference)} — {String(r.guest_name)} (Bal {(Number(r.total_npr) - Number(r.paid_npr)).toLocaleString()})
                            </option>
                          ))}
                        </select>
                        <div className="grid grid-cols-2 gap-2">
                          <select value={payType} onChange={(e) => setPayType(e.target.value as typeof payType)} className="px-2 py-2 text-xs border border-[#E2E0D6] rounded">
                            <option value="payment">Payment</option>
                            <option value="advance">Advance</option>
                            <option value="refund">Refund</option>
                          </select>
                          <select value={payMethod} onChange={(e) => setPayMethod(e.target.value as typeof payMethod)} className="px-2 py-2 text-xs border border-[#E2E0D6] rounded">
                            <option value="cash">Cash</option>
                            <option value="card">Card</option>
                            <option value="bank">Bank Transfer</option>
                            <option value="online">Online</option>
                          </select>
                        </div>
                        <input type="number" min={1} value={payAmount} onChange={(e) => setPayAmount(Number(e.target.value))} className="w-full px-3 py-2 text-xs font-mono border border-[#E2E0D6] rounded" />
                        <button type="submit" className="w-full py-2 text-xs font-medium rounded bg-[#38A333] text-white cursor-pointer">Post Ledger Entry</button>
                      </form>
                    )}

                    <div className={`${canFinanceWrite ? 'lg:col-span-8' : 'lg:col-span-12'} bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-4`}>
                      <h3 className="font-semibold text-sm">Recent Invoices & Settlements</h3>
                      <div className="divide-y divide-[#E2E0D6] text-xs tabular-nums">
                        {((finance?.payments || []) as Record<string, unknown>[]).map((p) => (
                          <div key={String(p.id)} className="py-2.5 flex items-center justify-between gap-3">
                            <div>
                              <button type="button" onClick={() => openFolio(String(p.reservation_reference))} className="font-mono text-[#1B6BB0] hover:underline cursor-pointer">
                                {String(p.invoice_number)}
                              </button>{' '}
                              · {String(p.reservation_reference)} · {String(p.guest_name)}
                            </div>
                            <div className="font-mono font-semibold">
                              {p.payment_type === 'refund' ? '-' : ''}NPR {Number(p.amount_npr).toLocaleString()} ({String(p.method)})
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 12. REPORTS & KPIs */}
              {activeMod === 'reports' && <ReportsAnalyticsPanel onNotify={notify} />}

              {/* 13. VISUAL CMS & MEDIA LIBRARY SUITE */}
              {activeMod === 'cms' && (
                <CmsMediaSuite
                  roomTypes={roomTypes}
                  hotelSettings={hotelSettings}
                  menu={menuItems}
                  spaServices={spaServices}
                  banquetVenues={banquetVenues}
                  onUpdateHotelSettings={setHotelSettings}
                  onNotify={notify}
                  onRefreshPublicData={onRefreshPublicData}
                />
              )}

              {/* 13b. RESEND TRANSACTIONAL EMAIL CONSOLE */}
              {activeMod === 'emails' && <EmailNotificationsPanel onNotify={notify} />}

              {/* 14. THIRD-PARTY INTEGRATIONS */}
              {activeMod === 'integrations' && integrations && (
                <div className="grid lg:grid-cols-12 gap-6">
                  <div className="lg:col-span-7 space-y-4">
                    {integrations.providers.map((p) => (
                      <div key={p.id} className="bg-white border border-[#E2E0D6] rounded-lg p-5 flex flex-wrap items-center justify-between gap-4">
                        <div>
                          <div className="text-xs font-mono text-[#1B6BB0] uppercase">{p.category} · {p.status.replace('_', ' ')}</div>
                          <div className="text-base font-semibold text-[#18201B] mt-0.5">{p.name}</div>
                          <div className="text-xs text-[#525C56] mt-0.5">
                            {p.base_url || 'No endpoint configured'} · {p.has_credentials ? 'Encrypted credentials stored' : 'Credentials not set'}
                          </div>
                          {p.last_error && <div className="text-xs text-red-700 mt-1">{p.last_error}</div>}
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={async () => {
                              const res = await apiRequest<{ connected: boolean; message: string }>(`/api/v1/admin/integrations/${p.id}/test`, { method: 'POST' });
                              notify(res.message);
                              loadModuleData('integrations');
                            }}
                            className="px-3 py-1.5 text-xs font-medium rounded border border-[#E2E0D6] hover:bg-[#F3F1EA] cursor-pointer"
                          >
                            Test Connection
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/v1/admin/integrations/${p.id}/sync`, { method: 'POST' });
                                notify('Canonical reconciliation completed.');
                                loadModuleData('integrations');
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Sync blocked');
                              }
                            }}
                            className="px-3 py-1.5 text-xs font-medium rounded bg-[#1B6BB0] text-white cursor-pointer"
                          >
                            Run Sync
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      try {
                        await apiRequest(`/api/v1/admin/integrations/${intProviderId}/configure`, {
                          method: 'POST',
                          body: JSON.stringify({
                            base_url: intBaseUrl,
                            api_key: intApiKey,
                            webhook_secret: intWebhookSecret,
                          }),
                        });
                        setIntApiKey('');
                        setIntWebhookSecret('');
                        notify('Credentials encrypted with AES-256-GCM and saved.');
                        loadModuleData('integrations');
                      } catch (err) {
                        notify(err instanceof Error ? err.message : 'Configuration rejected');
                      }
                    }}
                    className="lg:col-span-5 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
                  >
                    <h3 className="font-semibold text-sm">Configure External Provider Adapter</h3>
                    <select value={intProviderId} onChange={(e) => setIntProviderId(e.target.value)} className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded">
                      {integrations.providers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                    <input type="url" required value={intBaseUrl} onChange={(e) => setIntBaseUrl(e.target.value)} placeholder="https://api.provider.example/v1" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                    <input type="password" value={intApiKey} onChange={(e) => setIntApiKey(e.target.value)} placeholder="Provider API Key (stored AES-256 encrypted)" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                    <input type="password" value={intWebhookSecret} onChange={(e) => setIntWebhookSecret(e.target.value)} placeholder="Webhook Signing Secret" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                    <button type="submit" className="w-full py-2 text-xs font-medium rounded bg-[#38A333] text-white cursor-pointer">Save Encrypted Adapter Config</button>
                  </form>
                </div>
              )}

              {/* 15. STAFF, SESSIONS, NOTIFICATION TEMPLATES & RBAC */}
              {activeMod === 'staff' && staffMgmt && (
                <div className="space-y-6">
                  <div className="grid lg:grid-cols-12 gap-6">
                    <form
                      onSubmit={async (e) => {
                        e.preventDefault();
                        await apiRequest('/api/v1/admin/staff', {
                          method: 'POST',
                          body: JSON.stringify({
                            full_name: newStaffName,
                            email: newStaffEmail,
                            role: newStaffRole,
                            password: newStaffPass,
                          }),
                        });
                        setNewStaffName('');
                        setNewStaffEmail('');
                        setNewStaffPass('');
                        notify('Staff user provisioned.');
                        loadModuleData('staff');
                      }}
                      className="lg:col-span-4 bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3 h-fit"
                    >
                      <h3 className="font-semibold text-sm">Add Staff User (15 RBAC Roles)</h3>
                      <input required type="text" value={newStaffName} onChange={(e) => setNewStaffName(e.target.value)} placeholder="Full Name" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                      <input required type="email" value={newStaffEmail} onChange={(e) => setNewStaffEmail(e.target.value)} placeholder="staff@hotelanand.com" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                      <select value={newStaffRole} onChange={(e) => setNewStaffRole(e.target.value as StaffRole)} className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded">
                        {[
                          'super_admin',
                          'owner',
                          'manager',
                          'front_office_manager',
                          'reception',
                          'booking_manager',
                          'housekeeping',
                          'maintenance',
                          'restaurant_manager',
                          'kitchen_head',
                          'restaurant_junior',
                          'accountant',
                          'content_editor',
                          'marketing',
                          'viewer',
                        ].map((r) => (
                          <option key={r} value={r}>{r}</option>
                        ))}
                      </select>
                      <input required minLength={8} type="password" value={newStaffPass} onChange={(e) => setNewStaffPass(e.target.value)} placeholder="Initial Password (8+ chars)" className="w-full px-3 py-2 text-xs border border-[#E2E0D6] rounded" />
                      <button type="submit" className="w-full py-2 text-xs font-medium rounded bg-[#38A333] text-white cursor-pointer">Provision Staff Account</button>
                    </form>

                    <div className="lg:col-span-8 space-y-5">
                      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5">
                        <h3 className="font-semibold text-sm mb-3">Staff Accounts & Access Controls</h3>
                        <div className="divide-y divide-[#E2E0D6] text-xs">
                          {staffMgmt.users.map((u) => {
                            const uid = Number(u.id);
                            return (
                              <div key={String(uid)} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                                <div>
                                  <div className="font-medium">{String(u.full_name)} ({String(u.email)})</div>
                                  <div className="font-mono text-[#1B6BB0]">{String(u.role)} · {u.active ? 'Active' : 'Disabled'}</div>
                                </div>
                                <div className="flex flex-wrap items-center gap-2">
                                  <input
                                    type="password"
                                    value={resetPassMap[uid] || ''}
                                    onChange={(e) => setResetPassMap((p) => ({ ...p, [uid]: e.target.value }))}
                                    placeholder="New 8+ char pass"
                                    className="w-32 px-2 py-1 border border-[#E2E0D6] rounded"
                                  />
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      if (!resetPassMap[uid] || resetPassMap[uid].length < 8) return;
                                      await apiRequest(`/api/v1/admin/staff/${uid}`, {
                                        method: 'PATCH',
                                        body: JSON.stringify({ new_password: resetPassMap[uid] }),
                                      });
                                      setResetPassMap((p) => ({ ...p, [uid]: '' }));
                                      notify('Password reset saved.');
                                    }}
                                    className="px-2 py-1 border border-[#E2E0D6] rounded cursor-pointer"
                                  >
                                    Reset Pass
                                  </button>
                                  <button
                                    type="button"
                                    onClick={async () => {
                                      try {
                                        await apiRequest(`/api/v1/admin/staff/${uid}`, {
                                          method: 'PATCH',
                                          body: JSON.stringify({ active: !Boolean(u.active) }),
                                        });
                                        loadModuleData('staff');
                                      } catch (err) {
                                        notify(err instanceof Error ? err.message : 'Update blocked');
                                      }
                                    }}
                                    className="px-2 py-1 border border-[#E2E0D6] rounded cursor-pointer"
                                  >
                                    {u.active ? 'Disable' : 'Enable'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>

                      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div>
                            <h3 className="font-semibold text-sm">Configurable RBAC Role Permissions Matrix</h3>
                            <p className="text-[11px] text-[#525C56] mt-0.5">
                              {ROLE_DESCRIPTIONS[rbacSelectedRole] || 'Configure operational module and endpoint privileges.'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-[11px] font-mono text-[#525C56]">
                              {(rbacRoles[rbacSelectedRole] || []).length}/{rbacAllPerms.length} perms
                            </span>
                            <select
                              value={rbacSelectedRole}
                              onChange={(e) => setRbacSelectedRole(e.target.value as StaffRole)}
                              className="px-2.5 py-1 text-xs border border-[#E2E0D6] rounded bg-[#FAFAF7]"
                            >
                              {Object.keys(rbacRoles).map((r) => (
                                <option key={r} value={r}>{r}</option>
                              ))}
                            </select>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                          {rbacAllPerms.map((perm) => {
                            const rolePerms = rbacRoles[rbacSelectedRole] || [];
                            const checked = rolePerms.includes(perm);
                            const isLocked = rbacSelectedRole === 'super_admin' || rbacSelectedRole === 'owner';
                            return (
                              <label key={perm} className="flex items-center gap-1.5 font-mono cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  disabled={isLocked}
                                  onChange={(e) => {
                                    const next = e.target.checked
                                      ? Array.from(new Set([...rolePerms, perm]))
                                      : rolePerms.filter((x) => x !== perm);
                                    setRbacRoles((prev) => ({ ...prev, [rbacSelectedRole]: next }));
                                  }}
                                />
                                <span>{perm}</span>
                              </label>
                            );
                          })}
                        </div>
                        {rbacSelectedRole !== 'super_admin' && rbacSelectedRole !== 'owner' ? (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await apiRequest(`/api/v1/admin/rbac/permissions/${rbacSelectedRole}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ permissions: rbacRoles[rbacSelectedRole] || [] }),
                                });
                                notify(`Saved RBAC permissions for ${rbacSelectedRole}.`);
                              } catch (err) {
                                notify(err instanceof Error ? err.message : 'Unable to save RBAC policy');
                              }
                            }}
                            className="px-3 py-1.5 rounded bg-[#1B6BB0] text-white text-xs font-medium cursor-pointer"
                          >
                            Save Permissions for {rbacSelectedRole}
                          </button>
                        ) : (
                          <p className="text-[11px] text-[#525C56]">
                            Super Admin retains unrestricted privileges including API &amp; Owner Review; Owner retains full property governance excluding SuperAdmin API keys.
                          </p>
                        )}
                      </div>

                      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5">
                        <h3 className="font-semibold text-sm mb-3">Active Login Sessions ({activeSessions.length})</h3>
                        <div className="divide-y divide-[#E2E0D6] text-xs">
                          {activeSessions.map((s) => (
                            <div key={String(s.id)} className="py-2 flex items-center justify-between gap-2">
                              <div>
                                <span className="font-medium">{String(s.full_name)}</span> ({String(s.role)}) · Expires {String(s.expires_at).slice(0, 10)}
                              </div>
                              <button
                                type="button"
                                onClick={async () => {
                                  await apiRequest(`/api/v1/admin/sessions/${s.id}`, { method: 'DELETE' });
                                  notify('Session revoked.');
                                  loadModuleData('staff');
                                }}
                                className="text-red-700 hover:underline cursor-pointer"
                              >
                                Revoke
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="bg-white border border-[#E2E0D6] rounded-lg p-5">
                        <h3 className="font-semibold text-sm mb-3">Recent Security Audit Trail</h3>
                        <div className="divide-y divide-[#E2E0D6] text-xs font-mono">
                          {staffMgmt.audits.slice(0, 10).map((a) => (
                            <div key={String(a.id)} className="py-2 flex justify-between gap-2">
                              <span className="truncate">{String(a.actor_email)} · {String(a.action)} ({String(a.entity_type)})</span>
                              <span className="text-[#525C56] shrink-0">{String(a.created_at)}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {/* 16. OPENAPI, PARTNER API KEYS & OWNER REVIEW CHECKLIST (SUPERADMIN ONLY) */}
              {activeMod === 'api_checklist' && staff.role === 'super_admin' && (
                <OwnerReviewChecklistPanel
                  phasesChecklist={PHASES_CHECKLIST}
                  onNotify={notify}
                  onCreatedKey={(k) => {
                    setCreatedApiKey(k);
                    loadModuleData('api_checklist');
                  }}
                  createdApiKey={createdApiKey}
                />
              )}
            </>
          )}
        </div>
      </main>
    </div>
  );
};
