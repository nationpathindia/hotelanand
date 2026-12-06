import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { URL } from 'url';
import { v2 as cloudinary } from 'cloudinary';
import { createClient } from '@supabase/supabase-js';
import { inspectImageDimensions } from './sanitize.ts';

export const LOCAL_UPLOAD_DIR = path.resolve(process.cwd(), 'public', 'uploads');

function ensureLocalUploadDir(): void {
  if (!fs.existsSync(LOCAL_UPLOAD_DIR)) {
    fs.mkdirSync(LOCAL_UPLOAD_DIR, { recursive: true });
  }
}

interface R2Config {
  accountId: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  publicBaseUrl: string;
}

function getR2Config(): R2Config | null {
  const accountId = String(process.env.R2_ACCOUNT_ID || '').trim();
  const accessKeyId = String(process.env.R2_ACCESS_KEY_ID || '').trim();
  const secretAccessKey = String(process.env.R2_SECRET_ACCESS_KEY || '').trim();
  const bucket = String(process.env.R2_BUCKET || '').trim();

  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    return null;
  }

  return {
    accountId,
    accessKeyId,
    secretAccessKey,
    bucket,
    publicBaseUrl: String(process.env.R2_PUBLIC_URL || '')
      .trim()
      .replace(/\/+$/, ''),
  };
}

function getCloudinaryConfig(): boolean {
  const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();
  const apiKey = String(process.env.CLOUDINARY_API_KEY || '').trim();
  const apiSecret = String(process.env.CLOUDINARY_API_SECRET || '').trim();

  if (!cloudName || !apiKey || !apiSecret) {
    return false;
  }

  cloudinary.config({
    cloud_name: cloudName,
    api_key: apiKey,
    api_secret: apiSecret,
    secure: true,
  });

  return true;
}

export function getSupabaseClient() {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return null;
  return createClient(url, key, { auth: { persistSession: false } });
}

export function isR2Configured(): boolean {
  return getR2Config() !== null;
}

export function isCloudinaryConfigured(): boolean {
  return getCloudinaryConfig();
}

export function isSupabaseStorageConfigured(): boolean {
  return getSupabaseClient() !== null;
}

export function getMediaStorageStatus() {
  const cloudinaryReady = getCloudinaryConfig();
  const r2 = getR2Config();
  const supabase = getSupabaseClient();

  return {
    driver: cloudinaryReady
      ? ('cloudinary' as const)
      : r2
        ? ('cloudflare_r2' as const)
        : supabase
          ? ('supabase_storage' as const)
          : ('local_uploads' as const),
    cloudinary_configured: cloudinaryReady,
    r2_configured: Boolean(r2),
    r2_public_cdn_configured: Boolean(r2?.publicBaseUrl),
    r2_bucket: r2?.bucket || null,
    supabase_storage_configured: Boolean(supabase),
  };
}

function sha256Hex(data: Buffer | string): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key: Buffer | string, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data, 'utf8').digest();
}

