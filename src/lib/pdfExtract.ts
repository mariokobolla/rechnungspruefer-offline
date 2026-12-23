import * as pdfjs from 'pdfjs-dist';
import type { PdfTextLine, PdfTextItem } from './types';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

export function pdfItemBoxToNormalizedTopLeft(
  baselineX: number,
  baselineY: number,
  itemWidth: number,
  fontHeight: number,
  pageWidth: number,
  pageHeight: number,
): { x: number; y: number; w: number; h: number } {
  const x = Math.max(0, baselineX / pageWidth);
  const y = Math.max(0, (pageHeight - (baselineY + fontHeight)) / pageHeight);
  return {
    x,
    y,
    w: Math.max(0.001, itemWidth / pageWidth),
    h: Math.max(0.001, fontHeight / pageHeight),
  };
}

export async function extractPdf(file: File): Promise<{ text: string; attachments: Map<string, string>; pdfUrl: string; textIndex: PdfTextLine[]; pageCount: number }> {
  const buffer = await file.arrayBuffer();
  const pdf = await pdfjs.getDocument({ data: buffer.slice(0) }).promise;
  const textIndex: PdfTextLine[] = [];
  const attachments = new Map<string, string>();
  const items = await pdf.getAttachments();
  if (items) {
    for (const [id, item] of items) {
      if (!/\.xml$/i.test(item.filename)) continue;
      const bytes = item.content ?? await pdf.getAttachmentContent(id);
      if (!bytes) throw new Error(`PDF-Anhang ${item.filename} konnte nicht gelesen werden.`);
      attachments.set(item.filename, new TextDecoder('utf-8').decode(bytes));
    }
  }
  let text = '';
  for (let i = 1; i <= pdf.numPages; i++) {
    const page = await pdf.getPage(i);
    const content = await page.getTextContent();
    const viewport = page.getViewport({ scale: 1 });
    const positioned = content.items
      .filter(item => 'str' in item && 'transform' in item)
      .map(item => {
        const textItem = item as unknown as { str: string; transform: number[]; width?: number };
        const fontHeight = Math.max(1, Math.abs(textItem.transform[3]) || 10);
        const box = pdfItemBoxToNormalizedTopLeft(
          textItem.transform[4],
          textItem.transform[5],
          Math.max(textItem.width || 0, textItem.str.length * 1),
          fontHeight,
          viewport.width,
          viewport.height,
        );
        return {
          str: textItem.str,
          x: box.x * viewport.width,
          y: box.y * viewport.height,
          w: box.w * viewport.width,
          h: box.h * viewport.height,
        };
      })
      .sort((a, b) => b.y - a.y || a.x - b.x);
    const lines: Array<Array<{ str: string; x: number; y: number; w: number; h: number }>> = [];
    for (const item of positioned) {
      const line = lines.find(items => Math.abs(items[0].y - item.y) <= 3);
      if (line) line.push(item);
      else lines.push([item]);
    }
    for (const line of lines) {
      line.sort((a, b) => a.x - b.x);
      let lineText = '';
      let previousRight = 0;
      const items: PdfTextItem[] = [];
      for (const item of line) {
        if (lineText && item.x > previousRight + 2) lineText += ' ';
        else if (lineText) lineText += ' ';
        lineText += item.str;
        previousRight = item.x + item.str.length;
        items.push({
          text: item.str,
          x: item.x / viewport.width,
          y: item.y / viewport.height,
          w: item.w / viewport.width,
          h: item.h / viewport.height,
        });
      }
      text += lineText.trim() + '\n';
      const minX = Math.min(...items.map(item => item.x));
      const minY = Math.min(...items.map(item => item.y));
      const maxX = Math.max(...items.map(item => item.x + item.w));
      const maxY = Math.max(...items.map(item => item.y + item.h));
      textIndex.push({
        pageNumber: i,
        text: lineText.trim(),
        x: Math.max(0, minX),
        y: Math.max(0, minY),
        w: Math.max(0.001, maxX - minX),
        h: Math.max(0.001, maxY - minY),
        items,
        origin: 'top-left',
      });
    }
  }
  return { text, attachments, pdfUrl: URL.createObjectURL(file), textIndex, pageCount: pdf.numPages };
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
