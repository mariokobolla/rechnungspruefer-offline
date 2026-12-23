import type { Invoice, Source } from './types';

export interface ZugferdResult { found: boolean; invoice?: Partial<Invoice>; source?: Source; }

function child(parent: Element | null, name: string): Element | null {
  return parent ? Array.from(parent.children).find(element => element.localName === name) || null : null;
}

function path(parent: Element | null, ...names: string[]): Element | null {
  return names.reduce<Element | null>((element, name) => child(element, name), parent);
}

function text(parent: Element | null, ...names: string[]): string {
  return path(parent, ...names)?.textContent?.trim() || '';
}

function amount(value: string, label: string, required = false): number {
  if (!value && !required) return 0;
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(value)) throw new Error(`${label}: ungültiger oder fehlender XML-Betrag.`);
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error(`${label}: ungültiger XML-Betrag.`);
  return number;
}

function date(value: string): string {
  if (!value) return '';
  const iso = /^\d{8}$/.test(value) ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}` : value;
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const parsed = new Date(`${iso}T00:00:00Z`);
    if (!Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === iso) return iso;
  }
  throw new Error('Ungültiges oder nicht unterstütztes XML-Datum.');
}

export function parseInvoiceXml(xmlText: string): ZugferdResult {
  const doc = new DOMParser().parseFromString(xmlText, 'application/xml');
  if (doc.querySelector('parsererror')) return { found: false };
  const root = doc.documentElement;
  let invoice: Partial<Invoice>;

  if (root.localName === 'CrossIndustryInvoice') {
    const document = child(root, 'ExchangedDocument');
    const transaction = child(root, 'SupplyChainTradeTransaction');
    const agreement = child(transaction, 'ApplicableHeaderTradeAgreement');
    const seller = child(agreement, 'SellerTradeParty');
    const registration = Array.from(seller?.children || []).find(element =>
      element.localName === 'SpecifiedTaxRegistration' && child(element, 'ID')?.getAttribute('schemeID') === 'VA');
    const settlement = child(transaction, 'ApplicableHeaderTradeSettlement');
    const totals = child(settlement, 'SpecifiedTradeSettlementHeaderMonetarySummation');
    const payment = child(settlement, 'SpecifiedTradeSettlementPaymentMeans');
    const debit = ['49', '59'].includes(text(payment, 'TypeCode'));
    const account = child(payment, 'PayeePartyCreditorFinancialAccount');
    const tax = text(totals, 'TaxTotalAmount');
    const reverseCharge = Array.from(settlement?.children || []).some(element =>
      element.localName === 'ApplicableTradeTax' && text(element, 'CategoryCode') === 'AE');
    invoice = {
      rechnungsNr: text(document, 'ID'),
      rechnungsDatum: date(text(document, 'IssueDateTime', 'DateTimeString')),
      faelligkeit: date(text(settlement, 'SpecifiedTradePaymentTerms', 'DueDateDateTime', 'DateTimeString')),
      netto: amount(text(totals, 'TaxBasisTotalAmount') || text(totals, 'LineTotalAmount'), 'Netto', true),
      mwst: amount(tax, 'MwSt', true),
      brutto: amount(text(totals, 'GrandTotalAmount'), 'Brutto', true),
      waehrung: text(settlement, 'InvoiceCurrencyCode'),
      iban: debit ? '' : text(account, 'IBANID'),
      bic: debit ? '' : text(payment, 'PayeeSpecifiedCreditorFinancialInstitution', 'BICID'),
      ustIdNr: text(registration || child(seller, 'SpecifiedTaxRegistration'), 'ID'),
      lieferantenName: text(seller, 'Name'),
      verwendungszweck: text(settlement, 'PaymentReference'),
      zahlungsart: debit ? 'lastschrift' : undefined,
      steuerhinweis: reverseCharge ? 'reverse-charge' : undefined,
    };
  } else if (root.localName === 'Invoice' || root.localName === 'CreditNote') {
    const supplier = path(root, 'AccountingSupplierParty', 'Party');
    const payment = child(root, 'PaymentMeans');
    const debit = ['49', '59'].includes(text(payment, 'PaymentMeansCode'));
    const account = child(payment, 'PayeeFinancialAccount');
    const totals = child(root, 'LegalMonetaryTotal');
    const reverseCharge = Array.from(root.getElementsByTagNameNS('*', 'TaxCategory')).some(element =>
      text(element, 'ID') === 'AE');
    invoice = {
      rechnungsNr: text(root, 'ID'),
      rechnungsDatum: date(text(root, 'IssueDate')),
      faelligkeit: date(text(root, 'DueDate') || text(payment, 'PaymentDueDate')),
      netto: amount(text(totals, 'TaxExclusiveAmount') || text(totals, 'LineExtensionAmount'), 'Netto', true),
      mwst: amount(text(root, 'TaxTotal', 'TaxAmount'), 'MwSt', true),
      brutto: amount(text(totals, 'TaxInclusiveAmount'), 'Brutto', true),
      waehrung: text(root, 'DocumentCurrencyCode'),
      iban: debit ? '' : text(account, 'ID'),
      bic: debit ? '' : text(account, 'FinancialInstitutionBranch', 'ID'),
      ustIdNr: text(supplier, 'PartyTaxScheme', 'CompanyID'),
      lieferantenName: text(supplier, 'PartyLegalEntity', 'RegistrationName') || text(supplier, 'PartyName', 'Name'),
      verwendungszweck: text(payment, 'PaymentID'),
      zahlungsart: debit ? 'lastschrift' : undefined,
      steuerhinweis: reverseCharge ? 'reverse-charge' : undefined,
    };
  } else {
    return { found: false };
  }

  if (!invoice.rechnungsNr) throw new Error('Rechnungsnummer fehlt in der XML-Rechnung.');
  invoice.verwendungszweck ||= invoice.rechnungsNr;
  return { found: true, invoice, source: 'ZUGFeRD' };
}
