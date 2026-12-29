import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { PDFDocument, rgb } from 'pdf-lib';
import { localize } from '../src/images.js';
import { processFiles } from '../src/runtime.js';
import { presets } from '../src/shared.js';

const bytes = PNG.sync.write({ width: 2, height: 2, data: Buffer.alloc(16, 255) });
const data = 'data:image/png;base64,' + bytes.toString('base64');
const file = { name: 'source.png', bytes };
const service = { base: 'https://provider.example/v1', protocol: 'paddle', key: 'private' };
const signal = new AbortController().signal;

test('local references retain order, inline captions and duplicate image identity', async () => {
  const url = 'https://provider.example/img?sig=signed';
  const calls = [];
  const result = await localize({ text: `A ![图一](${url}) B <img alt="图二" src="${data}"> C ![](${url}) D` }, file, service, signal, async (src, init) => {
    calls.push({ src, init });
    return new Response(bytes);
  });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.headers, undefined);
  assert.equal(calls[0].init.credentials, 'omit');
  assert.equal(calls[0].init.redirect, 'error');
  const [a, b] = result.assets;
  assert.deepEqual(a.bytes, bytes);
  assert.deepEqual(b.bytes, bytes);
  assert.equal(result.text, `A ![图一](intake-asset:${a.name}) B ![图二](intake-asset:${b.name}) C ![](intake-asset:${a.name}) D`);
});

test('missing, off-origin and invalid figures retain text and do not forward secrets', async () => {
  const urls = ['file:///local', 'https://other.example/path', 'http://localhost:8900', 'https://user@provider.example/img',
    'https://provider.example/bad', 'https://provider.example/too-large', 'data:image/svg+xml;base64,AAAA'];
  const calls = [];
  const result = await localize({ text: 'Body ' + urls.map(src => `![caption](${src})`).join(' ') }, file, service, signal, async url => {
    calls.push(url);
    return url.endsWith('/bad') ? new Response('<html>not a picture</html>') : new Response(bytes, { headers:{ 'Content-Length':'20000000' } });
  });
  assert.deepEqual(calls, urls.slice(4, 6));
  assert.equal(result.assets.length, 0);
  assert.match(result.text, /^Body \[caption\]/);
  assert.doesNotMatch(result.text, /https|data:|file:/);
  assert.match(result.status, /7 image/);
});

test('when figures are disabled there are no download attempts or embedded payloads', async () => {
  let calls = 0;
  const result = await localize({ text:`A![caption](https://provider.example/img)<img src="${data}">B` }, file,
    { ...service, keepImages:false }, signal, async () => { calls++; });
  assert.equal(calls, 0);
  assert.equal(result.text, 'AcaptionB');
});

test('Mistral coordinate-only result crops the correct PDF page without changing text order', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([100, 100]).drawRectangle({ x:10, y:60, width:30, height:30, color:rgb(1,0,0) });
  const source = { name:'sample.pdf', bytes:Buffer.from(await pdf.save()) };
  const s = { ...presets.find(p => p.protocol === 'mistral'), role:'doc', auth:'none' };
  let calls = 0;
  const result = await processFiles({}, s, [source], signal, async () => {
    calls++;
    return Response.json({ pages:[{ index:0, markdown:'Before ![figure](chart.png) after', dimensions:{ width:100, height:100 },
      images:[{ id:'chart.png', top_left_x:10, top_left_y:10, bottom_right_x:40, bottom_right_y:40 }] }] });
  });
  assert.equal(calls, 1);
  assert.equal(result.assets.length, 1);
  const [asset] = result.assets;
  assert.ok(result.text.endsWith(`Before ![figure](intake-asset:${asset.name}) after`));
  const bitmap = PNG.sync.read(asset.bytes);
  assert.equal(bitmap.width, 30);
  assert.deepEqual([...bitmap.data.subarray(1600,1604)], [255,0,0,255]);
});

test('cancelled image downloads abort rather than reporting missing figures', async () => {
  const stop = new AbortController();
  await assert.rejects(localize({ text:'![](https://provider.example/i)' }, file, service, stop.signal, async () => {
    stop.abort(); throw Error('interrupted');
  }), { name:'AbortError' });
});
