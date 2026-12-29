import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { parseSetup, presets, refsFor } from '../src/shared.js';

const shared = await readFile(new URL('../src/shared.js', import.meta.url), 'utf8');
const artifact = (await readFile(new URL('../client.js', import.meta.url), 'utf8'))
  .replace('/* INTAKE_SHARED */', () => shared.replace(/^export /gm, ''));

// Exercise the settings state machine against the existing slot and RPC fixture, without a DSH profile.
function fixture({ language = 'zh', version = '0.4.0-rc.1', writable = true, status = 'ready', value = {}, commit,
  describe, configured = [], set, unset } = {}) {
  let module, registration, renderSlot, dictionaries, onKeys;
  let snapshot = { status, writable, value, revision: 4 };
  let cursor = 0, hooks = [];
  const stored = new Set(configured);
  const mounted = new Map();
  const effects = [], remoteCalls = [], calls = [], released = [], disposers = [];
  const React = {
    Fragment: Symbol('Fragment'),
    useId: () => 'id-' + activePath.replaceAll('/', '-'),
    createElement: (type, props, ...children) => ({ type, props, children }),
    useSyncExternalStore: (_, get) => get(),
    useState(initial) {
      const index = cursor++;
      const owner = hooks;
      if (!Object.hasOwn(owner, index)) owner[index] = initial;
      return [owner[index], (next) => { owner[index] = typeof next === 'function' ? next(owner[index]) : next; }];
    },
    useRef(initial) {
      const index = cursor++;
      return hooks[index] ??= { current: initial };
    },
    useEffect(effect, deps) {
      const index = cursor++;
      const state = hooks[index];
      if (state && deps.every((dep, i) => dep === state.deps[i])) return;
      const owner = hooks;
      effects.push(() => { state?.cleanup?.(); owner[index] = { deps, cleanup:effect() }; });
    },
  };
  vm.runInNewContext(artifact, { URL, TextEncoder, crypto:webcrypto, window:{ __DSH_BOOT__:{ release:{ version } }, __ModuleLoader__:{ load:v => { module = v; } } } });
  assert.equal(module.id, 'dsh-intake');
  const client = module.factory(id => { assert.equal(id,'react'); return React; });
  const scope = {
    subscribe() {},
    getSnapshot:() => snapshot,
    async mutate(ops, revision) {
      const operations = structuredClone(ops);
      calls.push({ ops:operations, revision });
      if (commit) return commit(operations, changes => { snapshot = { ...snapshot,...changes }; });
      assert.equal(revision, snapshot.revision);
      assert.equal(operations.length,1);
      assert.deepEqual(operations[0].path,['setup']);
      assert.equal(operations[0].op,'set');
      snapshot = { ...snapshot, value:{ ...snapshot.value, setup:operations[0].value }, revision:snapshot.revision + 1 };
      return true;
    },
  };
  assert.ok(client.inject.includes(version.startsWith('0.3') ? 'remote.credentials' : 'remote:credentials'));
  client.apply({
    effect(effect) { disposers.push(effect()); },
    configForms:{ get(ns) { assert.equal(ns,'dsh-intake'); return scope; } },
    on(event) { assert.equal(event,'connection/reset'); return () => {}; },
    remote:{
      $on(event, listener) { assert.equal(event,'credentials/reference-updated'); onKeys = listener; return () => {}; },
      credentials:{
        describe(refs) {
          refs = [...refs]; remoteCalls.push(['describe',refs]);
          return describe?.(refs) ?? { ok:true, value:Object.fromEntries(refs.map(ref => [ref,
            { configured:stored.has(ref), source:'file', writable:true, masked:'DO-NOT-RENDER' }])) };
        },
        set(ref, token) { remoteCalls.push(['set',ref,token]); if (set) return set(ref,token); stored.add(ref); return { ok:true }; },
        unset(ref) { remoteCalls.push(['unset',ref]); if (unset) return unset(ref); stored.delete(ref); return { ok:true }; },
      },
    },
    locale:{ register(ns, value) { assert.equal(ns,'settings.intake'); dictionaries=value; return () => released.push('locale'); } },
    slots:{
      inject(name, callback) { assert.equal(name,'plugins.bundle.config'); return callback(); },
      register(options, view) { registration=options; renderSlot=view; return () => released.push('panel'); },
    },
  });
  let activePath = '';
  function render() {
    const active = new Set();
    function expand(node, path) {
      if (!node?.children) return node;
      if (typeof node.type === 'function') {
        const key = `${path}/${node.props.key ?? node.type.name}`;
        active.add(key); activePath=key;
        if (!mounted.has(key)) mounted.set(key,[]);
        hooks=mounted.get(key); cursor=0;
        return expand(node.type(node.props),key);
      }
      return { ...node, children:node.children.map((child,index) => expand(child,`${path}/${index}`)) };
    }
    const tree = expand(renderSlot({ view:'page', t:key => { assert.ok(dictionaries[language][key], key); return dictionaries[language][key]; } }), 'root');
    for (const [key,state] of mounted) if (!active.has(key)) {
      state.forEach(entry => entry?.cleanup?.()); mounted.delete(key);
    }
    effects.splice(0).forEach(callback => callback());
    const visit = node => node?.children ? [node,...node.children.flatMap(visit)] : [];
    const all = visit(tree);
    const field = name => all.find(el => el.props?.name === name);
    const first = type => all.find(el => el.type === type);
    return {
      all, field, first, text:JSON.stringify(tree), preview:first('pre')?.children[0],
      key:all.find(el => el.props?.type === 'password'),
      click:name => field(name).props.onClick(),
      change:(name,v) => field(name).props.onChange({ target:{ value:v, checked:v } }),
      submit:() => first('form').props.onSubmit({ preventDefault() {} }),
    };
  }
  async function ready() {
    for (let i=0; i<50; i++) {
      const view = render();
      if (!view.preview?.includes('正在读取') && !view.preview?.includes('Loading') && !view.key?.props.placeholder.includes('正在读取')) return view;
      await new Promise(resolve => setTimeout(resolve, 3));
    }
    assert.fail('Credential status did not settle');
  }
  return { calls, remoteCalls, registration, render, ready, released, stored,
    notify:() => onKeys(), setup:() => parseSetup(snapshot.value), update:changes => { snapshot={ ...snapshot,...changes }; },
    dispose:() => disposers.reverse().forEach(fn => fn()) };
}

