import { parseSetup, refsFor } from './shared.js';
import { audioType, createDeepSeekIntake, MIB } from './deepseek.js';
import { parseBaiduTask } from './baidu-task.js';
import { recognize } from './adapters.js';
import { localize } from './images.js';
import { parseLayout } from './layout.js';

function currentSettings(config) {
  const value = {};
  for (const name of ['setup', 'apiBaseUrl', 'documentEnabled', 'audioEnabled', 'audioApiBaseUrl', 'documentApiBaseUrl']) {
    const field = config[name];
    value[name] = typeof field?.get === 'function' ? field.get() : field;
  }
  return parseSetup(value, true);
}

async function credential(ctx, service, presenceOnly) {
  if (service.auth === 'none') return true;
  for (const ref of Object.values(await refsFor(service))) {
    if (presenceOnly && ctx.credentials.describe) {
      if ((await ctx.credentials.describe(ref))?.configured) return true;
    } else {
      const key = (await ctx.credentials.resolve(ref))?.value?.trim();
      if (key && !/[^\x21-\x7e]/.test(key)) return key;
    }
  }
}

// Never keep credentials in a tool declaration or persist an availability cache.
export async function available(ctx, config) {
  const active = {};
  let setup;
  try { setup = currentSettings(config); } catch { return active; }
  const { services, defaults } = setup;
  await Promise.all(services.map(async service => {
    const roles = service.roles.filter(role => defaults[role] === service.id);
    if (!roles.length || !await credential(ctx, service, true).catch(() => false)) return;
    for (const role of roles) active[role] = { ...service, keepImages: setup.keepImages, keepPages: setup.keepPages };
  }));
  return active;
}

function pageText(page, markdown, keepPages) {
  const title = `Page ${page.index + 1}${page.finish_reason === 'length' ? ' (incomplete: DeepSeek reached its recognition limit)' : ''}`;
  const text = page.text.replace(/<｜box｜>[\s\S]*?<｜\/box｜>/g, '').replace(/<｜\/?ref｜>/g, '').trim();
  const heading = keepPages || page.finish_reason === 'length' ? `${markdown ? '## ' : ''}${title}\n\n` : '';
  return heading + (text || '(No text recognized.)');
}

export async function processFiles(ctx, service, files, signal, request, markdown = true) {
  const key = service.auth === 'none' ? '' : await credential(ctx, service, false);
  if (key === undefined) throw Error('Set an API key for this address in Intake settings.');
  signal.throwIfAborted();
  const [file] = files;
  const settings = { ...service, key, keepImages: markdown && service.keepImages !== false, keepPages: service.keepPages !== false };
  const response = service.protocol === 'deepseek' ? await deepseek(settings, file, signal, request, markdown)
    : service.protocol === 'paddle' && /\.pdf$/i.test(file.name) ? await paddlePdf(settings, file, signal, request)
    : service.protocol === 'baidu-task' ? await parseBaiduTask(settings, file, signal, request)
    : await recognize(settings, files, signal, request);
  if (service.role === 'asr' || settings.resultFormat === 'text') return response;
  const result = response.images?.length ? response : parseLayout(response, settings);
  if (!markdown) result.text = result.text.replace(/^<!-- page: (\d+) -->$/gm, 'Page $1');
  return localize(result, file, settings, signal, request);
}

async function deepseek(service, file, signal, request, markdown) {
  const { key } = service;
  const api = createDeepSeekIntake({ key, baseUrl: service.base, request });
  if (service.role === 'asr') {
    if (file.bytes.length > 8 * MIB) throw Error('DeepSeek audio exceeds 8 MiB.');
    const transcript = await api.transcribe(file, audioType(file.bytes), signal);
    return { text: transcript.text || 'No speech was recognized.', status: `Audio duration: ${transcript.duration} ms.` };
  }
  const pages = await api.ocr(file, signal);
  const incomplete = pages.filter(page => page.finish_reason === 'length').map(page => page.index + 1);
  const text = pages.map(page => pageText(page, markdown, service.keepPages)).join('\n\n');
  const status = `OCR: ${pages.length} page(s).${incomplete.length ? ` Incomplete OCR on page(s): ${incomplete.join(', ')}.` : ''}`;
  return { text, status };
}

// Synchronous Paddle may silently process only the first ten pages. Never switch
// providers for a long file, or repeat an already billed chunk after failure.
async function paddlePdf(service, file, signal, request) {
  const { PDFDocument } = await import('pdf-lib');
  const pdf = await PDFDocument.load(file.bytes, { updateMetadata: false });
  const count = pdf.getPageCount();
  if (!count || count > 500) throw Error('Use a PDF of 1–500 pages for synchronous PaddleOCR.');
  const results = [], warnings = [], images = [];
  for (let start = 0; start < count; start += 10) {
    signal.throwIfAborted();
    const length = Math.min(count - start, 10);
    const range = `${start + 1}–${start + length}`;
    try {
      let part = file;
      if (count > 10) {
        const chunk = await PDFDocument.create();
        const pages = await chunk.copyPages(pdf, Array.from({ length }, (_, i) => start + i));
        for (const page of pages) chunk.addPage(page);
        part = { name: file.name, bytes: Buffer.from(await chunk.save()) };
      }
      const result = await recognize({ ...service, pageOffset: start }, [part], signal, request);
      if (result.images) images.push(...result.images);
      if (result.pageCount !== length) warnings.push(`Pages ${range}: received ${result.pageCount} of ${length}.`);
      results.push(result.text);
    } catch (error) {
      signal.throwIfAborted();
      if (!results.length) throw error;
      warnings.push(`Stopped at page ${start + 1}: ${error.message}`);
      break;
    }
  }
  const warning = warnings.length ? `[Incomplete PDF: ${warnings.join(' ')}]` : '';
  return { text: [...results, warning].filter(Boolean).join('\n\n'), images,
    status: warning || `OCR: ${count} page(s).` };
}
