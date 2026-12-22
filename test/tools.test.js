import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import { defineTool } from '@deepseek-ai/dsh-tools';
import { NativeToolRegistry, ToolStep } from '@deepseek-ai/dsh-tools/pipeline';
import { apply, Config } from '../src/index.js';
import { createServer } from 'node:http';
import { audioType, createDeepSeekIntake } from '../src/deepseek.js';
import { registerIntake } from '../src/tools.js';
import { normalizeApiBase, credentialRefFor, DEFAULT_API_BASE, OFFICIAL_KEY_REF } from '../src/connection.js';

const wav = Buffer.from('524946462600000057415645666d74201000000001000100803e0000007d00000200100064617461020000000000', 'hex');
const signal = new AbortController().signal;
const config = () => ({ audioEnabled: { get: () => true }, documentEnabled: { get: () => true } });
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

function fixture({ cfg = config(), replies = [], policy = { mode: 'workspace-write', workspaceRoot: '/work' }, existing, bytes, keys = { DEEPSEEK_API_KEY: 'fixture-key' } } = {}) {
  const requests = [], writes = [], reads = [], refs = [];
  const ctx = Object.assign(host(), {
    workingDirectory: { defaultDirectory: '/work', get: () => '/work' },
    sandboxPolicy: { resolve: () => policy },
    credentials: { resolve: async ref => { refs.push(ref); return keys[ref] ? { value: keys[ref] } : undefined; } },
    fs: {
      resolve: async (path, { cwd }) => path.startsWith('/') ? path : `${cwd}/${path}`,
      contains: (root, path) => path.startsWith(`${root}/`),
      stat: async path => path === existing ? {} : undefined,
      readBytes: async (target, s, cap) => { reads.push({ target, s, cap }); return bytes ?? (target.endsWith('.wav') ? wav : Buffer.from('%PDF-1.4')); },
      processPath: path => path,
      writeText: async (...args) => writes.push(args),
    },
  });
  registerIntake(ctx, cfg, defineTool, { request: async (url, init) => {
    requests.push({ url: new URL(url).pathname, fullUrl: url, ...init });
    const next = replies.shift();
    assert.ok(next, `unexpected request ${url}`);
    return typeof next === 'function' ? next(init) : next;
  } });
  const audio = ctx.tools.get('intake_transcribe_audio');
  const doc = ctx.tools.get('intake_read_document');
  return { ctx, audio, doc, requests, reads, writes, refs, run: (tool, args, s = signal) => tool.execute(args, { signal: s }) };
}

const page = (index, text, finish_reason = 'stop') => ({ index, text, finish_reason });
const ocr = (...pages) => new Response('\n\n' + JSON.stringify({ pages, page_count: pages.length }));

test('model steps see only enabled tools for existing, new and resumed agents', () => {
  const existing = {}, created = {}, resumed = {};
  const live = [existing];
  const ctx = host(live);
  const audio = 'intake_transcribe_audio', doc = 'intake_read_document';
  const names = agent => ToolStep.capture(ctx.tools, agent).declarations.map(tool => tool.name);
  const flags = { audioEnabled: false, documentEnabled: true };
  let revision = 0;
  const update = changes => {
    Object.assign(flags, changes);
    ctx.emit('settings/document-updated', 'dsh-intake', ++revision);
  };
  apply(ctx, { audioEnabled: { get: () => flags.audioEnabled }, documentEnabled: { get: () => flags.documentEnabled } });
  assert.deepEqual(names(existing), [doc]);
  assert.match(ctx.systemPrompt.prompt(), /cloud OCR and visual question answering\./);
  assert.equal(ctx.tools.get(audio, existing), undefined);
  assert.deepEqual(names(created), []);
  live.push(created);
  ctx.emit('agent/created', { agent: created, source: 'startup' });
  assert.deepEqual(names(created), [doc]);

  const previous = ToolStep.capture(ctx.tools, existing);
  flags.audioEnabled = true;
  ctx.emit('settings/document-updated', 'another-plugin', 1);
  assert.deepEqual(names(existing), [doc]);
  update({ audioEnabled: true, documentEnabled: false });
  assert.match(ctx.systemPrompt.prompt(), /cloud speech transcription\./);
  assert.deepEqual(names(existing), [audio]);
  assert.equal(previous.declares(ctx.tools.get(audio, existing)), false);
  live.push(resumed);
  ctx.emit('agent/created', { agent: resumed, source: 'resume' });
  for (const agent of live) assert.deepEqual(names(agent), [audio]);
  update({ audioEnabled: false });
  assert.equal(ctx.systemPrompt.prompt(), '');
  for (const agent of live) assert.deepEqual(names(agent), []);
  assert.deepEqual(ctx.tools.getAll().map(tool => tool.name), [audio, doc]);
  update({ audioEnabled: true, documentEnabled: true });
  assert.match(ctx.systemPrompt.prompt(), /cloud OCR, visual question answering, and speech transcription\..*uploaded/);
  for (const agent of live) assert.deepEqual(names(agent), [audio, doc]);

  // A direct Loader update also works in a host without Settings.
  flags.documentEnabled = false;
  ctx.emit('loader/volatile-update', [['documentEnabled']]);
  for (const agent of live) assert.deepEqual(names(agent), [audio]);
});

