import { MIB } from './deepseek.js';

// Counting pages is only for selecting the transport and checking a documented
// limit. A local PDF reader failing must not replace or prevent remote OCR.
export async function chatPayload(service, file, type) {
  const pdf = type === 'application/pdf';
  const qianfan = new URL(service.base).hostname === 'qianfan.baidubce.com';
  const formats = qianfan ? ['image/jpeg', 'image/png', 'image/bmp']
    : ['image/jpeg', 'image/png', 'image/bmp', 'image/webp', 'image/gif'];
  if (!pdf && !formats.includes(type)) throw Error('Chat OCR requires a supported image or PDF.');
  const max = pdf ? 50 : 10;
  if (file.bytes.length > max * MIB) throw Error(`Chat OCR accepts up to ${max} MiB per file.`);
  if (!service.model?.trim()) throw Error('Set a model ID for Chat OCR.');
  const mode = service.stream ?? 'off';
  if (!['off', 'on', 'auto'].includes(mode)) throw Error('Invalid Chat OCR streaming mode.');
  let pages;
  if (pdf && (mode === 'auto' || qianfan)) {
    const { PDFDocument } = await import('pdf-lib');
    try { pages = (await PDFDocument.load(file.bytes, { updateMetadata:false })).getPageCount(); }
    catch { /* An uncountable document is still a valid remote service input. */ }
    if (qianfan && pages > 500) throw Error('Qianfan Chat OCR accepts up to 500 pages per request.');
  }
  const stream = mode === 'on' || (mode === 'auto' && pdf && (pages == null || pages > 5));
  const content = [{ type:'image_url', image_url:{ url:`data:${type};base64,${file.bytes.toString('base64')}` } }];
  const instruction = service.instruction?.trim();
  if (instruction) content.push({ type:'text', text:instruction });
  return { stream, type:'application/json', body:JSON.stringify({
    model:service.model.trim(), messages:[{ role:'user', content }], stream,
  }) };
}

// SSE lines, event delimiters and UTF-8 characters may straddle network chunks.
// Join delta content verbatim so a downstream parser can recover split markers.
export async function chatStream(body, signal) {
  const reader = body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal:true });
  const fragments = [], data = [];
  let size = 0, pending = '', reason, finished = false;
  function dispatch() {
    if (!data.length) return;
    const value = data.join('\n').trim();
    data.length = 0;
    if (!value) return;
    if (value === '[DONE]') { finished = true; return; }
    let event;
    try { event = JSON.parse(value); } catch { throw Error('Invalid Chat OCR stream event.'); }
    if (!event || event.error || Number(event.error_code ?? event.errorCode ?? 0) !== 0) throw Error('Chat OCR stream reported an error.');
    const choice = event.choices?.[0];
    if (!choice) return; // A usage-only event is allowed after the last choice.
    const delta = choice.delta ?? choice.message;
    if (delta?.refusal) throw Error('Chat OCR declined this request.');
    if (delta?.content != null) {
      if (typeof delta.content !== 'string') throw Error('Invalid Chat OCR stream content.');
      fragments.push(delta.content);
    }
    if (choice.finish_reason) reason = choice.finish_reason;
  }
  function consume(chunk, end) {
    let text;
    try { text = decoder.decode(chunk, { stream:!end }); } catch { throw Error('Invalid Chat OCR stream encoding.'); }
    pending += text;
    const lines = pending.split(/\r\n|\n|\r(?!$)/);
    pending = end ? '' : lines.pop();
    for (const line of lines) {
      if (!line) dispatch();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
      else if (line.startsWith('event:') && line.slice(6).trim() === 'error') throw Error('Chat OCR stream reported an error.');
      if (finished) break;
    }
    if (end) dispatch();
  }
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once:true });
  try {
    signal.throwIfAborted();
    while (!finished) {
      let part;
      try { part = await reader.read(); } catch { throw Error('Chat OCR stream interrupted.'); }
      signal.throwIfAborted();
      if ((size += part.value?.byteLength ?? 0) > 48 * MIB) throw Error('Recognition response exceeded 48 MiB.');
      consume(part.value, part.done);
      if (part.done) break;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
    cancel();
    reader.releaseLock();
  }
  if (!fragments.length) throw Error('Chat OCR stream returned no text.');
  return { choices:[{ message:{ content:fragments.join('') }, finish_reason:reason ?? (finished ? 'stop' : 'interrupted') }] };
}
