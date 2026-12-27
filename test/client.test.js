import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { normalizeApiBase, credentialRefFor } from '../src/connection.js';

const artifact = await readFile(new URL('../client.js', import.meta.url), 'utf8');

function fixture({ language = 'zh', writable = true, status = 'ready', value = {}, commit, describe, set = () => ({ ok: true }), unset = () => ({ ok: true }) } = {}) {
  let module, registration, renderSlot, dictionaries;
  let snapshot = { status, writable, value, revision: 4 };
  let cursor = 0;
  let hooks = [];
  const mounted = new Map();
  const effects = [], remoteCalls = [];
  const calls = [];
  const released = [];
  const disposers = [];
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
      effects.push(() => { state?.cleanup?.(); owner[index] = { deps, cleanup: effect() }; });
    },
  };
  const { URL, TextEncoder } = globalThis;
  vm.runInNewContext(artifact, { URL, TextEncoder, crypto: webcrypto, window: { __DSH_BOOT__: { release: { version: '0.4.0-rc.1' } }, __ModuleLoader__: { load: (value) => { module = value; } } } });
  assert.equal(module.id, 'dsh-intake');
  const client = module.factory((id) => {
    assert.equal(id, 'react');
    return React;
  });
  const scope = {
    subscribe() {},
    getSnapshot: () => snapshot,
    async mutate(ops, revision) {
      const operations = structuredClone(ops);
      calls.push({ ops: operations, revision });
      if (commit) return commit(operations, (changes) => { snapshot = { ...snapshot, ...changes }; });
      snapshot = { ...snapshot, value: { ...snapshot.value, ...Object.fromEntries(operations.map((op) => [op.path[0], op.value])) }, revision: snapshot.revision + 1 };
      return true;
    },
  };
  assert.ok(client.inject.includes('remote:credentials'));
  client.apply({
    effect(effect) { disposers.push(effect()); },
    configForms: { get(ns) { assert.equal(ns, 'dsh-intake'); return scope; } },
    on(event) { assert.equal(event, 'connection/reset'); return () => {}; },
    remote: {
      $on(event) { assert.equal(event, 'credentials/reference-updated'); return () => {}; },
      credentials: {
        describe(refs) {
          refs = [...refs]; remoteCalls.push(['describe', refs]);
          return describe?.(refs) ?? { ok: true, value: Object.fromEntries(refs.map(ref => [ref, { configured: false, writable: true }])) };
        },
        set(ref, value) { remoteCalls.push(['set', ref, value]); return set(ref, value); },
        unset(ref) { remoteCalls.push(['unset', ref]); return unset(ref); },
      },
    },
    locale: { register(ns, value) { assert.equal(ns, 'settings.intake'); dictionaries = value; return () => released.push('locale'); } },
    slots: {
      inject(name, callback) { assert.equal(name, 'plugins.bundle.config'); return callback(); },
      register(options, view) { registration = options; renderSlot = view; return () => released.push('panel'); },
    },
  });
  let activePath = '';
  function render() {
    const active = new Set();
    function expand(node, path) {
      if (!node?.children) return node;
      if (typeof node.type === 'function') {
        const key = `${path}/${node.props.key ?? node.type.name}`;
        active.add(key);
        activePath = key;
        if (!mounted.has(key)) mounted.set(key, []);
        hooks = mounted.get(key); cursor = 0;
        return expand(node.type(node.props), key);
      }
      return { ...node, children: node.children.map((child, index) => expand(child, `${path}/${index}`)) };
    }
    const tree = expand(renderSlot({ view: 'page', t: key => dictionaries[language][key] }), 'root');
    for (const [key, state] of mounted) if (!active.has(key)) {
      state.forEach(entry => entry?.cleanup?.()); mounted.delete(key);
    }
    effects.splice(0).forEach(callback => callback());
    const visit = node => node?.children ? [node, ...node.children.flatMap(visit)] : [];
    const submit = target => target?.props.onSubmit?.({ preventDefault() {} });
    return Object.fromEntries(tree.children.filter(node => node?.type === 'section').map(group => {
      const all = visit(group);
      const toggle = all.find(node => node.props?.role === 'switch');
      const label = all.find(node => node.type === 'label' && node.props.htmlFor === toggle.props.id);
      const [form, keyPanel] = all.filter(node => node.type === 'form');
      const footer = all.find(node => node.props?.className === 'dsh-intake-footer');
      return [group.props['data-tool'], {
        group, toggle, label, summary: all.find(node => node.type === 'summary'),
        save: footer?.children[1], error: footer?.children[0], submit: () => submit(form),
        provider: all.find(node => node.type === 'select'), base: all.find(node => node.type === 'input' && node.props.type === 'text'),
        secret: all.find(node => node.type === 'input' && node.props.type === 'password'),
        keyPanel, keyActions: all.find(node => node.props?.className === 'dsh-intake-actions'), submitKey: () => submit(keyPanel),
      }];
    }));
  }
  return { calls, remoteCalls, registration, render, released, update: changes => { snapshot = { ...snapshot, ...changes }; }, dispose: () => disposers.reverse().forEach(fn => fn()) };
}

