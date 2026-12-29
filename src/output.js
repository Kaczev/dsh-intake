import { dirname, join, parse } from 'node:path';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';

const namePattern = /^p\d+-[a-f\d-]{36}\.(?:png|jpg|webp|gif)$/;
const markerPattern = /!\[([^\]\n]*)\]\(intake-asset:(p\d+-[a-f\d-]{36}\.(?:png|jpg|webp|gif))\)/g;
const uriPart = value => encodeURIComponent(value).replaceAll('(', '%28').replaceAll(')', '%29');

async function writer(ctx, signal, out, policy, resolve) {
  if (policy.mode === 'read-only') return;
  if (!out) {
    // DSH temporary results, never a path supplied by the service or model.
    const dir = await mkdtemp(join(tmpdir(), 'dsh-intake-'));
    const mapped = ctx.fs.processPathFromHostPath ? ctx.fs.processPathFromHostPath(dir) : dir;
    if (!mapped) return;
    return { dir: mapped, async save({ name, bytes }) {
      await writeFile(join(dir, name), bytes, { flag: 'wx', mode: 0o600, signal });
      return `<${join(mapped, name).replaceAll('\\', '/')}>`;
    } };
  }
  const path = ctx.fs.processPath(out);
  const parent = await resolve(dirname(path));
  const folder = `${parse(path).name}.assets`;
  const rootPath = join(dirname(path), folder);
  const root = await resolve(rootPath);
  if (!ctx.fs.contains(parent, root) || (await ctx.fs.lstat?.(rootPath, {}, signal))?.type === 'symlink') return;
  return { async save({ name, bytes }) {
    const target = await resolve(join(rootPath, name));
    if (!ctx.fs.contains(root, target)) throw Error('Invalid asset path.');
    await ctx.fs.writeBytes(target, bytes, { kind: 'createIfAbsent' }, signal, policy);
    return `${uriPart(folder)}/${name}`;
  } };
}

// A missing image must not discard earlier images or cause a second OCR bill.
export async function materializeAssets(ctx, { signal }, body, assets, out, policy, resolve) {
  if (!assets.length) return { text: body, notice: '' };
  const paths = new Map();
  let destination;
  try { destination = await writer(ctx, signal, out, policy, resolve); }
  catch { signal.throwIfAborted(); }
  if (destination) for (const asset of assets) {
    signal.throwIfAborted();
    if (!namePattern.test(asset.name)) continue;
    try { paths.set(asset.name, await destination.save(asset)); }
    catch { signal.throwIfAborted(); }
  }
  const text = body.replace(markerPattern, (_, alt, name) => paths.has(name)
    ? `![${alt}](${paths.get(name)})` : `${alt} [image unavailable]`);
  const notices = [];
  if (paths.size) notices.push(`Saved ${paths.size} image asset(s)${destination.dir ? ' to ' + destination.dir : ''}.`);
  if (paths.size < assets.length) notices.push('Some returned images could not be saved; the text was preserved.');
  return { text, notice: notices.join(' ') };
}