const typeKey = (view, value) => view.key.props.onChange({ target:{ value } });
const presetIndex = protocol => String(presets.findIndex(p => p.protocol === protocol));
const sharedKey = 'DEEPSEEK_API_KEY';

test('pasted full Chat URL needs only an API key and freely entered model ID', async () => {
  const rig = fixture();
  (await rig.ready()).click('add');
  rig.render().change('base','https://qianfan.baidubce.com/v2/chat/completions');
  const form = await rig.ready();
  assert.equal(form.field('protocol').props.value,'chat-ocr');
  assert.match(form.text,/Chat Completions · POST \/chat\/completions/);
  assert.equal(form.field('model').props.value,'');
  assert.equal(form.field('default-doc').props.checked,true);
  assert.equal(form.field('default-ocr').props.checked,true);
  assert.equal(form.key.props.disabled,false);
  typeKey(form,'example-test-key');
  await rig.render().submit();
  assert.equal(rig.calls.length,0);
  assert.match(rig.render().text,/请填写 模型 ID/);
  rig.render().change('model','unlimited-ocr-2');
  const ready = await rig.ready();
  assert.equal(ready.key.props.value,'example-test-key');
  assert.equal(ready.field('name').props.value,'unlimited-ocr-2');
  await ready.submit();
  const saved = rig.setup().services.at(-1);
  assert.equal(saved.base,'https://qianfan.baidubce.com/v2');
  assert.equal(saved.route,'/chat/completions');
  assert.equal(saved.model,'unlimited-ocr-2');
  assert.equal(saved.auth,'bearer');
  assert.equal(saved.instruction,'');
  assert.equal(saved.resultFormat,'auto');
  assert.equal(saved.stream,'off');
  assert.equal(rig.setup().defaults.doc,saved.id);
  assert.equal(rig.setup().defaults.ocr,saved.id);
  assert.deepEqual(rig.remoteCalls.at(-1),['set',(await refsFor(saved)).own,'example-test-key']);
  assert.doesNotMatch(JSON.stringify(rig.calls),/example-test-key/);
});