const type = (widget, value) => widget.props.onChange({ target: { value } });
const button = (panel, index) => panel.keyActions.children[index];
const tick = () => new Promise(resolve => setTimeout(resolve, 5));
async function keyReady(rig, kind) {
  for (let i = 0; i < 40; i++) {
    const panel = rig.render()[kind];
    if (panel?.secret && !panel.secret.props.disabled) return panel;
    await tick();
  }
  assert.fail(`credential status for ${kind} did not become ready`);
}

test('two compact locale-aware groups default enabled and address summaries identify the tool', () => {
  const rig = fixture();
  const { audio, document } = rig.render();
  assert.equal(rig.registration.key, 'dsh-intake');
  assert.equal(rig.registration.locale, 'settings.intake');
  assert.deepEqual([audio.label.children[0], document.label.children[0]], ['音频转写', '文档读取']);
  assert.equal(fixture({ language: 'en' }).render().document.label.children[0], 'Document reading');
  for (const panel of [audio, document]) {
    assert.equal(panel.toggle.props['aria-checked'], true);
    assert.equal(panel.summary.props['aria-labelledby'].split(' ')[0], panel.label.props.id);
    assert.equal(panel.summary.children[1].children[0], 'https://api.deepseek.com');
    assert.equal(panel.provider.props.value, 'inherit');
    assert.equal(panel.save, undefined);
  }
  assert.notEqual(audio.toggle.props.id, document.toggle.props.id);
  rig.dispose();
  assert.deepEqual(rig.released, ['panel', 'locale']);
});

test('each tool independently commits its switch and address, with revision fencing', async () => {
  const rig = fixture();
  rig.render().document.toggle.props.onClick();
  type(rig.render().audio.provider, 'custom');
  type(rig.render().audio.base, ' HTTPS://example.com/api/ ');
  rig.render().audio.toggle.props.onClick();
  await rig.render().audio.submit();
  assert.deepEqual(rig.calls, [{ revision: 4, ops: [
    { op: 'set', path: ['audioEnabled'], value: false },
    { op: 'set', path: ['audioApiBaseUrl'], value: 'https://example.com/api' },
  ] }]);
  assert.equal(rig.render().document.provider.props.value, 'inherit');
  await rig.render().document.submit();
  assert.deepEqual(rig.calls[1], { revision: 4, ops: [{ op: 'set', path: ['documentEnabled'], value: false }] });
});

test('explicit official overrides inherited custom; reverting to inherit writes an empty override', async () => {
  const rig = fixture({ value: { apiBaseUrl: 'https://legacy.example/api/' } });
  const inherited = await keyReady(rig, 'audio');
  assert.equal(inherited.summary.children[1].children[0], 'https://legacy.example/api');
  type(inherited.provider, 'official');
  assert.equal(rig.render().audio.secret, undefined);
  await rig.render().audio.submit();
  assert.deepEqual(rig.calls[0].ops, [{ op: 'set', path: ['audioApiBaseUrl'], value: 'https://api.deepseek.com' }]);
  assert.equal(rig.render().document.summary.children[1].children[0], 'https://legacy.example/api');
  type(rig.render().audio.provider, 'inherit');
  await rig.render().audio.submit();
  assert.deepEqual(rig.calls[1].ops, [{ op: 'set', path: ['audioApiBaseUrl'], value: '' }]);
});

test('invalid address drafts block only that group; canceled drafts cannot override external changes', async () => {
  const rig = fixture();
  type(rig.render().audio.provider, 'custom');
  for (const bad of ['http://example.com', 'https://@example.com', 'https://example.com?', 'https://example.com#', 'https://example.com/anthropic/v1', 'https:\\\\example.com']) {
    type(rig.render().audio.base, bad);
    const panel = rig.render().audio;
    assert.equal(panel.base.props['aria-invalid'], true, bad);
    assert.equal(panel.save.props.disabled, true, bad);
    await panel.submit();
  }
  assert.deepEqual(rig.calls, []);
  rig.render().document.toggle.props.onClick();
  await rig.render().document.submit();
  assert.deepEqual(rig.calls[0].ops, [{ op: 'set', path: ['documentEnabled'], value: false }]);
  type(rig.render().audio.provider, 'inherit');
  assert.equal(rig.render().audio.save, undefined);
  rig.update({ value: { audioApiBaseUrl: 'https://changed.example' } });
  assert.equal(rig.render().audio.provider.props.value, 'custom');
  assert.equal(rig.render().audio.base.props.value, 'https://changed.example');
  assert.equal(rig.render().audio.save, undefined);
});

test('an address draft that converges with another writer does not reappear on a later update', () => {
  const rig = fixture();
  type(rig.render().audio.provider, 'custom');
  type(rig.render().audio.base, 'https://same.example');
  rig.update({ value: { audioApiBaseUrl: 'https://same.example' }, revision: 5 });
  assert.equal(rig.render().audio.save, undefined);
  rig.update({ value: { audioApiBaseUrl: 'https://later.example' }, revision: 6 });
  const audio = rig.render().audio;
  assert.equal(audio.base.props.value, 'https://later.example');
  assert.equal(audio.save, undefined);
});

