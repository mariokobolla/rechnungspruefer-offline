import type { Creditor, Invoice, AccountingRow } from './types';

export function demoCreditors(): Creditor[] {
  return [
    { kreditorenNr: '100001', kontoinhaber: 'Muster Bürobedarf GmbH', alias: 'Muster Buero', iban: 'DE89370400440532013000', bic: 'COBADEFFXXX', ustIdNr: 'DE123456789' },
    { kreditorenNr: '100002', kontoinhaber: 'Fiktive IT Services AG', alias: 'IT Services', iban: 'DE12500105170648489890', bic: 'INGDDEFFXXX', ustIdNr: 'DE987654321' },
  ];
}

export function demoInvoices(): Invoice[] {
  const base = (id: number, nr: string, netto: number, mwst: number, brutto: number, iban: string, name: string, creditor: string, source: Invoice['quelle'] = 'PDF-Text'): Invoice => ({
    id: `demo-${id}`, dateiname: `demo-rechnung-${id}.pdf`, hash: `fiktiv-${id}`, quelle: source,
    rechnungsNr: nr, rechnungsDatum: '2026-12-01', faelligkeit: '2026-12-31', netto, mwst, brutto,
    waehrung: 'EUR', iban, bic: 'COBADEFFXXX', ustIdNr: creditor === '100001' ? 'DE123456789' : 'DE987654321',
    lieferantenName: name, verwendungszweck: nr, kreditorenNr: creditor, kontoinhaber: name,
    gefundenIbans: [{ iban, bic: 'COBADEFFXXX' }],
    verarbeitungsHinweis: '',
  });
  return [
    base(1, 'RE-2026-001', 100, 19, 119, 'DE89370400440532013000', 'Muster Bürobedarf GmbH', '100001'),
    base(2, 'RE-2026-002', 200, 38, 238, 'DE12500105170648489890', 'Fiktive IT Services AG', '100002'),
    base(3, 'RE-2026-003', 50, 9.5, 59.5, 'DE89370400440532013099', 'Muster Bürobedarf GmbH', '100001'),
    base(4, 'RE-2026-001', 100, 19, 119, 'DE89370400440532013000', 'Muster Bürobedarf GmbH', '100001'),
  ];
}

export function demoAccounting(): AccountingRow[] {
  return [
    { rechnungsNr: 'RE-2026-001', kreditorenNr: '100001', brutto: 119, buchungsdatum: '2026-12-05', status: 'OK', bemerkung: '' },
    { rechnungsNr: 'RE-2026-002', kreditorenNr: '100002', brutto: 232, buchungsdatum: '2026-12-05', status: 'Prüfen', bemerkung: 'Skonto möglich' },
    { rechnungsNr: 'RE-2026-003', kreditorenNr: '100001', brutto: 59.5, buchungsdatum: '2026-12-05', status: 'OK', bemerkung: '' },
  ];
}
