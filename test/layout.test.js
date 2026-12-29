import test from 'node:test';
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { parseLayout } from '../src/layout.js';
import { localize } from '../src/images.js';

const block = (kind, content) => `<BLOCK>${kind}[10, 25, 850, 925]<FORK>${content}`;

test('layout tags produce Markdown in reading order and keep existing warnings', () => {
  const result = parseLayout({ text: '<PAGE>' + block('title<LEVEL2>', '章\n节') + block('equation', '\\[x=2\\]') +
    block('equation', '(3)') + block('algorithm', 'const n = 4;') + block('chart', '图一') + block('other', '尾注'), status: 'Truncated.' });
  assert.equal(result.status, 'Truncated.');
  assert.equal(result.text, '<!-- page: 1 -->\n\n## 章 节\n\n$$\nx=2\n$$\n\n(3)\n\n```\nconst n = 4;\n```\n\n![](intake-p1-img1)\n\n图一\n\n尾注');
  assert.deepEqual(result.images[0], { id:'intake-p1-img1', page:1, normalized:true, box:[10,25,850,925], pageCount:1 });
});

test('explicit continuations join across pages; untagged tables and paragraphs stay separate', () => {
  const result = parseLayout({ text:'<PAGE>' + block('cross_text','Hello') + block('table','<table><tr><td>A</td></tr></table>') +
    '<PAGE>' + block('append_text','world') + block('append_table','<table><tr><td>B</td></tr></table>') + block('text','End') }, { resultFormat:'layout' });
  assert.equal(result.text, '<!-- page: 1 -->\n\nHello world\n\n<table><tr><td>A</td></tr>\n<tr><td>B</td></tr></table>\n\n<!-- page: 2 -->\n\nEnd');
  assert.equal(result.pageCount, 2);
});

test('ordinary Markdown, plain text and incomplete headers are preserved', () => {
  for (const text of ['\n# Heading\n', 'Text: <PAGE>' + block('image', 'a'), '<PAGE><BLOCK>title[...']) {
    const result = { text };
    assert.equal(parseLayout(result), result);
  }
  const raw = { text: '<PAGE>' + block('title', 'Hello') };
  for (const resultFormat of ['markdown','text']) assert.equal(parseLayout(raw, { resultFormat }), raw);
  const damaged = parseLayout({ text:block('text', 'Visible') + '<BLOCK>unknown?<BLOCK>image[-1, 0, 1, 10]<FORK>Caption' });
  assert.match(damaged.status, /unrecognized.*\n.*invalid coordinates/);
  assert.match(damaged.text, /Visible[\s\S]*unknown\?[\s\S]*Caption/);
  assert.deepEqual(damaged.images, []);
});

test('page and image switches are respected, including caption text', () => {
  const result = parseLayout({ text: '<PAGE>' + block('page_number','22') + block('image', 'Caption') + '<PAGE>' + block('text','Next') },
    { keepImages:false, keepPages:false });
  assert.equal(result.text, 'Caption\n\nNext');
  assert.deepEqual(result.images, []);
});

test('normalized image is localized at the marked position from a non-square source', async () => {
  const bytes = PNG.sync.write(new PNG({ width:100, height:200 }));
  const layout = parseLayout({ text: '<PAGE>' + block('text', 'First') + '<BLOCK>image[100,200,500,900]<FORK>' + block('text', 'Last') });
  const result = await localize(layout, { bytes }, {}, new AbortController().signal);
  assert.equal(result.assets.length, 1);
  const bitmap = PNG.sync.read(result.assets[0].bytes);
  assert.deepEqual([bitmap.width, bitmap.height], [40,140]);
  assert.ok(result.text.includes(`First\n\n![](intake-asset:${result.assets[0].name})\n\nLast`));
});
