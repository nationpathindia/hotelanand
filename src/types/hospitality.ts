export type LanguageCode = 'en' | 'ne' | 'hi';

export type StaffRole =
  | 'super_admin'
  | 'owner'
  | 'manager'
  | 'front_office_manager'
  | 'reception'
  | 'booking_manager'
  | 'housekeeping'
  | 'maintenance'
  | 'restaurant_manager'
  | 'kitchen_head'
  | 'restaurant_junior'
  | 'accountant'
  | 'content_editor'
  | 'marketing'
  | 'viewer';

export interface StaffSession {
  id: number;
  full_name: string;
  email: string;
  role: StaffRole;
  permissions: string[];
}

export type RoomStatus =
  | 'available'
  | 'reserved'
  | 'occupied'
  | 'dirty'
  | 'cleaning'
  | 'inspected'
  | 'out_of_service'
  | 'maintenance';

export type ReservationStatus =
  | 'inquiry'
  | 'pending'
  | 'tentative'
  | 'confirmed'
  | 'checked_in'
  | 'checked_out'
  | 'cancelled'
  | 'no_show';

export type PaymentStatus = 'unpaid' | 'partial' | 'paid' | 'refunded';

export type LocalizedText = Record<LanguageCode, string>;

export type MediaAssetCategory =
  | 'A. Hotel exterior'
  | 'B. Main entrance'
  | 'C. Reception and lobby'
  | 'D. Pashupati Suite'
  | 'E. Kutumba Family Room'
  | 'F. Namah AC Deluxe'
  | 'G. OM Non-AC Room'
  | 'H. Ashram Dormitory'
  | 'I. Bathrooms'
  | 'J. Restaurant and dining'
  | 'K. Food photography'
  | 'L. Spa'
  | 'M. Yoga'
  | 'N. Banquet'
  | 'O. Boardroom'
  | 'P. Meeting facilities'
  | 'Q. Rooftop and views'
  | 'R. Corridors and common areas'
  | 'S. Spiritual and local experiences'
  | 'T. Other hotel facilities';

export interface MediaAsset {
  id: number;
  asset_code: string;
  original_filename: string;
  title: string;
  category: string;
  url: string;
  alt_text: string;
  caption: string;
  room_type_id: string | null;
  source: 'official_website' | 'owner_uploaded' | 'dev_placeholder';
  verification_status: 'verified_official' | 'owner_uploaded' | 'needs_confirmation';
  approval_status: 'approved' | 'pending_owner_review' | 'rejected';
  is_featured: boolean;
  sort_order: number;
  width?: number;
  height?: number;
  file_size?: number;
  focal_point?: string;
  crop_json?: string;
  created_at: string;
}

export interface HotelSettings {
  id: number;
  name: string;
  tagline: string;
  address: string;
  city: string;
  country: string;
  phone_primary: string;
  phone_secondary: string;
  phone_front_desk: string;
  whatsapp: string;
  email: string;
  website: string;
  timezone: string;
  currency: string;
  checkin_time: string;
  checkout_time: string;
  tax_rate_percent: number;
  service_charge_percent: number;
  tax_requires_confirmation: boolean;
  wifi_ssid: string;
  wifi_instructions: string;
  latitude: number;
  longitude: number;
  pashupatinath_distance_m: number;
  airport_distance_km: number;
  updated_at: string;
}

export interface RoomType {
  id: string;
  slug: string;
  code: string;
  name: LocalizedText;
  subtitle: LocalizedText;
  description: LocalizedText;
  base_rate_npr: number;
  extra_adult_npr: number;
  extra_child_npr: number;
  max_adults: number;
  max_children: number;
  max_occupancy: number;
  bed_configuration: string;
  area_sqm: number;
  area_verified: boolean;
  rate_verified: boolean;
  confirmation_notes: string;
  bathroom_features: string;
  seating_area: string;
  entertainment: string;
  has_ac: boolean;
  amenities: string[];
  images: string[];
  featured: boolean;
  requires_confirmation: boolean;
  sort_order: number;
}

export interface PhysicalRoom {
  id: number;
  room_number: string;
  room_type_id: string;
  room_type_name?: string;
  floor: number;
  status: RoomStatus;
  notes: string;
  is_blocked: boolean;
  block_reason?: string | null;
  updated_at: string;
}

export interface RatePlan {
  id: string;
  code: string;
  name: LocalizedText;
  description: LocalizedText;
  multiplier: number;
  flat_addon_npr: number;
  includes_breakfast: boolean;
  refundable: boolean;
  min_stay: number;
  max_stay: number;
  active: boolean;
}

