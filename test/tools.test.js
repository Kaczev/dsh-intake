import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { NativeToolRegistry, ToolStep } from '@deepseek-ai/dsh-tools/pipeline';
import { apply, Config } from '../src/index.js';
import { createServer } from 'node:http';
import { audioType, createDeepSeekIntake } from '../src/deepseek.js';
import { registerIntake } from '../src/tools.js';
import { parseSetup } from '../src/shared.js';
import { normalizeApiBase, credentialRefFor, DEFAULT_API_BASE, OFFICIAL_KEY_REF } from '../src/connection.js';

const wav = Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000', 'hex');
const signal = new AbortController().signal;
const config = () => ({ audioEnabled: { get: () => true }, documentEnabled: { get: () => true } });
function withQA(apiBaseUrl) {
  const setup = parseSetup({ apiBaseUrl });
  setup.defaults.qa = 'legacy-document';
  return JSON.stringify(setup);
}
const reply = body => Response.json(body);

function host(live = []) {
  return Object.assign(new EventEmitter(), {
    fiber: { entry: { id: 'include:dsh-intake', options: { id: 'dsh-intake' } } },
    agents: { list: () => live.slice() },
    tools: new NativeToolRegistry(),
    systemPrompt: { section(spec) { this.prompt = spec.text; } },
    get(name) { return this[name]; },
  });
}

async function fixture({ cfg = config(), replies = [], policy = { mode: 'workspace-write', workspaceRoot: '/work' }, existing, bytes, keys = { DEEPSEEK_API_KEY: 'fixture-key' } } = {}) {
  const requests = [], writes = [], reads = [], refs = [];
  const ctx = Object.assign(host(), {
    workingDirectory: { defaultDirectory: '/work', get: () => '/work' },
    sandboxPolicy: { resolve: () => policy },
    credentials: { resolve: async ref => { refs.push(ref); return keys[ref] ? { value: keys[ref] } : undefined; } },
    fs: {
      resolve: async (path, { cwd }) => { const normalized = path.replaceAll('\\', '/'); return normalized.startsWith('/') ? normalized : `${cwd}/${normalized}`; },
      contains: (root, path) => path.startsWith(`${root}/`),
      stat: async path => path === existing ? {} : undefined,
      readBytes: async (target, s, cap) => { reads.push({ target, s, cap }); return bytes ?? (target.endsWith('.wav') ? wav : Buffer.from('%PDF-1.4')); },
      processPath: path => path,
      writeText: async (...args) => writes.push(args),
      writeBytes: async (target, data, ...args) => writes.push({ target, data:Buffer.from(data), args }),
    },
  });
  await registerIntake(ctx, cfg, defineTool, { request: async (url, init) => {
    requests.push({ url: new URL(url).pathname, fullUrl: url, ...init });
    const next = replies.shift();
    assert.ok(next, `unexpected request ${url}`);
    return typeof next === 'function' ? next(init) : next;
  } });
  return { ctx, get tool() { return ctx.tools.get('intake'); }, requests, reads, writes, refs,
    run(args, s = signal) { return this.tool.execute(args, { signal: s }); } };
}

const settle = () => new Promise(resolve => setImmediate(resolve));

const page = (index, text, finish_reason = 'stop') => ({ index, text, finish_reason });
const ocr = (...pages) => new Response('\n\n' + JSON.stringify({ pages, page_count: pages.length }));
const assetSetup = () => JSON.stringify({ services: [{ id:'asset', name:'Asset fixture', protocol:'custom', base:'https://example.com', route:'/parse', model:'', auth:'none', header:'X-API-Key', encoding:'json', file:'file', text:'text', pollRoute:'', taskPath:'task_id', statusPath:'status', success:'success', failure:'failed', roles:['ocr'] }], defaults:{ ocr:'asset', doc:'', asr:'', qa:'' } });

