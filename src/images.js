import { randomUUID } from 'node:crypto';
import { MIB } from './deepseek.js';

const MAX_FILE = 12 * MIB;
const MAX_TOTAL = 64 * MIB;
const MAX_FIGURES = 256;

// OCR text may itself contain arbitrary URLs. Only use the configured origin or
// the selected provider's storage; never attach credentials to image requests.
function downloadUrl(src, service) {
  const url = URL.parse(src);
  if (!url || url.username || url.password || url.protocol !== 'https:' || src.length > 8192) return;
  const base = new URL(service.base);
  if (url.origin === base.origin) return url;
  if (['paddle', 'baidu-task'].includes(service.protocol) && !url.port &&
      (url.hostname.endsWith('.bcebos.com') || url.hostname.endsWith('.baidubce.com'))) return url;
}

function format(bytes) {
  if (bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'png';
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpg';
  if (/^GIF8[79]a/.test(bytes.toString('latin1', 0, 6))) return 'gif';
  if (bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP') return 'webp';
}

async function load(src, service, signal, request, limit) {
  if (!src || limit <= 0) return;
  if (src.startsWith('data:')) {
    const comma = src.indexOf(',');
    if (comma < 0 || comma > 64 || !/^data:image\/(?:png|jpe?g|gif|webp);base64$/i.test(src.slice(0, comma))) return;
    if (src.length - comma - 1 > Math.ceil(limit / 3) * 4) return;
    return Buffer.from(src.slice(comma + 1), 'base64');
  }
  const url = downloadUrl(src, service);
  if (!url) return;
  const response = await request(url.href, { redirect: 'error', credentials: 'omit', signal });
  if (!response.ok || !response.body || Number(response.headers.get('content-length')) > limit) {
    await response.body?.cancel();
    return;
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of response.body) {
    if ((total += chunk.length) > limit) return;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

// Keep captions in place. Document-provided names are identifiers, not disk paths.
export async function localize(result, file, service, signal, request = fetch) {
  const assets = [], seen = new Map();
  const images = new Map(result.images?.map(image => [image.id, image]));
  const enabled = service.keepImages !== false;
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(90_000)]);
  let missing = 0, remaining = MAX_TOTAL;
  async function materialize(src) {
    if (deadline.aborted || remaining <= 0 || seen.size >= MAX_FIGURES) return;
    const image = images.get(src);
    const limit = Math.min(remaining, MAX_FILE);
    let bytes;
    try {
      bytes = await load(image?.src ?? src, service, AbortSignal.any([deadline, AbortSignal.timeout(12_000)]), request, limit);
    } catch { signal.throwIfAborted(); }
    if ((!bytes || !format(bytes)) && image?.box && !deadline.aborted) {
      try {
        const { cropFigure } = await import('./crop.js');
        bytes = await cropFigure(file, image, deadline);
      } catch { signal.throwIfAborted(); }
    }
    signal.throwIfAborted();
    const ext = bytes && format(bytes);
    if (!ext || bytes.length > limit) return;
    remaining -= bytes.length;
    const page = Number.isSafeInteger(image?.page) && image.page > 0 ? image.page : 1;
    const name = `p${page}-${randomUUID()}.${ext}`;
    assets.push({ name, bytes });
    return name;
  }
  // Preserve the order even when a download fails; do not fetch textual hyperlinks.
  const source = result.text;
  const tokens = /!\[([^\]\n]{0,2048})\]\(\s*(?:<([^>\n]+)>|([^\s)]+))(?:\s+"[^"\n]*")?\s*\)|<img\b[^>]*>/gi;
  const parts = [];
  let cursor = 0;
  for (const match of source.matchAll(tokens)) {
    signal.throwIfAborted();
    const html = match[1] === undefined;
    const src = html ? /\ssrc\s*=\s*["']([^"']+)["']/i.exec(match[0])?.[1] : match[2] ?? match[3];
    const alt = html ? /\salt\s*=\s*["']([^"']*)["']/i.exec(match[0])?.[1]?.replace(/[\[\]\r\n]/g, '') : match[1];
    parts.push(source.slice(cursor, match.index));
    cursor = match.index + match[0].length;
    if (!enabled) { parts.push(alt || ''); continue; }
    if (!seen.has(src) && seen.size < MAX_FIGURES) seen.set(src, await materialize(src));
    const name = seen.get(src);
    if (name) parts.push(`![${alt || ''}](intake-asset:${name})`);
    else { missing++; parts.push(alt ? `[${alt}]` : '[Image unavailable]'); }
  }
  parts.push(source.slice(cursor));
  const warning = missing ? `${missing} image reference(s) unavailable; text retained.` : '';
  return { text: parts.join(''), status: [result.status, warning].filter(Boolean).join('\n'), assets };
}
