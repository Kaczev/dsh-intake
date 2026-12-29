// Crop only explicit top-left page coordinates. No text extraction or layout guessing.
const pixels = 12_000_000;
const recent = new WeakMap();

function checkDimensions(width, height) {
  if (![width, height].every(n => Number.isSafeInteger(n) && n > 0 && n <= 16384) || width * height > pixels) {
    throw Error('Invalid or excessive figure page dimensions.');
  }
}

function checkRatio({ width, height }, w, h) {
  if (!(w > 0 && h > 0) || !Number.isFinite(w * h) || Math.abs(width * h / (height * w) - 1) > 0.005) {
    throw Error('Figure coordinates do not match the source aspect ratio.');
  }
}

async function raster(bytes, image, signal) {
  const { page, normalized } = image;
  let { width, height } = image;
  if (bytes.toString('ascii', 0, 5) === '%PDF-') {
    const { PDFiumLibrary } = await import('@hyzyla/pdfium');
    const library = await PDFiumLibrary.init();
    let document;
    try {
      signal?.throwIfAborted();
      document = await library.loadDocument(bytes);
      if (page > document.getPageCount() || (normalized && image.pageCount != null && image.pageCount !== document.getPageCount())) {
        throw Error('Invalid PDF figure page or page count.');
      }
      const source = document.getPage(page - 1);
      const { originalWidth, originalHeight } = source.getOriginalSize();
      if (normalized) {
        // The two 0–1000 axes are independent. Render the actual page at up to 144 dpi.
        const scale = Math.min(2, Math.sqrt(pixels / (originalWidth * originalHeight)), 16384 / Math.max(originalWidth, originalHeight));
        width = Math.floor(originalWidth * scale);
        height = Math.floor(originalHeight * scale);
        checkDimensions(width, height);
      } else checkRatio(image, originalWidth, originalHeight);
      return await source.render({ width, height, render: 'bitmap', colorSpace: 'RGBA' });
    } finally {
      document?.destroy();
      library.destroy();
    }
  }
  if (page !== 1 || (normalized && image.pageCount != null && image.pageCount !== 1)) throw Error('Invalid raster figure page.');
  if (bytes.toString('latin1', 0, 8) === '\x89PNG\r\n\x1a\n') {
    // Check dimensions before inflation; the interlaced path has no inflation bound.
    if (bytes.length < 33 || bytes.toString('ascii', 12, 16) !== 'IHDR' || bytes[28] !== 0) throw Error('Unsupported PNG header.');
    checkDimensions(bytes.readUInt32BE(16), bytes.readUInt32BE(20));
    const { PNG } = await import('pngjs');
    return PNG.sync.read(bytes);
  }
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) {
    const { default: jpeg } = await import('jpeg-js');
    return jpeg.decode(bytes, { maxResolutionInMP: pixels / 1e6, maxMemoryUsageInMB: 128, tolerantDecoding: false });
  }
  throw Error('Figure cropping requires a PDF, PNG or JPEG source.');
}

export async function cropFigure(file, image, signal) {
  signal?.throwIfAborted();
  const { page, normalized, box } = image;
  const width = normalized ? 1000 : image.width, height = normalized ? 1000 : image.height;
  checkDimensions(width, height);
  if (!Number.isSafeInteger(page) || page < 1 || !Array.isArray(box) || box.length !== 4 || !box.every(Number.isFinite)) {
    throw Error('Missing figure page or coordinates.');
  }
  const [x0, y0, x1, y1] = box;
  if (x0 < 0 || y0 < 0 || x1 <= x0 || y1 <= y0 || x1 > width || y1 > height) throw Error('Invalid figure bounds.');
  const { bytes } = file;
  if (!(bytes instanceof Uint8Array) || bytes.length > 100 * 1024 ** 2) throw Error('Invalid or excessive figure source.');
  // Multiple figures often reference one page; retain at most one raster per live input.
  const key = normalized ? `normalized:${page}:${image.pageCount}` : `${page}:${width}:${height}`;
  let source = recent.get(bytes);
  if (source?.key !== key) {
    const data = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const bitmap = await raster(data, image, signal);
    checkDimensions(bitmap.width, bitmap.height);
    if (!normalized) checkRatio(image, bitmap.width, bitmap.height);
    source = { ...bitmap, key };
    recent.set(bytes, source);
  }
  signal?.throwIfAborted();
  const x = Math.floor(x0 * source.width / width), y = Math.floor(y0 * source.height / height);
  const w = Math.ceil(x1 * source.width / width) - x, h = Math.ceil(y1 * source.height / height) - y;
  checkDimensions(w, h);
  const data = Buffer.alloc(w * h * 4);
  for (let i = 0; i < h; i++) {
    const offset = ((y + i) * source.width + x) * 4;
    data.set(source.data.subarray(offset, offset + w * 4), i * w * 4);
  }
  const { PNG } = await import('pngjs');
  signal?.throwIfAborted();
  return PNG.sync.write({ width: w, height: h, data }, { deflateLevel: 3 });
}
