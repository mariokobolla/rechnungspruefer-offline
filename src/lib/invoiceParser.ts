import type { Invoice } from './types';

export function germanNumber(value: string): number {
  const normalized = value.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  return Number(normalized) || 0;
}

export function germanDate(value: string): string {
  const match = value.match(/(\d{2})[.\-/](\d{2})[.\-/](\d{4})/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}

export function parseInvoiceText(text: string, base: Partial<Invoice>): Invoice {
  const iban = text.match(/[A-Z]{2}\d{2}(?:\s?[A-Z0-9]){11,30}/)?.[0] || '';
  const ust = text.match(/(?:USt[\.-]?\s*Id(?:entifikations)?Nr\.?|VAT\s*ID)[\s:]*([A-Z]{2}[A-Z0-9.\-\s]{5,15})/i)?.[1]?.replace(/\s/g, '') || '';
  const date = text.match(/(?:Rechnungsdatum|Datum)[^\d]*(\d{2}[.\-/]\d{2}[.\-/]\d{4})/i)?.[1] || '';
  const invoiceNo = text.match(/(?:Rechnungs(?:nummer|nr\.?|nummer:)|Invoice(?: No\.?)?)[\s:]*([A-Z0-9-_/]+)/i)?.[1] || '';
  const line = (label: string) => text.match(new RegExp(`${label}[^\\d]*([\\d.]+,\\d{2})`, 'i'))?.[1] || '';

  return {
    id: base.id || crypto.randomUUID(),
    dateiname: base.dateiname || '',
    hash: base.hash || '',
    quelle: base.quelle || 'PDF-Text',
    rechnungsNr: invoiceNo,
    rechnungsDatum: germanDate(date),
    faelligkeit: '',
    netto: germanNumber(line('Nett|Summe netto')),
    mwst: germanNumber(line('MwSt|USt')),
    brutto: germanNumber(line('Brutto|Rechnungsbetrag|Gesamtbetrag')),
    waehrung: text.match(/\b(EUR|€)\b/i) ? 'EUR' : '',
    iban,
    bic: text.match(/BIC[^A-Z0-9]*([A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)/i)?.[1] || '',
    ustIdNr: ust,
    lieferantenName: '',
    verwendungszweck: invoiceNo,
    kreditorenNr: '',
    kontoinhaber: '',
    verarbeitungsHinweis: '',
  };
}
