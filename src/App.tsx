import { useEffect, useMemo, useState } from 'react';
import { ShieldCheck, Upload, Users, Scale, Trash2, Info, Download, FileArchive, Search } from 'lucide-react';
import type { AccountingRow, Creditor, Invoice, ReconcileResult } from './lib/types';
import { sha256 } from './lib/hash';
import { extractPdf, renderPdfPage } from './lib/pdfExtract';
import { ocrCanvas } from './lib/ocr';
import { parseInvoiceText } from './lib/invoiceParser';
import { parseInvoiceXml } from './lib/zugferd';
import { isValidIban } from './lib/iban';
import { matchCreditor } from './lib/matcher';
import { downloadText, downloadZip, invoiceMarkdown, invoiceXml } from './lib/exporters';
import { demoAccounting, demoCreditors, demoInvoices } from './lib/demoData';
import { parseFlexibleCsv, reconcile } from './lib/reconcile';
import PdfPreviewPanel from './components/PdfPreviewPanel';

const tabs = [
  { id: 'rechnungen', label: 'Rechnungen verarbeiten', icon: Upload },
  { id: 'kreditoren', label: 'Kreditoren-Stammdaten', icon: Users },
  { id: 'abgleich', label: 'Buchhaltungs-Abgleich', icon: Scale },
] as const;

function invoiceFromXml(data: Partial<Invoice>, file: File, hash: string, quelle: Invoice['quelle']): Invoice {
  return {
    id: crypto.randomUUID(), dateiname: file.name, hash, quelle,
    rechnungsNr: data.rechnungsNr || '', rechnungsDatum: data.rechnungsDatum || '',
    faelligkeit: data.faelligkeit || '', netto: data.netto ?? 0, mwst: data.mwst ?? 0,
    brutto: data.brutto ?? 0, waehrung: data.waehrung || '', iban: data.iban || '',
    bic: data.bic || '', ustIdNr: data.ustIdNr || '', lieferantenName: data.lieferantenName || '',
    verwendungszweck: data.verwendungszweck || '', zahlungsart: data.zahlungsart, steuerhinweis: data.steuerhinweis,
    kreditorenNr: '', kontoinhaber: '', verarbeitungsHinweis: '',
    gefundenIbans: data.iban ? [{ iban: data.iban, bic: data.bic || '' }] : [],
  };
}

