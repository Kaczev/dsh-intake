// PAGE/BLOCK is a result format, independent of the model and transport.
const header = /^([a-z_]+)((?:<[A-Z]+\d*>)*?)\s*\[\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*,\s*(-?\d+)\s*\]\s*<FORK>/i;

function render(kind, tags, text) {
  if (!text) return '';
  if (kind === 'title') {
    const level = Number(tags.match(/<LEVEL(\d+)>/i)?.[1]) || 1;
    return '#'.repeat(Math.min(6, level)) + ' ' + text.replace(/\r?\n/g, ' ');
  }
  if (kind === 'equation' && !/^\(\d+[a-z]?\)$/i.test(text)) {
    if ((text.startsWith('$$') && text.endsWith('$$')) || (text.startsWith('\\[') && text.endsWith('\\]'))) {
      text = text.slice(2, -2).trim();
    }
    return `$$\n${text}\n$$`;
  }
  if (kind === 'algorithm' && !text.startsWith('```')) {
    let size = 3;
    for (const token of text.matchAll(/`+/g)) size = Math.max(size, token[0].length + 1);
    const fence = '`'.repeat(size);
    return `${fence}\n${text}\n${fence}`;
  }
  return text;
}

function continueBlock(previous, kind, text) {
  if (!previous || !text) return false;
  if (kind === 'append_text' && ['text', 'cross_text'].includes(previous.kind)) {
    const space = /[\w.,;:)\]]$/.test(previous.text) && /^[\w(\[]/.test(text);
    previous.text += (space ? ' ' : '') + text;
    return true;
  }
  if (kind === 'append_table' && previous.kind === 'table' && /<\/table>$/i.test(previous.text) && /^<table\b[^>]*>/i.test(text)) {
    // Only join explicit continuations; never guess whether similar rows are duplicates.
    previous.text = previous.text.slice(0, -8) + '\n' + text.slice(text.indexOf('>') + 1);
    return true;
  }
  return false;
}

export function parseLayout(result, service = {}) {
  const format = service.resultFormat ?? 'auto';
  if (format !== 'layout' && format !== 'auto') return result;
  const input = result.text.trim();
  if (!input.startsWith('<PAGE>') && !input.startsWith('<BLOCK>')) return result;
  const segments = input.split('<PAGE>');
  if (!segments[0]) segments.shift();
  const blocks = [], images = [];
  let valid = 0, invalid = 0, missing = 0, lastText, lastTable;
  for (const [index, segment] of segments.entries()) {
    const page = index + 1;
    if (service.keepPages !== false) blocks.push({ text: `<!-- page: ${page} -->` });
    const raw = segment.split('<BLOCK>');
    let nextText, nextTable;
    for (const [i, value] of raw.entries()) {
      const part = value.trim();
      if (!part) continue;
      const match = i && header.exec(part);
      if (!match) {
        invalid++;
        blocks.push({ text: (i ? '<BLOCK>' : '') + part });
        continue;
      }
      valid++;
      const kind = match[1].toLowerCase();
      const text = part.slice(match[0].length).trim();
      if (kind === 'page_number' && service.keepPages === false) continue;
      if (kind === 'image' || kind === 'chart' || kind === 'figure') {
        const [left, top, right, bottom] = match.slice(3).map(Number);
        if (service.keepImages !== false) {
          if (left >= 0 && top >= 0 && left < right && top < bottom && right <= 1000 && bottom <= 1000) {
            const id = `intake-p${page}-img${images.length + 1}`;
            images.push({ id, page, normalized: true, box: [left, top, right, bottom], pageCount: segments.length });
            blocks.push({ text: `![](${id})` });
          } else missing++;
        }
        // Preserve labels, rich captions and chart values as ordinary searchable text.
        if (text) blocks.push({ text });
        continue;
      }
      if (kind === 'append_text' && continueBlock(lastText, kind, text)) {
        nextText = lastText;
        lastText = undefined;
        continue;
      }
      if (kind === 'append_table' && continueBlock(lastTable, kind, text)) {
        nextTable = lastTable;
        lastTable = undefined;
        continue;
      }
      const block = { kind, text: render(kind, match[2], text) };
      if (block.text) blocks.push(block);
      if (kind === 'cross_text' || (kind === 'text' && nextText?.kind !== 'cross_text')) nextText = block;
      if (kind === 'table') nextTable = block;
    }
    lastText = nextText;
    lastTable = nextTable;
  }
  if (!valid) return result;
  const status = [result.status, invalid && `${invalid} unrecognized layout block(s) retained.`,
    missing && `${missing} figure(s) skipped: invalid coordinates.`].filter(Boolean).join('\n');
  return { ...result, text: blocks.map(b => b.text).join('\n\n'), images, pageCount: segments.length, ...(status && { status }) };
}