export interface PromotionItem {
  id: number;
  code: string;
  title: string;
  discount_percent: number;
  valid_from: string;
  valid_to: string;
  min_nights: number;
  usage_limit: number | null;
  used_count: number;
  requires_confirmation: boolean;
  active: boolean;
}

export type YieldRuleType = 'occupancy' | 'weekend' | 'festival' | 'lead_time' | 'length_of_stay';

export interface YieldRule {
  id: number;
  name: string;
  rule_type: YieldRuleType;
  room_type_id: string | null;
  adjustment_type: 'percent' | 'flat_npr';
  adjustment_value: number;
  min_occupancy_pct: number | null;
  max_occupancy_pct: number | null;
  min_lead_days: number | null;
  max_lead_days: number | null;
  min_nights: number | null;
  days_of_week: string;
  start_date: string;
  end_date: string;
  stack_mode: 'stack' | 'highest_priority' | 'exclusive';
  priority: number;
  requires_approval: boolean;
  active: boolean;
  badge_text: string;
  updated_by: string;
  updated_at: string;
}

export interface YieldGuardrail {
  room_type_id: string;
  room_type_name?: string;
  base_rate_npr?: number;
  dynamic_pricing_enabled: boolean;
  min_rate_npr: number;
  max_rate_npr: number;
  max_discount_percent: number;
  max_surge_percent: number;
  auto_apply_threshold_percent: number;
  updated_by: string;
  updated_at: string;
}

export interface YieldMatchedRuleSummary {
  id: number;
  name: string;
  rule_type: string;
  adjustment_type: 'percent' | 'flat_npr';
  adjustment_value: number;
  delta_npr: number;
  badge_text: string;
}

export interface YieldSnapshot {
  id: number;
  room_type_id: string;
  room_type_name?: string;
  target_date: string;
  base_rate_npr: number;
  computed_rate_npr: number;
  occupancy_percent: number;
  applied_rules: YieldMatchedRuleSummary[];
  status: 'applied' | 'pending_approval' | 'approved' | 'rejected';
  acted_by: string;
  created_at: string;
}

export interface YieldSimulationNight {
  date: string;
  occupancy_percent: number;
  base_rate_npr: number;
  effective_rate_npr: number;
  adjustment_percent: number;
  guardrail_clamped: boolean;
  manual_override_label: string | null;
  matched_rules: YieldMatchedRuleSummary[];
  badges: string[];
}

export interface AvailabilityResult {
  room_type: RoomType;
  total_physical_rooms: number;
  available_rooms: number;
  nights: number;
  dynamic_pricing?: {
    base_nightly_npr: number;
    effective_nightly_npr: number;
    adjustment_percent: number;
    occupancy_percent: number;
    badges: string[];
    matched_rules: YieldMatchedRuleSummary[];
  };
  rate_plans: {
    rate_plan: RatePlan;
    nightly_rate_npr: number;
    base_nightly_npr?: number;
    subtotal_npr: number;
    extra_guest_npr: number;
    discount_npr: number;
    service_charge_npr: number;
    tax_npr: number;
    total_npr: number;
    eligible: boolean;
    ineligible_reason?: string;
  }[];
}

export type GuestIdType = 'citizenship' | 'passport' | 'national_id' | 'driving_license' | 'voter_id' | '';

export interface GuestProfile {
  id: number;
  full_name: string;
  email: string;
  phone: string;
  country: string;
  vip_status: 'standard' | 'vip' | 'returning' | 'corporate';
  vip_manual_lock?: boolean;
  preferences: string;
  notes: string;
  id_type?: GuestIdType;
  id_number?: string;
  id_issuing_country?: string;
  id_expiry?: string;
  id_front_image?: string;
  id_back_image?: string;
  dob?: string;
  address?: string;
  company_name?: string;
  company_vat_pan?: string;
  purpose_of_visit?: string;
  arriving_from?: string;
  next_destination?: string;
  kyc_verified_at?: string | null;
  kyc_verified_by?: string | null;
  total_stays: number;
  lifetime_spend_npr?: number;
  created_at: string;
}

export interface GuestAutocompleteMatch extends GuestProfile {
  last_room_type?: string | null;
  last_room_number?: string | null;
  last_stay_date?: string | null;
  has_kyc: boolean;
}

