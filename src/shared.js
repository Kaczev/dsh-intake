// Pure definitions shared by the host and the Web settings factory.
const intakeOfficial = 'https://api.deepseek.com';
const intakeRoles = ['ocr', 'doc', 'asr'];
const aipBase = 'https://aip.baidubce.com';
const paddleBase = 'https://qianfan.baidubce.com';
const openaiBase = 'https://api.openai.com/v1';
function preset(name, protocol, base, route, model, roles) {
  return { name, protocol, base, route, model, roles, auth: 'bearer', header: 'X-API-Key',
    encoding: 'json', file: 'file', text: 'data.text', pollRoute: '', taskPath: 'task_id',
    statusPath: 'status', success: 'success', failure: 'failed',
    ...(protocol === 'chat-ocr' && { instruction: '', stream: 'off', resultFormat: 'auto' }) };
}
export const presets = [
  preset('DeepSeek', 'deepseek', intakeOfficial, '', '', intakeRoles),
  preset('Chat Completions · OCR', 'chat-ocr', paddleBase + '/v2', '/chat/completions', '', ['ocr', 'doc']),
  preset('Baidu · General OCR', 'baidu-ocr', aipBase, '/rest/2.0/ocr/v1/general_basic', '', ['ocr']),
  preset('Baidu · Accurate OCR', 'baidu-ocr', aipBase, '/rest/2.0/ocr/v1/accurate_basic', '', ['ocr']),
  preset('Baidu · PP-OCR', 'baidu-ocr', aipBase, '/rest/2.0/ocr/v1/pp_ocrv5', '', ['ocr']),
  preset('Qianfan · PaddleOCR-VL', 'paddle', paddleBase, '/v2/ocr/paddleocr', 'paddleocr-vl-0.9b', ['ocr', 'doc']),
  preset('Qianfan · PP-StructureV3', 'paddle', paddleBase, '/v2/ocr/paddleocr', 'pp-structurev3', ['ocr', 'doc']),
  preset('Baidu · PaddleOCR-VL (async)', 'baidu-task', aipBase, '/rest/2.0/brain/online/v2/paddle-vl-parser/task', '', ['ocr', 'doc']),
  preset('Mistral OCR', 'mistral', 'https://api.mistral.ai/v1', '/ocr', 'mistral-ocr-latest', ['ocr', 'doc']),
  preset('OpenAI · OCR', 'openai-vision', openaiBase, '/chat/completions', 'gpt-4o-mini', ['ocr']),
  preset('OpenAI · Whisper', 'whisper', openaiBase, '/audio/transcriptions', 'whisper-1', ['asr']),
  preset('Groq · Whisper', 'whisper', 'https://api.groq.com/openai/v1', '/audio/transcriptions', 'whisper-large-v3-turbo', ['asr']),
  preset('Custom HTTP', 'custom', 'http://localhost:8000', '/parse', '', intakeRoles),
];
export function requiresModel(protocol) {
  return protocol === 'chat-ocr' || presets.some(p => p.protocol === protocol && p.model);
}
export function modelCandidates(protocol) {
  if (protocol === 'chat-ocr') return ['unlimited-ocr-2'];
  return [...new Set(presets.filter(p => p.protocol === protocol && p.model).map(p => p.model))];
}

