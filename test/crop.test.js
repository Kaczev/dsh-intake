import test from 'node:test';
import assert from 'node:assert/strict';
import { PDFDocument, rgb } from 'pdf-lib';
import { PNG } from 'pngjs';
import jpeg from 'jpeg-js';
import { cropFigure } from '../src/crop.js';

const region = { page: 1, width: 100, height: 50, box: [55, 5, 95, 20] };
const signal = new AbortController().signal;

function checkRed(png, width, height) {
  assert.ok(Buffer.isBuffer(png));
  const image = PNG.sync.read(png);
  assert.deepEqual([image.width, image.height], [width, height]);
  const [r, g, b, a] = image.data;
  assert.ok(r > 240 && g < 10 && b < 10 && a === 255);
}

test('PDF figures use one-based pages, top-left coordinates and the reported resolution', async () => {
  const pdf = await PDFDocument.create();
  pdf.addPage([200, 100]);
  const page = pdf.addPage([200, 100]);
  page.drawRectangle({ x: 100, y: 50, width: 100, height: 50, color: rgb(1, 0, 0) });
  const file = { name: 'book.pdf', bytes: await pdf.save() };
  checkRed(await cropFigure(file, { ...region, page: 2 }, signal), 40, 15);
  checkRed(await cropFigure(file, { ...region, page: 2, box: [55, 7, 65, 17] }, signal), 10, 10);
  const normalized = { page: 2, normalized: true, box: [550, 100, 950, 400], pageCount: 2 };
  checkRed(await cropFigure(file, normalized, signal), 160, 60);
  await assert.rejects(cropFigure(file, { ...normalized, pageCount: 3 }, signal), /page count/);
  await assert.rejects(cropFigure(file, { ...region, page: 3 }, signal), /page/);
  await assert.rejects(cropFigure(file, { ...region, height: 100 }, signal), /aspect ratio/);
});

test('PNG and JPEG crops map downscaled coordinates to original raster pixels', async () => {
  const image = new PNG({ width: 200, height: 100 });
  image.data.fill(0);
  for (let y = 0; y < 50; y++) for (let x = 100; x < 200; x++) image.data.writeUInt32BE(0xff0000ff, 4 * (200 * y + x));
  for (const bytes of [PNG.sync.write(image), jpeg.encode(image, 95).data]) {
    checkRed(await cropFigure({ bytes }, region, signal), 80, 30);
    checkRed(await cropFigure({ bytes }, { normalized: true, page: 1, box: [550, 100, 950, 400] }, signal), 80, 30);
    await assert.rejects(cropFigure({ bytes }, { ...region, height: 60 }, signal), /aspect ratio/);
  }
});

test('unknown geometry, out-of-page bounds, excessive images and cancellation stop before cropping', async () => {
  for (const invalid of [{ page: 0 }, { width: undefined }, { height: 1e9 }, { box: [0, 0, NaN, 10] },
    { box: [-1, 1, 10, 10] }, { box: [0, 0, 40, 51] }, { box: [9, 3, 9, 8] }]) {
    await assert.rejects(cropFigure({}, { ...region, ...invalid }, signal), /dimension|coordinates|bounds/);
  }
  const bytes = PNG.sync.write(new PNG({ width: 1, height: 1 }));
  bytes.writeUInt32BE(100000, 16);
  await assert.rejects(cropFigure({ bytes }, region, signal), /dimension/);
  await assert.rejects(cropFigure({}, region, AbortSignal.abort()), { name: 'AbortError' });
});
