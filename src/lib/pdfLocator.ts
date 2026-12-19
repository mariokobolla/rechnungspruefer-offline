import type { Invoice, PdfTextLine, PdfTextItem } from './types';

export interface PdfFieldMatch {
  pageNumber: number;
  x: number;
  y: number;
  w: number;
  h: number;
  label: string;
}

const compact = (value: string) => value.replace(/[\s.-]/g, '').toUpperCase();

function paddedBox(items: PdfTextItem[], label: string, pageNumber: number): PdfFieldMatch | null {
  if (!items.length) return null;
  const x = Math.max(0, Math.min(...items.map(item => item.x)) - 0.002);
  const y = Math.max(0, Math.min(...items.map(item => item.y)) - 0.002);
  const right = Math.min(1, Math.max(...items.map(item => item.x + item.w)) + 0.002);
  const bottom = Math.min(1, Math.max(...items.map(item => item.y + item.h)) + 0.002);
  return { pageNumber, x, y, w: right - x, h: bottom - y, label };
}

function lineBox(line: PdfTextLine, label: string): PdfFieldMatch {
  return { pageNumber: line.pageNumber, x: line.x, y: line.y, w: line.w, h: line.h, label };
}

export function locateFieldInPdf(
  fieldName: string,
  value: string | number,
  _invoice: Invoice,
  textIndex: PdfTextLine[],
): PdfFieldMatch[] | null {
  if (value === '' || value == null) return null;

  const raw = String(value).trim();
  if (!raw || (typeof value === 'number' && !Number.isFinite(value))) return null;

  const candidates: Array<{ line: PdfTextLine; priority: number }> = [];

  for (const line of textIndex) {
    const lineCompact = compact(line.text);
    const rawCompact = compact(raw);
    let matched = false;
    let priority = 1;

    if (fieldName === 'iban') {
      matched = !!rawCompact && lineCompact.includes(rawCompact);
    } else if (fieldName === 'ustIdNr') {
      matched = !!rawCompact && lineCompact.includes(rawCompact);
    } else if (fieldName === 'bic') {
      matched = line.text.toUpperCase().includes(raw.toUpperCase());
    } else if (fieldName === 'rechnungsDatum') {
      const iso = new Date(`${raw}T12:00:00`);
      const isoFormats = Number.isNaN(iso.getTime()) ? [] : [
        raw,
        `${String(iso.getDate()).padStart(2, '0')}.${String(iso.getMonth() + 1).padStart(2, '0')}.${iso.getFullYear()}`,
        `${iso.getDate()}.${iso.getMonth() + 1}.${iso.getFullYear()}`,
      ];
      matched = isoFormats.some(format => line.text.includes(format));
      if (matched && /(?:Rechnungsdatum|Datum)/i.test(line.text)) priority = 3;
    } else if (fieldName === 'faelligkeit') {
      matched = line.text.includes(raw) || /(?:Zahlungsbedingungen|zahlbar|tage\s+netto)/i.test(line.text);
      if (matched) priority = /(?:Zahlungsbedingungen|zahlbar)/i.test(line.text) ? 3 : 2;
    } else if (['netto', 'mwst', 'brutto'].includes(fieldName)) {
      const number = Number(value);
      if (Number.isFinite(number)) {
        const fixed = number.toFixed(2);
        const german = fixed.replace('.', ',');
        const thousands = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(number);
        matched = line.text.includes(german) || line.text.includes(thousands) || line.text.includes(fixed);
      }
      if (matched) {
        if (fieldName === 'netto' && /(?:Netto|Zwischensumme)/i.test(line.text)) priority = 5;
        else if (fieldName === 'mwst' && /(?:MwSt|USt)/i.test(line.text)) priority = 5;
        else if (fieldName === 'brutto' && /(?:Gesamt|Brutto|Rechnungsbetrag|Endbetrag|zu zahlen)/i.test(line.text)) priority = 5;
      }
    } else if (fieldName === 'rechnungsNr') {
      matched = line.text.includes(raw) || line.text.replace(/[ \t]/g, '').includes(raw);
      if (matched) priority = /(?:Rechnungs|Nr\.?|Nummer|No\.)/i.test(line.text) ? 5 : 1;
    } else if (fieldName === 'lieferantenName') {
      matched = line.text.toLowerCase().includes(raw.toLowerCase())
        || /(?:GmbH|AG|KG|OHG|GbR|UG|e\.K\.)/i.test(line.text);
      if (matched) priority = raw && line.text.toLowerCase().includes(raw.toLowerCase()) ? 5 : 3;
    } else if (fieldName === 'verwendungszweck') {
      matched = line.text.includes(raw)
        || (/KdNr|Kunden-Nr|Kunden-Nummer/i.test(line.text) && !!raw);
    } else {
      matched = line.text.toLowerCase().includes(raw.toLowerCase());
    }

    if (matched) candidates.push({ line, priority });
  }

  candidates.sort((a, b) => b.priority - a.priority);
  const matches: PdfFieldMatch[] = [];
  for (const candidate of candidates.slice(0, 5)) {
    const { line } = candidate;
    const searchText = fieldName === 'iban' ? compact(raw)
      : fieldName === 'ustIdNr' ? compact(raw)
      : raw;
    const matchedItems = line.items.filter(item => {
      if (fieldName === 'iban' || fieldName === 'ustIdNr') return compact(item.text).includes(searchText) || compact(line.text).includes(searchText);
      return item.text.toLowerCase().includes(searchText.toLowerCase());
    });
    const tight = matchedItems.length ? paddedBox(matchedItems, fieldName, line.pageNumber) : null;
    matches.push(tight || lineBox(line, fieldName));
  }
  return matches.length ? matches : null;
}
