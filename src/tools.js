import { basename, extname } from 'node:path';
import { materializeAssets } from './output.js';
import { isDeepStrictEqual } from 'node:util';
import { MIB } from './deepseek.js';
import { available, processFiles } from './runtime.js';
import { definition } from './shared.js';

const PREVIEW = 16_000;
const INPUT_LIMIT = 100 * MIB;
const result = { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] };

// DSH attachments may be stored under a digest without the original suffix.
function detect(bytes) {
  const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const tag = (s, pos = 0) => data.toString('latin1', pos, pos + s.length) === s;
  if (tag('%PDF-')) return '.pdf';
  if (tag('\x89PNG\r\n\x1a\n')) return '.png';
  if (tag('\xff\xd8\xff')) return '.jpg';
  if (tag('GIF87a') || tag('GIF89a')) return '.gif';
  if (tag('RIFF') && tag('WEBP', 8)) return '.webp';
  if (tag('BM')) return '.bmp';
  if (tag('II*\0') || tag('MM\0*')) return '.tiff';
  if (tag('RIFF') && tag('WAVE', 8)) return '.wav';
  if (tag('OggS')) return '.ogg';
  if (tag('fLaC')) return '.flac';
  if (tag('ID3') || (data[0] === 0xff && (data[1] & 0xe0) === 0xe0)) return '.mp3';
  if (tag('ftypM4A', 4)) return '.m4a';
  if (tag('PK\x03\x04')) {
    if (data.includes('word/document.xml')) return '.docx';
    if (data.includes('ppt/presentation.xml')) return '.pptx';
    if (data.includes('xl/workbook.xml')) return '.xlsx';
  }
  if (tag('\xd0\xcf\x11\xe0\xa1\xb1\x1a\xe1')) {
    if (data.includes('PowerPoint Document', 'utf16le')) return '.ppt';
    if (data.includes('WordDocument', 'utf16le')) return '.doc';
    if (data.includes('Workbook', 'utf16le')) return '.xls';
  }
  throw new Error('Unknown attachment format. Supply the file with its original extension.');
}

function route(extension) {
  if (/^\.(wav|ogg|oga|opus|mp3|mp4|mpeg|mpga|aac|m4a|flac|webm|wma|amr)$/.test(extension)) {
    return 'asr';
  }
  if (/^\.(png|jpg|jpeg|webp|gif|bmp|tiff?|heic|heif|avif)$/.test(extension)) return 'ocr';
  if (/^\.(pdf|docx?|pptx?|xlsx?|ofd|wps|txt)$/.test(extension)) return 'doc';
  throw new Error(`Unsupported file type: ${extension}.`);
}

function normalize(args) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) return args;
  if (Object.hasOwn(args, 'question') || Object.hasOwn(args, 'mode')) throw new Error('Intake recognizes files only; omit question and mode.');
  const rest = { ...args };
  if (rest.output_path === '') delete rest.output_path;
  return rest;
}

async function preview(ctx, exec, text) {
  if (text.length <= PREVIEW) return text;
  const store = ctx.get('spillStore');
  if (store && exec.agent) {
    try {
      const ref = await store.saveText({
        owner: { sessionId: exec.agent.session.id },
        source: { kind: 'tool', toolName: exec.name, callId: exec.callId, label: 'Intake' },
        suggestedName: 'intake.md', content: text,
      });
      return `[Full result: ${ref.locator}. ${ref.retrievalHint}]\n\n${text.slice(0, PREVIEW)}`;
    } catch {
      exec.signal.throwIfAborted();
    }
  }
  return text;
}

async function destination(ctx, exec, resolve, path) {
  const policy = ctx.sandboxPolicy.resolve({ session: exec.agent?.session });
  if (path === undefined) return { policy, markdown: true };
  const suffix = extname(path).toLowerCase();
  if (!['.md', '.txt'].includes(suffix)) throw new Error('Use a .md or .txt output path.');
  if (policy.mode === 'read-only') throw new Error('The current file policy does not permit export. Omit output_path to read without writing.');
  const out = await resolve(path);
  if (policy.mode === 'workspace-write') {
    const roots = [policy.workspaceRoot, ...(policy.additionalWritableRoots ?? [])];
    const allowed = await Promise.all(roots.map(resolve));
    if (!allowed.some(root => ctx.fs.contains(root, out))) throw new Error('Output must be inside a writable workspace directory.');
  }
  if (await ctx.fs.stat(out, exec.signal)) throw new Error('The output path already exists. Choose a new path.');
  return { out, policy, markdown: suffix === '.md' };
}

