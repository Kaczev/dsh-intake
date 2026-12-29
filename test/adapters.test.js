import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize } from '../src/adapters.js';
import { presets } from '../src/shared.js';

const image = { name: '一.png', bytes: new Uint8Array([137, 80, 78, 71, 255, 254]) };
const pdf = { name: 'article.pdf', bytes: Buffer.from('%PDF-1.7') };
const example = (protocol, options) => ({ ...presets.find(p => p.protocol === protocol), key: 'test-only', ...options });
function run(service, replies, files = [image], question, signal) {
  const calls = [];
  const promise = recognize(service, files, question, signal, async (url, init) => {
    calls.push({ url, ...init });
    const reply = replies.shift();
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json(reply);
  });
  return { calls, promise };
}

test('Baidu form OCR handles general words and PP-OCR lines without PDF first-page loss', async () => {
  const s = example('baidu-ocr');
  const { calls, promise } = run(s, [{ words_result: [{ words: '第一页' }, { words: '第二行' }], words_result_num: 2 }]);
  assert.equal((await promise).text, '第一页\n第二行');
  assert.equal(calls[0].url, s.base + s.route);
  assert.equal(calls[0].headers.authorization, 'Bearer test-only');
  assert.equal(calls[0].headers['content-type'], 'application/x-www-form-urlencoded');
  assert.equal(calls[0].body, 'image=iVBOR%2F%2F%2B');
  const pp = run(s, [{ page_result: [{ lines: ['A', 'B'], lines_result_num: '2' }] }]);
  assert.equal((await pp.promise).text, 'A\nB');
  assert.equal((await run(s, [{ page_result: { words: 'Text', lines_result_num: 1 } }]).promise).text, 'Text');
  const reject = run(s, [], [pdf]);
  await assert.rejects(reject.promise, /PDF/);
  assert.equal(reject.calls.length, 0);
  await assert.rejects(run(s, [{ words_result: [], words_result_num: 2 }]).promise, /line count/);
});

test('Paddle uses raw Base64, correct fileType, Markdown + fallback, and flags incomplete PDFs', async () => {
  const s = example('paddle');
  const result = { dataInfo: { numPages: 3 }, layoutParsingResults: [
    { markdown: { text: '# Page' } }, { prunedResult: { parsing_res_list: [{ block_content: 'B' }] } },
  ] };
  const { calls, promise } = run(s, [{ result }], [pdf]);
  const answer = await promise;
  assert.equal(answer.text, '# Page\n\nB');
  assert.equal(answer.pageCount, 2);
  assert.match(answer.status, /Incomplete/);
  assert.deepEqual(JSON.parse(calls[0].body), { model: 'paddleocr-vl-0.9b', file: pdf.bytes.toString('base64'), fileType: 0, visualize: false });
  const png = run(s, [{ result: { layoutParsingResults: result.layoutParsingResults.slice(0, 1) } }]);
  assert.equal((await png.promise).pageCount, 1);
  assert.equal(JSON.parse(png.calls[0].body).fileType, 1);
  await assert.rejects(run(s, [{ result: { layoutParsingResults: [{}] } }]).promise, /invalid text/);
});

test('Mistral OCR sorts pages and rejects duplicate indices', async () => {
  const pages = [{ index: 1, markdown: 'B' }, { index: 0, markdown: 'A' }];
  const s = example('mistral');
  const { calls, promise } = run(s, [{ pages }], [pdf]);
  assert.equal((await promise).text, 'A\n\nB');
  assert.match(JSON.parse(calls[0].body).document.document_url, /^data:application\/pdf;base64,/);
  await assert.rejects(run(s, [{ pages: [pages[1], pages[1]] }]).promise, /duplicate/);
});

test('OpenAI vision sends ordered images in one request and flags truncation', async () => {
  const reply = { choices: [{ message: { content: 'A' }, finish_reason: 'length' }] };
  const { calls, promise } = run(example('openai-vision'), [reply], [image, { name: '2.jpg', bytes: Buffer.from('ABC') }], 'Compare');
  assert.match((await promise).status, /incomplete/);
  assert.equal(calls.length, 1);
  const parts = JSON.parse(calls[0].body).messages.at(-1).content;
  assert.equal(parts[0].image_url.url, 'data:image/png;base64,iVBOR//+');
  assert.equal(parts[1].image_url.url, 'data:image/jpeg;base64,QUJD');
  assert.equal(parts[2].text, 'Compare');
});

