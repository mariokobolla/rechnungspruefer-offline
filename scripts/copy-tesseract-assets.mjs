import { cp, mkdir, access } from 'node:fs/promises';
import path from 'node:path';

const target = path.resolve('public/tesseract');
await mkdir(target, { recursive: true });

const candidates = [
  path.resolve('node_modules/tesseract.js/dist'),
  path.resolve('node_modules/tesseract.js-core'),
];

for (const source of candidates) {
  try {
    await access(source);
    await cp(source, target, { recursive: true });
  } catch {
    // Graceful fallback: The app reports missing OCR assets.
  }
}