function encodeObjectKey(key: string): string {
  return key
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

async function signedR2Request(params: {
  cfg: R2Config;
  method: 'GET' | 'PUT' | 'DELETE';
  objectKey: string;
  body?: Buffer;
  headers?: Record<string, string>;
}): Promise<globalThis.Response> {
  const { cfg, method, objectKey, body, headers = {} } = params;
  const host = `${cfg.accountId}.r2.cloudflarestorage.com`;
  const cleanKey = objectKey.replace(/^\/+/, '');
  const canonicalUri = `/${encodeURIComponent(cfg.bucket)}/${encodeObjectKey(cleanKey)}`;
  const url = `https://${host}${canonicalUri}`;

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);
  const region = 'auto';
  const service = 's3';

  const payloadHash = body
    ? sha256Hex(body)
    : 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855';

  const normalizedHeaders: Record<string, string> = {
    host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };

  for (const [key, value] of Object.entries(headers)) {
    normalizedHeaders[key.toLowerCase()] = value.trim();
  }

  const sortedKeys = Object.keys(normalizedHeaders).sort();
  const canonicalHeaders = sortedKeys
    .map((key) => `${key}:${normalizedHeaders[key]}\n`)
    .join('');
  const signedHeaders = sortedKeys.join(';');

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${cfg.secretAccessKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');

  const signature = crypto
    .createHmac('sha256', kSigning)
    .update(stringToSign, 'utf8')
    .digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${cfg.accessKeyId}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const fetchHeaders: Record<string, string> = {
    Authorization: authorization,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
    ...headers,
  };

  return fetch(url, {
    method,
    headers: fetchHeaders,
    body: body ? new Uint8Array(body) : undefined,
  });
}

async function uploadBufferToCloudinary(
  buffer: Buffer,
  options: {
    folder: 'media' | 'svg' | 'video';
    publicId: string;
    mimeType: string;
    resourceType?: 'image' | 'video' | 'raw';
  }
) {
  if (!getCloudinaryConfig()) {
    throw new Error('Cloudinary credentials are not configured.');
  }

  const dataUri = `data:${options.mimeType};base64,${buffer.toString('base64')}`;

  const result = await cloudinary.uploader.upload(dataUri, {
    folder: `hotel/${options.folder}`,
    public_id: options.publicId,
    resource_type: options.resourceType || 'image',
    overwrite: false,
    unique_filename: false,
    use_filename: false,
  });

  return {
    url: result.secure_url,
    publicId: result.public_id,
    width: result.width || 0,
    height: result.height || 0,
    fileSize: result.bytes || buffer.length,
    format: result.format,
    duration: result.duration || 0,
  };
}

export function detectImageType(
  buf: Buffer
): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;

  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  ) {
    return { ext: 'png', mime: 'image/png' };
  }

  if (
    buf[0] === 0xff &&
    buf[1] === 0xd8 &&
    buf[2] === 0xff
  ) {
    return { ext: 'jpg', mime: 'image/jpeg' };
  }

  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { ext: 'webp', mime: 'image/webp' };
  }

  return null;
}

export function detectVideoType(
  buf: Buffer
): { ext: string; mime: string } | null {
  if (buf.length < 12) return null;

  if (buf.subarray(0, 4).toString('ascii') === 'ftyp') {
    const brand = buf.subarray(4, 12).toString('ascii');
    if (brand.includes('mp4') || brand.includes('isom') || brand.includes('iso2')) {
      return { ext: 'mp4', mime: 'video/mp4' };
    }
    if (brand.includes('webm')) {
      return { ext: 'webm', mime: 'video/webm' };
    }
  }

  if (buf[0] === 0x1a && buf[1] === 0x45 && buf[2] === 0xdf && buf[3] === 0xa3) {
    return { ext: 'webm', mime: 'video/webm' };
  }

  return null;
}

export interface StoredAssetResult {
  url: string;
  filename: string;
  width: number;
  height: number;
  fileSize: number;
  storage: 'cloudinary' | 'cloudflare_r2' | 'supabase_storage' | 'local_uploads';
  objectKey: string;
  duration?: number;
  format?: string;
}

