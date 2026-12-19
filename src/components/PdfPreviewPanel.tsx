import { useEffect, useMemo, useRef, useState } from 'react';
import * as pdfjs from 'pdfjs-dist';
import type { Invoice, PdfTextLine } from '../lib/types';
import { locateFieldInPdf } from '../lib/pdfLocator';

pdfjs.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();

interface Props {
  invoice: Invoice;
  activeField: string;
  textIndex: PdfTextLine[];
}

export default function PdfPreviewPanel({ invoice, activeField, textIndex }: Props) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const viewerRef = useRef<HTMLDivElement>(null);
  const magnifierRef = useRef<HTMLCanvasElement>(null);
  const renderTaskRef = useRef<{ cancel: () => void } | null>(null);
  const pdfRef = useRef<pdfjs.PDFDocumentProxy | null>(null);
  const [pageNumber, setPageNumber] = useState(1);
  const [pageCount, setPageCount] = useState(invoice.pdfPageCount || 1);
  const [zoomPercent, setZoomPercent] = useState(100);
  const [fit, setFit] = useState(false);
  const [autoMagnifier, setAutoMagnifier] = useState(true);
  const [canvasSize, setCanvasSize] = useState({ width: 600, height: 800 });
  const [loadingError, setLoadingError] = useState('');

  const activeValue = (invoice as unknown as Record<string, unknown>)[activeField];
  const hits = useMemo(() => locateFieldInPdf(
    activeField,
    typeof activeValue === 'number' || typeof activeValue === 'string' ? activeValue : '',
    invoice,
    textIndex,
  ), [activeField, activeValue, invoice, textIndex]);
  const hit = hits?.find(match => match.pageNumber === pageNumber) || null;

  useEffect(() => {
    let disposed = false;
    pdfRef.current = null;
    setLoadingError('');
    if (!invoice.pdfFile) return;
    (async () => {
      try {
        const bytes = await invoice.pdfFile!.arrayBuffer();
        const pdf = await pdfjs.getDocument({ data: bytes.slice(0) }).promise;
        if (disposed) return;
        pdfRef.current = pdf;
        setPageCount(pdf.numPages);
        setPageNumber(1);
      } catch {
        if (!disposed) setLoadingError('Die PDF-Originaldatei konnte in dieser Sitzung nicht geöffnet werden.');
      }
    })();
    return () => { disposed = true; };
  }, [invoice.pdfFile]);

  useEffect(() => {
    if (!hits?.length) return;
    const target = hits[0].pageNumber;
    if (target !== pageNumber) setPageNumber(target);
  }, [activeField, hits, pageNumber]);

  useEffect(() => {
    let disposed = false;
    const pdf = pdfRef.current;
    const canvas = canvasRef.current;
    if (!pdf || !canvas) return;
    renderTaskRef.current?.cancel();
    (async () => {
      try {
        const page = await pdf.getPage(pageNumber);
        if (disposed) return;
        const base = page.getViewport({ scale: 1 });
        let cssScale = zoomPercent / 100;
        if (fit) {
          const available = Math.max(300, (viewerRef.current?.clientWidth || 620) - 24);
          cssScale = available / base.width;
        }
        const cssViewport = page.getViewport({ scale: cssScale });
        const dpr = Math.max(1, window.devicePixelRatio || 1);
        const highViewport = page.getViewport({ scale: cssScale * dpr });
        canvas.width = highViewport.width;
        canvas.height = highViewport.height;
        canvas.style.width = `${cssViewport.width}px`;
        canvas.style.height = `${cssViewport.height}px`;
        setCanvasSize({ width: cssViewport.width, height: cssViewport.height });
        const context = canvas.getContext('2d');
        if (!context) return;
        const task = page.render({ canvas, canvasContext: context, viewport: highViewport });
        renderTaskRef.current = task;
        await task.promise;
        if (disposed) return;
        drawMagnifier(canvas);
      } catch (error) {
        if (!disposed && !(error instanceof Error && /cancel/i.test(error.message))) {
          setLoadingError('Die PDF-Seite konnte nicht gerendert werden.');
        }
      }
    })();
    return () => {
      disposed = true;
      renderTaskRef.current?.cancel();
    };
  }, [pageNumber, zoomPercent, fit, activeField, hits]);

  useEffect(() => {
    if (!hit || !viewerRef.current) return;
    viewerRef.current.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [hit]);

  function drawMagnifier(sourceCanvas: HTMLCanvasElement) {
    const target = hits?.find(match => match.pageNumber === pageNumber);
    const magnifier = magnifierRef.current;
    if (!magnifier) return;
    if (!target || !autoMagnifier) {
      const context = magnifier.getContext('2d');
      if (context) context.clearRect(0, 0, magnifier.width, magnifier.height);
      return;
    }
    const context = magnifier.getContext('2d');
    if (!context) return;
    const padding = 0.055;
    const sx = Math.max(0, target.x - padding);
    const sy = Math.max(0, target.y - padding);
    const sx2 = Math.min(1, target.x + target.w + padding);
    const sy2 = Math.min(1, target.y + target.h + padding);
    const cropX = sx * sourceCanvas.width;
    const cropY = sy * sourceCanvas.height;
    const cropW = Math.max(1, (sx2 - sx) * sourceCanvas.width);
    const cropH = Math.max(1, (sy2 - sy) * sourceCanvas.height);
    const zoom = 3;
    magnifier.width = Math.round(cropW * zoom);
    magnifier.height = Math.round(cropH * zoom);
    context.clearRect(0, 0, magnifier.width, magnifier.height);
    context.imageSmoothingEnabled = true;
    context.imageSmoothingQuality = 'high';
    context.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, magnifier.width, magnifier.height);
    const hx = ((target.x - sx) / (sx2 - sx)) * magnifier.width;
    const hy = ((target.y - sy) / (sy2 - sy)) * magnifier.height;
    const hw = (target.w / (sx2 - sx)) * magnifier.width;
    const hh = (target.h / (sy2 - sy)) * magnifier.height;
    context.strokeStyle = '#2563eb';
    context.lineWidth = 3;
    context.strokeRect(hx, hy, hw, hh);
  }

  if (!invoice.pdfFile) {
    return (
      <aside className="pdf-panel">
        <div className="pdf-info-card">
          <b>Keine PDF-Originaldatei in dieser Sitzung vorhanden</b>
          <span>Nur strukturierte Daten geladen.</span>
        </div>
      </aside>
    );
  }

  const labels: Record<string, string> = {
    lieferantenName: 'Lieferantenname',
    iban: 'IBAN',
    bic: 'BIC',
    ustIdNr: 'USt-IdNr.',
    rechnungsNr: 'Rechnungsnummer',
    rechnungsDatum: 'Rechnungsdatum',
    faelligkeit: 'Fälligkeit',
    netto: 'Netto-Betrag',
    mwst: 'MwSt.-Betrag',
    brutto: 'Brutto-Betrag',
    verwendungszweck: 'Verwendungszweck',
  };

  return (
    <aside className="pdf-panel" ref={viewerRef}>
      <div className="pdf-toolbar">
        <button aria-label="Vorherige Seite" onClick={() => setPageNumber(value => Math.max(1, value - 1))} disabled={pageNumber <= 1}>◀</button>
        <span>Seite {pageNumber} / {pageCount}</span>
        <button aria-label="Nächste Seite" onClick={() => setPageNumber(value => Math.min(pageCount, value + 1))} disabled={pageNumber >= pageCount}>▶</button>
        <span className="toolbar-divider" />
        <button aria-label="Verkleinern" onClick={() => { setFit(false); setZoomPercent(value => Math.max(50, value - 10)); }}>−</button>
        <button onClick={() => setFit(true)}>{fit ? 'Anpassen' : `${zoomPercent} %`}</button>
        <button aria-label="Vergrößern" onClick={() => { setFit(false); setZoomPercent(value => Math.min(250, value + 10)); }}>+</button>
        <label className="auto-lupe"><input type="checkbox" checked={autoMagnifier} onChange={e => setAutoMagnifier(e.target.checked)} /> Auto-Lupe</label>
      </div>

      {activeField && (
        <div className="magnifier-bar">
          {hits?.length && autoMagnifier
            ? <><b>Lupe: {labels[activeField] || activeField} · Seite {hits[0].pageNumber}</b><canvas ref={magnifierRef} /></>
            : <span>Keine direkte Fundstelle auf der PDF gefunden</span>}
        </div>
      )}

      {loadingError && <div className="pdf-error">{loadingError}</div>}
      <div className="pdf-scroll">
        <div className="pdf-canvas-wrap" style={{ width: canvasSize.width, height: canvasSize.height }}>
          <canvas ref={canvasRef} />
          {hit && (
            <div className="pdf-highlight" style={{
              left: `${hit.x * 100}%`,
              top: `${hit.y * 100}%`,
              width: `${hit.w * 100}%`,
              height: `${hit.h * 100}%`,
            }} />
          )}
        </div>
      </div>
    </aside>
  );
}