test('protocol conflicts block duplicate endpoint suffixes on edit and after a manual choice', async () => {
  const existing = { ...presets.find(p => p.protocol === 'mistral'), id:'current' };
  for (const edit of [false,true]) {
    const rig = fixture({ value:{ setup:JSON.stringify({ services:[existing], defaults:{ doc:existing.id } }) } });
    (await rig.ready()).click(edit ? 'edit-current' : 'add');
    if (!edit) rig.render().change('protocol','whisper');
    rig.render().change('base','https://gateway.example/prefix/v2/chat/completions');
    assert.match(rig.render().text,/完整地址与所选协议不匹配/);
    await rig.render().submit();
    assert.equal(rig.calls.length,0);
    rig.render().change('protocol','chat-ocr');
    rig.render().change('model','next-generation-ocr');
    rig.render().change('instruction','Extract Markdown.');
    rig.render().change('stream','on');
    rig.render().change('resultFormat','layout');
    await (await rig.ready()).submit();
    const saved = rig.setup().services.at(-1);
    assert.equal(saved.base,'https://gateway.example/prefix/v2');
    assert.equal(saved.route,'/chat/completions');
    assert.equal(saved.model,'next-generation-ocr');
    assert.equal(saved.instruction,'Extract Markdown.');
    assert.equal(saved.stream,'on');
    assert.equal(saved.resultFormat,'layout');
  }
});

test('asynchronous service selects access token, no model; reassigning a staged key requires consent', async () => {
  const rig = fixture();
  (await rig.ready()).click('add');
  rig.render().change('base','https://aip.baidubce.com/rest/2.0/brain/online/v2/unlimited-ocr-parser/task');
  const form = await rig.ready();
  assert.equal(form.field('protocol').props.value,'baidu-task');
  assert.equal(form.field('auth').props.value,'access_token');
  assert.equal(form.field('model'),undefined);
  assert.equal(form.key.props['aria-label'],'Access Token');
  typeKey(form,'staged-fixture');
  rig.render().change('base','https://another.example/rest/2.0/brain/online/v2/unlimited-ocr-parser/task');
  await (await rig.ready()).submit();
  assert.equal(rig.calls.length,0);
  rig.render().change('confirm-key',true);
  await rig.render().submit();
  assert.equal(rig.setup().services.at(-1).auth,'access_token');
  assert.equal(rig.remoteCalls.at(-1)[0],'set');
});

test('both DSH credential injection forms, bilingual, two default services and no tool without credentials', async () => {
  const rig = fixture();
  const view = await rig.ready();
  assert.equal(rig.registration.key,'dsh-intake');
  assert.equal(rig.registration.locale,'settings.intake');
  assert.equal(view.field('recognition').props['aria-label'],'文档识别');
  assert.equal(view.field('recognition').props.value,'legacy-document');
  assert.equal(view.field('asr').props['aria-label'],'语音转写');
  assert.match(view.text,/文件会上传到所选服务，可能产生费用/);
  assert.doesNotMatch(view.text,/图文问答/);
  assert.equal(view.field('asr').props.value,'legacy-audio');
  assert.match(view.preview,/不注册 intake/);
  assert.equal(view.all.filter(el => el.props?.role === 'tooltip').length,4);
  const english = await fixture({ version:'0.3.2', language:'en' }).ready();
  assert.equal(english.field('recognition').props['aria-label'],'Document OCR');
  assert.equal(english.field('qa'),undefined);
  assert.match(english.text,/Files are uploaded to the selected service/);
  assert.match(english.preview,/No services/);
  rig.dispose(); assert.deepEqual(rig.released,['panel','locale']);
});

test('dynamic preview follows enabled services and credential changes without offering questions', async () => {
  const rig = fixture({ configured:[sharedKey] });
  assert.match((await rig.ready()).preview,/transcribe audio/i);
  assert.equal(rig.render().field('qa'),undefined);
  assert.doesNotMatch(rig.render().preview,/question|incur charges|uploaded/i);
  assert.match(rig.render().text,/2 \/ 2 项可用/);
  await rig.render().click('off');
  assert.match(rig.render().preview,/不注册 intake/);
  await rig.render().change('recognition','legacy-document');
  assert.match(rig.render().preview,/path \(必填\)/);
  assert.match(rig.render().preview,/output_path/);
  assert.doesNotMatch(rig.render().preview,/transcribe audio/);
  assert.deepEqual(rig.calls.map(x => x.revision),[4,5]);
  rig.stored.clear(); rig.notify();
  assert.match((await rig.ready()).preview,/不注册 intake/);
});

