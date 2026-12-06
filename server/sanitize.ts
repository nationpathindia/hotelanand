import crypto from 'crypto';

const ALLOWED_TAGS = new Set([
  'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
  'p', 'br', 'hr',
  'strong', 'b', 'em', 'i', 'u', 's',
  'ul', 'ol', 'li',
  'blockquote', 'a', 'span', 'div', 'mark',
]);

const SAFE_CSS_PROPS = new Set([
  'color',
  'background-color',
  'font-size',
  'font-family',
  'font-weight',
  'font-style',
  'text-decoration',
  'text-align',
  'line-height',
  'letter-spacing',
]);

function filterInlineStyle(rawStyle: string): string {
  const parts = rawStyle.split(';');
  const kept: string[] = [];
  for (const part of parts) {
    const idx = part.indexOf(':');
    if (idx === -1) continue;
    const prop = part.slice(0, idx).trim().toLowerCase();
    const val = part.slice(idx + 1).trim();
    if (!SAFE_CSS_PROPS.has(prop)) continue;
    const lowerVal = val.toLowerCase();
    if (
      lowerVal.includes('url(') ||
      lowerVal.includes('expression(') ||
      lowerVal.includes('javascript:') ||
      lowerVal.includes('<') ||
      lowerVal.includes('>')
    ) {
      continue;
    }
    if (/^[#a-zA-Z0-9(),.% \-_'"]+$/.test(val)) {
      kept.push(`${prop}: ${val}`);
    }
  }
  return kept.join('; ');
}

function isSafeHref(href: string): boolean {
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (trimmed.startsWith('/') || trimmed.startsWith('#')) return true;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:' || parsed.protocol === 'mailto:' || parsed.protocol === 'tel:';
  } catch {
    return false;
  }
}

export function sanitizeRichHtml(input: string): string {
  if (!input || typeof input !== 'string') return '';

  // Remove dangerous elements and their bodies completely
  let cleaned = input
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|form|input|textarea|button|meta|link)[^>]*>[\s\S]*?<\/\s*\1\s*>/gi, '')
    .replace(/<\s*(script|style|iframe|object|embed|svg|math|form|input|textarea|button|meta|link)[^>]*\/?\s*>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '');

  // Strip/allowlist tags and attributes
  cleaned = cleaned.replace(/<\/?([a-zA-Z0-9-]+)([^>]*)>/g, (match, rawTag: string, rawAttrs: string) => {
    const tag = rawTag.toLowerCase();
    if (!ALLOWED_TAGS.has(tag)) {
      return '';
    }
    if (match.startsWith('</')) {
      return `</${tag}>`;
    }
    const selfClosing = tag === 'br' || tag === 'hr' ? ' /' : '';
    const attrsOut: string[] = [];

    const attrRegex = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
    let m: RegExpExecArray | null;
    while ((m = attrRegex.exec(rawAttrs)) !== null) {
      const attrName = m[1].toLowerCase();
      const attrVal = (m[2] ?? m[3] ?? m[4] ?? '').trim();

      // Strip all event handlers and dangerous attributes
      if (attrName.startsWith('on') || attrName === 'srcdoc' || attrName === 'formaction') continue;

      if (attrName === 'style' && attrVal) {
        const safeCss = filterInlineStyle(attrVal);
        if (safeCss) attrsOut.push(`style="${safeCss.replace(/"/g, '&quot;')}"`);
      } else if (tag === 'a' && attrName === 'href') {
        if (isSafeHref(attrVal)) {
          attrsOut.push(`href="${attrVal.replace(/"/g, '&quot;')}"`);
        }
      } else if (tag === 'a' && attrName === 'target') {
        if (attrVal === '_blank' || attrVal === '_self') {
          attrsOut.push(`target="${attrVal}"`);
          if (attrVal === '_blank') attrsOut.push(`rel="noopener noreferrer"`);
        }
      } else if (attrName === 'class' && /^[a-zA-Z0-9_\- ]+$/.test(attrVal)) {
        attrsOut.push(`class="${attrVal}"`);
      }
    }

    const uniqueAttrs = Array.from(new Set(attrsOut));
    return `<${tag}${uniqueAttrs.length ? ' ' + uniqueAttrs.join(' ') : ''}${selfClosing}>`;
  });

  return cleaned.trim();
}

