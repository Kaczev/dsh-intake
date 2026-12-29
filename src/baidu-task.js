import { setTimeout as delay } from 'node:timers/promises';
import { MIB } from './deepseek.js';

async function readBounded(response, limit) {
  if (!response.ok || !response.body) throw Error(`Baidu document request failed (HTTP ${response.status}).`);
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    if ((size += chunk.length) > limit) throw Error('Baidu document result exceeds the local size limit.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

// Resolve only relative image links against the Markdown object's directory.
// Do not inherit signed query parameters or fetch the images here.
function resolveFigures(text, url) {
  const directory = new URL('.', url);
  const links = /(!\[[^\]\n]{0,2048}\]\(\s*<?|<img\b[^>]*?\ssrc\s*=\s*["'])([^\s)<>"']+)/gi;
  return text.replace(links, (original, prefix, src) => {
    if (src.length > 8192 || /^(?:[a-z][\w+.-]*:|\/\/|[?#])/i.test(src) || src.includes('\\')) return original;
    const target = URL.parse(src, directory);
    if (!target || target.origin !== directory.origin || target.username || target.password) return original;
    return prefix + target.href;
  });
}

export async function parseBaiduTask(service, file, signal, request = fetch, wait = delay) {
  if (!/\.(pdf|jpe?g|png|bmp|tiff?|ofd|docx?|txt|wps|pptx?)$/i.test(file.name)) throw Error('Baidu document parsing requires a supported file extension.');
  const limit = /\.(?:jpe?g|png|bmp|tiff?)$/i.test(file.name) ? 10 : 50;
  if (file.bytes.length > limit * MIB) throw Error(`Baidu inline upload limit: ${limit} MiB.`);
  const stop = AbortSignal.any([signal, AbortSignal.timeout(300_000)]);
  const endpoint = service.base + service.route;
  const queryAuth = service.auth === 'access_token';
  const headers = service.auth === 'none' || queryAuth ? {} : service.auth === 'header'
    ? { [service.header]: service.key } : { Authorization: `Bearer ${service.key}` };
  async function post(suffix, fields) {
    const url = new URL(endpoint + suffix);
    if (queryAuth) url.searchParams.set('access_token', service.key);
    let response;
    try {
      response = await request(url.href, {
        method: 'POST', headers, body: new URLSearchParams(fields), signal: stop, redirect: 'error',
      });
    } catch {
      signal.throwIfAborted();
      throw Error('Baidu task request failed. Check the endpoint and credentials.');
    }
    let payload;
    const raw = await readBounded(response, MIB);
    try { payload = JSON.parse(raw); } catch { throw Error('Invalid Baidu task response.'); }
    if (!payload?.result || Number(payload.error_code ?? 0) !== 0) {
      throw Error(`Baidu document request failed (code ${Number(payload?.error_code) || 'unknown'}).`);
    }
    return payload.result;
  }
  const submitted = await post('', { file_name: file.name, file_data: Buffer.from(file.bytes).toString('base64') });
  const task = submitted.task_id;
  if (typeof task !== 'string' || !/^[\w.:-]{1,256}$/.test(task)) throw Error('Baidu returned no valid task ID.');
  try {
    for (let attempt = 0; attempt < 55; attempt++) {
      await wait(5_000, undefined, { signal: stop });
      const result = await post('/query', { task_id: task });
      if (result.task_id && result.task_id !== task) throw Error('Baidu task ID mismatch.');
      if (['pending', 'running'].includes(result.status)) continue;
      if (result.status !== 'success') throw Error('Baidu document parsing failed.');
      const url = URL.parse(result.markdown_url);
      if (!url || url.protocol !== 'https:' || url.username || url.password ||
          (url.origin !== new URL(endpoint).origin && !url.hostname.endsWith('.baidubce.com') && !url.hostname.endsWith('.bcebos.com'))) {
        throw Error('Unexpected Baidu document download address.');
      }
      // Signed storage links must never receive the API key or follow redirects.
      const response = await request(url.href, { signal: stop, redirect: 'error', credentials: 'omit' });
      const text = await readBounded(response, 48 * MIB);
      if (!text.trim()) throw Error('Baidu returned empty Markdown.');
      return { text: service.keepImages === false ? text : resolveFigures(text, url) };
    }
    throw Error('Baidu document parsing timed out.');
  } catch (error) {
    signal.throwIfAborted();
    const reason = stop.aborted ? 'Baidu document parsing timed out.' : error.message;
    throw Error(`${reason} Check task ${task} before resubmitting; processing may be billed.`);
  }
}
