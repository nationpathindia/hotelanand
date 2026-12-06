const ALLOWED_TAGS = new Set([
  'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
  'P', 'BR', 'HR',
  'STRONG', 'B', 'EM', 'I', 'U', 'S',
  'UL', 'OL', 'LI',
  'BLOCKQUOTE', 'A', 'SPAN', 'DIV', 'MARK',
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

function isSafeUrl(val: string): boolean {
  const s = val.trim().toLowerCase();
  if (!s) return false;
  if (s.startsWith('/') || s.startsWith('#')) return true;
  return s.startsWith('https://') || s.startsWith('http://') || s.startsWith('mailto:') || s.startsWith('tel:');
}

export function sanitizeHtmlClient(html: string): string {
  if (!html) return '';
  if (typeof DOMParser === 'undefined') {
    return html.replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '');
  }
  const parser = new DOMParser();
  const doc = parser.parseFromString(`<div>${html}</div>`, 'text/html');
  const root = doc.body.firstElementChild;
  if (!root) return '';

  const walk = (node: Element) => {
    for (const child of Array.from(node.children)) {
      if (!ALLOWED_TAGS.has(child.tagName)) {
        if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'SVG', 'FORM'].includes(child.tagName)) {
          child.remove();
        } else {
          // Unwrap disallowed formatting wrappers keeping safe text
          const span = doc.createElement('span');
          span.textContent = child.textContent || '';
          child.replaceWith(span);
        }
        continue;
      }

      for (const attr of Array.from(child.attributes)) {
        const name = attr.name.toLowerCase();
        if (name.startsWith('on')) {
          child.removeAttribute(attr.name);
          continue;
        }
        if (name === 'style') {
          const kept: string[] = [];
          for (const decl of attr.value.split(';')) {
            const i = decl.indexOf(':');
            if (i === -1) continue;
            const p = decl.slice(0, i).trim().toLowerCase();
            const v = decl.slice(i + 1).trim();
            if (SAFE_CSS_PROPS.has(p) && !/url\(|expression\(|javascript:/i.test(v)) {
              kept.push(`${p}: ${v}`);
            }
          }
          if (kept.length > 0) child.setAttribute('style', kept.join('; '));
          else child.removeAttribute('style');
        } else if (child.tagName === 'A' && name === 'href') {
          if (!isSafeUrl(attr.value)) child.removeAttribute('href');
        } else if (child.tagName === 'A' && (name === 'target' || name === 'rel')) {
          if (name === 'target' && attr.value === '_blank') {
            child.setAttribute('rel', 'noopener noreferrer');
          }
        } else if (name === 'class' && /^[a-zA-Z0-9_\- ]+$/.test(attr.value)) {
          // keep clean class tokens
        } else {
          child.removeAttribute(attr.name);
        }
      }
      walk(child);
    }
  };

  walk(root);
  return root.innerHTML;
}