export async function storeImageBase64(
  base64Data: string,
  originalName: string,
  options: { folder?: 'media' | 'kyc'; isPrivate?: boolean } = {}
): Promise<StoredAssetResult> {
  const folder = options.folder || 'media';
  const isPrivate = Boolean(options.isPrivate);

  const stripped = base64Data.includes(',')
    ? base64Data.split(',')[1]
    : base64Data;

  const buf = Buffer.from(stripped, 'base64');

  if (buf.length === 0 || buf.length > 5 * 1024 * 1024) {
    throw new Error('Image must be valid and under 5 MB.');
  }

  const detected = detectImageType(buf);

  if (!detected) {
    throw new Error('Only PNG, JPEG, or WEBP images are allowed.');
  }

  const dims = inspectImageDimensions(buf);

  const safeBase =
    path
      .basename(originalName || 'upload', path.extname(originalName || ''))
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 32) || 'asset';

  const finalName = `${safeBase}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${detected.ext}`;
  const objectKey = `${folder}/${finalName}`;

  if (folder === 'media' && !isPrivate && getCloudinaryConfig()) {
    const asset = await uploadBufferToCloudinary(buf, {
      folder: 'media',
      publicId: path.parse(finalName).name,
      mimeType: detected.mime,
    });

    return {
      url: asset.url,
      filename: finalName,
      width: dims.width || asset.width,
      height: dims.height || asset.height,
      fileSize: asset.fileSize,
      storage: 'cloudinary',
      objectKey: asset.publicId,
    };
  }

  if (folder === 'kyc' || isPrivate) {
    const supabase = getSupabaseClient();
    if (supabase) {
      const { error } = await supabase.storage
        .from('guest-kyc')
        .upload(objectKey, buf, {
          contentType: detected.mime,
          cacheControl: 'private, no-store',
          upsert: false,
        });

      if (error) {
        throw new Error(`Supabase Storage upload failed: ${error.message}`);
      }

      const { data } = await supabase.storage.from('guest-kyc').createSignedUrl(objectKey, 60 * 60 * 24 * 7);

      return {
        url: data?.signedUrl || '',
        filename: finalName,
        width: dims.width,
        height: dims.height,
        fileSize: buf.length,
        storage: 'supabase_storage',
        objectKey,
      };
    }

    const r2 = getR2Config();
    if (r2) {
      const resp = await signedR2Request({
        cfg: r2,
        method: 'PUT',
        objectKey,
        body: buf,
        headers: {
          'content-type': detected.mime,
          'cache-control': 'private, no-store',
        },
      });

      if (!resp.ok) {
        const responseText = await resp.text().catch(() => '');
        throw new Error(`Cloudflare R2 upload failed (${resp.status}): ${responseText.slice(0, 140)}`);
      }

      return {
        url: `/api/v1/r2/${objectKey}`,
        filename: finalName,
        width: dims.width,
        height: dims.height,
        fileSize: buf.length,
        storage: 'cloudflare_r2',
        objectKey,
      };
    }

    throw new Error('Private KYC storage requires Supabase Storage or Cloudflare R2 configuration. Local fallback is disabled for KYC documents.');
  }

  const r2 = getR2Config();
  if (r2) {
    const resp = await signedR2Request({
      cfg: r2,
      method: 'PUT',
      objectKey,
      body: buf,
      headers: {
        'content-type': detected.mime,
        'cache-control': 'public, max-age=31536000, immutable',
      },
    });

    if (!resp.ok) {
      const responseText = await resp.text().catch(() => '');
      throw new Error(`Cloudflare R2 upload failed (${resp.status}): ${responseText.slice(0, 140)}`);
    }

    const url = r2.publicBaseUrl
      ? `${r2.publicBaseUrl}/${objectKey}`
      : `/api/v1/r2/${objectKey}`;

    return {
      url,
      filename: finalName,
      width: dims.width,
      height: dims.height,
      fileSize: buf.length,
      storage: 'cloudflare_r2',
      objectKey,
    };
  }

  ensureLocalUploadDir();
  const resolved = path.resolve(LOCAL_UPLOAD_DIR, finalName);

  if (!resolved.startsWith(LOCAL_UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid upload destination path.');
  }

  fs.writeFileSync(resolved, buf);

  return {
    url: `/uploads/${finalName}`,
    filename: finalName,
    width: dims.width,
    height: dims.height,
    fileSize: buf.length,
    storage: 'local_uploads',
    objectKey: finalName,
  };
}