export interface Reservation {
  id: number;
  reference: string;
  guest_id: number;
  guest_name?: string;
  guest_email?: string;
  guest_phone?: string;
  guest_country?: string;
  guest_vip_status?: 'standard' | 'vip' | 'returning' | 'corporate';
  guest_preferences?: string;
  guest_total_stays?: number;
  guest_id_type?: string;
  guest_id_number?: string;
  guest_kyc_verified_at?: string | null;
  room_type_id: string;
  room_type_name?: string;
  rate_plan_id: string;
  assigned_room_id: number | null;
  assigned_room_number?: string | null;
  check_in: string;
  check_out: string;
  nights: number;
  adults: number;
  children: number;
  rooms_count: number;
  booking_source: string;
  booking_type: 'individual' | 'family' | 'group' | 'corporate' | 'walk_in';
  status: ReservationStatus;
  promo_code: string | null;
  subtotal_npr: number;
  discount_npr: number;
  extras_npr: number;
  service_charge_npr: number;
  tax_npr: number;
  total_npr: number;
  paid_npr: number;
  payment_status: PaymentStatus;
  payment_method: string;
  payment_txn_ref?: string;
  qr_verified_at?: string | null;
  qr_verified_by?: string | null;
  checked_in_at?: string | null;
  checked_in_by?: string | null;
  checked_out_at?: string | null;
  checked_out_by?: string | null;
  special_requests: string;
  internal_notes: string;
  created_at: string;
  updated_at: string;
}

export interface CmsPage {
  slug: string;
  title: LocalizedText;
  seo_title: LocalizedText;
  seo_description: LocalizedText;
  status: 'draft' | 'published';
  requires_confirmation: boolean;
  nav_visible?: boolean;
  featured_image?: string;
  canonical_url?: string;
  og_image?: string;
  updated_at: string;
}

export type CmsBlockType =
  | 'hero'
  | 'heading'
  | 'text'
  | 'rich_text'
  | 'image'
  | 'video'
  | 'gallery'
  | 'gallery_grid'
  | 'image_text'
  | 'columns'
  | 'grid'
  | 'container'
  | 'button'
  | 'cta'
  | 'spacer'
  | 'divider'
  | 'accordion'
  | 'tabs'
  | 'carousel'
  | 'room_cards'
  | 'room_comparison'
  | 'booking_widget'
  | 'restaurant'
  | 'spa'
  | 'yoga'
  | 'offers'
  | 'banquet'
  | 'boardroom'
  | 'facility_cards'
  | 'service_cards'
  | 'testimonials'
  | 'faq'
  | 'map'
  | 'contact'
  | 'newsletter'
  | 'social_links';

export interface VisualBlockStyle {
  bgColor?: string;
  gradient?: string;
  bgImage?: string;
  textColor?: string;
  headingColor?: string;
  accentColor?: string;
  paddingY?: 'none' | 'sm' | 'md' | 'lg' | 'xl';
  paddingX?: 'none' | 'sm' | 'md' | 'lg';
  maxWidth?: 'narrow' | 'standard' | 'wide' | 'full';
  borderRadius?: 'none' | 'sm' | 'md' | 'lg';
  shadow?: 'none' | 'sm' | 'md';
  borderWidth?: '0' | '1';
  borderColor?: string;
  align?: 'left' | 'center' | 'right';
  fontFamily?: 'sans' | 'serif' | 'mono';
  headingSize?: 'sm' | 'md' | 'lg' | 'xl';
  hideOnDesktop?: boolean;
  hideOnTablet?: boolean;
  hideOnMobile?: boolean;
  customClass?: string;
  columnsCount?: 2 | 3 | 4;
}

export interface CmsSection {
  id: string;
  page_slug: string;
  block_type: CmsBlockType;
  sort_order: number;
  visible: boolean;
  status: 'draft' | 'in_review' | 'approved' | 'published' | 'scheduled';
  scheduled_at: string | null;
  content: Record<LanguageCode, Record<string, unknown>> & { _style?: VisualBlockStyle };
  updated_at: string;
}

export interface HeaderNavItem {
  id: string;
  route: string;
  label: LocalizedText;
  visible: boolean;
  children?: { id: string; route: string; roomTypeId?: string; label: LocalizedText }[];
}

export interface FooterColumnConfig {
  id: string;
  title: LocalizedText;
  links: { label: LocalizedText; route: string; roomTypeId?: string }[];
}

export interface SiteChromeConfig {
  header: {
    logoUrl: string;
    brandName: LocalizedText;
    tagline: LocalizedText;
    sticky: boolean;
    bgColor: string;
    textColor: string;
    ctaLabel: LocalizedText;
    ctaRoute: string;
    ctaColor: string;
    showLanguageSwitcher: boolean;
    navItems: HeaderNavItem[];
  };
  footer: {
    bgColor: string;
    textColor: string;
    description: LocalizedText;
    copyright: LocalizedText;
    socialLinks: { label: string; url: string; handle: string; confirmed: boolean }[];
    columns: FooterColumnConfig[];
  };
}

