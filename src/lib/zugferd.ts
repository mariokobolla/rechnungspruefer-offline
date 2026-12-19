import type { Invoice, Source } from './types';
import { germanNumber, germanDate } from './invoiceParser';

export interface ZugferdResult { found: boolean; invoice?: Partial<Invoice>; source?: Source; }

export function parseInvoiceXml(xmlText: string): ZugferdResult {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) return { found: false };
  const text = (name: string) => doc.getElementsByTagNameNS('*', name)[0]?.textContent?.trim() || '';
  const invoice: Partial<Invoice> = {
    quelle: 'ZUGFeRD',
    rechnungsNr: text('ID') || text('InvoiceNumber'),
    rechnungsDatum: germanDate(text('IssueDate')) || (text('IssueDate').match(/^\d{4}-\d{2}-\d{2}$/) ? text('IssueDate') : ''),
    faelligkeit: text('DueDate').match(/^\d{4}-\d{2}-\d{2}$/) ? text('DueDate') : '',
    netto: germanNumber(text('LineTotalAmount') || text('TaxExclusiveAmount')),
    mwst: germanNumber(text('TaxAmount')),
    brutto: germanNumber(text('GrandTotalAmount') || text('TaxInclusiveAmount')),
    waehrung: text('InvoiceCurrencyCode') || text('DocumentCurrencyCode') || 'EUR',
    iban: text('IBANID'),
    bic: text('BICID'),
    ustIdNr: text('TaxRegistrationIdentifier') || text('CompanyID'),
    lieferantenName: text('Name') || text('RegistrationName'),
  };
  return { found: true, invoice, source: 'ZUGFeRD' };
}