export async function storeVideoBase64(
  base64Data: string,
  originalName: string,
  options: { folder?: 'video'; isPrivate?: boolean } = {}
): Promise<StoredAssetResult> {
  const folder = options.folder || 'video';
  const isPrivate = Boolean(options.isPrivate);

  const stripped = base64Data.includes(',')
    ? base64Data.split(',')[1]
    : base64Data;

  const buf = Buffer.from(stripped, 'base64');

  if (buf.length === 0 || buf.length > 100 * 1024 * 1024) {
    throw new Error('Video must be valid and under 100 MB.');
  }

  const detected = detectVideoType(buf);
  if (!detected) {
    throw new Error('Only MP4 or WebM videos are allowed.');
  }

  const safeBase =
    path
      .basename(originalName || 'video', path.extname(originalName || ''))
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 32) || 'video';

  const finalName = `${safeBase}-${Date.now()}-${crypto.randomBytes(3).toString('hex')}.${detected.ext}`;
  const objectKey = `${folder}/${finalName}`;

  if (!isPrivate && getCloudinaryConfig()) {
    const asset = await uploadBufferToCloudinary(buf, {
      folder: 'video',
      publicId: path.parse(finalName).name,
      mimeType: detected.mime,
      resourceType: 'video',
    });

    return {
      url: asset.url,
      filename: finalName,
      width: asset.width,
      height: asset.height,
      fileSize: asset.fileSize,
      storage: 'cloudinary',
      objectKey: asset.publicId,
      duration: asset.duration,
      format: asset.format,
    };
  }

  const r2 = getR2Config();
  if (r2) {
    const resp = await signedR2Request({
      cfg: r2,
      method: 'PUT',
      objectKey,
      body: buf,
      headers: {
        'content-type': detected.mime,
        'cache-control': isPrivate ? 'private, no-store' : 'public, max-age=31536000, immutable',
      },
    });

    if (!resp.ok) {
      const responseText = await resp.text().catch(() => '');
      throw new Error(`Cloudflare R2 video upload failed (${resp.status}): ${responseText.slice(0, 140)}`);
    }

    const url = !isPrivate && r2.publicBaseUrl
      ? `${r2.publicBaseUrl}/${objectKey}`
      : `/api/v1/r2/${objectKey}`;

    return {
      url,
      filename: finalName,
      width: 0,
      height: 0,
      fileSize: buf.length,
      storage: 'cloudflare_r2',
      objectKey,
    };
  }

  throw new Error('Video upload requires Cloudinary or Cloudflare R2 configuration. Local fallback is disabled for videos.');
}

export async function storeSvgBuffer(
  cleanBuf: Buffer,
  originalName: string
): Promise<StoredAssetResult> {
  const safeBase =
    path
      .basename(originalName || 'vector', path.extname(originalName || ''))
      .replace(/[^a-zA-Z0-9_-]/g, '-')
      .slice(0, 32) || 'vector';

  const finalName = `${safeBase}-${Date.now()}-${crypto.randomBytes(2).toString('hex')}.svg`;
  const objectKey = `svg/${finalName}`;

  if (getCloudinaryConfig()) {
    const asset = await uploadBufferToCloudinary(cleanBuf, {
      folder: 'svg',
      publicId: path.parse(finalName).name,
      mimeType: 'image/svg+xml',
    });

    return {
      url: asset.url,
      filename: finalName,
      width: 0,
      height: 0,
      fileSize: asset.fileSize,
      storage: 'cloudinary',
      objectKey: asset.publicId,
    };
  }

  const r2 = getR2Config();
  if (r2) {
    const resp = await signedR2Request({
      cfg: r2,
      method: 'PUT',
      objectKey,
      body: cleanBuf,
      headers: {
        'content-type': 'image/svg+xml; charset=utf-8',
        'cache-control': 'public, max-age=31536000, immutable',
      },
    });

    if (!resp.ok) {
      const responseText = await resp.text().catch(() => '');
      throw new Error(`Cloudflare R2 SVG upload failed (${resp.status}): ${responseText.slice(0, 140)}`);
    }

    const url = r2.publicBaseUrl
      ? `${r2.publicBaseUrl}/${objectKey}`
      : `/api/v1/r2/${objectKey}`;

    return {
      url,
      filename: finalName,
      width: 0,
      height: 0,
      fileSize: cleanBuf.length,
      storage: 'cloudflare_r2',
      objectKey,
    };
  }

  ensureLocalUploadDir();
  const dest = path.resolve(LOCAL_UPLOAD_DIR, finalName);

  if (!dest.startsWith(LOCAL_UPLOAD_DIR + path.sep)) {
    throw new Error('Invalid destination path.');
  }

  fs.writeFileSync(dest, cleanBuf);

  return {
    url: `/uploads/${finalName}`,
    filename: finalName,
    width: 0,
    height: 0,
    fileSize: cleanBuf.length,
    storage: 'local_uploads',
    objectKey: finalName,
  };
}