export default function App() {
  const [active, setActive] = useState<(typeof tabs)[number]['id']>('rechnungen');
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [creditors, setCreditors] = useState<Creditor[]>([]);
  const [accounting, setAccounting] = useState<AccountingRow[]>([]);
  const [selectedId, setSelectedId] = useState('');
  const [ocrProgress, setOcrProgress] = useState<Record<string, number>>({});
  const [infoOpen, setInfoOpen] = useState(false);
  const [optInStorage, setOptInStorage] = useState(false);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('Alle');
  const [activeField, setActiveField] = useState('');
  const [importErrors, setImportErrors] = useState<string[]>([]);

  useEffect(() => {
    const saved = localStorage.getItem('rechnungspruefer-creditors');
    if (saved) setCreditors(JSON.parse(saved));
  }, []);
  useEffect(() => {
    if (optInStorage) localStorage.setItem('rechnungspruefer-creditors', JSON.stringify(creditors));
  }, [creditors, optInStorage]);

  const selected = invoices.find(i => i.id === selectedId);
  const duplicateHashes = useMemo(() => {
    const counts = new Map<string, number>();
    invoices.forEach(i => counts.set(i.hash, (counts.get(i.hash) || 0) + 1));
    return counts;
  }, [invoices]);

  async function processFiles(files: FileList) {
    setImportErrors([]);
    for (const file of Array.from(files)) {
      if (!/\.(pdf|xml)$/i.test(file.name)) continue;
      let pdfUrl = '';
      try {
        if (/\.xml$/i.test(file.name)) {
          const parsed = parseInvoiceXml(await file.text());
          if (!parsed.found || !parsed.invoice) throw new Error('Ungültige oder nicht unterstützte Rechnungs-XML.');
          addInvoice(invoiceFromXml(parsed.invoice, file, await sha256(file), 'XML'));
          continue;
        }
        const hash = await sha256(file);
        const extracted = await extractPdf(file);
        pdfUrl = extracted.pdfUrl;
        let invoice: Invoice;
        let source: Invoice['quelle'] = 'PDF-Text';
        let text = extracted.text;
        const preferred = ['factur-x.xml', 'zugferd-invoice.xml', 'xrechnung.xml'];
        const attachmentName = preferred.find(name => Array.from(extracted.attachments.keys()).some(k => k.toLowerCase().includes(name)));
        if (attachmentName) {
          const actualName = Array.from(extracted.attachments.keys()).find(k => k.toLowerCase().includes(attachmentName))!;
          const parsed = parseInvoiceXml(extracted.attachments.get(actualName) || '');
          if (!parsed.found || !parsed.invoice) throw new Error(`Ungültige oder nicht unterstützte Rechnungs-XML im PDF-Anhang ${actualName}.`);
          invoice = { ...invoiceFromXml(parsed.invoice, file, hash, 'ZUGFeRD'),
            pdfUrl, pdfFile: file, textIndex: extracted.textIndex, pdfPageCount: extracted.pageCount };
          addInvoice(invoice); continue;
        }
        if (text.trim().length < 40) {
          source = 'OCR';
          try {
            const canvas = await renderPdfPage(file);
            text = await ocrCanvas(canvas, percent => setOcrProgress(old => ({ ...old, [file.name]: percent })));
          } catch {
            text = '';
            setOcrProgress(old => ({ ...old, [file.name]: -1 }));
          }
        }
        invoice = parseInvoiceText(text, { id: crypto.randomUUID(), dateiname: file.name, hash, quelle: source, pdfUrl });
        invoice.pdfFile = file;
        invoice.textIndex = extracted.textIndex;
        invoice.pdfPageCount = extracted.pageCount;
        if (!text.trim()) invoice.verarbeitungsHinweis = 'OCR-Dateien fehlen oder OCR konnte nicht ausgeführt werden.';
        addInvoice(invoice);
      } catch (error) {
        if (pdfUrl) URL.revokeObjectURL(pdfUrl);
        setImportErrors(old => [...old, `${file.name}: ${error instanceof Error ? error.message : String(error)}`]);
      }
    }
  }

  function addInvoice(invoice: Invoice) {
    setInvoices(old => {
      const withMatch = matchCreditor(invoice, creditors);
      if (withMatch.creditor) {
        invoice.kreditorenNr = withMatch.creditor.kreditorenNr;
        invoice.kontoinhaber = withMatch.creditor.kontoinhaber;
        if (withMatch.warning) invoice.verarbeitungsHinweis = [invoice.verarbeitungsHinweis, withMatch.warning].filter(Boolean).join(' ');
      }
      const duplicate = old.some(i => i.hash === invoice.hash || (i.rechnungsNr && i.rechnungsNr === invoice.rechnungsNr && i.kreditorenNr === invoice.kreditorenNr));
      if (duplicate) invoice.verarbeitungsHinweis = [invoice.verarbeitungsHinweis, 'Mögliche Dublette erkannt.'].filter(Boolean).join(' ');
      setSelectedId(invoice.id);
      return [...old, invoice];
    });
  }

  function updateInvoice(patch: Partial<Invoice>) {
    if (!selected) return;
    const next = { ...selected, ...patch };
    const match = matchCreditor(next, creditors);
    if (match.creditor) {
      next.kreditorenNr = match.creditor.kreditorenNr;
      next.kontoinhaber = match.creditor.kontoinhaber;
      next.verarbeitungsHinweis = match.warning || '';
    }
    setInvoices(old => old.map(i => i.id === next.id ? next : i));
  }

  async function importCreditors(file: File) {
    const text = await file.text();
    let next: Creditor[] = [];
    if (/\.json$/i.test(file.name)) next = JSON.parse(text);
    else if (/\.xml$/i.test(file.name)) {
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      next = Array.from(doc.querySelectorAll('kreditor')).map(node => ({
        kreditorenNr: node.querySelector('kreditorenNr')?.textContent || '',
        kontoinhaber: node.querySelector('kontoinhaber')?.textContent || '',
        alias: node.querySelector('alias')?.textContent || '',
        iban: node.querySelector('iban')?.textContent || '',
        bic: node.querySelector('bic')?.textContent || '',
        ustIdNr: node.querySelector('ustIdNr')?.textContent || '',
      }));
    } else {
      const rows = parseFlexibleCsv(text);
      next = rows.map(row => {
        const get = (...names: string[]) => names.map(n => row[n.toLowerCase()]).find(Boolean) || '';
        return { kreditorenNr: get('kreditorennr', 'kreditoren_nr', 'kreditor'), kontoinhaber: get('kontoinhaber', 'name'), alias: get('alias'), iban: get('iban'), bic: get('bic'), ustIdNr: get('ustidnr', 'ustid', 'ust_id') };
      });
    }
    setCreditors(next.filter(c => c.kreditorenNr || c.iban));
  }

  async function importAccounting(file: File) {
    const text = await file.text();
    let rows: AccountingRow[] = [];
    if (/\.xml$/i.test(file.name)) {
      const doc = new DOMParser().parseFromString(text, 'application/xml');
      rows = Array.from(doc.querySelectorAll('datensatz, rueckmeldung, row')).map(node => ({
        rechnungsNr: node.querySelector('rechnungsNr, RechnungsNr')?.textContent || '',
        kreditorenNr: node.querySelector('kreditorenNr, KreditorenNr')?.textContent || '',
        brutto: Number((node.querySelector('brutto, Brutto')?.textContent || '0').replace(',', '.')),
        buchungsdatum: node.querySelector('buchungsdatum, Buchungsdatum')?.textContent || '',
        status: node.querySelector('status, Status')?.textContent || '',
        bemerkung: node.querySelector('bemerkung, Bemerkung')?.textContent || '',
      }));
    } else {
      rows = parseFlexibleCsv(text).map(row => {
        const get = (name: string) => row[name.toLowerCase()] || Object.entries(row).find(([k]) => k.toLowerCase().includes(name))?.[1] || '';
        return { rechnungsNr: get('rechnungsnr'), kreditorenNr: get('kreditorennr'), brutto: Number(get('brutto').replace(/\./g, '').replace(',', '.') || 0), buchungsdatum: get('buchungsdatum'), status: get('status'), bemerkung: get('bemerkung') };
      });
    }
    setAccounting(rows);
  }

  async function importInvoiceXmlFiles(files: FileList) {
    for (const file of Array.from(files)) {
      const doc = new DOMParser().parseFromString(await file.text(), 'application/xml');
      const value = (tag: string) => doc.querySelector(tag)?.textContent || '';
      const invoice: Invoice = {
        id: crypto.randomUUID(), dateiname: file.name, hash: await sha256(file), quelle: 'XML',
        rechnungsNr: value('rechnungsNr'), rechnungsDatum: value('rechnungsDatum'), faelligkeit: value('faelligkeit'),
        netto: Number(value('netto')), mwst: Number(value('mwst')), brutto: Number(value('brutto')),
        waehrung: value('waehrung') || 'EUR', iban: value('zahlungsart') === 'lastschrift' ? '' : value('iban'), bic: value('zahlungsart') === 'lastschrift' ? '' : value('bic'), ustIdNr: value('ustIdNr'),
        lieferantenName: value('lieferantenName'), verwendungszweck: value('verwendungszweck'),
        zahlungsart: value('zahlungsart') === 'lastschrift' ? 'lastschrift' : undefined,
        steuerhinweis: value('steuerhinweis') === 'reverse-charge' ? 'reverse-charge' : undefined,
        kreditorenNr: value('kreditorenNr'), kontoinhaber: value('kontoinhaber'), verarbeitungsHinweis: '',
        gefundenIbans: value('zahlungsart') !== 'lastschrift' && value('iban') ? [{ iban: value('iban'), bic: value('bic') }] : [],
      };
      addInvoice(invoice);
    }
  }

  function loadDemo() {
    setCreditors(demoCreditors());
    setInvoices(demoInvoices());
    setAccounting(demoAccounting());
    setSelectedId(demoInvoices()[0].id);
  }

  function clearLocalData() {
    invoices.forEach(invoice => {
      if (invoice.pdfUrl) URL.revokeObjectURL(invoice.pdfUrl);
    });
    setInvoices([]); setCreditors([]); setAccounting([]); setSelectedId(''); setActiveField(''); setImportErrors([]);
    localStorage.removeItem('rechnungspruefer-creditors');
  }

  const results: ReconcileResult[] = reconcile(invoices, accounting);
  const visibleResults = results.filter(r => filter === 'Alle' || r.status === filter);

  return (
    <div className="app">
      <header>
        <div>
          <span className="brand">RechnungsPrüfer <b>Offline</b></span>
          <span className="status"><ShieldCheck size={15} /> 100 % Lokal im Browser · Kein Upload</span>
        </div>
        <div className="header-actions">
          <button className="ghost" onClick={() => setInfoOpen(true)}><Info size={16} /> Wie prüfen?</button>
          <button className="ghost" onClick={loadDemo}>Demo-Daten laden</button>
          <button className="danger" onClick={clearLocalData}><Trash2 size={16} /> Alle lokalen Daten sofort löschen</button>
        </div>
      </header>

      <div className="tabs">
        {tabs.map(({ id, label, icon: Icon }) => <button key={id} className={active === id ? 'active' : ''} onClick={() => setActive(id)}><Icon size={18} />{label}</button>)}
      </div>

      <main>
        <div className="disclaimer">Prototyp zur Prüfung &amp; Überweisungsvorbereitung – vor jeder Überweisung manuell gegen Originalbeleg prüfen. Original-PDFs werden niemals verändert (GoBD).</div>
        {importErrors.map((error, index) => <div className="warning red" role="alert" key={index}>{error}</div>)}

        {active === 'rechnungen' && (
          <section className="grid">
            <div className="panel list-panel">
              <label className="upload" onDragOver={e => e.preventDefault()} onDrop={e => { e.preventDefault(); processFiles(e.dataTransfer.files); }}>
                <Upload size={26} />
                <b>PDF- oder XML-Dateien auswählen</b>
                <span>Mehrfachauswahl und Drag &amp; Drop</span>
                <input type="file" accept=".pdf,.xml" multiple onChange={e => e.target.files && processFiles(e.target.files)} />
              </label>
              <div className="list">
                {invoices.map(invoice => (
                  <button key={invoice.id} className={`invoice-row ${selectedId === invoice.id ? 'selected' : ''}`} onClick={() => setSelectedId(invoice.id)}>
                    <b>{invoice.rechnungsNr || invoice.dateiname}</b>
                    <span>{invoice.quelle} · {invoice.brutto.toFixed(2)} €</span>
                    {(duplicateHashes.get(invoice.hash)! > 1 || invoice.verarbeitungsHinweis.includes('Dublette')) && <em>Dublette</em>}
                  </button>
                ))}
              </div>
            </div>
            {selected ? (
              <div className="detail pdf-detail-layout">
                <div className="panel form-panel">
                  <h2>Rechnungsdaten</h2>
                  <div className="field-tip">Tipp: Feld anklicken oder mit Tab wechseln – rechts springt die Lupe direkt zur passenden Stelle in der PDF.</div>
                  {Object.entries(ocrProgress).length > 0 && <div className="ocr">OCR-Fortschritt: {Object.values(ocrProgress).map(v => v < 0 ? 'Dateien fehlen / fehlgeschlagen' : `${v}%`).join(', ')}</div>}
                  {selected.zahlungsart === 'lastschrift' && <div className="warning red">Lastschrift: Der Betrag wird eingezogen. Keine Überweisung anhand dieser Rechnung veranlassen.</div>}
                  {selected.steuerhinweis === 'reverse-charge' && <div className="warning">Reverse Charge: Steuerschuldnerschaft des Leistungsempfängers prüfen.</div>}
                  {selected.verarbeitungsHinweis && <div className={selected.verarbeitungsHinweis.includes('Abweichende') ? 'warning red' : 'warning'}>{selected.verarbeitungsHinweis}</div>}
                  {selected.gefundenIbans.length > 1 && (
                    <label>Gefundene IBAN auswählen
                      <select value={selected.iban} onFocus={() => setActiveField('iban')} onChange={e => {
                        setActiveField('iban');
                        const entry = selected.gefundenIbans.find(item => item.iban === e.target.value);
                        updateInvoice({ iban: e.target.value, bic: entry?.bic || selected.bic });
                      }}>
                        {selected.gefundenIbans.map(entry => <option key={entry.iban} value={entry.iban}>{entry.iban}{entry.bic ? ` – ${entry.bic}` : ''}</option>)}
                      </select>
                    </label>
                  )}
                  <div className="fields">
                    {([
                      ['rechnungsNr', 'Rechnungsnummer'], ['rechnungsDatum', 'Rechnungsdatum'], ['faelligkeit', 'Fälligkeit'],
                      ['netto', 'Netto'], ['mwst', 'MwSt'], ['brutto', 'Brutto'], ['waehrung', 'Währung'],
                      ['iban', 'IBAN'], ['bic', 'BIC'], ['ustIdNr', 'USt-IdNr.'], ['lieferantenName', 'Lieferantenname'], ['verwendungszweck', 'Verwendungszweck'],
                    ] as [keyof Invoice, string][]).map(([key, label]) => (
                      <label key={key} className={activeField === key ? 'active-field' : ''}>{label}<input
                        type={['netto', 'mwst', 'brutto'].includes(key) ? 'number' : 'text'}
                        disabled={selected.zahlungsart === 'lastschrift' && (key === 'iban' || key === 'bic')}
                        value={String(selected[key] ?? '')}
                        onFocus={() => setActiveField(key)}
                        onClick={() => setActiveField(key)}
                        onChange={e => updateInvoice({ [key]: ['netto', 'mwst', 'brutto'].includes(key) ? Number(e.target.value) : e.target.value })}
                      /></label>
                    ))}
                  </div>
                  <div className="checks">
                    <span className={Math.abs(selected.netto + selected.mwst - selected.brutto) <= 0.02 ? 'ok' : 'bad'}>Rechencheck: {Math.abs(selected.netto + selected.mwst - selected.brutto) <= 0.02 ? 'OK' : 'Abweichung'}</span>
                    <span className={!selected.iban || isValidIban(selected.iban) ? 'ok' : 'bad'}>IBAN: {!selected.iban ? 'nicht vorhanden' : isValidIban(selected.iban) ? 'gültig' : 'ungültig'}</span>
                  </div>
                  <div className="actions">
                    <button onClick={() => downloadText(`${selected.rechnungsNr || 'rechnung'}.xml`, invoiceXml(selected), 'application/xml')}><Download size={16} />XML herunterladen</button>
                    <button onClick={() => downloadText(`${selected.rechnungsNr || 'rechnung'}.md`, invoiceMarkdown(selected))}><Download size={16} />Markdown herunterladen</button>
                    <button onClick={() => downloadZip(invoices)}><FileArchive size={16} />Alle als ZIP</button>
                  </div>
                </div>
                <PdfPreviewPanel invoice={selected} activeField={activeField} textIndex={selected.textIndex || []} />
              </div>
            ) : <div className="panel empty">Wählen Sie eine Rechnung aus oder laden Sie Demo-Daten.</div>}
          </section>
        )}

        {active === 'kreditoren' && (
          <section className="panel">
            <div className="toolbar">
              <label className="button"><Upload size={16} />CSV/JSON/XML importieren<input type="file" accept=".csv,.json,.xml" onChange={e => e.target.files?.[0] && importCreditors(e.target.files[0])} /></label>
              <button onClick={() => downloadText('kreditoren-vorlage.csv', 'kreditorenNr;kontoinhaber;alias;iban;bic;ustIdNr\n', 'text/csv')}>CSV-Vorlage</button>
              <button onClick={() => downloadText('kreditoren.json', JSON.stringify(creditors, null, 2), 'application/json')}>Stammdaten exportieren</button>
              <button onClick={() => setCreditors(demoCreditors())}>Dummy-Stammdaten laden</button>
              <label className="storage-toggle"><input type="checkbox" checked={optInStorage} onChange={e => setOptInStorage(e.target.checked)} /> Stammdaten lokal speichern</label>
            </div>
            <div className="search"><Search size={16} /><input placeholder="Kreditoren suchen" value={query} onChange={e => setQuery(e.target.value)} /></div>
            <table>
              <thead><tr><th>Nr.</th><th>Kontoinhaber</th><th>Alias</th><th>IBAN</th><th>BIC</th><th>USt-IdNr.</th></tr></thead>
              <tbody>{creditors.filter(c => JSON.stringify(c).toLowerCase().includes(query.toLowerCase())).map(c => <tr key={c.kreditorenNr}><td>{c.kreditorenNr}</td><td>{c.kontoinhaber}</td><td>{c.alias}</td><td>{c.iban}</td><td>{c.bic}</td><td>{c.ustIdNr}</td></tr>)}</tbody>
            </table>
          </section>
        )}

        {active === 'abgleich' && (
          <section className="panel">
            <div className="toolbar">
              <label className="button"><Upload size={16} />Rechnungs-XML importieren<input type="file" accept=".xml" multiple onChange={e => e.target.files && importInvoiceXmlFiles(e.target.files)} /></label>
              <label className="button"><Upload size={16} />Buchhaltungs-Rückmeldung<input type="file" accept=".csv,.xml" onChange={e => e.target.files?.[0] && importAccounting(e.target.files[0])} /></label>
              <select value={filter} onChange={e => setFilter(e.target.value)}>
                {['Alle', 'OK', 'Abweichung Betrag / Skonto prüfen', 'Abweichender Kreditor', 'Fehlt in Buchhaltung', 'Noch offen', 'Nur in Buchhaltung (XML fehlt)'].map(v => <option key={v}>{v}</option>)}
              </select>
              <button onClick={() => downloadText('abgleich.md', '# Buchhaltungs-Abgleich\n\n' + visibleResults.map(r => `- **${r.status}** | ${r.rechnungsNr} | ${r.brutto.toFixed(2)} EUR | ${r.bemerkung}`).join('\n'))}>Report als Markdown</button>
            </div>
            <table>
              <thead><tr><th>Status</th><th>Rechnungsnr.</th><th>Kreditor</th><th>Brutto</th><th>Bemerkung</th></tr></thead>
              <tbody>{visibleResults.map((r, i) => <tr key={i} className={r.status.toLowerCase().includes('ok') ? 'row-green' : r.status.includes('Skonto') ? 'row-yellow' : r.status.includes('Kreditor') ? 'row-orange' : r.status.includes('Nur') ? 'row-red' : 'row-blue'}><td>{r.status}</td><td>{r.rechnungsNr}</td><td>{r.kreditorenNr}</td><td>{r.brutto.toFixed(2)} EUR</td><td>{r.bemerkung}</td></tr>)}</tbody>
            </table>
          </section>
        )}
      </main>

      {infoOpen && <div className="modal-backdrop" onClick={() => setInfoOpen(false)}><div className="modal" onClick={e => e.stopPropagation()}><h2>Datenschutz prüfen</h2><p>Öffnen Sie die Browser-Entwicklertools (F12), wechseln Sie zum Netzwerk-Tab und verarbeiten Sie eine Datei. Es werden keine Rechnungsdaten hochgeladen.</p><p>Die App nutzt nur lokal gebündelte JavaScript-, Worker-, OCR- und PDF-Bibliotheken. Verwenden Sie „Offline“ beziehungsweise „Keine Verbindung“ für einen zusätzlichen Selbsttest.</p><button onClick={() => setInfoOpen(false)}>Schließen</button></div></div>}
    </div>
  );
}