test('existing, new and resumed agents get only the current tool and its scoped guidance', async () => {
  const existing = {}, created = {}, resumed = {};
  const live = [existing];
  const ctx = host(live);
  ctx.credentials = { resolve: async () => ({ value: 'test' }) };
  const names = agent => ToolStep.capture(ctx.tools, agent).declarations.map(tool => tool.name);
  const flags = { audioEnabled: false, documentEnabled: true };
  let revision = 0;
  const update = async changes => {
    Object.assign(flags, changes);
    ctx.emit('settings/document-updated', 'dsh-intake', ++revision);
    await settle();
  };
  await apply(ctx, { audioEnabled: { get: () => flags.audioEnabled }, documentEnabled: { get: () => flags.documentEnabled } });
  assert.deepEqual(names(existing), ['intake']);
  const initial = ctx.tools.get('intake', existing);
  assert.match(initial.guidance.text, /Intake provides OCR/);
  assert.doesNotMatch(initial.description, /audio/);
  live.push(created);
  ctx.emit('agent/created', { agent: created, source: 'startup' });
  await settle();
  assert.equal(ctx.tools.get('intake', created), initial);

  const previous = ToolStep.capture(ctx.tools, existing);
  flags.audioEnabled = true;
  ctx.emit('settings/document-updated', 'another-plugin', 1);
  await settle();
  assert.equal(ctx.tools.get('intake', existing), initial);
  await update({ audioEnabled: true, documentEnabled: false });
  assert.equal(ctx.tools.get('intake').description, 'Transcribe audio.');
  assert.equal(ctx.tools.get('intake').parameters.properties.question, undefined);
  assert.equal(previous.declares(ctx.tools.get('intake', existing)), false);
  live.push(resumed);
  ctx.emit('agent/created', { agent: resumed, source: 'resume' });
  await settle();
  for (const agent of live) assert.deepEqual(names(agent), ['intake']);
  await update({ audioEnabled: false });
  for (const agent of live) assert.deepEqual(names(agent), []);
  assert.deepEqual(ctx.tools.getAll(), []);
  await update({ audioEnabled: true, documentEnabled: true });
  assert.equal(ctx.tools.get('intake').description, 'Extract text from documents, recognize text in images, or transcribe audio.');
  for (const agent of live) assert.deepEqual(names(agent), ['intake']);

  // A direct Loader update also works in a host without Settings.
  flags.documentEnabled = false;
  ctx.emit('loader/volatile-update', [['documentEnabled']]);
  await settle();
  for (const agent of live) assert.equal(ctx.tools.get('intake', agent).description, 'Transcribe audio.');
});

test('legacy settings default on and stale calls after disabling are rejected before reading', async () => {
  const defaults = Config({});
  assert.equal(defaults.audioEnabled.get(), true);
  assert.equal(defaults.documentEnabled.get(), true);
  let audioEnabled = true, documentEnabled = true;
  const f = await fixture({ cfg: { audioEnabled: { get: () => audioEnabled }, documentEnabled: { get: () => documentEnabled } } });
  assert.deepEqual(Object.keys(f.tool.parameters.properties), ['path', 'output_path']);
  await assert.rejects(f.run({ path: 'a.png', question: 'Describe it.' }), /disabled|question/);
  assert.equal(f.requests.length, 0);
  assert.doesNotMatch(f.tool.description, /\p{Script=Han}/u);
  audioEnabled = false;
  await assert.rejects(f.run({ path: 'audio.wav' }), /disabled/);
  documentEnabled = false;
  await assert.rejects(f.run({ path: 'a.pdf' }), /disabled/);
  assert.deepEqual([f.reads.length, f.requests.length], [0, 0]);
});

test('credential presence controls registration and a late refresh cannot restore a removed key', async () => {
  const keys = {};
  const f = await fixture({ keys });
  assert.equal(f.tool, undefined);
  keys.DEEPSEEK_API_KEY = 'test';
  f.ctx.emit('credentials/reference-updated', 'DEEPSEEK_API_KEY');
  await settle();
  const old = f.tool;
  assert.ok(old);
  const pending = Promise.withResolvers();
  f.ctx.credentials.describe = () => pending.promise;
  f.ctx.emit('credentials/reference-updated', 'DEEPSEEK_API_KEY');
  await settle();
  f.ctx.credentials.describe = async () => ({ configured: false });
  f.ctx.emit('credentials/reference-updated', 'DEEPSEEK_API_KEY');
  await settle();
  pending.resolve({ configured: true });
  await settle();
  assert.equal(f.tool, undefined);
  await assert.rejects(old.execute({ path: 'audio.wav' }, { signal }), /disabled/);
  assert.equal(f.reads.length, 0);
});