test('Whisper sends multipart with model and MIME and enforces audio limit', async () => {
  const s = example('whisper', { model: 'compatible' });
  const { calls, promise } = run(s, [{ text: 'audio' }], [{ name: 'recording.m4a', bytes: Buffer.from('1') }]);
  assert.equal((await promise).text, 'audio');
  assert.equal(calls[0].body.get('file').type, 'audio/mp4');
  assert.equal(calls[0].body.get('model'), 'compatible');
  assert.equal(calls[0].headers['content-type'], undefined);
  await assert.rejects(run(s, [], [{ name: 'big.mp3', bytes: Buffer.alloc(26 * 1024 ** 2) }]).promise, /25 MiB/);
});

test('Custom mappings support nested file and arrays in results, questions, API-key headers', async () => {
  const s = example('custom', { file: 'input.image', text: 'pages.lines.text', auth: 'header', header: 'X-Key' });
  const { calls, promise } = run(s, [{ pages: [{ lines: [{ text: 'A' }] }, { lines: [{ text: 'B' }] }] }], [image], 'Q');
  assert.equal((await promise).text, 'A\nB');
  assert.equal(calls[0].headers['x-key'], 'test-only');
  assert.equal(calls[0].headers.authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].body), { input: { image: 'iVBOR//+' }, question: 'Q' });
  await assert.rejects(run({ ...s, file: '__proto__.x' }, []).promise, /field path/);
});

test('Custom form, multipart and binary requests use only the selected encoding', async () => {
  for (const encoding of ['form', 'multipart', 'binary']) {
    const s = example('custom', { encoding, auth: 'none', file: 'scan' });
    const { calls, promise } = run(s, [{ data: { text: 'ok' } }]);
    assert.equal((await promise).text, 'ok');
    assert.equal(calls[0].headers.authorization, undefined);
    const { body } = calls[0];
    if (encoding === 'form') assert.equal(new URLSearchParams(body).get('scan'), 'iVBOR//+');
    if (encoding === 'multipart') assert.equal(body.get('scan').name, image.name);
    if (encoding === 'binary') assert.deepEqual(body, Buffer.from(image.bytes));
  }
});

test('Custom polling GET uses the same base, auth, configured paths and final text; never resubmits', async () => {
  const s = example('custom', { base: 'https://example.test/v1', pollRoute: '/jobs/{task_id}', taskPath: 'data.id', statusPath: 'state', success: 'done,ok' });
  const id = { data: { id: '123' } };
  const { calls, promise } = run(s, [id, { state: 'ok', data: { text: 'result' } }]);
  assert.equal((await promise).text, 'result');
  assert.deepEqual(calls.map(c => c.method), ['POST', 'GET']);
  assert.equal(calls[1].url, 'https://example.test/v1/jobs/123');
  assert.equal(calls[1].headers.authorization, 'Bearer test-only');
  assert.ok(calls.every(c => c.redirect === 'error'));
  await assert.rejects(run(s, [id, { state: 'failed' }]).promise, /task failed/);
  await assert.rejects(run(s, [{ data: { id: '../bad' } }]).promise, /task ID/);
  const reject = run({ ...s, pollRoute: '//other.test/{task_id}' }, []);
  await assert.rejects(reject.promise, /endpoint/);
  assert.equal(reject.calls.length, 0);
});

test('Aborts before upload and while waiting for a task without retrying', async () => {
  const s = example('custom', { pollRoute: '/jobs/{task_id}' });
  const abort = new AbortController();
  const { calls, promise } = run(s, [{ task_id: 'id' }, { status: 'pending' }], [image], undefined, abort.signal);
  setImmediate(() => abort.abort());
  await assert.rejects(promise, { name: 'AbortError' });
  assert.equal(calls.length, 2);
  const again = run(s, [], [image], undefined, abort.signal);
  await assert.rejects(again.promise, { name: 'AbortError' });
  assert.equal(again.calls.length, 0);
});

test('Do not reflect remote or transport error bodies in the session', async () => {
  const s = example('baidu-ocr');
  for (const reply of [new Error(s.key), { error_code: 110, error_msg: s.key }, new Response(s.key, { status: 401 }), new Response(s.key)]) {
    await assert.rejects(run(s, [reply]).promise, error => !error.message.includes(s.key));
  }
});
