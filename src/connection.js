import { createHash } from 'node:crypto';

export const DEFAULT_API_BASE = 'https://api.deepseek.com';
export const OFFICIAL_KEY_REF = 'DSH_INTAKE_OFFICIAL_API_KEY';
const SHARED_KEY_REF = 'DEEPSEEK_API_KEY';

export function normalizeApiBase(input = DEFAULT_API_BASE) {
  if (typeof input !== 'string') throw new Error('Invalid Intake API base URL.');
  const value = input.trim() || DEFAULT_API_BASE;
  const invalid = () => new Error('Invalid Intake API base URL. Use HTTPS (HTTP is allowed only for loopback), without credentials, a query, or a fragment.');
  if (!/^https?:\/\/[^/]/i.test(value) || /[\s\\?#\x00-\x1f\x7f]/.test(value)
      || value.split('/')[2].includes('@')) throw invalid();
  let url;
  try { url = new URL(value); } catch { throw invalid(); }
  const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) || url.username || url.password) throw invalid();
  const path = url.pathname.replace(/\/+$/, '');
  if (/\/(?:anthropic(?:\/v1)?|v1|files|(?:v1\/)?(?:chat\/completions|messages|tools\/(?:asr|ocr)))$/i.test(path)) {
    throw new Error('Use the API base URL, without an endpoint suffix such as /v1 or /anthropic/v1.');
  }
  return url.origin + path;
}

export function credentialRefFor(base, tool) {
  if (tool !== undefined && tool !== 'audio' && tool !== 'document') throw new Error('Unknown Intake tool connection.');
  const prefix = tool ? `DSH_INTAKE_${tool.toUpperCase()}` : 'DSH_INTAKE';
  if (base === DEFAULT_API_BASE) return `${prefix}_OFFICIAL_API_KEY`;
  const addressHash = createHash('sha256').update(base, 'utf8').digest('hex').slice(0, 32).toUpperCase();
  return `${prefix}_CUSTOM_${addressHash}_API_KEY`;
}

export async function resolveIntakeKey(credentials, base, tool, inheritLegacy = false) {
  const resolve = async (ref) => (await credentials.resolve(ref))?.value?.trim();
  const key = await resolve(credentialRefFor(base, tool))
    || (inheritLegacy ? await resolve(credentialRefFor(base)) : undefined)
    || (base === DEFAULT_API_BASE ? await resolve(SHARED_KEY_REF) : undefined);
  if (!key) {
    throw new Error(base === DEFAULT_API_BASE
      ? 'Set an API key in Intake settings or configure DEEPSEEK_API_KEY in DSH credentials.'
      : 'Set a separate API key for this exact API address in Intake settings. The shared DeepSeek key is not sent to custom addresses.');
  }
  if (/[^\x21-\x7e]/.test(key)) throw new Error('The Intake API key contains invalid characters.');
  return key;
}