test('unified OCR clears unsupported routes; explicit split and output options survive edits and deletion', async () => {
  const image = { ...presets.find(p => p.protocol === 'baidu-ocr'), id:'image', auth:'none' };
  const doc = { ...presets.find(p => p.protocol === 'paddle'), id:'both', auth:'none' };
  const setup = JSON.stringify({ services:[image,doc], defaults:{ ocr:'image', doc:'both', asr:'' } });
  const rig = fixture({ value:{ setup } });
  const panel = await rig.ready();
  assert.equal(panel.field('recognition').props.value,'@split');
  assert.match(panel.text,/按文件类型/);
  assert.equal(panel.field('keepImages').props.checked,true);
  assert.equal(panel.field('keepPages').props.checked,true);
  assert.match(panel.preview,/figures/);
  await panel.change('keepImages',false);
  assert.doesNotMatch(rig.render().preview,/figures/);
  await rig.render().change('keepPages',false);
  assert.deepEqual(rig.setup().defaults,{ ocr:'image', doc:'both', asr:'' });
  await rig.render().change('recognition','image');
  assert.equal(rig.render().field('recognition').props.value,'image');
  assert.deepEqual(rig.setup().defaults,{ ocr:'image', doc:'', asr:'' });
  await rig.render().change('recognition','both');
  assert.deepEqual(rig.setup().defaults,{ ocr:'both', doc:'both', asr:'' });
  await rig.render().change('ocr','');
  assert.equal(rig.render().field('recognition').props.value,'@split');
  rig.render().click('edit-both');
  rig.render().change('name','Renamed');
  await rig.render().submit();
  assert.equal(rig.setup().keepImages,false);
  assert.equal(rig.setup().keepPages,false);
  assert.deepEqual(rig.setup().defaults,{ ocr:'', doc:'both', asr:'' });
  rig.render().click('edit-image');
  rig.render().click('remove');
  await rig.render().click('remove');
  assert.equal(rig.setup().keepImages,false);
  assert.equal(rig.setup().keepPages,false);
  await rig.render().change('recognition','');
  assert.deepEqual(rig.setup().defaults,{ ocr:'', doc:'', asr:'' });
  assert.match(rig.render().preview,/不注册 intake/);
});

test('legacy custom inheritance, writable own key only, destination changes guard staged secrets', async () => {
  const base = 'https://example.com/api';
  const rig = fixture({ value:{ apiBaseUrl:base+'/', documentApiBaseUrl:base } });
  const [doc,audio] = rig.setup().services;
  const refs = await refsFor(audio);
  assert.equal(refs.own,'DSH_INTAKE_AUDIO_CUSTOM_37C82AD45A5353188D3B3DBFED2E808B_API_KEY');
  assert.equal((await refsFor(doc)).legacy,undefined);
  rig.stored.add(refs.legacy);
  rig.render().click('edit-legacy-audio');
  const old = await rig.ready();
  assert.equal(old.key.props.placeholder,'沿用旧版听读密钥');
  assert.doesNotMatch(old.text,/DO-NOT-RENDER|移除已保存的密钥/);
  typeKey(old,'private-key-test');
  rig.render().change('base','https://elsewhere.example');
  assert.equal((await rig.ready()).key.props.value,'private-key-test');
  await rig.render().submit();
  assert.equal(rig.calls.length,0);
  assert.equal(rig.remoteCalls.filter(([op]) => op === 'set').length,0);
  typeKey(rig.render(),'');
  await rig.render().submit();
  assert.equal(rig.setup().services[1].inheritLegacy,false);
  assert.equal(rig.remoteCalls.filter(([op]) => op === 'set').length,0);
  rig.render().click('edit-legacy-audio');
  typeKey(await rig.ready(),'other-key-test');
  await rig.render().submit();
  const { own } = await refsFor(rig.setup().services[1]);
  assert.deepEqual(rig.remoteCalls.at(-1),['set',own,'other-key-test']);
  assert.doesNotMatch(JSON.stringify(rig.calls),/private-key-test|other-key-test/);
  assert.notEqual(JSON.parse(rig.calls[0].ops[0].value).revision,JSON.parse(rig.calls[1].ops[0].value).revision);
  rig.render().click('edit-legacy-audio');
  const saved = await rig.ready();
  assert.equal(saved.key.props.placeholder,'已配置密钥');
  saved.all.find(n => n.type === 'label' && n.children.includes('移除已保存的密钥')).children[0].props.onChange({ target:{ checked:true } });
  await rig.render().submit();
  assert.deepEqual(rig.remoteCalls.at(-1),['unset',own]);
  assert.ok(rig.stored.has(refs.legacy));
});

