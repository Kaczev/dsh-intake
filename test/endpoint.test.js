import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, rgb } from 'pdf-lib';
import { PNG } from 'pngjs';
import { presets, splitEndpoint, normalizeService, modelCandidates, refsFor, parseSetup } from '../src/shared.js';
import { available, processFiles } from '../src/runtime.js';
import { parseBaiduTask } from '../src/baidu-task.js';

const url = 'https://qianfan.baidubce.com/v2/chat/completions';
const path = '/rest/2.0/brain/online/v2/unlimited-ocr-parser/task';
const signal = new AbortController().signal;
function connection(raw) {
  const parts = splitEndpoint(raw);
  return { ...presets.find(p => p.protocol === parts.protocol), ...parts, id:'test' };
}

test('paste full endpoints without guessing by host or leaking query strings into config', () => {
  assert.deepEqual(splitEndpoint(url), { base:'https://qianfan.baidubce.com/v2', route:'/chat/completions', protocol:'chat-ocr' });
  for (const endpoint of ['/chat/completions','/audio/transcriptions','/ocr','/v2/ocr/paddleocr','/rest/2.0/ocr/v1/general_basic',path]) {
    const full = 'https://proxy.example/tenant/v1' + endpoint;
    const service = splitEndpoint(full + '/');
    assert.equal(service.base + service.route, full);
  }
  for (const invalid of [url+'?access_token=x',url+'#x','https://name@x/chat/completions','http://example.org/chat/completions','https://example.org/v2']) assert.equal(splitEndpoint(invalid), null);
  const s = connection(url);
  assert.throws(() => normalizeService(s), /model ID/);
  assert.ok(modelCandidates(s.protocol).includes('unlimited-ocr-2'));
  assert.equal(normalizeService({ ...s, model:'another/model-v3' }).model, 'another/model-v3');
  assert.throws(() => normalizeService({ ...s, model:'x', stream:'unknown' }));
});

test('Qianfan file-only OCR: saved config → credential lookup → sync request → local figure', async () => {
  const s = { ...connection(url), model:'unlimited-ocr-2' };
  const config = { setup:JSON.stringify({ services:[s], defaults:{ ocr:s.id, doc:s.id } }) };
  const key = (await refsFor(s)).own;
  const ctx = { credentials:{ resolve:async ref => ref === key ? { value:'example' } : undefined } };
  const active = await available(ctx, config);
  const pdf = await PDFDocument.create();
  pdf.addPage([240,120]).drawRectangle({ x:0,y:60,width:120,height:60,color:rgb(1,0,0) });
  const file = { name:'sample.pdf',bytes:Buffer.from(await pdf.save()) };
  const requests = [];
  const result = await processFiles(ctx, { ...active.doc, role:'doc' }, [file], signal, async (target,init) => {
    requests.push({ target, init });
    const content = '<PAGE><BLOCK>title[5,1,400,50]<FORK>电路实验\n<BLOCK>image[0,0,500,500]<FORK>\n<BLOCK>text[40,600,900,900]<FORK>正文';
    return Response.json({ choices:[{ message:{ content }, finish_reason:'stop' }] });
  });
  assert.equal(requests.length,1);
  const [{ target, init }] = requests;
  assert.equal(target,url);
  assert.equal(new Headers(init.headers).get('authorization'),'Bearer example');
  const body = JSON.parse(init.body);
  assert.equal(body.stream,false);
  assert.equal(body.model,s.model);
  assert.deepEqual(body.messages,[{role:'user',content:[{ type:'image_url',image_url:{ url:'data:application/pdf;base64,'+file.bytes.toString('base64') } }]}]);
  assert.match(result.text,/# 电路实验[\s\S]*intake-asset:[\s\S]*正文/);
  const png = PNG.sync.read(result.assets[0].bytes);
  assert.equal(png.width,2*png.height);
  assert.deepEqual([...png.data.subarray(0,4)],[255,0,0,255]);
});

test('old chat credential isolation and async token stays with submit/query only', async () => {
  const old = { ...presets.find(p=>p.protocol==='openai-vision'),id:'test' };
  const saved = parseSetup({setup:JSON.stringify({services:[old],defaults:{ocr:old.id}})});
  assert.deepEqual(await refsFor(saved.services[0]),await refsFor(old));
  const task = normalizeService(connection('https://aip.baidubce.com'+path));
  assert.equal(task.auth,'access_token');
  assert.notDeepEqual(await refsFor(task),await refsFor({...task,auth:'bearer'}));
  const calls = [];
  const result = await parseBaiduTask({...task,key:'test+/='},{name:'test.pdf',bytes:Buffer.from('pdf')},signal,async (target,init)=>{
    calls.push({ target:new URL(target),init });
    if(calls.length===1)return Response.json({result:{task_id:'123'}});
    if(calls.length===2)return Response.json({result:{status:'success',markdown_url:'https://a.bcebos.com/x.md'}});
    return new Response('output');
  }, async()=>{});
  assert.equal(result.text,'output');
  assert.deepEqual(calls.map(c=>c.target.pathname),[path,path+'/query','/x.md']);
  assert.deepEqual(calls.map(c=>c.target.searchParams.get('access_token')),['test+/=','test+/=',null]);
  assert.ok(calls.every(c=>!new Headers(c.init.headers).has('authorization')));
});
