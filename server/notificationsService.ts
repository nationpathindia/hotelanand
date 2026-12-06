import { db } from './db.ts';
import type { StaffNotificationItem } from '../src/types/hospitality.ts';

export type NotificationCategory = StaffNotificationItem['category'];

export function emitStaffNotification(opts: {
  category: NotificationCategory;
  severity?: 'info' | 'high' | 'critical';
  title: string;
  message: string;
  targetModule: string;
  entityType?: string;
  entityId?: string | number;
}): number {
  try {
    const info = db.prepare(`
      INSERT INTO staff_notifications (category, severity, title, message, target_module, entity_type, entity_id, is_read)
      VALUES (?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      opts.category,
      opts.severity || 'info',
      opts.title.slice(0, 160),
      opts.message.slice(0, 500),
      opts.targetModule,
      String(opts.entityType || ''),
      String(opts.entityId ?? '')
    );
    return Number(info.lastInsertRowid);
  } catch {
    return 0;
  }
}

export function listStaffNotifications(limit = 50): {
  unread_count: number;
  data: StaffNotificationItem[];
  notifications: StaffNotificationItem[];
  live_counters: {
    pending_bookings: number;
    open_qr_requests: number;
    pending_table_bookings: number;
    pending_reviews: number;
    open_inquiries: number;
    qr_payments_unverified: number;
  };
} {
  const rows = db.prepare(`
    SELECT * FROM staff_notifications
    ORDER BY is_read ASC, id DESC
    LIMIT ?
  `).all(limit) as Record<string, unknown>[];

  const unreadRow = db.prepare(`SELECT COUNT(*) as c FROM staff_notifications WHERE is_read = 0`).get() as { c: number };
  const pendingBookings = (db.prepare(`SELECT COUNT(*) as c FROM reservations WHERE status IN ('pending', 'tentative', 'inquiry')`).get() as { c: number }).c;
  const openQr = (db.prepare(`SELECT COUNT(*) as c FROM guest_service_requests WHERE status IN ('pending', 'in_progress')`).get() as { c: number }).c;
  const pendingTables = (db.prepare(`SELECT COUNT(*) as c FROM table_reservations WHERE status = 'pending'`).get() as { c: number }).c;
  const pendingReviews = (db.prepare(`SELECT COUNT(*) as c FROM guest_reviews WHERE status = 'pending'`).get() as { c: number }).c;
  const openInquiries = (db.prepare(`SELECT COUNT(*) as c FROM event_inquiries WHERE status IN ('new', 'follow_up')`).get() as { c: number }).c;
  const qrUnverified = (db.prepare(`SELECT COUNT(*) as c FROM reservations WHERE payment_method IN ('online','bank') AND payment_status = 'unpaid' AND status NOT IN ('cancelled','no_show')`).get() as { c: number }).c;

  const items: StaffNotificationItem[] = rows.map((r) => ({
    id: Number(r.id),
    category: String(r.category) as StaffNotificationItem['category'],
    severity: (String(r.severity || 'info') as StaffNotificationItem['severity']),
    title: String(r.title),
    message: String(r.message),
    target_module: String(r.target_module),
    entity_type: String(r.entity_type || ''),
    entity_id: String(r.entity_id || ''),
    is_read: Boolean(r.is_read),
    read_by: r.read_by ? String(r.read_by) : null,
    created_at: String(r.created_at),
  }));

  return {
    unread_count: Number(unreadRow?.c || 0),
    data: items,
    notifications: items,
    live_counters: {
      pending_bookings: pendingBookings,
      open_qr_requests: openQr,
      pending_table_bookings: pendingTables,
      pending_reviews: pendingReviews,
      open_inquiries: openInquiries,
      qr_payments_unverified: qrUnverified,
    },
  };
}