test('both tools default on and reject stale calls after being switched off', async () => {
  const defaults = Config({});
  assert.equal(defaults.audioEnabled.get(), true);
  assert.equal(defaults.documentEnabled.get(), true);
  let audioEnabled = true, documentEnabled = true;
  const f = fixture({ cfg: { audioEnabled: { get: () => audioEnabled }, documentEnabled: { get: () => documentEnabled } } });
  assert.deepEqual(Object.keys(f.doc.parameters.properties), ['path', 'question', 'output_path']);
  for (const tool of [f.audio, f.doc]) assert.doesNotMatch(tool.description, /\p{Script=Han}/u);
  audioEnabled = false;
  await assert.rejects(f.run(f.audio, { path: 'audio.wav' }), /disabled/);
  documentEnabled = false;
  await assert.rejects(f.run(f.doc, { path: 'a.pdf' }), /disabled/);
  assert.deepEqual([f.refs.length, f.reads.length, f.requests.length], [0, 0, 0]);
});

test('ASR sends a typed multipart audio file, returns duration, rejects non-audio and cancellation', async () => {
  assert.equal(audioType(wav), 'audio/wav');
  const ogg = Buffer.alloc(40); ogg.write('OggS'); ogg[26] = 1; ogg.write('OpusHead', 28);
  assert.equal(audioType(ogg), 'audio/ogg');
  const f = fixture({ replies: [reply({ text: '你好', duration_ms: 200 })] });
  assert.match(await f.run(f.audio, { path: '语音 文件.wav' }), /200 ms[\s\S]*你好/);
  assert.equal(f.requests[0].url, '/v1/tools/asr');
  assert.equal(f.requests[0].body.get('file').name, '语音 文件.wav');
  assert.equal(f.requests[0].body.get('file').type, 'audio/wav');
  assert.equal(f.reads[0].cap, 8 * 1024 ** 2);
  await assert.rejects(f.run(f.audio, { path: 'a.mp3' }), /Unsupported audio/);
  await assert.rejects(f.run(f.audio, { path: 'a.wav' }, AbortSignal.abort()), { name: 'AbortError' });
  assert.equal(f.requests.length, 1);
});

test('OCR defaults to text, sorts pages, preserves recognized content and marks partial pages', async () => {
  const f = fixture({ replies: [ocr(page(1, '第二页', 'length'), page(0, '<｜ref｜>标题<｜/ref｜><｜box｜>[[0,0,10,10]]<｜/box｜>'))] });
  const text = await f.run(f.doc, { path: 'report.pdf', mode: '', output_path: '', question: '' });
  assert.match(text, /Incomplete OCR on page\(s\): 2\.[\s\S]*Page 1[\s\S]*标题[\s\S]*Page 2[\s\S]*第二页/);
  assert.doesNotMatch(text, /ref｜|box｜/);
  assert.deepEqual(f.requests.map(r => r.url), ['/v1/tools/ocr']);
  assert.equal(f.requests[0].body.get('purpose'), 'text_recognition');
  assert.equal(f.writes.length, 0);
});