test('new presets fill only open roles; replacing an existing default requires selection', async () => {
  const rig = fixture({ value:{ audioEnabled:false }, configured:[sharedKey] });
  rig.render().click('add');
  rig.render().change('preset',presetIndex('paddle'));
  const add = await rig.ready();
  assert.equal(add.field('default-ocr').props.checked,false);
  assert.equal(add.field('role-asr'),undefined);
  add.change('default-ocr',true);
  typeKey(rig.render(),'new-test-key');
  await rig.render().submit();
  const { defaults,services } = rig.setup();
  assert.equal(defaults.ocr,services[2].id);
  assert.equal(defaults.doc,'legacy-document');
  assert.match(services[2].id,/^[a-f0-9-]{36}$/);
  assert.equal(rig.remoteCalls.at(-1)[1],(await refsFor(services[2])).own);
  rig.render().click('add');
  rig.render().change('preset',presetIndex('whisper'));
  assert.equal(rig.render().field('default-asr').props.checked,false);
  rig.render().click('cancel');
  assert.equal(rig.calls.length,1);
  rig.render().click('edit-' + defaults.ocr);
  rig.render().click('remove');
  assert.equal(rig.calls.length,1);
  await rig.render().click('remove');
  assert.equal(rig.setup().defaults.ocr,'');
  assert.equal(rig.setup().services.length,2);
});

test('on first setup, unconfigured legacy defaults yield to the new preset, but explicit assignments are retained', async () => {
  const rig = fixture();
  (await rig.ready()).click('add');
  rig.render().change('preset',presetIndex('baidu-ocr'));
  const add = await rig.ready();
  assert.equal(add.field('default-ocr').props.checked,true);
  typeKey(add,'discarded-key');
  rig.render().change('route','/ocr');
  assert.equal((await rig.ready()).key.props.value,'discarded-key');
  await rig.render().submit();
  assert.equal(rig.calls.length,0);
  typeKey(rig.render(),'');
  await rig.render().submit();
  assert.equal(rig.setup().defaults.ocr,rig.setup().services[2].id);
  assert.equal(rig.remoteCalls.filter(([op]) => op === 'set').length,0);
  (await rig.ready()).click('add');
  rig.render().change('preset',presetIndex('paddle'));
  assert.equal(rig.render().field('default-ocr').props.checked,false);
});

test('Chat Completions and ordinary services do not expose visual questions', async () => {
  const rig = fixture();
  (await rig.ready()).click('add');
  assert.equal(rig.render().field('default-qa'),undefined);
  rig.render().change('preset',presetIndex('chat-ocr'));
  assert.equal(rig.render().field('default-qa'),undefined);
  assert.equal(rig.render().field('role-qa'),undefined);
  assert.equal(rig.render().field('default-ocr').props.checked,true);
});

test('a former Q&A-only service stays editable but sends no files until assigned to OCR', async () => {
  const old = { ...presets.find(p => p.protocol === 'openai-vision'), id:'vision', roles:['qa'], auth:'none' };
  const rig = fixture({ value:{ setup:JSON.stringify({ services:[old], defaults:{ qa:old.id } }) } });
  const panel = await rig.ready();
  assert.equal(panel.field('recognition').props.value,'');
  assert.match(panel.preview,/不注册 intake/);
  panel.click('edit-vision');
  assert.equal(rig.render().field('default-ocr').props.checked,false);
  assert.equal(rig.render().field('default-qa'),undefined);
  rig.render().click('cancel');
  await rig.render().change('recognition',old.id);
  assert.equal(rig.setup().defaults.ocr,old.id);
  assert.equal(rig.setup().defaults.doc,'');
  assert.doesNotMatch(rig.render().preview,/question|不注册 intake/i);
});

