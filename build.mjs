import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { Script } from 'node:vm';

const shared = (await readFile('src/shared.js', 'utf8')).replace(/^export /gm, '');
const client = await readFile('client.js', 'utf8');
const marker = '/* INTAKE_SHARED */';
if (client.split(marker).length !== 2) throw Error('Expected one shared module marker.');
const bundle = client.replace(marker, () => shared).replaceAll('\r\n', '\n');
new Script(bundle, { filename: 'dist/client.js' });
await mkdir('dist', { recursive: true });
await writeFile('dist/client.js', bundle);
