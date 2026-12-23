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
  for (const line of text.split(/\r?\n/)) {
    if (!/\b(?:MwSt\.?|USt\.?)\b/i.test(line)) continue;
    const candidates = [...line.matchAll(/([+-]?\d{1,3}(?:\.\d{3})*[,.]\d{2})/g)]
      .map(match => germanNumber(match[1]));
    if (candidates.length) return candidates[candidates.length - 1];
  }
  return 0;
}

function findNettoAmount(text: string): number {
  for (const line of text.split(/\r?\n/)) {
    if (/Zahlungsbedingungen|Zahlbar|Tage\s+netto/i.test(line)) continue;
    if (!/(?:Netto[- ]*(?:Summe|Betrag)|Nettosumme|Nettobetrag|Zwischensumme|\bNetto\b)/i.test(line)) continue;
    const match = line.match(/(?:EUR|€)[ \t]*([+-]?\d{1,3}(?:\.\d{3})*,\d{2})|([+-]?\d{1,3}(?:\.\d{3})*,\d{2})/i);
    if (match) return germanNumber(match[1] || match[2]);
  }
  return 0;
}

function findSupplierName(text: string): string {
  const badStart = /^(?:PhG:|Geschäftsführer|Registergericht|Komplementär|HRB\b|HRA\b|BIC:|IBAN:|USt(?:\.|-)|Tel\.?|Fax\b)/i;
  const badParts = /(?:\bPhG:|\bGeschäftsführer|\bRegistergericht|\bKomplementär\b|\bHRA\b|\bHRB\b|\bBIC:|\bIBAN:|\bUSt(?:\.|-)|\bTel\.?|\bFax\b)/i;
  const candidates: Array<{ name: string; score: number }> = [];

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || badStart.test(line)) continue;
    if (/^(?:Zahlungsbedingungen|gegeben|Zahlbar|Netto|MwSt|USt|Rechnung|Datum|Gesamt|Brutto|IBAN|BIC)\b/i.test(line)) continue;

    const beforeRegister = line.split(/(?:\s{2,}|\s\/\/\s*|\/{2}|Registergericht\b|\bHRA\b|\bHRB\b)/i)[0].trim();
    let cleaned = beforeRegister
      .replace(/\s*(?:\/\/|\||\bBIC:|\bIBAN:|\bHRA\b|\bHRB\b|\bUSt(?:\.|-)|\bTel\.?|\bFax\b).*$/i, '')
      .replace(/^\s*(?:Von|Absender|Firma)\s*:?\s*/i, '')
      .trim();
    const legalForm = cleaned.match(/GmbH\s*&\s*Co\.?\s*KG|UG\s*\(haftungsbeschränkt\)|GmbH|UG|AG|e\.\s*K\.|OHG|KG|GbR/i);
    if (legalForm) cleaned = cleaned.slice(0, (legalForm.index || 0) + legalForm[0].length).trim();
    if (!cleaned || badStart.test(cleaned) || badParts.test(cleaned)) continue;

    if (!/(?:GmbH(?:\s*&\s*Co\.?\s*KG)?|UG(?:\s*\(haftungsbeschränkt\))?|AG|KG|OHG|GbR|e\.\s*K\.)/i.test(cleaned)) continue;
    let score = 50;
    if (/^(?:Rechnung|Datum|Netto|MwSt|USt|Betrag|Summe|Gesamt|IBAN|BIC|Kunden|Zahl)/i.test(cleaned)) score -= 40;
    if (/^\d/.test(cleaned)) score -= 30;
    candidates.push({ name: cleaned, score });
  }

  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.name || '';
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
  for (const originalLine of text.split(/\r?\n/)) {
    let line = originalLine.replace(/\b(?:[A-ZÄÖÜ]\s+){3,}[A-ZÄÖÜ]\b/g, match => match.replace(/[ \t]+/g, ''));
    line = unpackSpacedHeading(line);
    const label = line.match(/(?:Rechnungs(?:[- ]*(?:nummer|nr\.?|no\.?))?|Rechnung[ \t]*(?:[-:]?[ \t]*(?:nummer|nr\.?|no\.?))|Invoice[ \t]*(?:nr\.?|no\.?|nummer))/i);
    if (!label) continue;
    const remainder = line.slice((label.index || 0) + label[0].length).replace(/^[ \t]*[-:.]?[ \t]*/, '');
    const candidate = remainder.match(/^([A-Z0-9][A-Z0-9._/-]*)/i)?.[1]?.trim() || '';
    if (/\d/.test(candidate) && /^[A-Z0-9][A-Z0-9._/-]*$/i.test(candidate)) return candidate;
  }
  return '';
}

export function parseInvoiceText(text: string, base: Partial<Invoice>): Invoice {
  const lastschrift = /\b(?:SEPA[- ]?(?:Basis|Firmen)?[- ]?)?Lastschrift\b/i.test(text);
  const ibans = lastschrift ? [] : extractValidIbans(text);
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

  let netto = findNettoAmount(normalized);
  let mwst = findTaxAmount(normalized);
  const brutto = findAmount(normalized, /(?:Gesamt(?:[-\s]*Betrag)?|Rechnungsbetrag|Endbetrag|Zu\s+zahlen|Brutto(?:[-\s]*Summe)?|Brutto)\b/i);

  const customerMatch = normalized.match(/(?:Kunden[-\s]*(?:Nr\.?|nummer)|Kd\.?\s*[-]?\s*Nr\.?|KdNr)[\s:.]*([A-Z0-9][A-Z0-9._\/-]*)/i);
  const kundenNr = customerMatch?.[1]?.trim() || '';
  const verwendungszweck = invoiceNo ? `${invoiceNo}${kundenNr ? ` KdNr ${kundenNr}` : ''}` : kundenNr ? `KdNr ${kundenNr}` : '';

  const lieferantenName = findSupplierName(text);

  let hinweis = base.verarbeitungsHinweis || '';
  if (netto === brutto && mwst > 0) {
    const repairedNetto = findNettoAmount(normalized);
    netto = repairedNetto > 0 && repairedNetto !== brutto
      ? repairedNetto
      : Number((brutto - mwst).toFixed(2));
    if (repairedNetto <= 0 || repairedNetto === brutto) {
      hinweis = [hinweis, 'Netto rechnerisch repariert, bitte prüfen'].filter(Boolean).join('; ');
    }
  }
  if (netto > 0 && brutto > netto && mwst === 0) {
    mwst = Number((brutto - netto).toFixed(2));
    hinweis = [hinweis, 'MwSt. rechnerisch ermittelt, bitte prüfen'].filter(Boolean).join('; ');
  }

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
    waehrung: /\b(?:EUR|Euro)\b|€/i.test(text) ? 'EUR' : '',
    iban: ibans[0] || '',
    bic,
    ustIdNr,
    lieferantenName,
    verwendungszweck,
    zahlungsart: lastschrift ? 'lastschrift' : undefined,
    steuerhinweis: /Reverse[\s-]*Charge|Steuerschuldnerschaft des Leistungsempfängers/i.test(text) ? 'reverse-charge' : undefined,
    kreditorenNr: '',
    kontoinhaber: '',
    verarbeitungsHinweis: hinweis,
    gefundenIbans,
  };
}