test('failed credential reads cannot authorize an implicit switch or expose stale key data', async () => {
  const rig = fixture({ describe:() => ({ ok:false }) });
  const panel = await rig.ready();
  assert.match(panel.text,/无法读取凭据状态/);
  panel.click('add');
  const editor = await rig.ready();
  assert.equal(editor.field('default-doc').props.checked,false);
  assert.equal(editor.key.props.disabled,true);
});

test('custom HTTP knows binary limitations, no-auth local services, poll paths and invalid addresses', async () => {
  const rig = fixture({ value:{ audioEnabled:false, documentEnabled:false } });
  rig.render().click('add');
  rig.render().change('preset',presetIndex('custom'));
  rig.render().change('auth','none');
  assert.equal(rig.render().field('default-asr').props.checked,false);
  rig.render().change('default-asr',true);
  rig.render().change('encoding','binary');
  assert.equal(rig.render().field('role-qa'),undefined);
  assert.equal(rig.render().key,undefined);
  for (const bad of ['http://example.com','https://@example.com','https://example.com?key=x','https://example.com#abc','https:\\example.com']) {
    rig.render().change('base',bad); await rig.render().submit();
    assert.equal(rig.calls.length,0);
  }
  rig.render().change('base','http://127.0.0.1:8000');
  rig.render().change('pollRoute','/task');
  await rig.render().submit(); assert.equal(rig.calls.length,0);
  rig.render().change('pollRoute','/task/{task_id}');
  rig.render().change('statusPath','data.status');
  await rig.render().submit();
  assert.equal(rig.setup().services[2].statusPath,'data.status');
  assert.equal(rig.setup().defaults.qa,undefined);
  assert.match((await rig.ready()).preview,/transcribe audio/i);
  assert.doesNotMatch(rig.render().preview,/visual questions/);
});

test('stale revisions and read-only settings prevent key and config mutation; failures retain edits', async () => {
  const rig = fixture({ commit:() => false });
  rig.render().click('edit-legacy-document');
  rig.render().change('name','Pending');
  await rig.render().submit();
  assert.equal(rig.render().field('name').props.value,'Pending');
  assert.match(rig.render().text,/保存失败/);
  typeKey(await rig.ready(),'secret-1');
  const stale = rig.render();
  rig.update({ revision:5 });
  await stale.submit();
  assert.match(rig.render().text,/其他位置/);
  assert.equal(rig.calls.length,1);
  assert.equal(rig.remoteCalls.filter(([op]) => op !== 'describe').length,0);
  const readonly = fixture({ writable:false });
  readonly.render().click('add');
  await readonly.render().click('off');
  assert.equal(readonly.render().first('form'),undefined);
  assert.deepEqual(readonly.calls,[]);
  assert.equal(fixture({ status:'loading' }).render().field('add'),undefined);
  assert.match(fixture({ value:{ setup:'bad json' } }).render().text,/配置格式/);
});

test('credential save failures do not submit settings or expose server errors; duplicate actions locked', async () => {
  let done;
  const rig = fixture({ set:() => new Promise(resolve => { done=resolve; }) });
  rig.render().click('edit-legacy-document');
  const view = await rig.ready();
  typeKey(view,'abc d'); await rig.render().submit();
  assert.match(rig.render().text,/ASCII/);
  typeKey(view,'private-test');
  const next = rig.render();
  const writing = next.submit();
  await next.submit();
  assert.equal(rig.render().field('base').props.disabled,true);
  done({ ok:false, error:{ message:'PRIVATE ERROR' } }); await writing;
  assert.equal(rig.calls.length,0);
  assert.equal(rig.remoteCalls.filter(([op]) => op === 'set').length,1);
  assert.doesNotMatch(rig.render().text,/private-test|PRIVATE ERROR/);
  assert.match(rig.render().text,/无法确认密钥/);
});