function getCloudinaryPublicId(assetUrl: string): string | null {
  try {
    const parsed = new URL(assetUrl);
    const cloudName = String(process.env.CLOUDINARY_CLOUD_NAME || '').trim();

    if (
      parsed.hostname !== 'res.cloudinary.com' ||
      !cloudName
    ) {
      return null;
    }

    const segments = parsed.pathname.split('/').filter(Boolean);

    if (segments[0] !== cloudName || segments[1] !== 'image' || segments[2] !== 'upload') {
      return null;
    }

    let publicPath = segments.slice(3).join('/');
    publicPath = publicPath.replace(/^v\d+\//, '');
    publicPath = publicPath.replace(/\.[a-zA-Z0-9]+$/, '');

    if (!/^hotel\/(media|svg|video)\/[a-zA-Z0-9_-]+$/.test(publicPath)) {
      return null;
    }

    return publicPath;
  } catch {
    return null;
  }
}

export async function deleteStoredAsset(assetUrl: string): Promise<void> {
  if (!assetUrl) return;

  if (assetUrl.startsWith('/uploads/')) {
    const candidate = path.resolve(LOCAL_UPLOAD_DIR, path.basename(assetUrl));
    if (
      candidate.startsWith(LOCAL_UPLOAD_DIR + path.sep) &&
      fs.existsSync(candidate)
    ) {
      fs.unlinkSync(candidate);
    }
    return;
  }

  const cloudinaryPublicId = getCloudinaryPublicId(assetUrl);
  if (cloudinaryPublicId && getCloudinaryConfig()) {
    await cloudinary.uploader.destroy(cloudinaryPublicId, {
      resource_type: 'image',
      invalidate: true,
    });
    return;
  }

  const supabase = getSupabaseClient();
  if (supabase && assetUrl.includes('supabase.co/storage/v1/object')) {
    try {
      const url = new URL(assetUrl);
      const pathParts = url.pathname.split('/');
      const bucketIndex = pathParts.indexOf('guest-kyc');
      if (bucketIndex !== -1 && bucketIndex + 1 < pathParts.length) {
        const objectKey = pathParts.slice(bucketIndex + 1).join('/').split('?')[0];
        await supabase.storage.from('guest-kyc').remove([objectKey]);
      }
    } catch {
      // Ignore delete errors for signed URLs
    }
    return;
  }

  const r2 = getR2Config();
  if (!r2) return;

  let objectKey = '';
  if (assetUrl.startsWith('/api/v1/r2/')) {
    objectKey = assetUrl.slice('/api/v1/r2/'.length).split('?')[0];
  } else if (r2.publicBaseUrl && assetUrl.startsWith(`${r2.publicBaseUrl}/`)) {
    objectKey = assetUrl.slice(r2.publicBaseUrl.length + 1).split('?')[0];
  }

  if (objectKey && /^(media|svg|video|kyc)\/[a-zA-Z0-9._-]+$/.test(objectKey)) {
    await signedR2Request({
      cfg: r2,
      method: 'DELETE',
      objectKey,
    }).catch(() => undefined);
  }
}

export async function fetchR2Object(objectKey: string): Promise<{
  buffer: Buffer;
  contentType: string;
  cacheControl: string;
} | null> {
  const r2 = getR2Config();
  if (!r2) return null;

  const cleanKey = objectKey.replace(/^\/+/, '');
  if (!/^(media|svg|video|kyc)\/[a-zA-Z0-9._-]+$/.test(cleanKey)) {
    return null;
  }

  const resp = await signedR2Request({
    cfg: r2,
    method: 'GET',
    objectKey: cleanKey,
  });

  if (!resp.ok) return null;

  const arr = await resp.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    contentType: resp.headers.get('content-type') || 'application/octet-stream',
    cacheControl: cleanKey.startsWith('kyc/')
      ? 'private, no-store'
      : 'public, max-age=31536000, immutable',
  };
}

export async function createKycSignedUrl(objectKey: string, expiresInSeconds = 900): Promise<string | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const { data, error } = await supabase.storage
    .from('guest-kyc')
    .createSignedUrl(objectKey, expiresInSeconds);

  if (error) return null;
  return data?.signedUrl || null;
}

export async function fetchKycObject(objectKey: string): Promise<{
  buffer: Buffer;
  contentType: string;
} | null> {
  const supabase = getSupabaseClient();
  if (!supabase) return null;

  const cleanKey = objectKey.replace(/^\/+/, '');
  if (!cleanKey.startsWith('kyc/')) return null;

  const { data, error } = await supabase.storage
    .from('guest-kyc')
    .download(cleanKey);

  if (error || !data) return null;

  const arr = await data.arrayBuffer();
  return {
    buffer: Buffer.from(arr),
    contentType: 'image/jpeg',
  };
}