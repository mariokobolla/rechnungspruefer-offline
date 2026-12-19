import { createWorker } from 'tesseract.js';

export async function ocrCanvas(canvas: HTMLCanvasElement, onProgress: (percent: number) => void): Promise<string> {
  const base = `${import.meta.env.BASE_URL}tesseract/`;
  const worker = await createWorker('deu', 1, {
    workerPath: `${base}worker.min.js`,
    corePath: `${base}`,
    langPath: `${base}`,
    workerBlobURL: false,
    logger: message => onProgress(Math.round((message.progress || 0) * 100)),
  });
  try {
    const result = await worker.recognize(canvas);
    return result.data.text;
  } finally {
    await worker.terminate();
  }
}