test('mixed batches retain order and save successful text alongside file-level failures', async () => {
  const f = await fixture({ replies: [ocr(page(0, 'first')), reply({ text: 'second', duration_ms: 99 }),
    reply({ error: { message: 'not readable' } }), ocr(page(0, 'last'))] });
  const summary = await f.run({ path: ['paper.pdf', 'note.wav', 'bad.pdf', 'book.xlsx', 'attachment'], output_path: 'all.md' });
  assert.match(summary, /Processed 3\/5.*[\s\S]*bad.pdf: Failed:.*not readable[\s\S]*book.xlsx: Failed:/);
  assert.equal(f.writes.length, 1);
  assert.match(f.writes[0][1], /^# 1\. paper.pdf[\s\S]*first[\s\S]*second[\s\S]*not readable[\s\S]*book.xlsx[\s\S]*last/);
  assert.equal(f.requests.at(-1).body.get('file').name, 'attachment.pdf');
  assert.deepEqual(f.requests.map(r => r.url), ['/v1/tools/ocr', '/v1/tools/asr', '/v1/tools/ocr', '/v1/tools/ocr']);
});

test('empty, unsupported and malformed input never writes or uploads', async () => {
  const f = await fixture();
  for (const path of [[], ['a.pdf', ' '], [null], {}, 'a.exe', 'book.xls', 'file.txt', ['a.txt', 'b.ofd']]) {
    await assert.rejects(f.run({ path, output_path: 'x.md' }));
  }
  await assert.rejects(f.run({ path: 'a.wav', question: 'what?' }), /recognizes files only/);
  assert.deepEqual([f.requests.length, f.writes.length, f.reads.length], [0, 0, 0]);
});

test('ASR sends a typed multipart audio file, returns duration, rejects non-audio and cancellation', async () => {
  assert.equal(audioType(wav), 'audio/wav');
  const ogg = Buffer.alloc(40); ogg.write('OggS'); ogg[26] = 1; ogg.write('OpusHead', 28);
  assert.equal(audioType(ogg), 'audio/ogg');
  const f = await fixture({ replies: [reply({ text: '你好', duration_ms: 200 })] });
  assert.match(await f.run({ path: '语音 文件.wav' }), /200 ms[\s\S]*你好/);
  assert.equal(f.requests[0].url, '/v1/tools/asr');
  assert.equal(f.requests[0].body.get('file').name, '语音 文件.wav');
  assert.equal(f.requests[0].body.get('file').type, 'audio/wav');
  assert.equal(f.reads[0].cap, 8 * 1024 ** 2);
  await assert.rejects(f.run({ path: 'a.mp3' }), /Unsupported audio/);
  await assert.rejects(f.run({ path: 'a.wav' }, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(f.requests.length, 1);
});

test('OCR defaults to text, sorts pages, preserves recognized content and marks partial pages', async () => {
  const f = await fixture({ replies: [ocr(page(1, '第二页', 'length'), page(0, '<｜ref｜>标题<｜/ref｜><｜box｜>[[0,0,10,10]]<｜/box｜>'))] });
  const text = await f.run({ path: 'report.pdf', output_path: '' });
  assert.match(text, /Incomplete OCR on page\(s\): 2\.[\s\S]*Page 1[\s\S]*标题[\s\S]*Page 2[\s\S]*第二页/);
  assert.doesNotMatch(text, /ref｜|box｜/);
  assert.deepEqual(f.requests.map(r => r.url), ['/v1/tools/ocr']);
  assert.equal(f.requests[0].body.get('purpose'), 'text_recognition');
  assert.equal(f.writes.length, 0);
});

test('OCR exports full text without overwriting, and rejects invalid or unwritable paths before billing', async () => {
  const f = await fixture({ cfg: { setup: withQA() }, existing: '/work/existing.md', replies: [ocr(page(0, 'A'.repeat(20_000)), page(1, 'end', 'length'))] });
  for (const [path, reason] of [['existing.md', /already exists/], ['/other/out.md', /writable workspace/], ['out.pdf', /Use a .md or .txt/]]) {
    await assert.rejects(f.run({ path: 'doc.pdf', output_path: path }), reason);
  }
  await assert.rejects(f.run({ path: 'doc.pdf', mode: ' ' }), /recognizes files only/);
  const readonly = await fixture({ policy: { mode: 'read-only' } });
  await assert.rejects(readonly.run({ path: 'doc.pdf', output_path: 'out.txt' }), /does not permit/);
  assert.equal(f.requests.length, 0);
  assert.match(await f.run({ path: 'doc.pdf', output_path: '整理.md' }), /Saved result to \/work\/整理.md/);
  assert.equal(f.writes[0][0], '/work/整理.md');
  assert.match(f.writes[0][1], /^## Page 1[\s\S]*A{20000}[\s\S]*## Page 2 \(incomplete:[\s\S]*end/);
  assert.deepEqual(f.writes[0][2], { kind: 'createIfAbsent' });
});

test('OCR preserves full results without a spill backend and handles errors in HTTP 200', async () => {
  const f = await fixture({ replies: [reply({ error: { message: 'backend failed' } }), ocr(page(0, 'a'.repeat(20_000)))] });
  await assert.rejects(f.run({ path: 'doc.pdf' }), /HTTP 200.*backend failed/);
  const text = await f.run({ path: 'doc.pdf' });
  assert.ok(text.endsWith('a'.repeat(20_000)));
});

test('returned Markdown images are saved beside an explicit export and localized', async () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const f = await fixture({ cfg:{ setup:assetSetup() }, replies:[reply({ text:'before ![figure](https://example.com/figure.png) after' }), new Response(png)] });
  const message = await f.run({ path:'page.png', output_path:'result.md' });
  assert.match(message, /Saved 1 image asset\(s\)/);
  const bytes = f.writes.find(item => item && item.data);
  assert.ok(bytes && bytes.target.includes('result.assets'));
  assert.deepEqual(bytes.data, png);
  const text = f.writes.find(item => Array.isArray(item) && typeof item[1] === 'string')?.[1];
  assert.match(text, /!\[figure\]\(result\.assets[\\/]p1-[\w-]+\.png\)/);
});

test('asset write failure keeps recognized text and reports the missing image', async () => {
  const png = Buffer.from('89504e470d0a1a0a', 'hex');
  const f = await fixture({ cfg:{ setup:assetSetup() }, replies:[reply({ text:'before ![figure](https://example.com/figure.png) after' }), new Response(png)] });
  f.ctx.fs.writeBytes = async () => { throw Error('asset disk full'); };
  const message = await f.run({ path:'page.png', output_path:'result.md' });
  assert.match(message, /Some returned images could not be saved; the text was preserved/);
  const text = f.writes.find(item => Array.isArray(item) && typeof item[1] === 'string')?.[1];
  assert.match(text, /figure \[image unavailable\]/);
  assert.doesNotMatch(text, /intake-asset:/);
});

test('long OCR is retrievable from session storage without another upload', async () => {
  const full = '文'.repeat(20_000) + '末页';
  const f = await fixture({ replies: [ocr(page(0, full)), ocr(page(0, full))] });
  const exec = { signal, agent: { session: { id: 's1' } }, name: f.tool.name, callId: 'c1' };
  let saved;
  f.ctx.spillStore = { async saveText(input) {
    saved = input;
    return { locator: 'store:1', retrievalHint: 'Read by key.' };
  } };
  const text = await f.tool.execute({ path: 'a.pdf' }, exec);
  assert.match(text, /store:1.*Read by key/);
  assert.ok(text.length < 16_200);
  assert.equal(saved.owner.sessionId, 's1');
  assert.equal(saved.content, `## Page 1\n\n${full}`);
  assert.equal(f.requests.length, 1);
  f.ctx.spillStore.saveText = async () => { throw new Error('disk full'); };
  assert.ok((await f.tool.execute({ path: 'a.pdf' }, exec)).endsWith(full));
});

test('base URL normalizes consistently and rejects insecure or endpoint-shaped input', () => {
  const defaults = Config({});
  assert.equal(defaults.apiBaseUrl.get(), DEFAULT_API_BASE);
  assert.equal(defaults.audioApiBaseUrl.get(), '');
  assert.equal(defaults.documentApiBaseUrl.get(), '');
  assert.equal(normalizeApiBase('  HTTPS://API.DEEPSEEK.COM:443/ '), DEFAULT_API_BASE);
  assert.equal(normalizeApiBase('https://gateway.example/tenant///'), 'https://gateway.example/tenant');
  assert.equal(normalizeApiBase('http://[::1]:8080/'), 'http://[::1]:8080');
  for (const value of ['http://gateway.example', 'https://@gateway.example', 'https://a:b@gateway.example', 'https://gateway.example?', 'https://gateway.example#', 'https://gateway.example/v1/', 'https://gateway.example\\folder', 'https:///gateway.example', 'ftp://gateway.example']) {
    assert.throws(() => normalizeApiBase(value), /URL/);
  }
});

test('official requests prefer Intake credentials and otherwise use the shared key', async () => {
  const asr = () => reply({ text: '', duration_ms: 1 });
  const keys = { DEEPSEEK_API_KEY: 'shared-key', [OFFICIAL_KEY_REF]: 'intake-key' };
  const f = await fixture({ keys, replies: [asr(), asr()] });
  await f.run({ path: 'a.wav' });
  delete keys[OFFICIAL_KEY_REF];
  await f.run({ path: 'a.wav' });
  const keyRef = credentialRefFor(DEFAULT_API_BASE, 'audio');
  assert.ok(f.refs.includes(keyRef) && f.refs.includes(OFFICIAL_KEY_REF) && f.refs.includes('DEEPSEEK_API_KEY'));
  assert.deepEqual(f.requests.map(r => r.headers.authorization), ['Bearer intake-key', 'Bearer shared-key']);
});

test('audio and document addresses and keys are independent, even at the same gateway', async () => {
  const audio = 'https://audio.example';
  const doc = 'https://doc.example/team';
  let docBase = doc;
  const keys = {
    [credentialRefFor(audio, 'audio')]: 'audio-key',
    [credentialRefFor(doc, 'document')]: 'doc-key',
    [credentialRefFor(audio)]: 'previous-shared',
    DEEPSEEK_API_KEY: 'never-send-to-gateway',
  };
  const f = await fixture({
    cfg: { ...config(), apiBaseUrl: audio, audioApiBaseUrl: audio, documentApiBaseUrl: { get: () => docBase } },
    keys,
    replies: [reply({ text: '', duration_ms: 1 }), ocr(page(0, 'one')), ocr(page(0, 'two'))],
  });
  await f.run({ path: 'a.wav' });
  await f.run({ path: 'a.pdf' });
  docBase = audio;
  await assert.rejects(f.run({ path: 'a.pdf' }), /disabled/);
  keys[credentialRefFor(audio, 'document')] = 'same-address-different-token';
  await assert.rejects(f.run({ path: 'a.pdf' }), /settings changed/);
  await f.ctx.listeners('agent/created')[0]({ agent: {} });
  await f.run({ path: 'a.pdf' });
  assert.deepEqual(f.requests.map(r => [r.fullUrl, r.headers.authorization]), [
    [`${audio}/v1/tools/asr`, 'Bearer audio-key'],
    [`${doc}/v1/tools/ocr`, 'Bearer doc-key'],
    [`${audio}/v1/tools/ocr`, 'Bearer same-address-different-token'],
  ]);
  assert.ok(!f.refs.includes(credentialRefFor(audio)));
  assert.ok(!f.refs.includes('DEEPSEEK_API_KEY'));
});

test('an explicit official document connection overrides legacy custom settings without borrowing the audio key', async () => {
  const legacy = 'https://gateway.example';
  const f = await fixture({
    cfg: { ...config(), apiBaseUrl: legacy, audioApiBaseUrl: ' ', documentApiBaseUrl: DEFAULT_API_BASE },
    keys: { [credentialRefFor(legacy)]: 'legacy-key', [credentialRefFor(DEFAULT_API_BASE, 'audio')]: 'other-tool-key', DEEPSEEK_API_KEY: 'official-fallback' },
    replies: [reply({ text: '', duration_ms: 1 }), ocr(page(0, 'one'))],
  });
  await f.run({ path: 'a.wav' });
  await f.run({ path: 'a.pdf' });
  assert.deepEqual(f.requests.map(r => [r.fullUrl, r.headers.authorization]), [
    [`${legacy}/v1/tools/asr`, 'Bearer legacy-key'],
    [`${DEFAULT_API_BASE}/v1/tools/ocr`, 'Bearer official-fallback'],
  ]);
  for (const ref of [credentialRefFor(legacy, 'audio'), credentialRefFor(legacy), credentialRefFor(DEFAULT_API_BASE, 'document'), 'DEEPSEEK_API_KEY']) assert.ok(f.refs.includes(ref));
});

test('an invalid override fails closed without blocking the other tool', async () => {
  const f = await fixture({ cfg: { ...config(), audioApiBaseUrl: 'http://untrusted.example' }, replies: [ocr(page(0, 'ok'))] });
  await assert.rejects(f.run({ path: 'a.wav' }), /disabled/);
  assert.deepEqual([f.requests.length, f.reads.length], [0, 0]);
  assert.match(await f.run({ path: 'a.pdf' }), /ok/);
  assert.equal(f.requests[0].fullUrl, `${DEFAULT_API_BASE}/v1/tools/ocr`);
});

test('real fetch uses the loopback gateway path and never follows its redirect', async () => {
  const observed = [];
  const server = createServer((req, res) => {
    observed.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    req.resume();
    if (req.url === '/prefix/v1/tools/asr') res.writeHead(307, { location: '/unexpected' });
    else res.writeHead(200, { 'content-type': 'application/json' });
    res.end('{"text":"","duration_ms":1}');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  try {
    const api = createDeepSeekIntake({ baseUrl: `http://127.0.0.1:${server.address().port}/prefix`, key: 'fixture-loopback-key' });
    await assert.rejects(api.transcribe({ name: 'audio.wav', bytes: wav }, 'audio/wav', AbortSignal.timeout(3000)), /fetch failed/);
    assert.deepEqual(observed, [{ method: 'POST', url: '/prefix/v1/tools/asr', auth: 'Bearer fixture-loopback-key' }]);
  } finally {
    server.closeAllConnections();
    await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
});