export interface CmsTemplate {
  id: string;
  name: string;
  scope: 'section' | 'page';
  category: string;
  block_type: string;
  is_shared: boolean;
  template_json: Record<string, unknown>;
  created_by: string;
  created_at: string;
}

export interface SpaService {
  id: number;
  category: 'spa' | 'yoga' | 'meditation' | 'sauna_steam';
  name: LocalizedText;
  description: LocalizedText;
  duration_minutes: number;
  price_npr: number;
  requires_confirmation: boolean;
  active: boolean;
}

export interface SpaAppointment {
  id: number;
  service_id: number;
  service_name?: string;
  reservation_id: number | null;
  guest_name: string;
  guest_phone: string;
  room_number: string;
  appointment_date: string;
  appointment_time: string;
  therapist_name: string;
  status: 'scheduled' | 'in_session' | 'completed' | 'cancelled';
  price_npr: number;
  charge_to_room: boolean;
  notes: string;
  created_at: string;
}

export interface BanquetVenue {
  id: string;
  name: LocalizedText;
  venue_type: 'banquet' | 'boardroom' | 'meeting' | 'rooftop';
  capacity_theater: number;
  capacity_banquet: number;
  capacity_boardroom: number;
  base_rate_half_day_npr: number;
  base_rate_full_day_npr: number;
  equipment_json: string[];
  image_url: string;
  requires_confirmation: boolean;
  active: boolean;
}

export interface EventBooking {
  id: number;
  venue_id: string;
  venue_name?: string;
  reservation_id: number | null;
  event_title: string;
  organizer_name: string;
  organizer_email: string;
  organizer_phone: string;
  event_date: string;
  start_time: string;
  end_time: string;
  guest_count: number;
  seating_style?: 'theater' | 'banquet' | 'boardroom' | 'u_shape' | 'classroom' | 'reception';
  package_name: string;
  catering_package_name?: string;
  per_plate_npr?: number;
  hall_charge_npr?: number;
  equipment_requested: string;
  menu_notes?: string;
  beo_number?: string;
  total_npr: number;
  advance_paid_npr: number;
  payment_status?: 'unpaid' | 'partial' | 'paid';
  payment_method?: string;
  payment_txn_ref?: string;
  charge_to_folio: boolean;
  status: 'tentative' | 'confirmed' | 'in_progress' | 'completed' | 'cancelled';
  notes: string;
  created_at: string;
}

export interface EventPayment {
  id: number;
  event_booking_id: number;
  amount_npr: number;
  method: string;
  reference_note: string;
  receipt_number: string;
  recorded_by: string;
  created_at: string;
}

export interface FolioEntry {
  id: number;
  reservation_id: number;
  entry_type: 'room_charge' | 'restaurant' | 'spa' | 'event' | 'extra' | 'adjustment' | 'reversal' | 'payment' | 'refund';
  description: string;
  amount_npr: number;
  reference_id: string;
  reversed_entry_id: number | null;
  folio_bucket?: 'A' | 'B';
  recorded_by: string;
  created_at: string;
}

export interface EmailOutboxItem {
  id: number;
  idempotency_key: string | null;
  category: string;
  event_key: string;
  channel: string;
  recipient: string;
  recipient_name: string;
  subject: string;
  body: string;
  html_body: string;
  text_body: string;
  status: 'sent' | 'failed' | 'awaiting_credentials' | 'queued';
  provider_message_id: string | null;
  provider_response: string | null;
  attempts: number;
  last_error: string | null;
  sent_at: string | null;
  created_at: string;
}

export interface EmailStatusInfo {
  configured: boolean;
  status_label: 'CONNECTED' | 'AWAITING RESEND CREDENTIALS';
  missing_vars: string[];
  email_from: string;
  email_from_name: string;
  hotel_notification_email: string;
  hotel_reservation_email: string;
  hotel_contact_email: string;
  public_site_url: string;
  summary: {
    sent: number;
    failed: number;
    awaiting_credentials: number;
    total: number;
  };
}

export interface AnnouncementItem {
  id: number;
  title: LocalizedText;
  body: LocalizedText;
  cta_route: string;
  active: boolean;
  starts_at: string | null;
  ends_at: string | null;
}

export interface RestaurantMenuItem {
  id: number;
  category: string;
  name: LocalizedText;
  description: LocalizedText;
  price_npr: number;
  is_pure_veg: boolean;
  no_onion_garlic: boolean;
  allergens: string[];
  timing: string;
  available: boolean;
  image_url: string;
}