async function execute(ctx, config, request, admitted, args, exec) {
  const { signal } = exec;
  signal.throwIfAborted();
  const paths = Array.isArray(args.path) ? args.path : [args.path];
  if (!paths.length || paths.some(path => !path.trim())) throw new Error('Supply at least one nonblank file path.');
  const cwd = exec.agent ? ctx.workingDirectory.get(exec.agent.session) : ctx.workingDirectory.defaultDirectory;
  const resolve = path => ctx.fs.resolve(path, { cwd, signal });
  const { out, policy, markdown } = await destination(ctx, exec, resolve, args.output_path);
  const active = await available(ctx, config);
  const entries = [];
  const failure = (index, error) => {
    signal.throwIfAborted();
    if (paths.length === 1) throw error;
    entries[index] = { error: error.message || String(error) };
  };
  const serviceFor = extension => {
    const role = route(extension);
    const service = active[role];
    if (!service) throw new Error(`Intake ${role} is disabled or not configured.`);
    if (!isDeepStrictEqual(service, admitted[role])) throw new Error('Intake settings changed. Use the current tool definition.');
    if (service.protocol === 'deepseek' && role !== 'asr' && !/^\.(pdf|docx?|pptx?|png|jpe?g|webp|gif|bmp|tiff?)$/.test(extension)) {
      throw new Error('Use a PDF, Word or PowerPoint document, or a supported image with DeepSeek.');
    }
    return { ...service, role };
  };
  for (const [index, path] of paths.entries()) {
    signal.throwIfAborted();
    try {
      const suffix = extname(path).toLowerCase();
      const known = suffix && serviceFor(suffix);
      const cap = known?.protocol === 'deepseek' && known.role === 'asr' ? 8 * MIB : INPUT_LIMIT;
      const bytes = await ctx.fs.readBytes(await resolve(path), signal, cap);
      if (!bytes.length) throw new Error('The input file is empty.');
      const extension = suffix || detect(bytes);
      const service = known || serviceFor(extension);
      if (service.protocol === 'deepseek' && service.role === 'asr' && bytes.length > 8 * MIB) throw new Error('Audio exceeds 8 MiB.');
      const file = { name: basename(path) + (suffix ? '' : extension), bytes };
      signal.throwIfAborted();
      entries[index] = await processFiles(ctx, service, [file], signal, request, markdown);
    } catch (error) { failure(index, error); }
  }
  signal.throwIfAborted();
  const summaries = [], blocks = [], assets = [];
  let successes = 0;
  entries.forEach(({ text, status, error, assets: figures = [] }, i) => {
    const names = `${i + 1}. ${basename(paths[i])}`;
    const detail = error ? `Failed: ${error}` : status;
    if (detail) summaries.push(paths.length === 1 ? detail : `${names}: ${detail}`);
    if (!error) {
      successes++;
      assets.push(...figures);
    }
    const header = paths.length === 1 ? '' : `${markdown ? '# ' : ''}${names}\n\n`;
    blocks.push(header + (error ? detail : text));
  });
  if (!successes) throw new Error(summaries.join('\n'));
  let body = blocks.join('\n\n');
  const materialized = await materializeAssets(ctx, exec, body, assets, out, policy, resolve);
  body = materialized.text;
  if (materialized.notice) summaries.push(materialized.notice);
  if (paths.length > 1) summaries.unshift(`Processed ${successes}/${paths.length} files.`);
  if (out) {
    const target = ctx.fs.processPath(out);
    try { await ctx.fs.writeText(out, `${body}\n`, { kind: 'createIfAbsent' }, signal, policy); }
    catch (error) {
      signal.throwIfAborted();
      return `Export to ${target} failed: ${error.message}. Processing completed and may have been billed.\n${summaries.join('\n')}\n\n${await preview(ctx, exec, body)}`;
    }
    return [...summaries, `Saved result to ${target}.`].join('\n');
  }
  return [summaries.join('\n'), await preview(ctx, exec, body)].filter(Boolean).join('\n\n');
}

export function registerIntake(ctx, config, defineTool, { request } = {}) {
  let snapshot, unregister, revision = 0;
  const refresh = async () => {
    const ticket = ++revision;
    const active = await available(ctx, config);
    if (ticket !== revision || isDeepStrictEqual(active, snapshot)) return;
    const spec = definition(active);
    unregister?.();
    unregister = undefined;
    snapshot = undefined;
    if (spec) {
      const tool = defineTool({
        name: 'intake', description: spec.description, parameters: spec.parameters,
        guidance: { section: 'dsh-intake', order: 'TOOL_READ', text: spec.prompt },
        output: result, timeoutMs: 1_800_000,
        execute: (args, exec) => execute(ctx, config, request, active, args, exec),
      });
      unregister = ctx.tools.register({ ...tool, async execute(args, exec) { return tool.execute(normalize(args), exec); } });
    }
    snapshot = active;
  };
  // Agent creation is awaited; settings and credentials notifications are not.
  const changed = () => { void refresh().catch(() => ctx.logger?.warn?.('Could not refresh Intake capabilities.')); };
  const namespace = ctx.fiber?.entry?.options.id ?? 'dsh-intake';
  ctx.on('agent/created', refresh);
  ctx.on('settings/document-updated', ns => { if (ns === namespace) changed(); });
  ctx.on('loader/volatile-update', changed);
  ctx.on('credentials/reference-updated', changed);
  // Invalidate pending availability reads if the plugin unloads mid-refresh.
  ctx.effect?.(() => () => { revision++; });
  return refresh();
}
