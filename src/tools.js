import { basename, extname } from 'node:path';
import { AgentToolRegistry } from '@deepseek-ai/dsh-tools/pipeline';
import { audioType, createDeepSeekIntake, MIB } from './deepseek.js';
import { normalizeApiBase, resolveIntakeKey } from './connection.js';

const PREVIEW = 16_000;
const documentExtensions = new Set(['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.tif', '.tiff']);
const result = { schema: { type: 'string' }, render: (_args, text) => [{ type: 'text', text }] };

function pageText(page, markdown) {
  const title = `Page ${page.index + 1}${page.finish_reason === 'length' ? ' (incomplete: DeepSeek reached its recognition limit)' : ''}`;
  // Keep any text inside reference tags; only coordinates and delimiters are discarded.
  const text = page.text.replace(/<｜box｜>[\s\S]*?<｜\/box｜>/g, '').replace(/<｜\/?ref｜>/g, '').trim();
  return `${markdown ? '## ' : ''}${title}\n\n${text || '(No text recognized.)'}`;
}

export function registerIntake(ctx, config, defineTool, { request } = {}) {
  const current = key => typeof config[key]?.get === 'function' ? config[key].get() : config[key];
  const enabled = key => current(key) !== false;
  const cwdFor = exec => exec.agent ? ctx.workingDirectory.get(exec.agent.session) : ctx.workingDirectory.defaultDirectory;
  const resolve = (path, exec, cwd) => ctx.fs.resolve(path, { cwd, signal: exec.signal });
  const apiFor = async tool => {
    const individual = current(`${tool}ApiBaseUrl`);
    const inheritLegacy = individual == null || (typeof individual === 'string' && !individual.trim());
    const baseUrl = normalizeApiBase(inheritLegacy ? current('apiBaseUrl') ?? undefined : individual);
    return createDeepSeekIntake({ baseUrl, key: await resolveIntakeKey(ctx.credentials, baseUrl, tool, inheritLegacy), request });
  };
  const load = async (target, max, signal, name) => {
    const bytes = await ctx.fs.readBytes(target, signal, max);
    if (!bytes.length) throw new Error('The input file is empty.');
    return { bytes, name };
  };
  const registry = new AgentToolRegistry();
  const switches = new Map();
  const add = (key, spec, omitEmpty = []) => {
    const tool = defineTool({
      ...spec,
      output: result,
      async execute(args, exec) {
        if (!enabled(key)) throw new Error('This tool is disabled in Intake settings.');
        exec.signal.throwIfAborted();
        return spec.execute(args, exec);
      },
    });
    switches.set(key, tool.name);
    // Normalize before SDK validation without widening the advertised schema.
    registry.register(!omitEmpty.length ? tool : {
      ...tool,
      execute(args, exec) {
        const empty = omitEmpty.filter(field => args?.[field] === '');
        if (empty.length) {
          args = { ...args };
          for (const field of empty) delete args[field];
        }
        return tool.execute(args, exec);
      },
    });
  };

  add('audioEnabled', {
    name: 'intake_transcribe_audio',
    description: 'Transcribe speech in a local audio file. Returns the transcript and audio duration, not a translation or speaker labels. Uploads the audio to the configured Intake API; official DeepSeek billing is by audio duration.',
    timeoutMs: 195_000,
    parameters: {
      path: { type: 'string', required: true, description: 'Local audio file path. Use 16-bit PCM WAV or Ogg Opus (up to 8 MiB and 120 seconds). Convert MP3, M4A, or other formats first.' },
    },
    async execute({ path }, exec) {
      const api = await apiFor('audio');
      const target = await resolve(path, exec, cwdFor(exec));
      const file = await load(target, 8 * MIB, exec.signal, basename(path));
      const transcript = await api.transcribe(file, audioType(file.bytes), exec.signal);
      return `Audio duration: ${transcript.duration} ms.\n\n${transcript.text || 'No speech was recognized.'}`;
    },
  });

  add('documentEnabled', {
    name: 'intake_read_document',
    description: 'Read a local PDF, Word or PowerPoint document, or image. Extract text by page or answer a question that depends on the visuals. Uploads the file to the configured Intake API; official DeepSeek billing is per page, with model token charges for visual Q&A.',
    timeoutMs: 390_000,
    parameters: {
      path: { type: 'string', required: true, description: 'Local document or image path (up to 100 MiB and 1,000 pages). Paths without an extension are accepted for attachments.' },
      mode: { type: 'string', enum: ['text', 'visual_qa'], description: 'Defaults to text. Use text when words suffice, including scans and screenshots. Use visual_qa only when the answer depends on a chart, photo, diagram, or the relationship between images and text.' },
      question: { type: 'string', description: 'Required for visual_qa; omit in text mode. Pass the user’s existing question, resolving references with only relevant context. Do not ask the user to repeat it.' },
      output_path: { type: 'string', description: 'Optional in text mode only. Write the recognized pages to a new .md or .txt file; omit to return a bounded preview without writing to disk.' },
    },
    async execute({ path, mode = 'text', question, output_path: outputPath }, exec) {
      if (!['text', 'visual_qa'].includes(mode)) throw new Error('Choose text or visual_qa mode.');
      if (mode === 'visual_qa' && (!question?.trim() || question.length > 12_000 || outputPath !== undefined)) {
        throw new Error('Visual Q&A needs a nonblank question of at most 12,000 characters and does not accept output_path.');
      }
      if (mode === 'text' && question !== undefined) throw new Error('Omit question in text mode.');
      const extension = extname(path).toLowerCase();
      if (extension && !documentExtensions.has(extension)) throw new Error('Use a PDF, Word or PowerPoint document, or a supported image.');
      const cwd = cwdFor(exec);
      let out, policy, markdown;
      if (outputPath !== undefined) {
        const suffix = extname(outputPath).toLowerCase();
        if (!['.md', '.txt'].includes(suffix)) throw new Error('Use a .md or .txt output path.');
        markdown = suffix === '.md';
        policy = ctx.sandboxPolicy.resolve({ session: exec.agent?.session });
        if (policy.mode === 'read-only') throw new Error('The current file policy does not permit OCR export. Omit output_path to read without writing.');
        out = await resolve(outputPath, exec, cwd);
        if (policy.mode === 'workspace-write') {
          const roots = [policy.workspaceRoot, ...(policy.additionalWritableRoots ?? [])];
          const allowed = await Promise.all(roots.map(root => resolve(root, exec, cwd)));
          if (!allowed.some(root => ctx.fs.contains(root, out))) throw new Error('OCR output must be inside a writable workspace directory.');
        }
        if (await ctx.fs.stat(out, exec.signal)) throw new Error('The output path already exists. Choose a new path.');
      }
      const api = await apiFor('document');
      const target = await resolve(path, exec, cwd);
      const file = await load(target, 100 * MIB, exec.signal, basename(path));
      if (mode === 'visual_qa') {
        const answer = await api.visualQuestion(file, question.trim(), exec.signal);
        return answer.text + (answer.truncated ? '\n\n[The model reached its output limit; this answer is incomplete.]' : '')
          + (!answer.cleaned ? '\n\n[Temporary cloud file deletion could not be confirmed; its configured expiry is one hour.]' : '');
      }
      const pages = await api.ocr(file, exec.signal);
      const incomplete = pages.filter(page => page.finish_reason === 'length').map(page => page.index + 1);
      const text = pages.map(page => pageText(page, markdown)).join('\n\n');
      const status = `OCR: ${pages.length} page(s).${incomplete.length ? ` Incomplete OCR on page(s): ${incomplete.join(', ')}.` : ''}`;
      if (out) {
        const path = ctx.fs.processPath(out);
        try { await ctx.fs.writeText(out, `${text}\n`, { kind: 'createIfAbsent' }, exec.signal, policy); }
        catch (error) { throw new Error(`OCR completed and may have been billed, but export to ${path} failed: ${error.message}`); }
        return `${status}\nSaved recognized pages to ${path}.`;
      }
      return `${status}\n\n${text.slice(0, PREVIEW)}${text.length > PREVIEW ? '\n\n[Preview truncated locally. Supply output_path if you need an export; another OCR call may be billed.]' : ''}`;
    },
  }, ['mode', 'question', 'output_path']);

  ctx.tools.include(registry);
  const enabledNames = () => [...switches].filter(([key]) => enabled(key)).map(([, name]) => name);
  const refresh = () => {
    const names = enabledNames();
    for (const agent of ctx.agents.list()) registry.set(agent, names);
  };
  ctx.on('agent/created', ({ agent }) => registry.set(agent, enabledNames()));
  // Settings publishes the local entry id, not the qualified Loader id.
  const namespace = ctx.fiber?.entry?.options.id ?? 'dsh-intake';
  ctx.on('settings/document-updated', ns => {
    if (ns === namespace) refresh();
  });
  // Direct Loader edits also reach this fiber in hosts without Settings.
  ctx.on('loader/volatile-update', paths => {
    if (paths.some(([key]) => switches.has(key))) refresh();
  });
  refresh();
}