export interface RestaurantOrderItem {
  menu_item_id?: number;
  name: string;
  qty: number;
  price_npr: number;
  note?: string;
  no_onion_garlic?: boolean;
}

export interface RestaurantOrder {
  id: number;
  reservation_id: number | null;
  room_number: string;
  table_number?: string;
  order_type?: 'dine_in' | 'room_service' | 'takeaway' | 'local_delivery';
  source?: 'pos' | 'qr_table' | 'qr_room';
  guest_name: string;
  items_json: string;
  kitchen_notes?: string;
  subtotal_npr?: number;
  service_charge_npr?: number;
  tax_npr?: number;
  delivery_fee_npr?: number;
  total_npr: number;
  charge_to_room: boolean;
  payment_status?: 'open' | 'billed_to_room' | 'paid' | 'cancelled';
  payment_method?: 'unpaid' | 'room_folio' | 'cash' | 'card' | 'nepal_qr';
  payment_txn_ref?: string;
  bill_number?: string;
  kot_printed_count?: number;
  settled_at?: string | null;
  status: 'received' | 'preparing' | 'ready' | 'served' | 'cancelled';
  delivery_status?: 'pending' | 'ready_for_pickup' | 'out_for_delivery' | 'delivered';
  assigned_runner?: string;
  delivery_location?: string;
  delivery_phone?: string;
  prep_started_at?: string | null;
  ready_at?: string | null;
  delivered_at?: string | null;
  created_by: string;
  created_at: string;
}

export interface NightAuditRecord {
  id: number;
  audit_date: string;
  status: 'open' | 'closed';
  rooms_posted_count: number;
  room_revenue_npr: number;
  fnb_revenue_npr: number;
  spa_event_revenue_npr: number;
  total_collected_npr: number;
  occupancy_percent: number;
  adr_npr: number;
  revpar_npr: number;
  snapshot_json: string;
  closed_by: string;
  closed_at: string;
}

export interface AirportTransfer {
  id: number;
  reservation_id: number | null;
  reservation_reference?: string;
  direction: 'pickup' | 'drop' | 'darshan_shuttle';
  guest_name: string;
  guest_phone: string;
  flight_number: string;
  transfer_date: string;
  transfer_time: string;
  vehicle_type: string;
  driver_name: string;
  fee_npr: number;
  posted_to_folio: boolean;
  status: 'scheduled' | 'driver_assigned' | 'en_route' | 'completed' | 'cancelled';
  notes: string;
  updated_by: string;
  created_at: string;
}

export interface HousekeepingTask {
  id: number;
  room_id: number;
  room_number?: string;
  task_type: 'turnover' | 'stayover' | 'deep_clean' | 'inspection';
  status: 'dirty' | 'cleaning' | 'inspection' | 'ready';
  priority: 'low' | 'normal' | 'high' | 'urgent';
  assigned_to: string;
  checklist_json: string;
  notes: string;
  updated_at: string;
}

