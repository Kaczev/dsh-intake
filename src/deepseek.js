import { normalizeApiBase } from './connection.js';
export const MIB = 1024 ** 2;

export function audioType(bytes) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (offset, text) => data.toString('ascii', offset, offset + text.length) === text;
  if (tag(0, 'OggS') && data.length >= 36 && tag(27 + data[26], 'OpusHead')) return 'audio/ogg';
  if (tag(0, 'RIFF') && tag(8, 'WAVE')) {
    let format;
    let size;
    for (let offset = 12; offset + 8 <= data.length;) {
      const length = data.readUInt32LE(offset + 4);
      const start = offset + 8;
      if (start + length > data.length) break;
      if (tag(offset, 'fmt ') && length >= 16) {
        format = {
          pcm: data.readUInt16LE(start) === 1,
          channels: data.readUInt16LE(start + 2),
          rate: data.readUInt32LE(start + 4),
          bits: data.readUInt16LE(start + 14),
        };
      }
      if (tag(offset, 'data')) size = length;
      offset = start + length + (length % 2);
    }
    if (format?.pcm && format.bits === 16 && [1, 2].includes(format.channels)
      && [8000, 16000, 22050, 24000, 32000, 44100, 48000].includes(format.rate) && size > 0) {
      if (size > 120 * format.rate * format.channels * 2) throw new Error('Audio exceeds 120 seconds.');
      return 'audio/wav';
    }
  }
  throw new Error('Unsupported audio. Convert to 16-bit PCM WAV or Ogg Opus before transcribing.');
}

async function jsonResponse(response, signal, limit) {
  if (!response.body) return undefined;
  const reader = response.body.getReader();
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > limit) throw new Error('DeepSeek response exceeded the local size limit.');
      chunks.push(value);
    }
    try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); }
    catch { return undefined; }
  } catch (error) {
    void reader.cancel().catch(() => {});
    throw error;
  } finally { reader.releaseLock(); }
}

function multipart(file, { purpose, type } = {}) {
  const form = new FormData();
  if (purpose) form.append('purpose', purpose);
  form.append('file', new Blob([file.bytes], { type }), file.name);
  return form;
}

export function createDeepSeekIntake({ key, baseUrl, request = (...args) => fetch(...args) }) {
  const base = normalizeApiBase(baseUrl);
  async function send(route, operation, init, signal, timeout, limit = 2 * MIB) {
    const deadline = AbortSignal.timeout(timeout);
    const combined = signal ? AbortSignal.any([signal, deadline]) : deadline;
    try {
      combined.throwIfAborted();
      const response = await request(`${base}${route}`, {
        ...init,
        redirect: 'error',
        signal: combined,
        headers: { authorization: `Bearer ${key}`, ...init.headers },
      });
      const body = await jsonResponse(response, combined, limit);
      if (!response.ok || body?.error) {
        const detail = body?.error?.message;
        const safe = typeof detail === 'string' ? detail.replaceAll(key, '[redacted]').replace(/\s+/g, ' ').slice(0, 400) : '';
        throw new Error(`${operation} failed (HTTP ${response.status})${safe ? `: ${safe}` : '.'}`);
      }
      if (!body || typeof body !== 'object') throw new Error(`${operation} returned invalid JSON.`);
      return body;
    } catch (error) {
      signal?.throwIfAborted();
      if (deadline.aborted) throw new Error(`${operation} timed out; DeepSeek may still finish and charge for an accepted request.`);
      throw error;
    }
  }

  return {
    async transcribe(file, type, signal) {
      const body = await send('/v1/tools/asr', 'ASR', { method: 'POST', body: multipart(file, { type }) }, signal, 180_000);
      if (typeof body.text !== 'string' || !Number.isFinite(body.duration_ms) || body.duration_ms < 0) {
        throw new Error('ASR returned no valid transcript or duration.');
      }
      return { text: body.text.trim(), duration: body.duration_ms };
    },
    async ocr(file, signal) {
      const body = await send('/v1/tools/ocr', 'OCR', {
        method: 'POST', body: multipart(file, { purpose: 'text_recognition' }),
      }, signal, 185_000, 48 * MIB);
      const { pages } = body;
      if (!Array.isArray(pages) || !pages.length || body.page_count !== pages.length || pages.length > 1000
        || pages.some(page => !Number.isSafeInteger(page?.index) || typeof page.text !== 'string'
          || !['stop', 'length'].includes(page.finish_reason))) throw new Error('OCR returned invalid page data.');
      const sorted = [...pages].sort((a, b) => a.index - b.index);
      if (sorted.some((page, index) => page.index !== index)) throw new Error('OCR returned missing or duplicate page indices.');
      return sorted;
    },
  };
}
