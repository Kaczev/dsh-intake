import assert from 'node:assert/strict';
import test from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { definition, presets, parseSetup, refsFor, normalizeService } from '../src/shared.js';
import { available, processFiles } from '../src/runtime.js';
import { parseBaiduTask } from '../src/baidu-task.js';
import { credentialRefFor } from '../src/connection.js';

const service = protocol => ({ ...presets.find(p => p.protocol === protocol), id: 's1' });
const signal = new AbortController().signal;
const file = { name: '测试.pdf', bytes: Buffer.from('%PDF-') };

test('all presets round-trip; every capability subset matches its schema', () => {
  const services = presets.map((p, i) => ({ ...p, id: String(i), model:p.protocol === 'chat-ocr' ? 'test-model' : p.model }));
  const setup = JSON.stringify({ services, defaults: {} });
  assert.deepEqual(parseSetup({ setup }).services, services.map(s => ({ ...s, inheritLegacy: false })));
  for (let mask = 0; mask < 8; mask++) {
    const active = { ocr: mask & 1, doc: mask & 2, asr: mask & 4 };
    const spec = definition(active);
    if (!mask) { assert.equal(spec, null); continue; }
    assert.deepEqual(Object.keys(spec.parameters), ['path', 'output_path']);
    assert.doesNotMatch(spec.prompt + spec.description, /question|charge|upload|native/i);
    assert.equal(spec.parameters.path.required, true);
    assert.equal(spec.parameters.path.oneOf[1].items.type, 'string');
    assert.ok(spec.parameters.output_path);
    for (const [role, phrase] of Object.entries({ ocr: 'images', doc: 'documents', asr: 'audio' })) {
      assert.equal(spec.description.toLowerCase().includes(phrase), !!active[role]);
    }
  }
});

test('legacy address-bound keys survive migration; destination changes require new keys', async () => {
  const base = 'https://example.org/prefix';
  const { services } = parseSetup({ apiBaseUrl: base });
  const refs = await refsFor(services[0]);
  assert.deepEqual(refs, { own: credentialRefFor(base, 'document'), legacy: credentialRefFor(base) });
  const s = service('paddle');
  for (const change of [{ base }, { route: '/x' }, { id: 'new' }]) {
    assert.notEqual((await refsFor(s)).own, (await refsFor({ ...s, ...change })).own);
  }
  assert.equal((await refsFor(s)).shared, undefined);
  const config = { setup: JSON.stringify({ services: [s], defaults: { ocr:'s1', qa:'s1' } }) };
  let configured = false;
  const ctx = { credentials: { describe: async () => ({ configured }) } };
  assert.deepEqual(await available(ctx, config), {});
  configured = true;
  assert.deepEqual(Object.keys(await available(ctx, config)), ['ocr']);
  for (const route of ['https://other.test', '//other.test', '/../api', '/a?key=1', '/a\\b']) {
    assert.throws(() => normalizeService({ ...s, route }));
  }
});

test('explicit OCR is not replaced by a local text layer; TXT skips figure downloads', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage().drawText('This text layer is not the result.');
  const input = { ...file, bytes:Buffer.from(await pdf.save()) };
  const calls = [];
  const output = await processFiles({}, { ...service('paddle'), auth:'none' }, [input], signal, async url => {
    calls.push(url);
    return Response.json({ result:{ layoutParsingResults:[{ markdown:{ text:'Service text ![F](https://qianfan.baidubce.com/image)' } }] } });
  }, false);
  assert.deepEqual(calls, ['https://qianfan.baidubce.com/v2/ocr/paddleocr']);
  assert.equal(output.text, 'Page 1\n\nService text F');
  assert.deepEqual(output.assets, []);
});

test('Baidu task submits once, polls in place and downloads without forwarding credentials', async () => {
  const s = { ...service('baidu-task'), key:'test-only' };
  const replies = [{ task_id:'abc' }, { status:'pending' }, { status:'running' }, { status:'success', markdown_url:'https://bucket.bj.bcebos.com/file.md' }];
  const calls = [];
  const result = await parseBaiduTask(s, file, signal, async (url, init) => {
    calls.push([url, init]);
    return replies.length ? Response.json({ result:replies.shift(), error_code:0 }) : new Response('# Markdown');
  }, async ms => assert.equal(ms, 5000));
  assert.equal(result.text, '# Markdown');
  assert.equal(calls.length, 5);
  assert.equal(calls[0][1].body.get('file_name'), file.name);
  assert.equal(calls[0][1].body.get('file_data'), file.bytes.toString('base64'));
  for (const [url, init] of calls.slice(1, 4)) {
    assert.equal(url, s.base + s.route + '/query');
    assert.equal(init.body.get('task_id'), 'abc');
    assert.equal(init.headers.Authorization, 'Bearer test-only');
  }
  assert.equal(calls[4][1].headers, undefined);
  assert.ok(calls.every(([, init]) => init.redirect === 'error'));
});

test('untrusted result hosts and failed tasks never cause downloads or resubmission', async () => {
  for (const state of [{ status:'failed' }, { status:'success', markdown_url:'https://notbaidubce.com/demo' }]) {
    const responses = [{ task_id:'abc' }, state];
    await assert.rejects(parseBaiduTask(service('baidu-task'), file, signal, async () => {
      assert.ok(responses.length);
      return Response.json({ result:responses.shift() });
    }, async () => {}), /Check task abc/);
    assert.equal(responses.length, 0);
  }
});

test('Paddle splits a real 11-page PDF and marks partial results without repeating requests', async () => {
  const pdf = await PDFDocument.create();
  for (let i = 0; i < 11; i++) pdf.addPage([100 + i, 100]);
  const part = { ...file, bytes:Buffer.from(await pdf.save()) };
  for (const fail of [false, true]) {
    const counts = [];
    const result = await processFiles({}, { ...service('paddle'), auth:'none' }, [part], signal, async (_, init) => {
      const pages = (await PDFDocument.load(JSON.parse(init.body).file)).getPages();
      counts.push(pages.length);
      if (fail && counts.length === 2) return new Response('', { status:500 });
      return Response.json({ result:{ layoutParsingResults:pages.map(page => ({ markdown:{ text:String(page.getWidth()) } })) } });
    });
    assert.deepEqual(counts, [10, 1]);
    assert.match(result.text, /^<!-- page: 1 -->\n\n100\n\n<!-- page: 2 -->\n\n101/);
    if (!fail) assert.match(result.text, /<!-- page: 11 -->/);
    assert.match(result.text, fail ? /Incomplete PDF/ : /110$/);
    assert.match(result.status, fail ? /Stopped at page 11/ : /11 page/);
  }
});