export interface MaintenanceTicket {
  id: number;
  room_id: number | null;
  room_number?: string | null;
  location: string;
  category: string;
  priority: 'low' | 'normal' | 'high' | 'urgent';
  status: 'reported' | 'assigned' | 'in_progress' | 'completed' | 'verified';
  description: string;
  assigned_to: string;
  takes_room_out_of_service: boolean;
  image_url?: string | null;
  resolution_notes?: string;
  verified_by?: string | null;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface GuestServiceRequest {
  id: number;
  room_number: string;
  guest_name: string;
  category:
    | 'towels'
    | 'water'
    | 'housekeeping'
    | 'laundry'
    | 'room_assistance'
    | 'airport_transfer'
    | 'transportation'
    | 'wifi_issue'
    | 'general';
  priority: 'normal' | 'high' | 'urgent';
  status: 'pending' | 'in_progress' | 'completed' | 'cancelled';
  details: string;
  source: 'qr' | 'front_desk' | 'guest_portal';
  assigned_to: string;
  created_at: string;
  updated_at: string;
}

export interface EventInquiry {
  id: number;
  inquiry_type: 'banquet' | 'boardroom' | 'meeting' | 'group_accommodation' | 'corporate' | 'contact';
  contact_name: string;
  organization: string;
  email: string;
  phone: string;
  event_date: string | null;
  guest_count: number;
  rooms_required: number;
  food_requirements: string;
  quote_npr: number | null;
  status: 'new' | 'quoted' | 'follow_up' | 'confirmed' | 'closed';
  notes: string;
  created_at: string;
}

export interface IntegrationProvider {
  id: string;
  name: string;
  category: 'pms' | 'channel_manager' | 'ota' | 'payment' | 'messaging' | 'accounting';
  status: 'not_configured' | 'configured' | 'connected' | 'syncing' | 'error' | 'disabled';
  sync_direction: 'inbound' | 'outbound' | 'bidirectional';
  source_of_truth: 'internal_hms' | 'external_provider';
  base_url: string;
  has_credentials: boolean;
  last_sync_at: string | null;
  next_sync_at: string | null;
  last_error: string | null;
}

export interface OwnerReviewScreen {
  screen_key: string;
  screen_name: string;
  module_group: string;
  dev_status: 'Not Started' | 'In Progress' | 'Completed' | 'Blocked';
  test_status: 'Not Tested' | 'Tested';
  owner_status: 'Owner Review Required' | 'Changes Requested' | 'Approved';
  owner_notes: string;
  updated_at: string;
}

export interface ChecklistPhase {
  phase: string;
  title: string;
  status: 'Not Started' | 'In Progress' | 'Completed' | 'Blocked';
  test_status: 'Tested' | 'Not Tested';
  owner_review: 'Owner Review Required' | 'Approved' | 'Changes Requested';
  items: { label: string; done: boolean; verified: boolean }[];
}

export interface GuestReview {
  id: number;
  reservation_id: number | null;
  booking_reference: string;
  room_type_id: string;
  room_type_name?: string;
  guest_name: string;
  guest_email?: string;
  origin: string;
  rating_overall: number;
  rating_cleanliness: number;
  rating_staff: number;
  rating_dining: number;
  rating_location: number;
  title: string;
  comment: string;
  source: 'website' | 'post_checkout_invite' | 'qr_hub' | 'hotelanand_verified' | 'staff_entry';
  verified_stay: boolean;
  featured: boolean;
  status: 'pending' | 'published' | 'hidden';
  staff_reply: string;
  replied_by: string | null;
  replied_at: string | null;
  lang: LanguageCode;
  created_at: string;
  updated_at: string;
}

export interface ReviewSummary {
  total_published: number;
  total_pending: number;
  total_hidden: number;
  verified_count: number;
  average_rating: number;
  category_averages: {
    cleanliness: number;
    staff: number;
    dining: number;
    location: number;
  };
  distribution: Record<number, number>;
}

export interface AutomationRule {
  rule_key: string;
  name: string;
  description: string;
  category: string;
  enabled: boolean;
  schedule_minutes: number;
  config: Record<string, unknown>;
  last_run_at: string | null;
  last_status: string;
  last_summary: string;
  total_runs: number;
  updated_by: string;
  updated_at: string;
}

export interface AutomationLog {
  id: number;
  rule_key: string;
  trigger_type: 'scheduled' | 'manual' | 'event';
  status: 'success' | 'skipped' | 'error';
  affected_count: number;
  summary: string;
  details_json: string;
  executed_by: string;
  created_at: string;
}

export interface NightAuditSnapshot {
  audit_date: string;
  total_rooms: number;
  occupied_rooms: number;
  occupancy_percent: number;
  room_revenue_npr: number;
  dining_revenue_npr: number;
  spa_revenue_npr: number;
  event_revenue_npr: number;
  collected_npr: number;
  outstanding_npr: number;
  adr_npr: number;
  revpar_npr: number;
  arrivals_count: number;
  departures_count: number;
  open_housekeeping: number;
  open_maintenance: number;
  notes: string;
  run_by: string;
  created_at: string;
}

export interface HousekeepingChecklistItem {
  label: string;
  done: boolean;
}

export interface SyncedRoomRecord {
  id: number;
  room_number: string;
  room_type_id: string;
  room_type_code: string;
  room_type_name: string;
  floor: number;
  status: RoomStatus;
  notes: string;
  is_blocked: boolean;
  block_reason: string | null;
  updated_at: string;
  current_stay: {
    reservation_id: number;
    reference: string;
    guest_name: string;
    guest_phone: string;
    check_in: string;
    check_out: string;
    total_npr: number;
    paid_npr: number;
    balance_npr: number;
    payment_status: PaymentStatus;
  } | null;
  next_arrival: {
    reservation_id: number;
    reference: string;
    guest_name: string;
    check_in: string;
    check_out: string;
    status: ReservationStatus;
  } | null;
  open_housekeeping: {
    id: number;
    task_type: string;
    status: 'dirty' | 'cleaning' | 'inspection' | 'ready';
    priority: string;
    assigned_to: string;
    notes: string;
    checklist: HousekeepingChecklistItem[];
  } | null;
  open_maintenance: {
    id: number;
    category: string;
    priority: string;
    status: string;
    description: string;
    assigned_to: string;
    takes_room_out_of_service: boolean;
  } | null;
  open_qr_count: number;
  recent_history: {
    id: number;
    from_status: string;
    to_status: string;
    reason: string;
    changed_by: string;
    created_at: string;
  }[];
}

export interface CategoryInventorySummary {
  room_type_id: string;
  code: string;
  name: string;
  base_rate_npr: number;
  total_physical: number;
  ready_available: number;
  occupied: number;
  reserved: number;
  dirty_cleaning: number;
  maintenance_blocked: number;
  sellable_today: number;
  unassigned_active: number;
}

export interface InventoryDateForecast {
  date: string;
  categories: Record<string, { sellable: number; booked: number; blocked: number; total_physical: number }>;
}

export interface RoomInventoryOverview {
  server_date: string;
  rooms: SyncedRoomRecord[];
  category_summary: CategoryInventorySummary[];
  date_forecast: InventoryDateForecast[];
  calendar: {
    from: string;
    to: string;
    rooms: { id: number; room_number: string; room_type_id: string; floor: number; status: RoomStatus; is_blocked: boolean; room_type_code: string }[];
    reservations: {
      id: number;
      reference: string;
      assigned_room_id: number | null;
      room_type_id: string;
      check_in: string;
      check_out: string;
      status: ReservationStatus;
      nights: number;
      total_npr: number;
      guest_name: string;
    }[];
  };
  staff_roster: { id: number; full_name: string; role: StaffRole }[];
}

export interface StaffShiftNote {
  id: number;
  department: 'all' | 'frontdesk' | 'housekeeping' | 'maintenance' | 'restaurant';
  priority: 'normal' | 'urgent';
  message: string;
  author_name: string;
  author_role: string;
  pinned: boolean;
  resolved: boolean;
  resolved_by: string | null;
  created_at: string;
}

export interface MobileOpsPayload {
  server_date: string;
  staff_roster: { id: number; full_name: string; role: StaffRole }[];
  rooms: SyncedRoomRecord[];
  arrivals: Record<string, unknown>[];
  departures: Record<string, unknown>[];
  in_house: Record<string, unknown>[];
  housekeeping_tasks: Record<string, unknown>[];
  maintenance_tickets: MaintenanceTicket[];
  guest_services: GuestServiceRequest[];
  lost_and_found: Record<string, unknown>[];
  shift_notes: StaffShiftNote[];
  summary: {
    arrivals_count: number;
    departures_count: number;
    in_house_count: number;
    open_hk_count: number;
    dirty_rooms_count: number;
    open_maint_count: number;
    open_qr_count: number;
    pinned_notes_count: number;
  };
}

export interface TableReservation {
  id: number;
  booking_ref: string;
  guest_name: string;
  guest_email: string;
  guest_phone: string;
  party_size: number;
  reservation_date: string;
  time_slot: string;
  table_number: string;
  dietary_preference: 'pure_veg' | 'no_onion_garlic' | 'jain_satvik' | 'vegan';
  special_notes: string;
  status: 'pending' | 'confirmed' | 'seated' | 'completed' | 'cancelled';
  source: string;
  assigned_by: string;
  created_at: string;
  updated_at: string;
}

export interface StaffNotificationItem {
  id: number;
  category:
    | 'booking'
    | 'checkin'
    | 'checkout'
    | 'check_in'
    | 'check_out'
    | 'restaurant'
    | 'table_booking'
    | 'restaurant_order'
    | 'qr_service'
    | 'event'
    | 'inquiry'
    | 'payment'
    | 'wifi'
    | 'system';
  severity: 'info' | 'high' | 'critical';
  title: string;
  message: string;
  target_module: string;
  entity_type: string;
  entity_id: string;
  is_read: boolean;
  read_by: string | null;
  created_at: string;
}

export interface KycScanResult {
  full_name: string;
  id_type: GuestIdType;
  id_number: string;
  id_issuing_country: string;
  id_expiry: string;
  dob: string;
  country: string;
  address: string;
  confidence_notes: string;
}

export interface SeoConfigSettings {
  site_url: string;
  default_og_image: string;
  google_site_verification: string;
  bing_site_verification: string;
  ga4_measurement_id: string;
  facebook_page_url: string;
  instagram_url: string;
  price_range: string;
}

export interface SeoPageAuditItem {
  slug: string;
  url: string;
  seo_title: string;
  seo_description: string;
  title_en: string;
  title_length: number;
  description_en: string;
  description_length: number;
  has_ne: boolean;
  has_hi: boolean;
  has_og_image: boolean;
  og_image: string;
  status: string;
  score: number;
  issues: string[];
}

export interface SeoAuditReport {
  overall_score: number;
  config: SeoConfigSettings;
  sitemap_url: string;
  robots_url: string;
  sitemap_url_count: number;
  published_pages: number;
  total_pages: number;
  pages_missing_meta: number;
  media_stats: {
    total: number;
    missing_alt: number;
  };
  aggregate_rating: number;
  review_count: number;
  pages: SeoPageAuditItem[];
  media_missing_alt_count: number;
  media_missing_alt: { id: number; title: string; category: string; url: string; alt_text: string }[];
  schemas_active: string[];
}

export interface GuestPortalResponse {
  guest: {
    id: number;
    full_name: string;
    email: string;
    phone: string;
    country: string;
    vip_status: string;
    preferences: string;
    arriving_from: string;
    kyc_verified_at: string | null;
  };
  loyalty: {
    tier: 'standard' | 'returning' | 'vip' | 'corporate';
    total_stays: number;
    total_nights: number;
    lifetime_spend_npr: number;
    next_tier: string | null;
    stays_needed: number;
    spend_needed_npr: number;
    label: string;
  };
  reservations: {
    id: number;
    reference: string;
    room_type_id: string;
    room_type_name: string;
    room_image: string;
    assigned_room_number: string | null;
    check_in: string;
    check_out: string;
    nights: number;
    adults: number;
    children: number;
    rooms_count: number;
    subtotal_npr: number;
    tax_npr: number;
    extras_npr: number;
    discount_npr: number;
    total_npr: number;
    paid_npr: number;
    status: string;
    payment_status: string;
    payment_method: string;
    special_requests: string;
    created_at: string;
    folio_entries: FolioEntry[];
    payments: Record<string, unknown>[];
    wifi_access?: RoomWifiPayload | null;
  }[];
  table_bookings: TableReservation[];
}

export type WifiZoneType = 'guest_floor' | 'public_area' | 'banquet' | 'dining' | 'staff_only';
export type WifiSecurityType = 'WPA2' | 'WPA3' | 'WPA2/WPA3' | 'OPEN';
export type WifiControllerVendor =
  | 'standalone_floor_routers'
  | 'unifi_controller'
  | 'tplink_omada'
  | 'mikrotik_routeros'
  | 'radius_webhook';

export interface WifiZone {
  id: number;
  zone_code: string;
  zone_name: string;
  zone_type: WifiZoneType;
  floor_number: number;
  room_range: string;
  ssid: string;
  password: string;
  password_redacted?: boolean;
  security_type: WifiSecurityType;
  band: string;
  vlan_id: number | null;
  ap_hardware_model: string;
  ap_location_notes: string;
  ap_mac_or_ip: string;
  bandwidth_cap_mbps: number | null;
  hidden: boolean;
  active: boolean;
  last_rotated_at: string | null;
  rotated_by: string;
  notes: string;
  created_at: string;
  updated_at: string;
}

export interface WifiVoucher {
  id: number;
  code: string;
  passphrase: string;
  ssid: string;
  zone_code: string;
  guest_or_event_name: string;
  voucher_type: 'banquet_event' | 'vip_guest' | 'day_pass' | 'conference';
  reservation_id: number | null;
  event_booking_id: number | null;
  max_devices: number;
  bandwidth_cap_mbps: number | null;
  valid_from: string;
  expires_at: string;
  status: 'active' | 'revoked' | 'expired';
  issued_by: string;
  notes: string;
  created_at: string;
}

export interface WifiRotationLog {
  id: number;
  zone_id: number;
  zone_code: string;
  ssid: string;
  action: string;
  actor_email: string;
  note: string;
  created_at: string;
}

export interface WifiControllerConfig {
  vendor: WifiControllerVendor;
  enabled: boolean;
  controller_url: string;
  site_id: string;
  auto_expire_on_checkout: boolean;
  has_api_token: boolean;
  masked_token: string;
  last_sync_status: string;
  last_sync_at: string | null;
  last_sync_message: string;
}

export interface RoomWifiPayload {
  room_number: string;
  floor_number: number;
  zone_code: string;
  zone_name: string;
  ssid: string;
  password: string;
  security_type: WifiSecurityType;
  band: string;
  qr_payload: string;
  ap_location_notes: string;
  public_zones: {
    zone_code: string;
    zone_name: string;
    ssid: string;
    password: string;
    security_type: WifiSecurityType;
    band: string;
    qr_payload: string;
  }[];
}

