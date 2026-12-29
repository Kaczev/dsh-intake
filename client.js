window.__ModuleLoader__.load({
  id: 'dsh-intake',
  factory(require) {
    /* INTAKE_SHARED */
    return createClient(require('react'));

    function createClient(React) {
      const h = React.createElement;
      const namespace = 'dsh-intake', locale = 'settings.intake';
      const recognitionRoles = ['ocr', 'doc'];
      const roles = [...recognitionRoles, 'asr'];
      const css = `
        .dsh-intake { container-type:inline-size; color:var(--dsw-alias-label-primary); font-size:14px; line-height:1.5; }
        .dsh-intake * { box-sizing:border-box; min-width:0; }
        .dsh-intake .di-bar,.dsh-intake .di-wrap { display:flex; align-items:center; flex-wrap:wrap; gap:6px 12px; }
        .dsh-intake .di-bar { min-height:34px; margin:10px 0 4px; }
        .dsh-intake .di-end { margin-inline-start:auto; }
        .dsh-intake strong { font-size:14px; font-weight:600; }
        .dsh-intake small,.dsh-intake .di-note { font-size:12px; color:var(--dsw-alias-label-secondary); overflow-wrap:anywhere; }
        .dsh-intake .di-error { color:var(--dsw-alias-state-error-primary); font-size:13px; overflow-wrap:anywhere; }
        .dsh-intake .di-row { display:grid; grid-template-columns:minmax(90px,23%) minmax(0,1fr); gap:10px; min-height:40px; align-items:center; }
        .dsh-intake .di-provider { display:grid; grid-template-columns:minmax(0,1fr) auto; gap:10px; align-items:center; min-height:43px; border-top:1px solid var(--dsw-alias-border-l1); padding:5px 0; overflow-wrap:anywhere; }
        .dsh-intake .di-provider small { margin-inline-start:10px; }
        .dsh-intake button,.dsh-intake input,.dsh-intake select { font:inherit; color:inherit; }
        .dsh-intake button,.dsh-intake summary,.dsh-intake select,.dsh-intake input[type=checkbox] { cursor:pointer; }
        .dsh-intake button { font-size:13px; color:var(--dsw-alias-brand-primary); background:transparent; border:0; padding:5px 7px; border-radius:6px; }
        .dsh-intake button:hover:not(:disabled) { background:var(--dsw-alias-bg-layer-2); }
        .dsh-intake .di-hint { cursor:help; border-bottom:1px dotted var(--dsw-alias-label-secondary); padding:0; color:inherit; border-radius:0; justify-self:start; text-align:start; font-size:inherit; }
        .dsh-intake .di-tip { position:fixed; inset:auto; margin:0; width:max-content; max-width:min(280px,90vw); padding:8px 11px; border:1px solid var(--dsw-alias-border-l2); border-radius:8px; pointer-events:none; font:inherit; font-size:13px; background:var(--dsw-alias-bg-overlay); color:var(--dsw-alias-label-primary); overflow-wrap:anywhere; }
        @supports not selector(:popover-open) { .dsh-intake .di-tip { display:none; } }
        .dsh-intake .di-primary,.dsh-intake .di-primary:hover:not(:disabled) { background:var(--dsw-alias-label-primary); color:var(--dsw-alias-bg-layer-1); padding-inline:16px; }
        .dsh-intake :disabled { opacity:.5; cursor:default; }
        .dsh-intake :focus-visible { outline:2px solid var(--dsw-alias-brand-primary); outline-offset:2px; }
        .dsh-intake .di-control { display:block; background:var(--dsw-alias-bg-layer-2); border:1px solid var(--dsw-alias-border-l2); border-radius:7px; padding:5px 8px; font-size:13px; width:100%; min-height:32px; text-overflow:ellipsis; }
        .dsh-intake .di-control[aria-invalid=true] { border-color:var(--dsw-alias-state-error-primary); }
        .dsh-intake .di-choice { display:flex; gap:5px; align-items:center; min-height:30px; font-size:13px; overflow-wrap:anywhere; }
        .dsh-intake input[type=checkbox] { accent-color:var(--dsw-alias-brand-primary); width:15px; height:15px; margin:0; flex:none; }
        .dsh-intake details { margin-top:8px; }
        .dsh-intake summary { display:list-item; padding:7px 0; font-weight:500; }
        .dsh-intake .di-preview { margin:0; font:13px/1.6 system-ui,sans-serif; padding:10px 12px; white-space:pre-wrap; overflow-wrap:anywhere; background:var(--dsw-alias-bg-layer-2); border-radius:8px; }
        .dsh-intake dialog { color:inherit; background:var(--dsw-alias-bg-layer-1); border:1px solid var(--dsw-alias-border-l2); border-radius:12px; width:min(572px,96vw); max-height:92dvh; margin:auto; padding:16px; overflow:auto; }
        .dsh-intake .di-shortcut { max-width:58%; margin-inline-start:auto; }
        .dsh-intake dialog::backdrop { background:color-mix(in srgb,var(--dsw-alias-label-primary) 25%,transparent); }
        .dsh-intake fieldset { margin:8px 0 0; border:0; padding:0; }
        .dsh-intake legend { padding:0; font-weight:500; }
        .dsh-intake footer { padding-top:10px; border-top:1px solid var(--dsw-alias-border-l1); }
        @container (max-width:420px) {
          .dsh-intake .di-provider small { display:block; margin:2px 0 0; }
          .dsh-intake .di-row { grid-template-columns:minmax(78px,29%) minmax(0,1fr); gap:6px; }
          .dsh-intake dialog { padding:12px; }
        }
      `;
      const zh = {
        recognition:'文档识别', ocr:'图片', doc:'文档', asr:'语音转写', byType:'按文件类型',
        recognitionTip:'为图片和文档选择识别服务。不支持的类型会关闭。也可在高级设置中分别选择。',
        asrTip:'将音频中的语音转写为文字。', upload:'文件会上传到所选服务，可能产生费用。',
        keepImages:'保留插图', keepImagesTip:'按服务返回的图片或位置保留插图。未提供相关信息时只保留文字。',
        keepPages:'保留页码', keepPagesTip:'为分页识别结果添加页码标记。',
        loading:'正在读取设置…', unavailable:'暂时无法读取设置。', readOnly:'这些设置为只读。', invalid:'配置格式有误，请检查听读的 setup 配置。',
        defaults:'默认服务', off:'关闭', allOff:'全部关闭', active:'项可用', providers:'服务商', add:'添加服务', edit:'编辑', editTitle:'编辑服务',
        save:'保存', saving:'正在保存…', cancel:'取消', remove:'移除服务', removeHint:'移除此服务并关闭对应默认项。已存密钥不会删除。', confirm:'确认移除',
        changed:'设置已在其他位置更改，请取消并重新编辑。', failed:'保存失败，请检查设置后重试。', keyPartial:'密钥已更改，但配置未保存。请核对服务设置。',
        preset:'快捷预设', name:'显示名称', base:'API 地址', protocol:'接口协议', advanced:'高级设置', model:'模型 ID', auth:'鉴权', header:'请求头名称', route:'请求路径',
        modelTip:'使用服务商 API 示例中的 model 值。可以手填，不限于列表中的候选。',
        instruction:'识别指令', instructionTip:'留空只发送文件。通用模型需要指令时，按接口文档填写文字提取要求。',
        stream:'流式接收', sync:'同步返回', sse:'流式返回（SSE）', auto:'自动', resultFormat:'结果格式', layout:'版面标记（PAGE / BLOCK）', plain:'纯文本',
        resultFormatTip:'自动识别版面标记或普通 Markdown。只有返回内容带明确页码与坐标时才按位置裁图。',
        streamTip:'流式接收仍是一次请求，不会提交轮询任务。服务支持时可为长文档开启。',
        accessToken:'Access Token', confirmKey:'确认将待保存的密钥用于上方的新接口', keyReview:'接口已更改，请确认密钥用途或重新输入。',
        noDefault:'未设为默认服务。要立即使用，请勾选对应的文件类型。',
        mismatch:'完整地址与所选协议不匹配。请切换到对应协议，或只填写基础地址。',
        'chat-ocrLabel':'文档识别 · Chat Completions', 'openai-visionLabel':'Chat Completions 识别（旧版）', 'baidu-ocrLabel':'百度通用 OCR', 'baidu-taskLabel':'百度文档解析（异步）', customLabel:'自定义 HTTP',
        'chat-ocrTip':'JSON 的 messages 仅含 user，图片和 PDF 放在 image_url 中。默认只发文件，可选填识别指令；支持同步或 SSE 返回。',
        'openai-visionTip':'旧版图片识别使用固定指令，不支持 PDF。需要仅发送文件时，请选文档识别的 Chat Completions 协议。',
        'baidu-ocrTip':'表单字段 image 传图片的 Base64，读取 words_result 或 page_result。用请求路径指定产品。',
        'baidu-taskTip':'表单提交 file_name 和 file_data，取得 task_id 后 POST 到提交路径加 /query，完成后下载 Markdown。按文档选择 Bearer 或 Access Token。',
        deepseekTip:'图片和文档使用 /v1/tools/ocr，音频使用 /v1/tools/asr。填基础地址即可。',
        mistralTip:'JSON 的 document 字段传文件，读取 pages 中的 Markdown 和插图。', paddleTip:'JSON 传 model、file 和 fileType，读取 layoutParsingResults 中的版面与 Markdown。',
        whisperTip:'使用 multipart 提交 file 和 model，读取文字与可用的分段时间。', customTip:'自定义 POST 请求和结果字段。选填 GET 查询路径以轮询异步任务。',
        encoding:'请求格式', file:'文件字段', text:'结果字段', pollRoute:'查询路径', statusPath:'状态字段', taskPath:'任务 ID 字段', success:'成功状态', failure:'失败状态',
        authNone:'无鉴权', authHeader:'自定义请求头', available:'提供的能力', assign:'设为默认服务', replace:'替换',
        baseTip:'可粘贴完整接口地址或填写基础地址。匹配到已知路径时会预填协议。仅本机回环允许 HTTP。',
        routeTip:'相对于基础地址的接口路径。不要填写密钥。', fileTip:'JSON 支持点分层级；表单和 Multipart 使用原始字段名。',
        textTip:'返回 JSON 中的文字路径，用点号分隔层级。', pollRouteTip:'异步任务查询路径，用 {task_id} 表示任务 ID。留空表示同步返回。',
        key:'API Key', keyTip:'存入 DSH 凭据服务，不写入配置。留空保留当前接口的密钥。',
        keyRemove:'移除已保存的密钥', keyReadOnly:'凭据只读', keyFailed:'无法确认密钥更改，请检查凭据后重试。', keyInvalid:'密钥只能包含不带空格的可打印 ASCII 字符。',
        keyUnavailable:'无法读取凭据状态', keyMissing:'未配置密钥', keyConfigured:'已配置密钥', keyLegacy:'沿用旧版听读密钥', keyShared:'使用共享的 DeepSeek 密钥', retry:'刷新',
        preview:'模型看到的内容', prompt:'系统提示', required:'必填', disabled:'没有可用服务。不注册 intake，也不添加系统提示。',
        invalidService:'请核对名称、能力、地址和高级设置。', duplicate:'显示名称已被使用。', noService:'尚未添加服务。',
        invalidBase:'请填写 HTTPS 基础地址，不含密钥、查询参数或片段。本机回环允许 HTTP，DeepSeek 地址不要加 /v1。',
        invalidRoute:'接口路径需以 / 开头，不含域名、查询参数或片段。', invalidPoll:'查询路径需以 / 开头并包含 {task_id}，请核对任务字段和状态值。',
        invalidHeader:'请使用合法的鉴权请求头名称。', missing:'请填写',
      };
      const en = {
        recognition:'Document OCR', ocr:'Images', doc:'Documents', asr:'Transcription', byType:'By file type',
        recognitionTip:'Choose one service for images and documents. Unsupported types turn off. Set each type separately in Advanced settings.',
        asrTip:'Convert speech in audio files to text.', upload:'Files are uploaded to the selected service and may incur charges.',
        keepImages:'Keep figures', keepImagesTip:'Keep figures when the service returns images or their locations. Otherwise, keep the text only.',
        keepPages:'Keep page numbers', keepPagesTip:'Add page markers to paginated results.',
        loading:'Loading settings…', unavailable:'Settings unavailable.', readOnly:'Settings are read-only.', invalid:'Check the Intake setup configuration for invalid values.',
        defaults:'Default services', off:'Off', allOff:'Turn all off', active:'available', providers:'Providers', add:'Add service', edit:'Edit', editTitle:'Edit service',
        save:'Save', saving:'Saving…', cancel:'Cancel', remove:'Remove service', removeHint:'Remove this service and disable its defaults. Stored keys are not deleted.', confirm:'Confirm removal',
        changed:'Settings changed elsewhere. Cancel and reopen the editor.', failed:'Could not save. Check your settings and retry.', keyPartial:'Key changed but settings were not saved. Check this service.',
        preset:'Quick preset', name:'Display name', base:'API URL', protocol:'Protocol', advanced:'Advanced settings', model:'Model ID', auth:'Authentication', header:'Header name', route:'Request path',
        modelTip:'Paste the model value from the API example or choose a suggestion. Other IDs are allowed.',
        instruction:'OCR instruction', instructionTip:'Leave empty to send files only. Add an extraction instruction if required by the model.',
        stream:'Streaming', sync:'Synchronous', sse:'Streaming (SSE)', auto:'Automatic', resultFormat:'Result format', layout:'Layout tags (PAGE / BLOCK)', plain:'Plain text',
        resultFormatTip:'Detect layout tags or Markdown automatically. Cropping requires explicit page numbers and coordinates.',
        streamTip:'SSE sends a single request, without task polling. Enable it for longer documents if supported.',
        accessToken:'Access Token', confirmKey:'Use the pending key for the new endpoint above', keyReview:'Check the new endpoint and confirm or re-enter your key.',
        noDefault:'Not a default yet. Select the file types to use this service now.',
        mismatch:'The endpoint does not match the protocol. Select the matching protocol or enter just the base URL.',
        'chat-ocrLabel':'Document OCR · Chat Completions', 'openai-visionLabel':'Chat Completions OCR (legacy)', 'baidu-ocrLabel':'Baidu OCR', 'baidu-taskLabel':'Baidu document parsing (async)', customLabel:'Custom HTTP',
        'chat-ocrTip':'JSON messages contain a user entry with images or PDFs in image_url. Files only by default; an OCR instruction and SSE are optional.',
        'openai-visionTip':'Legacy image recognition uses a fixed instruction and does not accept PDFs. For files only, choose Document OCR · Chat Completions.',
        'baidu-ocrTip':'Send a Base64 image in the image form field. Reads words_result or page_result. The path selects the product.',
        'baidu-taskTip':'POST file_name and file_data, then POST task_id to the same path plus /query. Downloads Markdown on success. Check whether the API requires Bearer or Access Token.',
        deepseekTip:'Use /v1/tools/ocr for documents and images, /v1/tools/asr for audio. Enter only the base URL.',
        mistralTip:'Send document in JSON and read Markdown and figures from pages.', paddleTip:'Send model, file and fileType in JSON. Read layout and Markdown from layoutParsingResults.',
        whisperTip:'Send file and model via multipart. Read text and segment timestamps when available.', customTip:'Map POST and result fields. Add a GET path to poll an asynchronous task.',
        encoding:'Encoding', file:'File field', text:'Result field', pollRoute:'Poll path', statusPath:'Status field', taskPath:'Task ID field', success:'Success state', failure:'Failure state',
        authNone:'None', authHeader:'Custom header', available:'Capabilities', assign:'Use as default', replace:'Replaces',
        baseTip:'Paste a full endpoint or a base URL. Known paths suggest the protocol. HTTP is for loopback only.',
        routeTip:'Endpoint relative to the base URL. Do not include a key.', fileTip:'Use dotted paths for JSON or literal keys for forms and multipart.',
        textTip:'Dot-separated path to the text in the JSON response.', pollRouteTip:'Use {task_id} in the polling path. Leave blank for synchronous responses.',
        key:'API key', keyTip:'Stored in DSH credentials, not in settings. Leave blank to keep the key for this endpoint.',
        keyRemove:'Remove stored key', keyReadOnly:'Read-only credentials', keyFailed:'Could not confirm the key change. Check credentials before retrying.', keyInvalid:'Use printable ASCII with no spaces.',
        keyUnavailable:'Credential status unavailable', keyMissing:'No key configured', keyConfigured:'Key configured', keyLegacy:'Using a previous Intake key', keyShared:'Using the shared DeepSeek key', retry:'Refresh',
        preview:'What the model sees', prompt:'System prompt', required:'required', disabled:'No services available. No intake tool or prompt is added.',
        invalidService:'Check the name, capabilities, address and advanced settings.', duplicate:'This display name is already in use.', noService:'No services yet.',
        invalidBase:'Use HTTPS without credentials, query or fragment. HTTP is for loopback only. Omit /v1 for DeepSeek.',
        invalidRoute:'Use a path starting with / without a domain, query or fragment.', invalidPoll:'Use a path starting with / that includes {task_id}. Check task fields and states.',
        invalidHeader:'Enter a valid authentication header name.', missing:'Required:',
      };
      function Hint({ label, tip }) {
        const ref = React.useRef(null), listeners = React.useRef(null), id = React.useId();
        function hide() { listeners.current?.abort(); ref.current?.hidePopover?.(); }
        React.useEffect(() => () => listeners.current?.abort(), []);
        function show(event) {
          const el = ref.current;
          if (!el?.showPopover) return;
          listeners.current?.abort();
          const { signal } = listeners.current = new AbortController();
          const doc = el.ownerDocument;
          doc.addEventListener('scroll', hide, { capture:true, signal });
          doc.addEventListener('pointerdown', hide, { capture:true, signal });
          doc.defaultView.addEventListener('resize', hide, { signal });
          el.showPopover();
          const { left, top, bottom } = event.currentTarget.getBoundingClientRect();
          el.style.left = Math.max(5, Math.min(left, innerWidth - el.offsetWidth - 8)) + 'px';
          el.style.top = Math.max(5, bottom + el.offsetHeight + 10 < innerHeight ? bottom + 6 : top - el.offsetHeight - 6) + 'px';
        }
        return h('span', null, h('button', { type:'button', className:'di-hint', 'aria-describedby':id,
          title:typeof HTMLElement === 'undefined' || !HTMLElement.prototype.showPopover ? tip : undefined,
          onPointerEnter:show, onPointerLeave:hide, onFocus:show, onBlur:hide, onClick:show,
          onKeyDown:e => { if (e.key === 'Escape' && ref.current?.hidePopover && ref.current.matches(':popover-open')) { e.preventDefault(); hide(); } },
        }, label), h('span', { className:'di-tip', role:'tooltip', popover:'manual', id, ref }, tip));
      }
      const button = (label, onClick, props) => h('button', { type:'button', onClick, ...props }, label);
      const option = (value, label = value) => h('option', { key:value, value }, label);
      const check = (label, checked, onChange, props) => h('label', { className:'di-choice', key:label },
        h('input', { type:'checkbox', checked, onChange:e => onChange(e.target.checked), ...props }), label);
      const notice = key => h('p', { role:'status', className:'di-error' }, key);
      const label = (t, key) => zh[key + 'Tip'] ? h(Hint, { label:t(key), tip:t(key + 'Tip') }) : h('span', null, t(key));
      const configured = status => ['keyConfigured','keyLegacy','keyShared','authNone'].includes(status);
      // Query only credential metadata, never values. Discard late replies after an address or revision change.
      function useKeys(credentials, services, revision) {
        const [view, setView] = React.useState(null);
        const signature = JSON.stringify([revision, services.map(s => [s.id, s.base, s.auth, s.protocol, s.route, s.inheritLegacy])]);
        React.useEffect(() => {
          let live = true;
          (async () => {
            const pairs = await Promise.all(services.map(async s => [s.id, s.auth === 'none' ? null : await refsFor(s)]));
            const refs = [...new Set(pairs.flatMap(([, r]) => r ? Object.values(r).filter(Boolean) : []))];
            const result = refs.length ? await credentials.describe(refs) : { ok:true, value:{} };
            if (!result?.ok) throw new Error();
            const items = Object.fromEntries(pairs.map(([id, r]) => {
              if (!r) return [id, { status:'authNone' }];
              const own = result.value[r.own];
              const status = !own ? 'keyUnavailable' : own.configured ? 'keyConfigured' : result.value[r.legacy]?.configured ? 'keyLegacy'
                : result.value[r.shared]?.configured ? 'keyShared' : 'keyMissing';
              return [id, { status, ref:r.own, writable:own?.writable, stored:own?.configured && own.source === 'file' }];
            }));
            if (live) setView({ signature, items });
          })().catch(() => { if (live) setView({ signature, items:{} }); });
          return () => { live = false; };
        }, [signature, credentials]);
        return s => s.auth === 'none' ? { status:'authNone' } : view?.signature === signature ? view.items[s.id] ?? { status:'keyUnavailable' } : { status:'loading' };
      }
      function ModelPreview({ active, t, loading, keepImages }) {
        const def = definition(active, { keepImages });
        const text = loading ? t('loading') : !def ? t('disabled') : [t('prompt'), def.prompt, '', 'intake', def.description, '',
          ...Object.entries(def.parameters).map(([name, spec]) => `${name}${spec.required ? ' (' + t('required') + ')' : ''}  ${spec.description}`)].join('\n');
        return h('details', null, h('summary', null, t('preview')), h('pre', { className:'di-preview' }, text));
      }
      const supported = s => s.id === 'legacy-audio' ? ['asr'] : s.id === 'legacy-document' ? recognitionRoles : presets.find(p => p.protocol === s.protocol)?.roles ?? roles;
      function protocolLabel(id, t) {
        const name = { deepseek:'DeepSeek', paddle:'PaddleOCR', mistral:'Mistral OCR', whisper:'Whisper' }[id] ?? t(id + 'Label');
        const path = { deepseek:'/v1/tools/ocr · /v1/tools/asr', paddle:'/ocr/paddleocr', mistral:'/ocr', whisper:'/audio/transcriptions',
          'baidu-ocr':'/ocr/v1/{service}', 'baidu-task':'/{service}/task', 'chat-ocr':'/chat/completions', 'openai-vision':'/chat/completions', custom:'/{path}' }[id];
        return name + ' · POST ' + path;
      }
      const keyScope = s => JSON.stringify([s.base,s.route,s.auth,s.protocol,s.auth === 'header' && s.header]);
      function Editor({ initial, setup, credentials, revision, close, commit, busy, error, t, refresh }) {
        const modal = React.useRef(null), advanced = React.useRef(null), title = React.useId();
        const [draft, setDraft] = React.useState(initial.service);
        const [address, setAddress] = React.useState(null);
        const manual = React.useRef(new Set());
        const [secret, setSecret] = React.useState('');
        const [scope, setScope] = React.useState('');
        const [removeKey, setRemoveKey] = React.useState(false);
        const [confirm, setConfirm] = React.useState(false);
        const [choices, setChoices] = React.useState(initial.choices);
        const [problem, setProblem] = React.useState('');
        React.useEffect(() => {
          const el = modal.current;
          el?.showModal();
          return () => el?.close();
        }, []);
        const isLegacy = ['legacy-document','legacy-audio'].includes(draft.id);
        const custom = draft.protocol === 'custom';
        const chat = draft.protocol === 'chat-ocr';
        const matched = address && splitEndpoint(address);
        const mismatch = matched && matched.protocol !== draft.protocol && !(draft.protocol === 'openai-vision' && matched.protocol === 'chat-ocr');
        let destination;
        // The model does not participate in key identity. It is fine to enter the key first.
        try { if (!mismatch) destination = normalizeService({ ...draft, model:draft.model?.trim() || 'pending' }); } catch { /* Other incomplete fields must not initiate credential lookups. */ }
        const keyFor = useKeys(credentials, destination ? [destination] : [], revision);
        const key = destination ? keyFor(destination) : { status:'invalidService' };
        const token = secret.trim(), invalidKey = Boolean(secret && (!token || /[^\x21-\x7e]/.test(token)));
        const needsReview = !!token && !!destination && keyScope(destination) !== scope;
        function update(changes) {
          if (busy) return;
          const next = { ...draft, ...changes };
          if (keyScope(next) !== keyScope(draft)) setRemoveKey(false);
          if (next.auth === 'none') setSecret('');
          if (Object.hasOwn(changes, 'model') && initial.add && !manual.current.has('name')) {
            next.name = next.model.trim() || presets.find(p => p.protocol === next.protocol).name;
          }
          if (isLegacy) next.inheritLegacy = next.base === initial.service.base && initial.service.inheritLegacy;
          next.roles = next.roles.filter(r => supported(next).includes(r));
          setDraft(next); setProblem(''); setConfirm(false);
        }
        function pickPreset(index) {
          if (index === '') return;
          const next = { ...presets[index], id:draft.id };
          manual.current.clear();
          setAddress(null); setDraft(next); setRemoveKey(false); setProblem('');
          if (next.auth === 'none') setSecret('');
          if (advanced.current) advanced.current.open = next.protocol === 'custom';
          setChoices(next.roles.filter(r => initial.openRoles.includes(r)));
        }
        function protocolChange(protocol, endpoint = {}) {
          const known = presets.find(item => item.protocol === protocol && item.base === endpoint.base && item.route === endpoint.route);
          const p = known ?? presets.find(item => item.protocol === protocol);
          const changes = { ...p, base:initial.add && !manual.current.has('base') ? p.base : draft.base, ...endpoint };
          if (!known && endpoint.route && ['baidu-ocr','baidu-task'].includes(protocol)) changes.name = endpoint.route.split('/').at(protocol === 'baidu-task' ? -2 : -1);
          if (manual.current.has('name') || !initial.add) changes.name = draft.name;
          if (manual.current.has('model') && (requiresModel(protocol) || protocol === 'custom')) changes.model = draft.model;
          if (manual.current.has('auth') && protocol !== 'deepseek' && (protocol === 'baidu-task' || draft.auth !== 'access_token')) {
            changes.auth = draft.auth; changes.header = draft.header;
          }
          if (advanced.current && protocol === 'custom') advanced.current.open = true;
          setChoices(changes.roles.filter(r => manual.current.has('default-' + r) ? choices.includes(r) : initial.openRoles.includes(r) || choices.includes(r)));
          update(changes);
        }
        function editField(k, value) {
          manual.current.add(k);
          if (k === 'base') {
            setAddress(value);
            const endpoint = splitEndpoint(value.trim());
            if (endpoint && (!isLegacy || endpoint.protocol === 'deepseek')) {
              if (endpoint.protocol === draft.protocol) {
                const changes = { base:endpoint.base, route:endpoint.route };
                if (draft.protocol === 'baidu-task' && !manual.current.has('auth') && initial.add) changes.auth = endpoint.auth || 'bearer';
                if (initial.add && !manual.current.has('name') && ['baidu-ocr','baidu-task'].includes(endpoint.protocol)) {
                  changes.name = presets.find(p => p.protocol === endpoint.protocol && p.route === endpoint.route)?.name
                    ?? endpoint.route.split('/').at(endpoint.protocol === 'baidu-task' ? -2 : -1);
                }
                return update(changes);
              }
              if (!manual.current.has('protocol') && initial.add) return protocolChange(endpoint.protocol, endpoint);
              if (draft.protocol === 'openai-vision' && endpoint.protocol === 'chat-ocr') {
                return update({ base:endpoint.base, route:endpoint.route });
              }
            }
          }
          if (k === 'route' && !mismatch) setAddress(null);
          update({ [k]:value });
        }
        const row = (k, child) => h('div', { className:'di-row', key:k },
          k === 'protocol' ? h(Hint, { label:t(k),tip:t(draft.protocol + 'Tip') }) : label(t,k), child);
        const field = k => row(k, h('input', { className:'di-control', 'aria-label':t(k), name:k, type:'text', value:k === 'base' ? address ?? draft.base : draft[k] ?? '',
          list:k === 'model' ? title + '-models' : undefined, autoComplete:'off', spellCheck:false, disabled:busy, onChange:e => editField(k,e.target.value) }));
        const select = (k, opts, onChange, value=draft[k]) => row(k, h('select', { className:'di-control', name:k, 'aria-label':t(k), disabled:busy, value,
          onChange:e => onChange ? onChange(e.target.value) : editField(k,e.target.value) }, ...opts));
        function changeRole(r, on) {
          update({ roles:on ? [...draft.roles, r] : draft.roles.filter(x => x !== r) });
          if (on && initial.openRoles.includes(r)) setChoices(previous => previous.includes(r) ? previous : [...previous, r]);
        }
        function invalid(field, message) {
          if (advanced.current && !['base','model'].includes(field)) advanced.current.open = true;
          modal.current?.querySelector(`[name="${field}"]`)?.focus();
          setProblem(message ?? t('missing') + ' ' + t(field));
        }
        async function save(e) {
          e.preventDefault();
          if (busy || invalidKey || mismatch) return;
          const required = ['name','base'];
          if (draft.protocol !== 'deepseek') required.push('route');
          if (requiresModel(draft.protocol)) required.push('model');
          if (draft.auth === 'header') required.push('header');
          if (custom) {
            if (draft.encoding !== 'binary') required.push('file');
            required.push('text');
            if (draft.pollRoute) required.push('taskPath','statusPath','success','failure');
          }
          const missing = required.find(k => !draft[k]?.trim());
          if (missing) return invalid(missing);
          let service;
          try { service = normalizeService(draft); } catch (err) {
            if (/polling/i.test(err.message)) return invalid('pollRoute',t('invalidPoll'));
            if (/endpoint path/i.test(err.message)) return invalid('route',t('invalidRoute'));
            if (/header/i.test(err.message)) return invalid('header',t('invalidHeader'));
            if (/base|URL|HTTPS/i.test(err.message)) return invalid('base',t('invalidBase'));
            setProblem(t('invalidService')); return;
          }
          if (needsReview) { setProblem(t('keyReview')); return; }
          if ((token || removeKey) && !key.writable) { setProblem(t('keyUnavailable')); return; }
          if (setup.services.some(s => s.id !== service.id && s.name === service.name)) return invalid('name',t('duplicate'));
          const services = initial.add ? [...setup.services, service] : setup.services.map(s => s.id === service.id ? service : s);
          const defaults = { ...setup.defaults };
          for (const r of roles) {
            if (service.roles.includes(r) && choices.includes(r)) defaults[r] = service.id;
            else if (defaults[r] === service.id) defaults[r] = '';
          }
          const keyAction = token || removeKey ? { ref:key.ref, service, token, remove:removeKey && key.stored } : null;
          if (removeKey && !keyAction.remove) { setProblem(t('keyFailed')); return; }
          setProblem('');
          await commit({ services, defaults }, initial.revision, keyAction);
          setSecret(''); setRemoveKey(false);
        }
        function remove() {
          if (!confirm) { setConfirm(true); return; }
          const services = setup.services.filter(s => s.id !== draft.id);
          const defaults = Object.fromEntries(roles.map(r => [r, setup.defaults[r] === draft.id ? '' : setup.defaults[r]]));
          return commit({ services, defaults }, initial.revision);
        }
        const available = supported(draft);
        const models = modelCandidates(draft.protocol);
        const credentialLabel = draft.auth === 'access_token' ? 'accessToken' : 'key';
        const endpointLabel = destination && destination.base + destination.route;
        const protocolOptions = [...new Set(presets.map(p => p.protocol))].filter(id => id !== 'openai-vision' || draft.protocol === id);
        return h('dialog', { ref:modal, 'aria-labelledby':title, onCancel:e => { e.preventDefault(); if (!busy) close(); } },
          h('form', { onSubmit:save, 'aria-busy':busy },
            h('div', { className:'di-bar' }, h('strong', { id:title }, t(initial.add ? 'add' : 'editTitle')),
              initial.add && h('select', { className:'di-control di-shortcut', name:'preset', disabled:busy, 'aria-label':t('preset'), value:'', onChange:e => pickPreset(e.target.value) },
                option('',t('preset')), ...presets.flatMap((p,i) => p.protocol === 'openai-vision' ? [] : [option(String(i),p.name)]))),
            field('base'),
            !isLegacy && select('protocol', protocolOptions.map(id => option(id,protocolLabel(id,t))), protocol => {
              manual.current.add('protocol');
              if (matched?.protocol === protocol) protocolChange(protocol, matched);
              else if (mismatch) protocolChange(protocol, { base:matched.base });
              else { setAddress(null); protocolChange(protocol); }
            }),
            mismatch && notice(t('mismatch')),
            (requiresModel(draft.protocol) || custom) && field('model'),
            !!models.length && h('datalist',{ id:title + '-models' }, ...models.map(id => option(id))),
            draft.auth !== 'none' && row(credentialLabel, h('input', { className:'di-control', type:'password', autoComplete:'new-password', spellCheck:false,
              'aria-label':t(credentialLabel), disabled:busy || !key.writable || removeKey, placeholder:t(key.status), 'aria-invalid':invalidKey || undefined,
              value:secret, onChange:e => { setSecret(e.target.value); setScope(keyScope(destination)); setProblem(''); } })),
            h('div', { className:'di-wrap di-note' },
              endpointLabel && (needsReview || endpointLabel !== (address ?? draft.base)) && h('span', null, endpointLabel),
              key.status === 'keyUnavailable' && button(t('retry'),refresh),
              key.writable === false && t('keyReadOnly'),
              key.stored && key.writable && check(t('keyRemove'),removeKey,setRemoveKey,{ disabled:busy || !!secret })),
            needsReview && check(t('confirmKey'),false,() => { setScope(keyScope(destination)); setProblem(''); },{ name:'confirm-key', disabled:busy }),
            invalidKey && notice(t('keyInvalid')),
            h('details', { ref:advanced }, h('summary', null, t('advanced')),
              field('name'),
              draft.protocol !== 'deepseek' && select('auth', [option('bearer','Bearer'),
                ...(draft.protocol === 'baidu-task' ? [option('access_token',t('accessToken'))] : []),option('header',t('authHeader')),option('none',t('authNone'))]),
              draft.auth === 'header' && field('header'),
              draft.protocol !== 'deepseek' && field('route'),
              chat && field('instruction'),
              chat && select('stream',[option('off',t('sync')),option('on',t('sse')),option('auto',t('auto'))]),
              chat && select('resultFormat',[option('auto',t('auto')),option('layout',t('layout')),option('markdown','Markdown'),option('text',t('plain'))]),
              custom && select('encoding', [option('json','JSON'),option('multipart','Multipart'),option('form','URL encoded'),option('binary','Binary')]),
              custom && draft.encoding !== 'binary' && field('file'), custom && field('text'), custom && field('pollRoute'),
              ...(custom && draft.pollRoute ? ['taskPath','statusPath','success','failure'].map(field) : []),
              available.length > 1 && h('fieldset', { disabled:busy }, h('legend', null, t('available')),
                h('div', { className:'di-wrap' }, ...available.map(r => check(t(r),draft.roles.includes(r),on => changeRole(r,on),{ name:'role-' + r }))))),
            !!draft.roles.length && h('fieldset', { disabled:busy }, h('legend', null, t('assign')),
              ...roles.filter(r => draft.roles.includes(r)).map(r => {
                const prior = setup.services.find(s => s.id === setup.defaults[r] && s.id !== draft.id);
                return h('div', { key:r, className:'di-wrap' }, check(t(r),choices.includes(r), on => {
                  manual.current.add('default-' + r); setChoices(on ? [...choices,r] : choices.filter(x => x !== r));
                },{ name:'default-' + r }),
                  prior && h('small', null, t('replace') + ' ' + prior.name));
              })),
            initial.add && !draft.roles.some(r => choices.includes(r)) && h('small', null, t('noDefault')),
            (problem || error) && notice(problem || t(error)), confirm && h('div', { className:'di-note' }, t('removeHint')),
            h('footer', { className:'di-bar' },
              !initial.add && button(t(confirm ? 'confirm' : 'remove'),remove,{ disabled:busy, name:'remove' }),
              button(t('cancel'),close,{ disabled:busy, className:'di-end', name:'cancel' }),
              h('button', { type:'submit', className:'di-primary', disabled:busy || invalidKey || !!mismatch || needsReview || !draft.roles.length || (!!token && key.status === 'loading') }, t(busy ? 'saving' : 'save')))));
      }
      function Panel({ form, snapshot, setup, credentials, t }) {
        const advanced = React.useRef(null);
        const [editor, setEditor] = React.useState(null);
        const [error, setError] = React.useState('');
        const [busy, setBusy] = React.useState(false);
        const [revision, setRevision] = React.useState(0);
        const lock = React.useRef(false);
        const refresh = () => setRevision(n => n + 1);
        React.useEffect(() => credentials.subscribe(refresh), [credentials]);
        const { services, defaults } = setup;
        const keyFor = useKeys(credentials, services, revision);
        const active = {};
        for (const r of roles) {
          const s = services.find(item => item.id === defaults[r] && item.roles.includes(r));
          if (s && configured(keyFor(s).status)) active[r] = s;
        }
        const waiting = services.some(s => keyFor(s).status === 'loading');
        const disabled = busy || !snapshot.writable;
        function open(s) {
          if (disabled || lock.current) return;
          const service = s ?? { ...presets[0], id:crypto.randomUUID() };
          const openRoles = roles.filter(r => {
            const current = services.find(item => item.id === defaults[r] && item.roles.includes(r));
            if (snapshot.value?.setup) return false;
            return !!current && keyFor(current).status === 'keyMissing';
          });
          setError(''); setEditor({ service, revision:snapshot.revision, add:!s, openRoles,
            choices:service.roles.filter(r => s ? s.id === defaults[r] : openRoles.includes(r)) });
        }
        function close() { if (!lock.current) { setEditor(null); setError(''); } }
        async function commit(next, baseRevision, keyAction) {
          if (lock.current || disabled) return;
          const current = () => {
            const now = form.getSnapshot();
            return now.status === 'ready' && now.writable && now.revision === baseRevision;
          };
          if (!current()) { setError('changed'); return; }
          lock.current = true; setBusy(true); setError('');
          let failure = 'failed';
          try {
            const value = JSON.stringify({ ...setup, ...next, revision:crypto.randomUUID() });
            parseSetup({ setup:value });
            if (keyAction) {
              failure = 'keyFailed';
              const { ref, service, token, remove } = keyAction;
              if ((await refsFor(service)).own !== ref || !current()) throw new Error();
              const result = remove ? await credentials.unset(ref) : await credentials.set(ref, token);
              if (!result?.ok) throw new Error();
              failure = 'keyPartial';
            }
            if (!current() || !await form.mutate([{ op:'set', path:['setup'], value }], baseRevision)) throw new Error();
            setEditor(null);
          } catch { setError(!current() && failure === 'failed' ? 'changed' : failure); }
          finally { if (keyAction) refresh(); lock.current = false; setBusy(false); }
        }
        function route(values) { return commit({ services, defaults:{ ...defaults, ...values } }, snapshot.revision); }
        const candidates = services.filter(s => recognitionRoles.some(r => s.roles.includes(r)));
        const common = candidates.find(s => recognitionRoles.every(r => defaults[r] === (s.roles.includes(r) ? s.id : '')));
        const split = !common && !!(defaults.ocr || defaults.doc);
        const activeCount = Number(!!(active.ocr || active.doc)) + Number(!!active.asr);
        function serviceOption(s, showTypes = false) {
          const types = recognitionRoles.filter(r => s.roles.includes(r));
          const scope = showTypes && types.length === 1 ? ` (${t(types[0])})` : '';
          const status = keyFor(s).status;
          return option(s.id, s.name + scope + (configured(status) ? '' : ' · ' + t(status)));
        }
        function selectRole(r) {
          return h('div', { className:'di-row', key:r }, label(t,r),
            h('select', { name:r, className:'di-control', 'aria-label':t(r), value:defaults[r] || '', disabled,
              onChange:e => route({ [r]:e.target.value }) }, option('',t('off')),
              ...services.filter(s => s.roles.includes(r)).map(s => serviceOption(s))));
        }
        function selectRecognition(e) {
          if (e.target.value === '@split') {
            if (advanced.current) {
              advanced.current.open = true;
              advanced.current.querySelector('select')?.focus();
            }
            return;
          }
          const service = candidates.find(s => s.id === e.target.value);
          return route(Object.fromEntries(recognitionRoles.map(r => [r, service?.roles.includes(r) ? service.id : ''])));
        }
        return h('section', { className:'dsh-intake', 'aria-busy':busy },
          !snapshot.writable && h('div', { className:'di-note' }, t('readOnly')),
          h('div', { className:'di-bar' }, h('strong', null, t('defaults')),
            h('small', { className:'di-end', role:'status' }, waiting ? t('loading') : `${activeCount} / 2 ${t('active')}`),
            button(t('allOff'), () => route(Object.fromEntries(roles.map(r => [r,'']))),{ name:'off', disabled:disabled || !roles.some(r => defaults[r]) })),
          h('div', { className:'di-row' }, label(t,'recognition'),
            h('select', { name:'recognition', className:'di-control', 'aria-label':t('recognition'),
              value:split ? '@split' : common?.id ?? '', disabled, onChange:selectRecognition },
              option('@split',t('byType')), option('',t('off')),
              ...candidates.map(s => serviceOption(s,true)))),
          selectRole('asr'),
          h('small', null, t('upload')),
          h('details', { ref:advanced }, h('summary', null, t('advanced')),
            ...recognitionRoles.map(selectRole),
            ...['keepImages','keepPages'].map(k => h('div', { className:'di-row', key:k }, label(t,k),
              h('label', { className:'di-choice', style:{ minHeight:32 } }, h('input', { name:k, type:'checkbox', 'aria-label':t(k), disabled, checked:setup[k],
                onChange:e => commit({ [k]:e.target.checked }, snapshot.revision) }))))),
          !editor && error && notice(t(error)),
          h('div', { className:'di-bar' }, h('strong', null, t('providers')),
            services.some(s => keyFor(s).status === 'keyUnavailable') && button(t('retry'),refresh),
            button(t('add'), () => open(), { name:'add', className:'di-end', disabled:disabled || waiting })),
          !services.length && h('small', null, t('noService')),
          ...services.map(s => h('div', { className:'di-provider', key:s.id },
            h('div', null, s.name, h('small', null, configured(keyFor(s).status) ? s.roles.map(r => t(r)).join(' / ') : t(keyFor(s).status))),
            button(t('edit'), () => open(s), { name:'edit-' + s.id, disabled, 'aria-label':t('edit') + ' ' + s.name }))),
          h(ModelPreview, { t, active, loading:waiting, keepImages:setup.keepImages }),
          editor && h(Editor, { initial:editor, setup, credentials, revision, close, commit, busy, error, t, refresh }));
      }
      function SettingsCard({ form, credentials, t }) {
        const snapshot = React.useSyncExternalStore(form.subscribe, form.getSnapshot);
        if (snapshot.status !== 'ready') return h('p', { role:'status' }, t(snapshot.status === 'loading' ? 'loading' : 'unavailable'));
        let setup;
        try { setup = parseSetup(snapshot.value ?? {}); } catch { return notice(t('invalid')); }
        return h(React.Fragment, null, h('style', null, css), h(Panel, { form, snapshot, setup, credentials, t }));
      }
      const version = window.__DSH_BOOT__?.release?.version;
      const legacy = !version || /^v?0\.3\./.test(version);
      return {
        inject:['slots','locale','configForms','remote',legacy ? 'remote.credentials' : 'remote:credentials'],
        apply(ctx) {
          ctx.effect(() => ctx.locale.register(locale, { en, zh }), 'dsh-intake: settings locale');
          const scope = ctx.configForms.get(namespace);
          const form = {
            subscribe:listener => scope.subscribe(listener),
            getSnapshot:() => scope.getSnapshot(),
            mutate:(ops, revision) => scope.mutate(ops, revision),
          };
          const credentials = {
            describe:refs => ctx.remote.credentials.describe(refs),
            set:(ref, value) => ctx.remote.credentials.set(ref, value),
            unset:ref => ctx.remote.credentials.unset(ref),
            subscribe(listener) {
              const update = ctx.remote.$on('credentials/reference-updated', listener);
              const reset = ctx.on('connection/reset', listener);
              return () => { update(); reset(); };
            },
          };
          const slot = 'plugins.bundle.config';
          ctx.effect(() => ctx.slots.inject(slot, () => ctx.slots.register({ name:slot, id:namespace, key:namespace, locale },
            props => h(SettingsCard, { form, credentials, t:props.t }))), 'dsh-intake: settings panel');
        },
      };
    }
  },
});