test('OCR exports full text without overwriting, and rejects invalid or unwritable paths before billing', async () => {
  const f = fixture({ existing: '/work/existing.md', replies: [ocr(page(0, 'A'.repeat(20_000)), page(1, 'end', 'length'))] });
  for (const [path, reason] of [['existing.md', /already exists/], ['/other/out.md', /writable workspace/], ['out.pdf', /Use a .md or .txt/]]) {
    await assert.rejects(f.run(f.doc, { path: 'doc.pdf', output_path: path }), reason);
  }
  await assert.rejects(f.run(f.doc, { path: 'doc.pdf', mode: ' ' }), /mode/);
  await assert.rejects(f.run(f.doc, { path: 'doc.pdf', mode: 'visual_qa', question: '' }), /nonblank question/);
  await assert.rejects(f.run(f.doc, { path: 'doc.pdf', mode: 'text', question: 'Surplus' }), /Omit question/);
  await assert.rejects(f.run(f.doc, { path: 'doc.pdf', question: 'Chart?', output_path: 'a.md' }), /output_path/);
  for (const question of ['  ', 'x'.repeat(12001)]) await assert.rejects(f.run(f.doc, { path: 'doc.pdf', question }), /nonblank/);
  const readonly = fixture({ policy: { mode: 'read-only' } });
  await assert.rejects(readonly.run(readonly.doc, { path: 'doc.pdf', output_path: 'out.txt' }), /does not permit/);
  assert.equal(f.requests.length, 0);
  assert.match(await f.run(f.doc, { path: 'doc.pdf', output_path: '整理.md' }), /Saved recognized pages to \/work\/整理.md/);
  assert.equal(f.writes[0][0], '/work/整理.md');
  assert.match(f.writes[0][1], /^## Page 1[\s\S]*A{20000}[\s\S]*## Page 2 \(incomplete:[\s\S]*end/);
  assert.deepEqual(f.writes[0][2], { kind: 'createIfAbsent' });
});

test('OCR preserves full results without a spill backend and handles errors in HTTP 200', async () => {
  const f = fixture({ replies: [reply({ error: { message: 'backend failed' } }), ocr(page(0, 'a'.repeat(20_000)))] });
  await assert.rejects(f.run(f.doc, { path: 'doc.pdf' }), /HTTP 200.*backend failed/);
  const text = await f.run(f.doc, { path: 'doc.pdf' });
  assert.ok(text.endsWith('a'.repeat(20_000)));
});

test('long OCR is retrievable from session storage without another upload', async () => {
  const full = '文'.repeat(20_000) + '末页';
  const f = fixture({ replies: [ocr(page(0, full)), ocr(page(0, full))] });
  const exec = { signal, agent: { session: { id: 's1' } }, name: f.doc.name, callId: 'c1' };
  let saved;
  f.ctx.spillStore = { async saveText(input) {
    saved = input;
    return { locator: 'store:1', retrievalHint: 'Read by key.' };
  } };
  const text = await f.doc.execute({ path: 'a.pdf', mode: 'text' }, exec);
  assert.match(text, /store:1.*Read by key/);
  assert.ok(text.length < 16_200);
  assert.equal(saved.owner.sessionId, 's1');
  assert.equal(saved.content, `Page 1\n\n${full}`);
  assert.equal(f.requests.length, 1);
  f.ctx.spillStore.saveText = async () => { throw new Error('disk full'); };
  assert.ok((await f.doc.execute({ path: 'a.pdf' }, exec)).endsWith(full));
});

test('visual Q&A uploads once with expiry, asks only the stated question, and removes its upload', async () => {
  const f = fixture({ replies: [reply({ id: 'file-api-test' }), reply({ content: [{ type: 'text', text: '图中销量增加。' }], stop_reason: 'end_turn' }), reply({ deleted: true })] });
  assert.equal(await f.run(f.doc, { path: 'slides.pptx', question: '销量上升了吗？' }), '图中销量增加。');
  assert.deepEqual(f.requests.map(r => r.url), ['/files', '/anthropic/v1/messages', '/files/file-api-test']);
  const [upload, ask, cleanup] = f.requests;
  assert.deepEqual([...upload.body.keys()], ['purpose', 'expires_after[anchor]', 'expires_after[seconds]', 'file']);
  assert.equal(upload.body.get('purpose'), 'rich_layout_recognition');
  assert.equal(upload.body.get('expires_after[seconds]'), '3600');
  assert.equal(ask.headers['anthropic-beta'], 'files-api-2025-04-14');
  assert.deepEqual(JSON.parse(ask.body).messages[0].content, [
    { type: 'document', source: { type: 'file', file_id: 'file-api-test' } },
    { type: 'text', text: '销量上升了吗？' },
  ]);
  assert.equal(cleanup.method, 'DELETE');
});

test('visual Q&A cleans up even when the model request fails', async () => {
  const f = fixture({ replies: [reply({ id: 'file-api-test' }), Response.json({ error: { message: 'fixture-key failed' } }, { status: 503 }), reply({ deleted: true })] });
  await assert.rejects(f.run(f.doc, { path: 'slides.pptx', mode: 'visual_qa', question: 'what happened?' }), /\[redacted\] failed/);
  assert.equal(f.requests[2].method, 'DELETE');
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
  const f = fixture({ keys, replies: [asr(), asr()] });
  await f.run(f.audio, { path: 'a.wav' });
  delete keys[OFFICIAL_KEY_REF];
  await f.run(f.audio, { path: 'a.wav' });
  const keyRef = credentialRefFor(DEFAULT_API_BASE, 'audio');
  assert.deepEqual(f.refs, [keyRef, OFFICIAL_KEY_REF, keyRef, OFFICIAL_KEY_REF, 'DEEPSEEK_API_KEY']);
  assert.deepEqual(f.requests.map(r => r.headers.authorization), ['Bearer intake-key', 'Bearer shared-key']);
});

test('custom requests isolate keys by normalized URL and pin one address through visual upload, query and cleanup', async () => {
  const first = 'https://gateway.example/a';
  const second = 'https://gateway.example/b';
  const firstRef = credentialRefFor(first);
  assert.match(firstRef, /^DSH_INTAKE_CUSTOM_[A-F0-9]{32}_API_KEY$/);
  assert.notEqual(credentialRefFor(second), firstRef);
  let base = first + '/';
  const f = fixture({
    cfg: { ...config(), apiBaseUrl: { get: () => base } },
    keys: { DEEPSEEK_API_KEY: 'shared-key', [OFFICIAL_KEY_REF]: 'intake-key', [firstRef]: 'gateway-only' },
    replies: [() => { base = second; return reply({ id: 'file-api-test' }); }, reply({ content: [{ type: 'text', text: 'answer' }] }), reply({ deleted: true })],
  });
  await f.run(f.doc, { path: 'a.pdf', mode: 'visual_qa', question: 'Describe the graph.' });
  assert.deepEqual(f.requests.map(r => r.fullUrl), [`${first}/files`, `${first}/anthropic/v1/messages`, `${first}/files/file-api-test`]);
  assert.ok(f.requests.every(r => r.redirect === 'error' && r.headers.authorization === 'Bearer gateway-only'));
  assert.equal(f.requests[1].headers['x-api-key'], 'gateway-only');
  await assert.rejects(f.run(f.audio, { path: 'a.wav' }), /separate API key/);
  assert.deepEqual(f.refs, [credentialRefFor(first, 'document'), firstRef, credentialRefFor(second, 'audio'), credentialRefFor(second)]);
  assert.equal(f.requests.length, 3);
  assert.equal(f.reads.length, 1);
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
  const f = fixture({
    cfg: { ...config(), apiBaseUrl: audio, audioApiBaseUrl: audio, documentApiBaseUrl: { get: () => docBase } },
    keys,
    replies: [reply({ text: '', duration_ms: 1 }), ocr(page(0, 'one')), ocr(page(0, 'two'))],
  });
  await f.run(f.audio, { path: 'a.wav' });
  await f.run(f.doc, { path: 'a.pdf' });
  docBase = audio;
  await assert.rejects(f.run(f.doc, { path: 'a.pdf' }), /separate API key/);
  keys[credentialRefFor(audio, 'document')] = 'same-address-different-token';
  await f.run(f.doc, { path: 'a.pdf' });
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
  const f = fixture({
    cfg: { ...config(), apiBaseUrl: legacy, audioApiBaseUrl: ' ', documentApiBaseUrl: DEFAULT_API_BASE },
    keys: { [credentialRefFor(legacy)]: 'legacy-key', [credentialRefFor(DEFAULT_API_BASE, 'audio')]: 'other-tool-key', DEEPSEEK_API_KEY: 'official-fallback' },
    replies: [reply({ text: '', duration_ms: 1 }), ocr(page(0, 'one'))],
  });
  await f.run(f.audio, { path: 'a.wav' });
  await f.run(f.doc, { path: 'a.pdf' });
  assert.deepEqual(f.requests.map(r => [r.fullUrl, r.headers.authorization]), [
    [`${legacy}/v1/tools/asr`, 'Bearer legacy-key'],
    [`${DEFAULT_API_BASE}/v1/tools/ocr`, 'Bearer official-fallback'],
  ]);
  assert.deepEqual(f.refs, [credentialRefFor(legacy, 'audio'), credentialRefFor(legacy), credentialRefFor(DEFAULT_API_BASE, 'document'), 'DEEPSEEK_API_KEY']);
});

test('an invalid override fails closed without blocking the other tool', async () => {
  const f = fixture({ cfg: { ...config(), audioApiBaseUrl: 'http://untrusted.example' }, replies: [ocr(page(0, 'ok'))] });
  await assert.rejects(f.run(f.audio, { path: 'a.wav' }), /Invalid Intake API base URL/);
  assert.deepEqual([f.requests.length, f.reads.length, f.refs.length], [0, 0, 0]);
  assert.match(await f.run(f.doc, { path: 'a.pdf' }), /ok/);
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
