import type { Invoice } from './types';
import { extractValidIbans } from './iban';

export function germanNumber(value: string): number {
  const normalized = value.replace(/[^\d,.-]/g, '').replace(/\./g, '').replace(',', '.');
  return Number(normalized) || 0;
}

export function germanDate(value: string): string {
  const match = value.match(/(\d{2})[.\-/](\d{2})[.\-/](\d{4})/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : '';
}

function unpackSpacedHeading(text: string): string {
  return text.replace(/(?:\b[A-ZÄÖÜ]\s+){3,}[A-ZÄÖÜ]\b/g, match => match.replace(/\s+/g, ''));
}

function findAmount(text: string, pattern: RegExp): number {
  const match = text.match(pattern);
  if (!match) return 0;
  const start = Math.max(0, match.index || 0);
  const block = text.slice(start, start + 140);
  const amount = block.match(/(?:EUR|€)?\s*([+-]?\d{1,3}(?:\.\d{3})*,\d{2})/i);
  return amount ? germanNumber(amount[1]) : 0;
}

function findTaxAmount(text: string): number {
  const match = text.match(/(?:\d{1,2}[,.]\d{2}\s*%\s*(?:MwSt\.?|USt\.?)|(?:MwSt\.?|USt\.?))/i);
  if (!match) return 0;
  const start = Math.max(0, match.index || 0);
  const block = text.slice(start, start + 140);
  const euroAmount = block.match(/(?:EUR|€)\s*([+-]?\d{1,3}(?:\.\d{3})*,\d{2})/i);
  if (euroAmount) return germanNumber(euroAmount[1]);
  const amounts = [...block.matchAll(/([+-]?\d{1,3}(?:\.\d{3})*,\d{2})/g)].map(match => germanNumber(match[1]));
  return amounts.find(amount => amount > 20) || (amounts[1] || 0);
}

function addDays(date: string, days: number): string {
  const parsed = new Date(`${date}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  parsed.setDate(parsed.getDate() + days);
  return parsed.toISOString().slice(0, 10);
}

export function extractPaymentTerm(text: string): number | null {
  const normalized = text.replace(/\r/g, ' ').replace(/\n/g, ' ').replace(/\s+/g, ' ');
  const match = normalized.match(/(?:innerhalb\s+(?:von\s+)?)?(\d{1,3})\s+tage(?:\s+netto)?|Zahlbar[^.]{0,40}?(\d{1,3})\s+tage/i);
  if (!match) return null;
  return Number(match[1] || match[2]);
}

export function extractInvoiceNumber(text: string): string {
  const normalized = `${text}\n${unpackSpacedHeading(text)}`;
  const match = normalized.match(/(?:Rechnungs\s*(?:nummer|[\s.-]*nr\.?)|RECHNUNG(?:\s*[-:]\s*(?:Nr\.?))?|Invoice(?:\s*No\.?)?|Rechnungsnummer)[\s:.-]*([A-Z0-9][A-Z0-9._\/-]{2,})/i);
  return match?.[1]?.trim() || '';
}

export function parseInvoiceText(text: string, base: Partial<Invoice>): Invoice {
  const ibans = extractValidIbans(text);
  const bicMatches = [...text.matchAll(/\bBIC\b[\s:]*([A-Z]{4}[A-Z]{2}[A-Z0-9]{2}(?:[A-Z0-9]{3})?)/gi)];
  const bic = bicMatches[0]?.[1]?.toUpperCase() || '';
  const gefundenIbans = ibans.map((iban, index) => {
    const position = text.toUpperCase().indexOf(iban);
    let nearest = '';
    let distance = Number.POSITIVE_INFINITY;
    for (const match of bicMatches) {
      const matchPosition = text.toUpperCase().indexOf(match[1].toUpperCase());
      const candidateDistance = Math.abs(matchPosition - position);
      if (candidateDistance < distance) { distance = candidateDistance; nearest = match[1].toUpperCase(); }
    }
    void index;
    return { iban, bic: nearest };
  });

  const ustMatch = text.match(/USt\.?(?:-|\s)*Id(?:entifikations)?(?:Nr\.?|-?ID)[\s:.]*(DE\s*(?:\d[\d\s]{7,12})?|\w{2}\s*[\d\s]{8,12})/i)
    || text.match(/\bUSt(?:-|\s)*ID\b[\s:.]*(DE\s*(?:\d[\d\s]{7,12})?)/i);
  const ustIdNr = (ustMatch?.[1] || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();

  const normalized = `${text}\n${unpackSpacedHeading(text)}`;
  const invoiceNo = extractInvoiceNumber(normalized);
  const primaryDateMatch = normalized.match(/(?:Rechnungsdatum|Datum\s*:)[^\d]*(\d{2}[.\-/]\d{2}[.\-/]\d{4})/i);
  const rechnungsDatum = primaryDateMatch ? germanDate(primaryDateMatch[1]) : '';

  const days = extractPaymentTerm(normalized);
  const faelligkeit = rechnungsDatum && days ? addDays(rechnungsDatum, days) : '';

  const netto = findAmount(normalized, /(?:Netto(?:[-\s]*(?:Summe|Betrag))?|Nettosumme|Nettobetrag|Zwischensumme)\b/i);
  const mwst = findTaxAmount(normalized);
  const brutto = findAmount(normalized, /(?:Gesamt(?:[-\s]*Betrag)?|Rechnungsbetrag|Endbetrag|Zu\s+zahlen|Brutto(?:[-\s]*Summe)?|Brutto)\b/i);

  const customerMatch = normalized.match(/(?:Kunden[-\s]*(?:Nr\.?|nummer)|Kd\.?\s*[-]?\s*Nr\.?|KdNr)[\s:.]*([A-Z0-9][A-Z0-9._\/-]*)/i);
  const kundenNr = customerMatch?.[1]?.trim() || '';
  const verwendungszweck = invoiceNo ? `${invoiceNo}${kundenNr ? ` KdNr ${kundenNr}` : ''}` : kundenNr ? `KdNr ${kundenNr}` : '';

  const legalLine = text.split(/\r?\n/).map(line => line.trim()).find(line =>
    !/^(?:Rechnung|Datum|Netto|MwSt|USt|Betrag|Summe|Gesamt|IBAN|BIC|Kunden|Zahl)/i.test(line)
    && /\b(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|UG(?:\s*\(haftungsbeschränkt\))?|AG|KG|OHG|GbR|e\.\s*K\.)\b/i.test(line)
  ) || '';
  const lieferantenName = legalLine
    .replace(/\s*(?:\/\/|\||,\s*Straße\b|,\s*Str\.?\b).*$/i, '')
    .replace(/^\s*(?:Von|Absender|Firma)\s*:?\s*/i, '')
    .trim();

  const foundNettoMwstBrutto = [netto, mwst, brutto].filter(value => value > 0).length;
  const hinweis = foundNettoMwstBrutto === 2
    ? 'Nur zwei der drei Summen konnten direkt erkannt werden; Rechencheck bitte manuell prüfen.'
    : base.verarbeitungsHinweis || '';

  return {
    id: base.id || crypto.randomUUID(),
    dateiname: base.dateiname || '',
    hash: base.hash || '',
    quelle: base.quelle || 'PDF-Text',
    rechnungsNr: invoiceNo,
    rechnungsDatum,
    faelligkeit,
    netto,
    mwst,
    brutto,
    waehrung: text.match(/\b(EUR|€)\b/i) ? 'EUR' : '',
    iban: ibans[0] || '',
    bic,
    ustIdNr,
    lieferantenName,
    verwendungszweck,
    kreditorenNr: '',
    kontoinhaber: '',
    verarbeitungsHinweis: hinweis,
    gefundenIbans,
  };
}
