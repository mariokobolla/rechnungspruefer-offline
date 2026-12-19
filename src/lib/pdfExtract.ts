import * as pdfjs from 'pdfjs-dist';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export async function extractPdf(file: File): Promise<{ text: string; attachments: Map<string, string>; pdfUrl: string }> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buffer.slice(0) }).promise;
  const attachments = new Map<string, string>();
  try {
    const items = await pdf.getAttachments();
    if (items) {
      for (const [name, item] of Object.entries(items)) {
        const bytes = (item as { content: Uint8Array }).content;
        attachments.set(name, new TextDecoder('utf-8').decode(bytes));
      }
    }
  } catch { /* Kein Anhang */ }
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const positioned = content.items
      .filter(item => 'str' in item && 'transform' in item)
      .map(item => {
        const textItem = item as unknown as { str: string; transform: number[] };
        return { str: textItem.str, x: textItem.transform[4], y: textItem.transform[5] };
      })
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: Array<Array<{ str: string; x: number; y: number }>> = [];
    for (const item of positioned) {
      const line = lines.find(items => Math.abs(items[0].y - item.y) <= 3);
      if (line) line.push(item);
      else lines.push([item]);
    }
    for (const line of lines) {
      line.sort((a, b) => a.x - b.x);
      let lineText = '';
      let previousRight = 0;
      for (const item of line) {
        if (lineText && item.x > previousRight + 2) lineText += ' ';
        else if (lineText) lineText += ' ';
        lineText += item.str;
        previousRight = item.x + item.str.length;
      }
      text += lineText.trim() + '\n';
    }
  }
  return { text, attachments, pdfUrl: URL.createObjectURL(file) };
}

export async function renderPdfPage(file: File, pageNumber = 1, scale = 2): Promise<HTMLCanvasElement> {
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  const page = await pdf.getPage(pageNumber);
  const viewport = page.getViewport({ scale });
  const canvas = document.createElement('canvas');
  canvas.width = viewport.width;
  canvas.height = viewport.height;
  await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
  return canvas;
}
