window.__ModuleLoader__.load({
  id: 'dsh-intake',
  factory(require) {
    const React = require('react');
    // Switch and save styling adapted from DeepSeek's MIT-licensed DSH 0.2.2-rc.5 UI primitives.
    const css = `
      .dsh-intake-form { display:flex; flex-direction:column; }
      .dsh-intake-footer { display:flex; align-items:center; gap:8px; padding-top:16px; }
      .dsh-intake-notice,.dsh-intake-failed { margin:0 0 12px; font-size:12px; line-height:1.5; color:var(--dsw-alias-label-tertiary); }
      .dsh-intake-failed { flex:1; min-width:0; margin:0; color:var(--dsw-alias-label-error); }
      .dsh-intake-group + .dsh-intake-group { margin-top:12px; padding-top:12px; border-top:1px solid var(--dsw-alias-border-l3); }
      .dsh-intake-details { margin-top:4px; }
      .dsh-intake-summary { min-height:36px; align-content:center; cursor:pointer; color:var(--dsw-alias-label-primary); }
      .dsh-intake-address { margin-inline-start:8px; color:var(--dsw-alias-label-tertiary); overflow-wrap:anywhere; font-size:12px; }
      .dsh-intake-endpoint { margin-top:12px; }
      .dsh-intake-input { box-sizing:border-box; display:block; width:100%; min-height:36px; margin-top:8px; padding:6px 12px; border:1px solid var(--dsw-alias-border-l3); border-radius:var(--dsw-radius-md); background:var(--dsw-alias-bg-layer-3); color:var(--dsw-alias-label-primary); font:inherit; }
      .dsh-intake-input[aria-invalid='true'] { border-color:var(--dsw-alias-label-error); }
      .dsh-intake-input:focus-visible { outline:2px solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary)); outline-offset:2px; }
      .dsh-intake-actions { display:flex; flex-wrap:wrap; gap:8px; margin-top:12px; }
      .dsh-intake-secondary { background:transparent !important; color:var(--dsw-alias-label-primary) !important; border-color:var(--dsw-alias-border-l3) !important; }
      .dsh-intake-save { appearance:none; border:1px solid transparent; border-radius:var(--dsw-radius-md); padding:5px 14px; font:inherit; font-size:13px; line-height:1.5; cursor:pointer; background:var(--dsw-alias-label-primary); color:var(--dsw-alias-bg-layer-3); }
      .dsh-intake-save:disabled { opacity:.4; cursor:default; }
      .dsh-intake-switch { box-sizing:border-box; flex:none; display:grid; place-items:center; width:44px; height:36px; padding:0; border:0; background:transparent; cursor:pointer; }
      .dsh-intake-track { box-sizing:border-box; display:block; width:36px; height:20px; padding:2px; border-radius:999px; corner-shape:round; background:var(--dsw-alias-border-l3); }
      .dsh-intake-switch[aria-checked='true'] .dsh-intake-track { background:var(--dsw-alias-brand-primary); }
      .dsh-intake-switch:disabled { opacity:.5; cursor:default; }
      .dsh-intake-save:focus-visible,.dsh-intake-switch:focus-visible { outline:var(--dsw-focus-ring-width,2px) solid var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary)); outline-offset:2px; }
      .dsh-intake-thumb { display:block; width:16px; height:16px; border-radius:50%; corner-shape:round; background:var(--dsw-alias-switch-thumb); transition:transform 120ms ease; }
      .dsh-intake-switch[aria-checked='true'] .dsh-intake-thumb { background:var(--dsw-alias-label-primary-foreground); transform:translateX(16px); }
      @media (prefers-reduced-motion: reduce) { .dsh-intake-thumb { transition:none; } }
    `;
    const h = React.createElement;
    const namespace = 'dsh-intake';
    const locale = 'settings.intake';
    const tools = [
      { kind: 'audio', enabled: 'audioEnabled', address: 'audioApiBaseUrl' },
      { kind: 'document', enabled: 'documentEnabled', address: 'documentApiBaseUrl' },
    ];
    const OFFICIAL = 'https://api.deepseek.com';
    const SHARED_REF = 'DEEPSEEK_API_KEY';
    const hasAddress = value => value != null && (typeof value !== 'string' || value.trim() !== '');
    const connection = (value, tool) => {
      const explicit = hasAddress(value?.[tool.address]);
      const raw = explicit ? value?.[tool.address] : value?.apiBaseUrl;
      return { explicit, base: hasAddress(raw) ? normalizeBase(raw) : OFFICIAL, raw };
    };
    function normalizeBase(input = OFFICIAL) {
      if (typeof input !== 'string') return null;
      const text = input.trim() || OFFICIAL;
      if (!/^https?:\/\/[^/]/i.test(text) || /[\s\\?#\x00-\x1f\x7f]/.test(text) || text.split('/')[2].includes('@')) return null;
      try {
        const url = new URL(text);
        const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
        if ((url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) || url.username || url.password) return null;
        const path = url.pathname.replace(/\/+$/, '');
        if (/\/(?:anthropic(?:\/v1)?|v1|files|(?:v1\/)?(?:chat\/completions|messages|tools\/(?:asr|ocr)))$/i.test(path)) return null;
        return url.origin + path;
      } catch { return null; }
    }
    async function keyRefs(base, tool, explicit) {
      const slot = base === OFFICIAL ? 'OFFICIAL' : `CUSTOM_${Array.from(new Uint8Array(
        await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base)), 0, 16,
      ), byte => byte.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
      return {
        own: `DSH_INTAKE_${tool.kind.toUpperCase()}_${slot}_API_KEY`,
        ...(!explicit && { legacy: `DSH_INTAKE_${slot}_API_KEY` }),
        ...(base === OFFICIAL && { shared: SHARED_REF }),
      };
    }
    const en = {
      audioEnabled: 'Audio transcription',
      audioEnabledHint: 'Let the model transcribe audio files.',
      documentEnabled: 'Document reading',
      documentEnabledHint: 'Let the model extract text or answer questions about text and images.',
      loading: 'Loading settings…',
      unavailable: 'The plug-in settings are not available.',
      readOnly: 'These settings are read-only.',
      saveFailed: 'Could not save. Your changes are still here; try again.',
      save: 'Save',
      saving: 'Saving…',
    };
    const zh = {
      audioEnabled: '音频转写',
      audioEnabledHint: '允许模型转写音频文件。',
      documentEnabled: '文档读取',
      documentEnabledHint: '允许模型提取文字或结合图文回答问题。',
      loading: '正在读取设置…',
      unavailable: '暂时无法读取此插件的设置。',
      readOnly: '这些设置为只读。',
      saveFailed: '保存失败，改动仍保留在此处，可以重试。',
      save: '保存',
      saving: '正在保存…',
    };
    Object.assign(en, {
      provider:'API provider', inherit:'Use existing/default address', connection:'API connection', invalidSaved:'Invalid saved address',
      official:'DeepSeek official API', custom:'Custom API address', apiBase:'API base URL',
      invalidBase:'Use an HTTPS base URL without credentials, queries, fragments, or an endpoint like /v1. HTTP is allowed for loopback.',
      officialHint:'Files are sent only when the tool is called.', audioCustom:'Use a trusted DeepSeek ASR gateway. It receives the audio and API key.',
      documentCustom:'Use a trusted DeepSeek document gateway. It receives files and the API key; visual Q&A also sends the question and relevant context.',
      saveFirst:'Save the address before editing its key.', key:'API key', keyHint:'Stored in DSH credentials. Changing the address clears unsaved input.',
      keyPlaceholder:'Enter an API key', keyLoading:'Reading key status…', keyUnavailable:'Could not read key status.',
      keyMissing:'No key configured.', keyConfigured:'Tool-specific key configured.', keyLegacy:'Using the previous Intake key.', keyShared:'Using the shared DeepSeek key.',
      keyReadOnly:'This key is read-only.', keyInvalid:'Use printable ASCII characters only, with no spaces.',
      keySave:'Save key', keyRemove:'Remove saved key', keyRefresh:'Refresh key status',
      keySaved:'Key saved.', keyRemoved:'Tool key removed.', keyFailed:'Could not confirm the key change. Check its status before retrying.',
    });
    Object.assign(zh, {
      provider:'API 提供方', inherit:'沿用默认设置', connection:'API 连接', invalidSaved:'已保存的地址无效',
      official:'DeepSeek 官方 API', custom:'自定义 API 地址', apiBase:'API 基础地址',
      invalidBase:'请填写 HTTPS 基础地址，不含登录信息、查询参数、片段或 /v1 等接口后缀。本机回环可使用 HTTP。',
      officialHint:'仅在调用工具时发送文件。', audioCustom:'请使用可信且兼容 DeepSeek ASR 的网关，音频和密钥会发送至该地址。',
      documentCustom:'请使用可信且兼容 DeepSeek 文档接口的网关。文件和密钥会发送至该地址，图文问答还会发送问题及相关上下文。',
      saveFirst:'请先保存地址，再编辑密钥。', key:'API Key', keyHint:'密钥存入 DSH 凭据。更改地址会清除未保存的输入。',
      keyPlaceholder:'输入 API Key', keyLoading:'正在读取密钥状态…', keyUnavailable:'暂时无法读取密钥状态。',
      keyMissing:'未配置密钥。', keyConfigured:'已配置工具专用密钥。', keyLegacy:'正在沿用旧版听读密钥。', keyShared:'正在使用共享的 DeepSeek 密钥。',
      keyReadOnly:'此密钥为只读。', keyInvalid:'只可使用不含空格的可打印 ASCII 字符。',
      keySave:'保存密钥', keyRemove:'移除已保存的密钥', keyRefresh:'刷新密钥状态',
      keySaved:'密钥已保存。', keyRemoved:'已移除工具专用密钥。', keyFailed:'无法确认密钥是否已更改，请检查状态后重试。',
    });
    const row = { display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, minHeight: 36 };
    const title = { fontSize: 14, fontWeight: 500, lineHeight: '20px', color: 'var(--dsw-alias-label-primary)' };
    const hint = { margin: '4px 0 0', fontSize: 12, lineHeight: 1.5, color: 'var(--dsw-alias-label-tertiary)' };

    function KeyCard({ base, tool, explicit, credentials, disabled, canWrite, t, id, lockKey }) {
      const [view, setView] = React.useState({ status: 'loading' });
      const [secret, setSecret] = React.useState('');
      const [message, setMessage] = React.useState(null);
      const [saving, setSaving] = React.useState(false);
      const busy = React.useRef(false);
      const [revision, refresh] = React.useState(0);
      React.useEffect(() => credentials.subscribe(() => refresh(n => n + 1)), [credentials]);
      React.useEffect(() => {
        let cancelled = false;
        (async () => {
          try {
            const refs = await keyRefs(base, tool, explicit);
            const reply = await credentials.describe(Object.values(refs));
            if (!reply?.ok || !reply.value?.[refs.own]) throw new Error();
            if (!cancelled) setView({ status: 'ready', ref: refs.own, own: reply.value[refs.own],
              legacy: refs.legacy && reply.value[refs.legacy], shared: refs.shared && reply.value[refs.shared] });
          } catch {
            if (!cancelled) setView({ status: 'error' });
          }
        })();
        return () => { cancelled = true; };
      }, [base, tool, explicit, credentials, revision]);
      const token = secret.trim();
      const invalid = Boolean(token && /[^\x21-\x7e]/.test(token));
      const ready = view.status === 'ready';
      const editable = !disabled && ready && view.own.writable && !saving;
      const stored = ready && view.own.configured && view.own.source === 'file';
      async function write(remove) {
        if (busy.current || !editable || !canWrite(base) || (remove ? !stored || Boolean(secret) : !token || invalid)) return;
        busy.current = true;
        lockKey(true);
        setSaving(true);
        setMessage(null);
        try {
          const result = remove ? await credentials.unset(view.ref) : await credentials.set(view.ref, token);
          setMessage(result?.ok ? (remove ? 'keyRemoved' : 'keySaved') : 'keyFailed');
        } catch { setMessage('keyFailed'); }
        finally {
          setSecret('');
          setView({ status: 'loading' });
          refresh(n => n + 1);
          setSaving(false);
          busy.current = false;
          lockKey(false);
        }
      }
      const status = ready ? (view.own.configured ? 'keyConfigured' : view.legacy?.configured ? 'keyLegacy' : view.shared?.configured ? 'keyShared' : 'keyMissing') : view.status === 'error' ? 'keyUnavailable' : 'keyLoading';
      const secondary = 'dsh-intake-save dsh-intake-secondary';
      return h('form', { className: 'dsh-intake-endpoint', onSubmit: event => { event.preventDefault(); return write(false); } },
        h('label', { htmlFor: `${id}-key`, style: title }, t('key')),
        h('input', { id: `${id}-key`, className: 'dsh-intake-input', type: 'password', value: secret, placeholder: t('keyPlaceholder'),
          autoComplete: 'new-password', autoCapitalize: 'none', spellCheck: false, disabled: !editable,
          'aria-describedby': `${id}-key-hint ${id}-key-status${invalid ? ` ${id}-key-error` : ''}`, 'aria-invalid': invalid || undefined,
          onChange: event => { setSecret(event.target.value); setMessage(null); } }),
        h('p', { id: `${id}-key-hint`, style: hint }, t('keyHint')),
        h('p', { id: `${id}-key-status`, role: 'status', style: hint }, t(status), ready && !view.own.writable ? ` ${t('keyReadOnly')}` : null),
        invalid ? h('p', { id: `${id}-key-error`, className: 'dsh-intake-failed' }, t('keyInvalid')) : null,
        message ? h('p', { role: 'status', style: hint, className: message === 'keyFailed' ? 'dsh-intake-failed' : undefined }, t(message)) : null,
        h('div', { className: 'dsh-intake-actions' },
          h('button', { type: 'submit', className: secondary, disabled: !editable || !token || invalid }, t(saving ? 'saving' : 'keySave')),
          stored ? h('button', { type: 'button', className: secondary, disabled: !editable || Boolean(secret), onClick: () => write(true) }, t('keyRemove')) : null,
          view.status === 'error' ? h('button', { type: 'button', className: secondary, onClick: () => { setView({ status: 'loading' }); refresh(n => n + 1); } }, t('keyRefresh')) : null,
        ),
      );
    }

    function ToolGroup({ tool, snapshot, form, credentials, t }) {
      const id = React.useId();
      const [draft, setDraft] = React.useState(null);
      const [saving, setSaving] = React.useState(false);
      const [failed, setFailed] = React.useState(false);
      const inFlight = React.useRef(false);
      const [keyBusy, setKeyBusy] = React.useState(false);
      const keyInFlight = React.useRef(false);
      const lockKey = value => { keyInFlight.current = value; setKeyBusy(value); };
      const writable = snapshot.writable;
      const saved = connection(snapshot.value, tool);
      const savedMode = !saved.explicit ? 'inherit' : saved.base === OFFICIAL ? 'official' : 'custom';
      const savedText = saved.base ?? (typeof saved.raw === 'string' ? saved.raw : '');
      const savedEnabled = snapshot.value?.[tool.enabled] !== false;
      const mode = draft?.address?.mode ?? savedMode;
      const baseText = draft?.address?.text ?? (mode === 'custom' ? savedText : '');
      const nextBase = mode === 'inherit' ? '' : mode === 'official' ? OFFICIAL : baseText.trim() && normalizeBase(baseText);
      const invalidBase = mode === 'custom' && (!nextBase || nextBase === OFFICIAL);
      const addressDirty = Boolean(draft?.address && (mode !== savedMode || (mode === 'custom' && nextBase !== saved.base)));
      const enabled = draft?.enabled ?? savedEnabled;
      const dirty = enabled !== savedEnabled || addressDirty;
      const invalidDraft = addressDirty && invalidBase;
      const draftDestination = mode === 'inherit' ? connection({ apiBaseUrl: snapshot.value?.apiBaseUrl }, tool).base : nextBase;
      const customDestination = mode === 'custom' || (draftDestination && draftDestination !== OFFICIAL);
      const guarded = !writable || saving || keyBusy;
      React.useEffect(() => {
        if (!draft || saving) return;
        const address = addressDirty ? draft.address : undefined;
        const nextEnabled = draft.enabled !== savedEnabled ? draft.enabled : undefined;
        if (address === draft.address && nextEnabled === draft.enabled) return;
        setDraft(current => current !== draft ? current : address || nextEnabled !== undefined
          ? { ...draft, address, enabled: nextEnabled } : null);
      }, [draft, addressDirty, savedEnabled, saving]);
      function editAddress(mode, text) {
        if (!writable || inFlight.current || keyInFlight.current) return;
        const next = mode === 'custom' && text.trim() && normalizeBase(text);
        const address = mode === savedMode && (mode !== 'custom' || (next && next === saved.base)) ? undefined : { mode, text };
        setFailed(false);
        setDraft(previous => address || previous?.enabled !== undefined
          ? { enabled: previous?.enabled, address, revision: previous?.revision ?? snapshot.revision } : null);
      }
      function editEnabled() {
        if (!writable || inFlight.current || keyInFlight.current) return;
        const next = !enabled;
        setFailed(false);
        setDraft(previous => next !== savedEnabled || previous?.address
          ? { address: previous?.address, enabled: next === savedEnabled ? undefined : next, revision: previous?.revision ?? snapshot.revision } : null);
      }
      async function save(event) {
        event.preventDefault();
        if (!dirty || invalidDraft || !writable || inFlight.current || keyInFlight.current) return;
        const ops = [];
        if (enabled !== savedEnabled) ops.push({ op: 'set', path: [tool.enabled], value: enabled });
        if (addressDirty) ops.push({ op: 'set', path: [tool.address], value: nextBase });
        inFlight.current = true;
        setSaving(true);
        setFailed(false);
        try {
          if (await form.mutate(ops, draft.revision)) { setDraft(null); return; }
        } catch { /* Read the latest host revision before a deliberate retry. */ }
        finally { inFlight.current = false; setSaving(false); }
        setDraft(previous => previous && { ...previous, revision: form.getSnapshot().revision });
        setFailed(true);
      }
      const sectionTitle = `${id}-title`;
      const groupFormId = `${id}-settings`;
      return h('section', { className: 'dsh-intake-group', 'aria-labelledby': sectionTitle, 'data-tool': tool.kind },
        h('div', { style: row },
          h('label', { htmlFor: `${id}-switch`, id: sectionTitle, style: title }, t(tool.enabled)),
          h('button', { id: `${id}-switch`, className: 'dsh-intake-switch', type: 'button', role: 'switch',
            'aria-checked': enabled, 'aria-describedby': `${id}-hint`, disabled: guarded, onClick: editEnabled },
          h('span', { className: 'dsh-intake-track', 'aria-hidden': true }, h('span', { className: 'dsh-intake-thumb' }))),
        ),
        h('p', { id: `${id}-hint`, style: hint }, t(`${tool.enabled}Hint`)),
        h('details', { className: 'dsh-intake-details' },
          h('summary', { className: 'dsh-intake-summary', 'aria-labelledby': `${sectionTitle} ${id}-connection`, 'aria-describedby': `${id}-saved` },
            h('span', { id: `${id}-connection` }, t('connection')),
            h('span', { id: `${id}-saved`, className: 'dsh-intake-address' }, saved.base ?? t('invalidSaved'))),
          h('form', { id: groupFormId, className: 'dsh-intake-form', onSubmit: save },
            h('label', { htmlFor: `${id}-provider`, style: title }, t('provider')),
            h('select', { id: `${id}-provider`, className: 'dsh-intake-input', value: mode, disabled: guarded,
              'aria-describedby': `${id}-provider-hint`, onChange: event => editAddress(event.target.value, baseText) },
              ...['inherit', 'official', 'custom'].map(option => h('option', { key: option, value: option }, t(option)))),
            h('p', { id: `${id}-provider-hint`, style: hint }, t(customDestination ? `${tool.kind}Custom` : 'officialHint')),
            mode === 'custom' ? h('div', { className: 'dsh-intake-endpoint' },
              h('label', { htmlFor: `${id}-base`, style: title }, t('apiBase')),
              h('input', { id: `${id}-base`, className: 'dsh-intake-input', type: 'text', inputMode: 'url', value: baseText,
                placeholder: 'https://gateway.example.com', autoComplete: 'off', autoCapitalize: 'none', spellCheck: false,
                disabled: guarded, 'aria-invalid': invalidBase || undefined,
                'aria-describedby': invalidBase ? `${id}-base-error` : undefined,
                onChange: event => editAddress('custom', event.target.value) }),
              invalidBase ? h('p', { id: `${id}-base-error`, style: hint }, t('invalidBase')) : null,
            ) : null,
          ),
          addressDirty ? h('p', { className: 'dsh-intake-endpoint', role: 'status' }, t('saveFirst'))
            : saved.base ? h(KeyCard, { key: `${saved.explicit}:${saved.base}`, base: saved.base, tool, explicit: saved.explicit,
              credentials, disabled: guarded, t, id, lockKey,
              canWrite: base => {
                const fresh = form.getSnapshot();
                const actual = connection(fresh.value, tool);
                return !inFlight.current && fresh.status === 'ready' && fresh.writable && actual.base === base && actual.explicit === saved.explicit;
              } }) : null,
        ),
        writable && (dirty || saving || failed) ? h('div', { className: 'dsh-intake-footer' },
          failed ? h('p', { className: 'dsh-intake-failed', role: 'status' }, t('saveFailed')) : null,
          h('button', { type: 'submit', form: groupFormId, className: 'dsh-intake-save', disabled: !dirty || invalidDraft || guarded }, t(saving ? 'saving' : 'save')),
        ) : null,
      );
    }

    function SettingsCard({ form, credentials, t }) {
      const snapshot = React.useSyncExternalStore(form.subscribe, form.getSnapshot);
      if (snapshot.status !== 'ready') return h(React.Fragment, null, h('style', null, css),
        h('p', { className: 'dsh-intake-notice', role: 'status' }, t(snapshot.status === 'loading' ? 'loading' : 'unavailable')));
      return h(React.Fragment, null, h('style', null, css),
        snapshot.writable ? null : h('p', { className: 'dsh-intake-notice', role: 'status' }, t('readOnly')),
        ...tools.map(tool => h(ToolGroup, { key: tool.kind, tool, snapshot, form, credentials, t })),
      );
    }

    // DSH 0.3 needs dotted keys; 0.4 also accepts them on unversioned builds.
    const version = window.__DSH_BOOT__?.release?.version;
    const legacy = !version || /^v?0\.3\./.test(version);
    return {
      inject: ['slots', 'locale', 'configForms', 'remote', legacy ? 'remote.credentials' : 'remote:credentials'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(locale, { en, zh }), 'dsh-intake: settings locale');
        const scope = ctx.configForms.get(namespace);
        const form = {
          subscribe: (listener) => scope.subscribe(listener),
          getSnapshot: () => scope.getSnapshot(),
          mutate: (ops, revision) => scope.mutate(ops, revision),
        };
        const credentials = {
          describe: refs => ctx.remote.credentials.describe(refs),
          set: (ref, value) => ctx.remote.credentials.set(ref, value),
          unset: ref => ctx.remote.credentials.unset(ref),
          subscribe(listener) {
            const update = ctx.remote.$on('credentials/reference-updated', listener);
            const reset = ctx.on('connection/reset', listener);
            return () => { update(); reset(); };
          },
        };
        const slot = 'plugins.bundle.config';
        ctx.effect(() => ctx.slots.inject(slot, () => ctx.slots.register({
          name: slot,
          id: namespace,
          key: namespace,
          locale,
        }, (props) => h(SettingsCard, { form, credentials, t: props.t }))), 'dsh-intake: settings panel');
      },
    };
  },
});