test('legacy custom keys are inherited only without an explicit override and only for that address', async () => {
  const legacy = 'https://example.com/api';
  const legacyRef = credentialRefFor(legacy);
  const audioRef = credentialRefFor(legacy, 'audio');
  const docRef = credentialRefFor(legacy, 'document');
  assert.equal(audioRef, 'DSH_INTAKE_AUDIO_CUSTOM_37C82AD45A5353188D3B3DBFED2E808B_API_KEY');
  const rig = fixture({ value: { apiBaseUrl: legacy + '/', documentApiBaseUrl: legacy }, describe: refs => ({ ok: true,
    value: Object.fromEntries(refs.map(ref => [ref, { configured: ref === legacyRef, writable: true, source: 'file', masked: 'not rendered' }])) }) });
  const audio = await keyReady(rig, 'audio');
  const document = await keyReady(rig, 'document');
  assert.match(JSON.stringify(audio.keyPanel), /沿用旧版听读密钥/);
  assert.match(JSON.stringify(document.keyPanel), /未配置密钥/);
  assert.equal(button(audio, 1), null);
  assert.deepEqual(rig.remoteCalls.filter(call => call[0] === 'describe').map(call => call[1]).sort(), [[audioRef, legacyRef], [docRef]].sort());
  assert.doesNotMatch(JSON.stringify(audio.keyPanel), /not rendered/);
  type(audio.secret, 'test-audio'); await rig.render().audio.submitKey();
  type(document.secret, 'test-document'); await rig.render().document.submitKey();
  assert.deepEqual(rig.remoteCalls.filter(call => call[0] === 'set'), [['set', audioRef, 'test-audio'], ['set', docRef, 'test-document']]);
});

test('official shared fallback never exposes or removes a shared key; only own keys are writable', async () => {
  const own = 'DSH_INTAKE_AUDIO_OFFICIAL_API_KEY';
  let ownConfigured = false;
  const rig = fixture({ describe: refs => ({ ok: true, value: Object.fromEntries(refs.map(ref => [ref,
    { configured: ref === 'DEEPSEEK_API_KEY' || (ref === own && ownConfigured), source: 'file', writable: true }])) }),
    set: () => { ownConfigured = true; return { ok: true }; }, unset: () => { ownConfigured = false; return { ok: true }; } });
  let panel = await keyReady(rig, 'audio');
  assert.match(JSON.stringify(panel.keyPanel), /使用共享的 DeepSeek 密钥/);
  assert.equal(button(panel, 1), null);
  assert.equal(panel.secret.props.type, 'password');
  type(panel.secret, 'official-test'); await rig.render().audio.submitKey();
  panel = await keyReady(rig, 'audio');
  assert.equal(panel.secret.props.value, '');
  assert.match(JSON.stringify(panel.keyPanel), /已配置工具专用密钥/);
  await button(panel, 1).props.onClick();
  assert.deepEqual(rig.remoteCalls.filter(call => call[0] !== 'describe'), [['set', own, 'official-test'], ['unset', own]]);
  assert.match(JSON.stringify((await keyReady(rig, 'audio')).keyPanel), /使用共享的 DeepSeek 密钥/);
});

test('pending credential saves block address edits in that tool only; stale destination transitions cannot write', async () => {
  let finish;
  const rig = fixture({ set: () => new Promise(resolve => { finish = resolve; }) });
  type((await keyReady(rig, 'audio')).secret, 'test-key');
  const pending = rig.render().audio.submitKey();
  assert.equal(rig.render().audio.provider.props.disabled, true);
  assert.equal(rig.render().document.provider.props.disabled, false);
  type(rig.render().audio.provider, 'custom');
  assert.equal(rig.render().audio.provider.props.value, 'inherit');
  finish({ ok: false, error: { message: 'should not render' } }); await pending;
  const settled = await keyReady(rig, 'audio');
  assert.equal(settled.secret.props.value, '');
  assert.doesNotMatch(JSON.stringify(settled.keyPanel), /should not render|test-key/);
  type(settled.secret, 'stale');
  const old = rig.render().audio;
  rig.update({ value: { audioApiBaseUrl: 'https://other.example' } });
  await old.submitKey();
  assert.equal(rig.remoteCalls.filter(call => call[0] === 'set').length, 1);
});

test('settings save failure retains the draft for a revision-fenced retry; read-only and loading do not write', async () => {
  const rig = fixture({ commit: (_, update) => { update({ revision: 5 }); return false; } });
  rig.render().audio.toggle.props.onClick();
  await rig.render().audio.submit();
  assert.match(rig.render().audio.error.children[0], /保存失败/);
  await rig.render().audio.submit();
  assert.equal(rig.calls[1].revision, 5);
  const readonly = fixture({ writable: false });
  readonly.render().audio.toggle.props.onClick();
  await readonly.render().audio.submit();
  assert.deepEqual(readonly.calls, []);
  assert.deepEqual(fixture({ status:'loading' }).render(), {});
});
