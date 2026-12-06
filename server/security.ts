import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { StaffRole } from '../src/types/hospitality.ts';

// Runtime-generated fallback secrets (never hardcoded literals, never persisted to repo)
const RUNTIME_SESSION_SECRET = crypto.randomBytes(32).toString('hex');
const RUNTIME_CRED_KEY = crypto.randomBytes(32);

export function getSessionSecret(): string {
  return process.env.SESSION_SECRET || RUNTIME_SESSION_SECRET;
}

function getEncryptionKey(): Buffer {
  const raw = process.env.CREDENTIAL_ENCRYPTION_KEY;
  if (raw && raw.length >= 16) {
    return crypto.createHash('sha256').update(raw).digest();
  }
  return RUNTIME_CRED_KEY;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const keyBuf = Buffer.from(keyHex, 'hex');
  const derived = crypto.scryptSync(password, salt, 64);
  if (keyBuf.length !== derived.length) return false;
  return crypto.timingSafeEqual(keyBuf, derived);
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const key = getEncryptionKey();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(ciphertext: string): string {
  const [ivHex, tagHex, dataHex] = ciphertext.split(':');
  if (!ivHex || !tagHex || !dataHex) throw new Error('Invalid encrypted credential payload');
  const key = getEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function generateToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashToken(token: string): string {
  return crypto.createHmac('sha256', getSessionSecret()).update(token).digest('hex');
}

export function isValidHttpUrl(input: string): boolean {
  try {
    const parsed = new URL(input);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.startsWith('169.254.') ||
      host.startsWith('10.') ||
      host.startsWith('192.168.') ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

export type Permission =
  | 'hms:read'
  | 'frontdesk:write'
  | 'reservations:write'
  | 'rooms:write'
  | 'rates:write'
  | 'rates:bulk_csv'
  | 'housekeeping:write'
  | 'maintenance:write'
  | 'wifi:manage'
  | 'services:write'
  | 'restaurant:order'
  | 'restaurant:write'
  | 'restaurant:void'
  | 'kitchen:read'
  | 'kitchen:write'
  | 'events:write'
  | 'finance:read'
  | 'finance:write'
  | 'finance:refund'
  | 'guests:read'
  | 'guests:write'
  | 'reviews:write'
  | 'cms:write'
  | 'integrations:manage'
  | 'staff:manage'
  | 'settings:manage'
  | 'api_keys:manage';

export const ALL_PERMISSIONS: Permission[] = [
  'hms:read',
  'frontdesk:write',
  'reservations:write',
  'rooms:write',
  'rates:write',
  'rates:bulk_csv',
  'housekeeping:write',
  'maintenance:write',
  'wifi:manage',
  'services:write',
  'restaurant:order',
  'restaurant:write',
  'restaurant:void',
  'kitchen:read',
  'kitchen:write',
  'events:write',
  'finance:read',
  'finance:write',
  'finance:refund',
  'guests:read',
  'guests:write',
  'reviews:write',
  'cms:write',
  'integrations:manage',
  'staff:manage',
  'settings:manage',
  'api_keys:manage',
];

export const DEFAULT_ROLE_PERMISSIONS: Record<StaffRole, Permission[]> = {
  super_admin: [...ALL_PERMISSIONS],
  owner: ALL_PERMISSIONS.filter((p) => p !== 'api_keys:manage'),
  manager: [
    'hms:read', 'frontdesk:write', 'reservations:write', 'rooms:write', 'rates:write', 'rates:bulk_csv',
    'housekeeping:write', 'maintenance:write', 'wifi:manage', 'services:write',
    'restaurant:order', 'restaurant:write', 'restaurant:void', 'kitchen:read', 'kitchen:write',
    'events:write', 'finance:read', 'finance:write', 'finance:refund', 'guests:read', 'guests:write',
    'reviews:write', 'cms:write', 'integrations:manage', 'settings:manage',
  ],
  front_office_manager: [
    'hms:read', 'frontdesk:write', 'reservations:write', 'rooms:write',
    'housekeeping:write', 'maintenance:write', 'services:write',
    'guests:read', 'guests:write', 'reviews:write', 'finance:read', 'finance:write', 'finance:refund',
    'events:write',
  ],
  reception: [
    'hms:read', 'frontdesk:write', 'reservations:write', 'rooms:write',
    'services:write', 'guests:read', 'guests:write', 'reviews:write', 'finance:read', 'finance:write',
  ],
  booking_manager: [
    'hms:read', 'reservations:write', 'rates:write', 'rates:bulk_csv', 'events:write',
    'guests:read', 'guests:write', 'reviews:write', 'finance:read',
  ],
  housekeeping: ['hms:read', 'housekeeping:write', 'rooms:write', 'services:write'],
  maintenance: ['hms:read', 'maintenance:write', 'wifi:manage', 'rooms:write'],
  restaurant_manager: [
    'hms:read', 'restaurant:order', 'restaurant:write', 'restaurant:void',
    'kitchen:read', 'kitchen:write', 'rates:bulk_csv', 'events:write',
  ],
  kitchen_head: ['hms:read', 'kitchen:read', 'kitchen:write'],
  restaurant_junior: ['hms:read', 'restaurant:order', 'kitchen:read'],
  accountant: ['hms:read', 'finance:read', 'finance:write', 'finance:refund', 'guests:read'],
  content_editor: ['hms:read', 'cms:write', 'reviews:write', 'restaurant:write'],
  marketing: ['hms:read', 'cms:write', 'reviews:write', 'rates:write', 'guests:read', 'events:write'],
  viewer: ['hms:read'],
};

const activeRolePermissions: Record<string, Permission[]> = { ...DEFAULT_ROLE_PERMISSIONS };

export function setDynamicRolePermissions(role: StaffRole, perms: Permission[]): void {
  if (role === 'super_admin') {
    activeRolePermissions[role] = [...ALL_PERMISSIONS];
    return;
  }
  if (role === 'owner') {
    activeRolePermissions[role] = ALL_PERMISSIONS.filter((p) => p !== 'api_keys:manage');
    return;
  }
  activeRolePermissions[role] = perms.filter((p) => ALL_PERMISSIONS.includes(p));
}

export function hasPermission(role: StaffRole, perm: Permission): boolean {
  return (activeRolePermissions[role] || DEFAULT_ROLE_PERMISSIONS[role] || []).includes(perm);
}

export function getRolePermissions(role: StaffRole): Permission[] {
  return activeRolePermissions[role] || DEFAULT_ROLE_PERMISSIONS[role] || [];
}

export function getAllRolePermissionsMap(): Record<StaffRole, Permission[]> {
  const out: Record<string, Permission[]> = {};
  for (const role of Object.keys(DEFAULT_ROLE_PERMISSIONS) as StaffRole[]) {
    out[role] = getRolePermissions(role);
  }
  return out as Record<StaffRole, Permission[]>;
}

// In-memory sliding-window rate limiter per IP + route bucket
const rateBuckets = new Map<string, { count: number; resetAt: number }>();

export function rateLimit(maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.baseUrl}${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    if (bucket.count >= maxRequests) {
      return res.status(429).json({
        error: {
          code: 'RATE_LIMITED',
          message: 'Too many requests. Please wait a moment before retrying.',
        },
      });
    }
    bucket.count += 1;
    return next();
  };
}
