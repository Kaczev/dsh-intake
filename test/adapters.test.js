import test from 'node:test';
import assert from 'node:assert/strict';
import { recognize } from '../src/adapters.js';
import { parseBaiduTask } from '../src/baidu-task.js';
import { presets } from '../src/shared.js';

const image = { name: '一.png', bytes: new Uint8Array([137, 80, 78, 71, 255, 254]) };
const pdf = { name: 'article.pdf', bytes: Buffer.from('%PDF-1.7') };
const example = (protocol, options) => ({ ...presets.find(p => p.protocol === protocol), key: 'test-only', ...options });
function run(service, replies, files = [image], signal) {
  const calls = [];
  const promise = recognize(service, files, signal, async (url, init) => {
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

test('Baidu async resolves relative image references without reusing the signed Markdown query', async () => {
  const s = example('baidu-task');
  const replies = [Response.json({ result:{ task_id:'job' } }), Response.json({ result:{ status:'success',
    markdown_url:'https://files.bcebos.com/job/doc.md?signature=secret' } }),
    new Response('![fig](./img/one.png) <img src="two.png"> [link](three.png) ![a](https://other.test/f.jpg)')];
  const result = await parseBaiduTask(s, pdf, AbortSignal.timeout(1000), async () => replies.shift(), async () => {});
  assert.equal(result.text, '![fig](https://files.bcebos.com/job/img/one.png) <img src="https://files.bcebos.com/job/two.png"> [link](three.png) ![a](https://other.test/f.jpg)');
});

test('Paddle uses raw Base64, correct fileType, Markdown + fallback, and flags incomplete PDFs', async () => {
  const s = example('paddle');
  const result = { dataInfo: { numPages: 3 }, layoutParsingResults: [
    { markdown: { text: '# Page' } }, { prunedResult: { parsing_res_list: [{ block_content: 'B' }] } },
  ] };
  const { calls, promise } = run(s, [{ result }], [pdf]);
  const answer = await promise;
  assert.equal(answer.text, '<!-- page: 1 -->\n\n# Page\n\n<!-- page: 2 -->\n\nB');
  assert.equal(answer.pageCount, 2);
  assert.match(answer.status, /Incomplete/);
  assert.deepEqual(JSON.parse(calls[0].body), { model: 'paddleocr-vl-0.9b', file: pdf.bytes.toString('base64'), fileType: 0, visualize: false,
    useDocOrientationClassify: false, useDocUnwarping: false });
  const png = run(s, [{ result: { layoutParsingResults: result.layoutParsingResults.slice(0, 1) } }]);
  assert.equal((await png.promise).pageCount, 1);
  assert.equal(JSON.parse(png.calls[0].body).fileType, 1);
  await assert.rejects(run(s, [{ result: { layoutParsingResults: [{}] } }]).promise, /invalid text/);
});

test('Mistral OCR sorts pages and rejects duplicate indices', async () => {
  const pages = [{ index: 1, markdown: 'B' }, { index: 0, markdown: 'A' }];
  const s = example('mistral', { keepPages:false });
  const { calls, promise } = run(s, [{ pages }], [pdf]);
  assert.equal((await promise).text, 'A\n\nB');
  assert.match(JSON.parse(calls[0].body).document.document_url, /^data:application\/pdf;base64,/);
  await assert.rejects(run(s, [{ pages: [pages[1], pages[1]] }]).promise, /duplicate/);
});

test('Paddle rewrites repeated page-specific image IDs and preserves captions and ordering', async () => {
  const s = example('paddle', { pageOffset: 10 });
  const result = { dataInfo: { pages: [{ width: 80, height: 100 }, { width: 60, height: 90 }] }, layoutParsingResults: [
    { markdown: { text: 'A ![Fig 1](imgs/foo.jpg) B', images: { 'imgs/foo.jpg': 'https://files.test/one' } } },
    { markdown: { text: 'C <img src="imgs/foo.jpg" width="60"> D', images: { 'imgs/foo.jpg': 'https://files.test/two' } } },
  ] };
  const out = await run(s, [{ result }], [pdf]).promise;
  assert.deepEqual(out.images.map(i => i.page), [11, 12]);
  assert.deepEqual(out.images.map(i => i.src), ['https://files.test/one', 'https://files.test/two']);
  assert.notEqual(out.images[0].id, out.images[1].id);
  assert.equal(out.text, `<!-- page: 11 -->\n\nA ![Fig 1](${out.images[0].id}) B\n\n<!-- page: 12 -->\n\nC ![](${out.images[1].id}) D`);
});

test('Paddle layout preserves tables and crops only if the source dimensions match an uncorrected page', async () => {
  const result = { dataInfo: { width:100, height:80 }, layoutParsingResults: [{ prunedResult: { parsing_res_list: [
    { block_label:'text', block_content:'start' },
    { block_label:'image', block_bbox:[10,10,30,50] },
    { block_label:'table', block_content:'<table></table>' },
    { block_label:'chart', block_bbox:[5,10,80,120] },
  ] } }] };
  const s = example('paddle');
  const out = await run(s, [{ result }]).promise;
  assert.equal(out.images.length, 1);
  assert.deepEqual(out.images[0], { id:out.images[0].id, page:1, box:[10,10,30,50], width:100, height:80 });
  assert.equal(out.text, `start\n\n![](${out.images[0].id})\n\n<table></table>`);
  for (const prep of [{ angle:90 }, { model_settings:{ use_doc_unwarping:true } }]) {
    result.layoutParsingResults[0].prunedResult.doc_preprocessor_res = prep;
    assert.deepEqual((await run(s, [{ result }]).promise).images, []);
  }
});

test('Mistral requests inline images, maps Base64 and geometry, and restores separate table content', async () => {
  const pages = [{ index:0, dimensions:{ width:100, height:80 }, markdown:'[tbl-0.html](tbl-0.html) ![scan](img-0.jpeg)',
    tables:[{ id:'tbl-0.html', content:'<table>3</table>' }],
    images:[{ id:'img-0.jpeg', image_base64:'/9j/AA==', top_left_x:0, top_left_y:0, bottom_right_x:20, bottom_right_y:50 }] }];
  const s = example('mistral');
  const { calls, promise } = run(s, [{ pages }], [pdf]);
  const out = await promise;
  assert.equal(JSON.parse(calls[0].body).include_image_base64, true);
  assert.equal(out.text, `<!-- page: 1 -->\n\n<table>3</table> ![scan](${out.images[0].id})`);
  assert.equal(out.images[0].src, 'data:image/jpeg;base64,/9j/AA==');
  assert.deepEqual(out.images[0].box, [0,0,20,50]);
  const noImages = run({ ...s, keepImages:false }, [{ pages }], [pdf]);
  assert.deepEqual((await noImages.promise).images, []);
  assert.equal(JSON.parse(noImages.calls[0].body).include_image_base64, false);
});

test('OpenAI vision performs OCR only and flags truncation', async () => {
  const reply = { choices: [{ message: { content: 'A' }, finish_reason: 'length' }] };
  const { calls, promise } = run(example('openai-vision'), [reply], [image]);
  assert.match((await promise).status, /incomplete/);
  assert.equal(calls.length, 1);
  const parts = JSON.parse(calls[0].body).messages.at(-1).content;
  assert.equal(parts[0].image_url.url, 'data:image/png;base64,iVBOR//+');
  assert.match(parts[1].text, /^Transcribe the text/);
});

const chat = { protocol:'chat-ocr', auth:'bearer', key:'test-only', base:'https://qianfan.baidubce.com/v2', route:'/chat/completions', model:'future-ocr' };
const answer = text => ({ choices:[{ message:{ content:text }, finish_reason:'stop' }] });
const event = (content, finish_reason = null) => 'data: ' + JSON.stringify({ choices:[{ delta:{ content }, finish_reason }] }) + '\r\n\r\n';
function chunks(text) {
  const bytes = Buffer.from(text);
  return new Response(new ReadableStream({ start(controller) {
    for (let i = 0; i < bytes.length; i += 3) controller.enqueue(bytes.subarray(i, i + 3));
    controller.close();
  } }), { headers:{'content-type':'text/event-stream; charset=utf-8'} });
}

test('Chat OCR defaults to one file-only user message and returns unmodified layout markers', async () => {
  const raw = '<PAGE><BLOCK>text[1,2,3,4]<FORK>测试\n';
  for (const [source, mime] of [[image, 'image/png'], [pdf, 'application/pdf']]) {
    const { calls, promise } = run(chat, [answer(raw)], [source]);
    assert.deepEqual(await promise, { text:raw });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, 'https://qianfan.baidubce.com/v2/chat/completions');
    assert.equal(calls[0].headers.authorization, 'Bearer test-only');
    assert.equal(calls[0].redirect, 'error');
    assert.deepEqual(JSON.parse(calls[0].body), { model:'future-ocr', stream:false, messages:[{ role:'user', content:[
      { type:'image_url', image_url:{ url:`data:${mime};base64,${Buffer.from(source.bytes).toString('base64')}` } },
    ] }] });
  }
});

test('Chat OCR accepts gateway prefixes, optional instructions, custom headers, and JSON on stream requests', async () => {
  const s = { ...chat, stream:'on', instruction:' OCR only. ', base:'https://gateway.test/a/v1', auth:'header', header:'X-Token' };
  const { calls, promise } = run(s, [answer('ok')]);
  assert.equal((await promise).text, 'ok');
  assert.equal(calls[0].url, 'https://gateway.test/a/v1/chat/completions');
  assert.equal(calls[0].headers['x-token'], 'test-only');
  assert.equal(calls[0].headers.accept, 'text/event-stream');
  assert.deepEqual(JSON.parse(calls[0].body).messages[0].content[1], { type:'text', text:'OCR only.' });
});

test('Chat OCR auto selects SSE for longer PDFs without modifying the file', async () => {
  const { PDFDocument } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 6; i++) {
    doc.addPage();
    if (i < 5) continue;
    const bytes = Buffer.from(await doc.save());
    const { calls, promise } = run({ ...chat, stream:'auto' }, [answer('ok')], [{ ...pdf, bytes }]);
    await promise;
    const body = JSON.parse(calls[0].body);
    assert.equal(body.stream, i === 6);
    assert.equal(body.messages[0].content[0].image_url.url, 'data:application/pdf;base64,' + bytes.toString('base64'));
  }
});

test('Chat OCR joins split SSE markers, UTF-8, role and usage-only events, and reports truncation', async () => {
  const stream = ': keepalive\n\ndata: {"choices":[{"delta":{"role":"assistant"}}]}\n\n' + event('<PA') + event('GE>文档')
    + event('\n尾', 'length') + 'data: {"choices":[],"usage":{}}\n\ndata: [DONE]\n\n';
  const s = { ...chat, stream:'on' };
  const result = await run(s, [chunks(stream)]).promise;
  assert.equal(result.text, '<PAGE>文档\n尾');
  assert.match(result.status, /incomplete/);
  assert.deepEqual(await run(s, [chunks(event('text', 'stop'))]).promise, { text:'text' });
  assert.match((await run(s, [chunks(event('partial'))]).promise).status, /incomplete/);
  const truncated = answer('partial');
  truncated.choices[0].finish_reason = 'length';
  assert.match((await run(chat, [truncated]).promise).status, /incomplete/);
});

test('Chat OCR rejects unsupported files, missing IDs, oversized payloads, malformed and failed events', async () => {
  for (const [s, source] of [[{ ...chat, model:'' }, image], [chat, { name:'memo.docx', bytes:Buffer.from('x') }],
    [chat, { name:'big.png', bytes:Buffer.alloc(10 * 1024 ** 2 + 1) }]]) {
    const { calls, promise } = run(s, [], [source]);
    await assert.rejects(promise, /Chat OCR/);
    assert.equal(calls.length, 0);
  }
  for (const line of ['data: {"error":{"message":"test-only"}}', 'data: invalid test-only', 'event: error\ndata: test-only', 'data: [DONE]']) {
    const { calls, promise } = run({ ...chat, stream:'on' }, [chunks(line + '\n\n')]);
    await assert.rejects(promise, error => /Chat OCR stream/.test(error.message) && !error.message.includes(chat.key));
    assert.equal(calls.length, 1);
  }
});

test('Chat OCR aborts an otherwise idle stream without submitting another request', async () => {
  const stop = new AbortController();
  let cancelled = false;
  const idle = new ReadableStream({ cancel() { cancelled = true; } });
  const { calls, promise } = run({ ...chat, stream:'on' }, [new Response(idle)], [image], stop.signal);
  await new Promise(resolve => setImmediate(resolve));
  stop.abort();
  await assert.rejects(promise, { name:'AbortError' });
  assert.equal(cancelled, true);
  assert.equal(calls.length, 1);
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

test('Whisper timestamps preserve full text, falling back when segments are incomplete', async () => {
  const s = example('whisper');
  const audio = [{ name:'recording.mp3', bytes:Buffer.from('1') }];
  const reply = { text:'A B', segments:[{ start:1.23, text:'A' }, { start:3723.45, text:' B' }] };
  const { calls, promise } = run(s, [reply], audio);
  assert.equal((await promise).text, '[00:00:01] A\n[01:02:03] B');
  assert.equal(calls[0].body.get('response_format'), 'verbose_json');
  assert.equal((await run(s, [{ ...reply, text:'A B C' }], audio).promise).text, 'A B C');
});

test('Custom mappings support nested file and arrays in results and API-key headers', async () => {
  const s = example('custom', { file: 'input.image', text: 'pages.lines.text', auth: 'header', header: 'X-Key' });
  const { calls, promise } = run(s, [{ pages: [{ lines: [{ text: 'A' }] }, { lines: [{ text: 'B' }] }] }], [image]);
  assert.equal((await promise).text, 'A\nB');
  assert.equal(calls[0].headers['x-key'], 'test-only');
  assert.equal(calls[0].headers.authorization, undefined);
  assert.deepEqual(JSON.parse(calls[0].body), { input: { image: 'iVBOR//+' } });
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
  const { calls, promise } = run(s, [{ task_id: 'id' }, { status: 'pending' }], [image], abort.signal);
  setImmediate(() => abort.abort());
  await assert.rejects(promise, { name: 'AbortError' });
  assert.equal(calls.length, 2);
  const again = run(s, [], [image], abort.signal);
  await assert.rejects(again.promise, { name: 'AbortError' });
  assert.equal(again.calls.length, 0);
});

test('Do not reflect remote or transport error bodies in the session', async () => {
  const s = example('baidu-ocr');
  for (const reply of [new Error(s.key), { error_code: 110, error_msg: s.key }, new Response(s.key, { status: 401 }), new Response(s.key)]) {
    await assert.rejects(run(s, [reply]).promise, error => !error.message.includes(s.key));
  }
});