// Identify a request shape by its suffix, not the host or a guessed model name.
export function splitEndpoint(raw) {
  let address;
  try { address = intakeBase(raw.trim(), false); } catch { return null; }
  const { pathname } = new URL(address);
  const routes = [
    ['chat-ocr', /\/chat\/completions$/],
    ['whisper', /\/audio\/transcriptions$/],
    ['paddle', /\/(?:v2\/)?ocr\/paddleocr$/],
    ['baidu-ocr', /\/rest\/2\.0\/ocr\/v1\/[\w-]+$/],
    ['baidu-task', /\/rest\/2\.0\/brain\/online\/v2\/[\w-]+\/task$/],
    ['deepseek', /\/v1\/tools\/(?:asr|ocr)$/],
    ['mistral', /\/ocr$/],
  ];
  for (const [protocol, pattern] of routes) {
    const matched = pathname.match(pattern)?.[0];
    if (!matched) continue;
    const base = address.slice(0, -matched.length);
    const route = protocol === 'deepseek' ? '' : matched;
    return { base, route, protocol, ...(route.endsWith('/unlimited-ocr-parser/task') && { auth: 'access_token' }) };
  }
  return null;
}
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
  if (requiresModel(s.protocol) && !s.model) throw Error('Specify a model ID.');
  if (s.protocol === 'chat-ocr') {
    if (!['off', 'on', 'auto'].includes(s.stream)) throw Error('Invalid streaming mode.');
    if (!['auto', 'layout', 'markdown', 'text'].includes(s.resultFormat)) throw Error('Invalid recognition result format.');
  }
  const authTypes = s.protocol === 'baidu-task' ? ['bearer', 'header', 'none', 'access_token'] : ['bearer', 'header', 'none'];
  if (!authTypes.includes(s.auth) || (s.auth === 'header' && (!/^[a-z][\w-]*$/i.test(s.header) || /^(host|content-.*|connection|cookie|transfer-encoding|proxy-.*)$/i.test(s.header)))) throw Error('Invalid authentication header.');
  if (s.protocol === 'custom') {
    if (!['json', 'multipart', 'form', 'binary'].includes(s.encoding) || !s.text || (s.encoding !== 'binary' && !s.file)) throw Error('Check the custom file and result fields.');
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
    // Retain the connection and credential identity, never repurpose a saved QA default.
    const services = data.services.map(s => {
      if (!Array.isArray(s?.roles) || !s.roles.includes('qa')) return checked(s);
      const roles = s.roles.filter(r => r !== 'qa');
      const name = s.id === 'legacy-document' && s.name === 'DeepSeek · OCR / QA' ? 'DeepSeek · OCR' : s.name;
      return checked({ ...s, name, roles: roles.length ? roles : ['ocr'] });
    }).filter(Boolean);
    if (new Set(services.map(s => s.id)).size !== services.length) throw Error('Duplicate service ID.');
    return { services, defaults: Object.fromEntries(intakeRoles.map(k => [k, data.defaults[k] || ''])),
      keepImages: data.keepImages !== false, keepPages: data.keepPages !== false };
  }
  const defaults = {};
  const services = ['document', 'audio'].map(kind => {
    const id = 'legacy-' + kind;
    const roles = kind === 'audio' ? ['asr'] : ['ocr', 'doc'];
    const explicit = value[kind + 'ApiBaseUrl']?.trim();
    for (const role of roles) defaults[role] = value[kind + 'Enabled'] === false ? '' : id;
    return checked({ ...presets[0], name: 'DeepSeek · ' + (kind === 'audio' ? 'ASR' : 'OCR'),
      id, roles, base: explicit || value.apiBaseUrl?.trim() || intakeOfficial, inheritLegacy: !explicit });
  });
  return { services: services.filter(Boolean), defaults, keepImages: true, keepPages: true };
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
  const address = JSON.stringify([s.id, s.protocol, s.base, s.route, ...(s.auth === 'access_token' ? ['access_token'] : [])]);
  return { own: `DSH_INTAKE_SERVICE_${await intakeDigest(address)}_API_KEY` };
}
export function definition(active, options = {}) {
  const { ocr, doc, asr } = active;
  if (!ocr && !doc && !asr) return null;
  const figures = (options.keepImages ?? doc?.keepImages ?? true) && doc?.resultFormat !== 'text' &&
    ['mistral', 'paddle', 'baidu-task', 'chat-ocr'].includes(doc?.protocol);
  const sources = [ocr && 'images', doc && 'documents'].filter(Boolean).join(' or ');
  const capabilities = [sources && 'OCR', asr && 'speech transcription'].filter(Boolean).join(' and ');
  const use = [sources && `extract text from ${sources}`, asr && 'transcribe audio'].filter(Boolean).join(asr && doc && ocr ? ', or ' : ' or ');
  const sentence = new Intl.ListFormat('en', { type: 'disjunction' }).format([
    doc && `extract text${figures ? ' and figures' : ''} from documents`, ocr && 'recognize text in images', asr && 'transcribe audio',
  ].filter(Boolean));
  return {
    prompt: `Intake provides ${capabilities}. Use it to ${use}.`,
    description: sentence[0].toUpperCase() + sentence.slice(1) + '.',
    parameters: {
      path: { oneOf: [{ type: 'string' }, { type: 'array', items: { type: 'string' } }], required: true, description: 'Local file or files, in order.' },
      output_path: { type: 'string', description: 'Destination for Markdown or plain text.' },
    },
  };
}