export function sanitizeCmsContentObject(obj: unknown): unknown {
  if (typeof obj === 'string') {
    // Only sanitize strings that contain HTML markup tags; leave plain copy untouched
    if (/<[a-zA-Z!/][^>]*>/.test(obj)) {
      return sanitizeRichHtml(obj);
    }
    return obj;
  }
  if (Array.isArray(obj)) {
    return obj.map(sanitizeCmsContentObject);
  }
  if (obj && typeof obj === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(obj as Record<string, unknown>)) {
      out[k] = sanitizeCmsContentObject(v);
    }
    return out;
  }
  return obj;
}

export function sanitizeSvgUpload(buf: Buffer): Buffer {
  const raw = buf.toString('utf8').trim();
  if (!raw.includes('<svg')) {
    throw new Error('Invalid SVG file.');
  }
  const lower = raw.toLowerCase();
  if (
    lower.includes('<script') ||
    lower.includes('<foreignobject') ||
    lower.includes('javascript:') ||
    lower.includes('vbscript:') ||
    /\son[a-z]+\s*=/i.test(raw)
  ) {
    throw new Error('SVG contains unsafe active script or event handler attributes and was rejected.');
  }
  // Strip any XML processing instructions or comments that might carry entities
  const cleaned = raw
    .replace(/<!DOCTYPE[^>]*>/gi, '')
    .replace(/<!ENTITY[^>]*>/gi, '');
  return Buffer.from(cleaned, 'utf8');
}

export function inspectImageDimensions(buf: Buffer): { width: number; height: number } {
  if (buf.length < 24) return { width: 0, height: 0 };

  // PNG: IHDR width @ 16..20, height @ 20..24 (big endian)
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return {
      width: buf.readUInt32BE(16),
      height: buf.readUInt32BE(20),
    };
  }

  // WEBP
  if (buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') {
    const chunk = buf.subarray(12, 16).toString('ascii');
    if (chunk === 'VP8 ' && buf.length >= 30) {
      return {
        width: buf.readUInt16LE(26) & 0x3fff,
        height: buf.readUInt16LE(28) & 0x3fff,
      };
    }
    if (chunk === 'VP8L' && buf.length >= 25) {
      const bits = buf.readUInt32LE(21);
      return {
        width: (bits & 0x3fff) + 1,
        height: ((bits >> 14) & 0x3fff) + 1,
      };
    }
    if (chunk === 'VP8X' && buf.length >= 30) {
      return {
        width: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)),
        height: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)),
      };
    }
  }

  // JPEG: walk SOF markers
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < buf.length) {
      if (buf[offset] !== 0xff) {
        offset += 1;
        continue;
      }
      const marker = buf[offset + 1];
      if (marker === 0xd8 || marker === 0xd9) {
        offset += 2;
        continue;
      }
      if (
        (marker >= 0xc0 && marker <= 0xc3) ||
        (marker >= 0xc5 && marker <= 0xc7) ||
        (marker >= 0xc9 && marker <= 0xcb) ||
        (marker >= 0xcd && marker <= 0xcf)
      ) {
        return {
          height: buf.readUInt16BE(offset + 5),
          width: buf.readUInt16BE(offset + 7),
        };
      }
      if (offset + 3 >= buf.length) break;
      const segLen = buf.readUInt16BE(offset + 2);
      if (segLen < 2) break;
      offset += 2 + segLen;
    }
  }

  return { width: 0, height: 0 };
}

export function hashObject(val: unknown): string {
  return crypto.createHash('sha256').update(JSON.stringify(val)).digest('hex').slice(0, 12);
}
