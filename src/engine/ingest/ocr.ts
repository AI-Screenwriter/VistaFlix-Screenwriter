import { createRequire } from 'node:module';
import path from 'node:path';
import type { PdfPage } from './pdf';
import { unpacked } from './pdf';

const nodeRequire = createRequire(import.meta.url);

export interface OcrReader {
  read(png: Buffer): Promise<NonNullable<PdfPage['ocr']>>;
  close(): Promise<void>;
}

/** English OCR that runs on this computer. No page image leaves the machine. */
export async function createOcr(): Promise<OcrReader> {
  const { createWorker } = await import('tesseract.js');
  const langPath = path.join(path.dirname(unpacked(nodeRequire.resolve('@tesseract.js-data/eng/package.json'))), '4.0.0');
  const worker = await createWorker('eng', 1, {
    langPath,
    gzip: true,
    cacheMethod: 'none',
    workerPath: unpacked(path.join(path.dirname(nodeRequire.resolve('tesseract.js/package.json')), 'src/worker-script/node/index.js')),
  });
  return {
    async read(png) {
      const { data } = await worker.recognize(png, {}, { blocks: true });
      const paragraphs = (data.blocks ?? []).flatMap((b) => b.paragraphs).map((p) => {
        const ws = p.lines.flatMap((l) => l.words);
        let text = '';
        for (const l of p.lines) {
          const t = l.words.map((w) => w.text).join(' ').trim();
          text = /[a-z]-$/.test(text) && /^[a-z]/.test(t) ? text.slice(0, -1) + t : `${text} ${t}`;
        }
        return {
          text: text.trim(),
          confidence: Math.round(ws.reduce((s, w) => s + w.confidence, 0) / Math.max(1, ws.length)),
          uncertain: ws.filter((w) => w.confidence < 70 && /[\p{L}\p{N}]/u.test(w.text)).map((w) => w.text),
        };
      }).filter((p) => p.text);
      return { paragraphs, confidence: Math.round(data.confidence) };
    },
    async close() {
      await worker.terminate();
    },
  };
}
