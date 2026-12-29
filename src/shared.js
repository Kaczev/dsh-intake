// Pure definitions shared by the host and the Web settings factory.
const intakeOfficial = 'https://api.deepseek.com';
const intakeRoles = ['ocr', 'doc', 'qa', 'asr'];
const aipBase = 'https://aip.baidubce.com';
const paddleBase = 'https://qianfan.baidubce.com';
const openaiBase = 'https://api.openai.com/v1';
function preset(name, protocol, base, route, model, roles) {
  return { name, protocol, base, route, model, roles, auth: 'bearer', header: 'X-API-Key',
    encoding: 'json', file: 'file', text: 'data.text', pollRoute: '', taskPath: 'task_id',
    statusPath: 'status', success: 'success', failure: 'failed' };
}
export const presets = [
  preset('DeepSeek', 'deepseek', intakeOfficial, '', '', intakeRoles),
  preset('Baidu · General OCR', 'baidu-ocr', aipBase, '/rest/2.0/ocr/v1/general_basic', '', ['ocr']),
  preset('Baidu · Accurate OCR', 'baidu-ocr', aipBase, '/rest/2.0/ocr/v1/accurate_basic', '', ['ocr']),
  preset('Baidu · PP-OCR', 'baidu-ocr', aipBase, '/rest/2.0/ocr/v1/pp_ocrv5', '', ['ocr']),
  preset('Qianfan · PaddleOCR-VL', 'paddle', paddleBase, '/v2/ocr/paddleocr', 'paddleocr-vl-0.9b', ['ocr', 'doc']),
  preset('Qianfan · PP-StructureV3', 'paddle', paddleBase, '/v2/ocr/paddleocr', 'pp-structurev3', ['ocr', 'doc']),
  preset('Baidu · PaddleOCR-VL (async)', 'baidu-task', aipBase, '/rest/2.0/brain/online/v2/paddle-vl-parser/task', '', ['ocr', 'doc']),
  preset('Mistral OCR', 'mistral', 'https://api.mistral.ai/v1', '/ocr', 'mistral-ocr-latest', ['ocr', 'doc']),
  preset('OpenAI · Vision', 'openai-vision', openaiBase, '/chat/completions', 'gpt-4o-mini', ['ocr', 'qa']),
  preset('OpenAI · Whisper', 'whisper', openaiBase, '/audio/transcriptions', 'whisper-1', ['asr']),
  preset('Groq · Whisper', 'whisper', 'https://api.groq.com/openai/v1', '/audio/transcriptions', 'whisper-large-v3-turbo', ['asr']),
  preset('Custom HTTP', 'custom', 'http://localhost:8000', '/parse', '', intakeRoles),
];
function intakeBase(raw, deepseek) {
  if (typeof raw !== 'string' || !/^https?:\/\/[^/]/i.test(raw) || /[\s\\?#\x00-\x1f\x7f]/.test(raw) || raw.split('/')[2].includes('@')) throw Error('Invalid API base URL.');
  const url = new URL(raw);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw Error('Use HTTPS except on loopback.');
  const path = url.pathname.replace(/\/+$/, '');
  if (deepseek && /\/(?:anthropic(?:\/v1)?|v1|files|(?:v1\/)?(?:chat\/completions|messages|tools\/(?:asr|ocr)))$/i.test(path)) throw Error('Use a DeepSeek base URL without an endpoint suffix.');
  return url.origin + path;
}
function intakeRoute(path) {
  return /^\/(?!\/)/.test(path) && !/[\s\\?#\x00-\x1f\x7f]/.test(path) && !/(?:^|\/)(?:\.|%2e){1,2}(?:\/|$)/i.test(path);
}
export function normalizeService(input) {
  const p = presets.find(x => x.protocol === input?.protocol);
  if (!p || typeof input.id !== 'string' || !/^[\w-]{1,80}$/.test(input.id)) throw Error('Invalid Intake service.');
  const s = { id: input.id, inheritLegacy: input.inheritLegacy === true };
  for (const [k, fallback] of Object.entries(p)) {
    if (k !== 'roles') s[k] = String(input[k] ?? fallback).trim();
  }
  s.base = intakeBase(s.base, s.protocol === 'deepseek');
  if (!s.name || !Array.isArray(input.roles) || !input.roles.length || input.roles.some(role => !p.roles.includes(role))) throw Error('Invalid service name or capabilities.');
  s.roles = [...new Set(input.roles)];
  if (s.protocol === 'deepseek') {
    if (s.auth !== 'bearer') throw Error('DeepSeek requires Bearer authentication.');
    s.route = '';
  } else if (!intakeRoute(s.route)) throw Error('Use an endpoint path starting with /.');
  if (p.model && !s.model) throw Error('Specify a model ID.');
  if (!['bearer', 'header', 'none'].includes(s.auth) || (s.auth === 'header' && (!/^[a-z][\w-]*$/i.test(s.header) || /^(host|content-.*|connection|cookie|transfer-encoding|proxy-.*)$/i.test(s.header)))) throw Error('Invalid authentication header.');
  if (s.protocol === 'custom') {
    if (!['json', 'multipart', 'form', 'binary'].includes(s.encoding) || !s.text || (s.encoding !== 'binary' && !s.file)) throw Error('Check the custom file and result fields.');
    if (s.encoding === 'binary' && s.roles.includes('qa')) throw Error('Binary uploads cannot include a question.');
    if (s.pollRoute && (!intakeRoute(s.pollRoute) || !s.pollRoute.includes('{task_id}') || !s.taskPath || !s.statusPath || !s.success || !s.failure || s.success === s.failure)) throw Error('Check the polling path and task fields.');
  }
  return s;
}
export function parseSetup(value, skipInvalid = false) {
  function checked(s) {
    try { return normalizeService(s); }
    catch (error) { if (!skipInvalid) throw error; return null; }
  }
  if (value.setup?.trim()) {
    const data = JSON.parse(value.setup);
    if (!Array.isArray(data?.services) || !data.defaults || typeof data.defaults !== 'object') throw Error('Invalid Intake setup.');
    const services = data.services.map(checked).filter(Boolean);
    if (new Set(services.map(s => s.id)).size !== services.length) throw Error('Duplicate service ID.');
    return { services, defaults: Object.fromEntries(intakeRoles.map(k => [k, data.defaults[k] || ''])) };
  }
  const defaults = {};
  const services = ['document', 'audio'].map(kind => {
    const id = 'legacy-' + kind;
    const roles = kind === 'audio' ? ['asr'] : ['ocr', 'doc', 'qa'];
    const explicit = value[kind + 'ApiBaseUrl']?.trim();
    for (const role of roles) defaults[role] = value[kind + 'Enabled'] === false ? '' : id;
    return checked({ ...presets[0], name: 'DeepSeek · ' + (kind === 'audio' ? 'ASR' : 'OCR / QA'),
      id, roles, base: explicit || value.apiBaseUrl?.trim() || intakeOfficial, inheritLegacy: !explicit });
  });
  return { services: services.filter(Boolean), defaults };
}
async function intakeDigest(text) {
  const data = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(data, 0, 16), b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}
export async function refsFor(s) {
  if (s.auth === 'none') return {};
  if (s.protocol === 'deepseek' && ['legacy-audio', 'legacy-document'].includes(s.id)) {
    const kind = s.id.slice(7).toUpperCase();
    const slot = s.base === intakeOfficial ? 'OFFICIAL' : 'CUSTOM_' + await intakeDigest(s.base);
    return { own: `DSH_INTAKE_${kind}_${slot}_API_KEY`,
      ...(s.inheritLegacy && { legacy: `DSH_INTAKE_${slot}_API_KEY` }),
      ...(s.base === intakeOfficial && { shared: 'DEEPSEEK_API_KEY' }) };
  }
  const address = JSON.stringify([s.id, s.protocol, s.base, s.route]);
  return { own: `DSH_INTAKE_SERVICE_${await intakeDigest(address)}_API_KEY` };
}
export function definition(active) {
  const actions = ['extract text from images', 'parse documents', 'answer visual questions', 'transcribe audio'].filter((_, i) => active[intakeRoles[i]]);
  if (!actions.length) return null;
  const sentence = new Intl.ListFormat('en', { type: 'disjunction' }).format(actions);
  return {
    prompt: 'Intake supplements native file reading with recognition services. Use it for information not directly accessible through native tools. Files are sent to the configured service and may incur charges.',
    description: sentence[0].toUpperCase() + sentence.slice(1) + '.',
    parameters: {
      path: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], required: true, description: 'Local file or files, in order.' },
      ...(active.qa && { question: { type: 'string', ...(actions.length === 1 && { required: true }), description: 'Visual question.' } }),
      output_path: { type: 'string', description: 'New .md or .txt file for the result.' },
    },
  };
}
