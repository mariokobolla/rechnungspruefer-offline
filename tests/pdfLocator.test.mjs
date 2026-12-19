import { assert, test } from 'vitest';
import { locateFieldInPdf } from '../src/lib/pdfLocator.ts';
import { pdfItemBoxToNormalizedTopLeft } from '../src/lib/pdfExtract.ts';

const invoice = {
  id: 'fiktiv', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text',
  rechnungsNr: '99001122', rechnungsDatum: '2026-12-07', faelligkeit: '2026-12-21',
  netto: 345, mwst: 57, brutto: 402, waehrung: 'EUR', iban: 'DE83506636990000602825',
  bic: 'COBADEFFXXX', ustIdNr: 'DE123456789', lieferantenName: 'Muster GmbH',
  verwendungszweck: '99001122 KdNr 55443', kreditorenNr: '', kontoinhaber: '',
  verarbeitungsHinweis: '', gefundenIbans: [],
};

const textIndex = [
  { pageNumber: 1, text: 'IBAN DE83 5066 3699 0000 6028 25', x: 0.1, y: 0.2, w: 0.5, h: 0.02, items: [{ text: 'DE83', x: 0.1, y: 0.2, w: 0.08, h: 0.02 }, { text: '5066 3699 0000 6028 25', x: 0.18, y: 0.2, w: 0.42, h: 0.02 }], origin: 'top-left' },
  { pageNumber: 1, text: 'Datum: 07.12.2026', x: 0.1, y: 0.1, w: 0.3, h: 0.02, items: [{ text: '07.12.2026', x: 0.16, y: 0.1, w: 0.2, h: 0.02 }], origin: 'top-left' },
  { pageNumber: 2, text: 'Position A 345,00 EUR', x: 0.1, y: 0.3, w: 0.4, h: 0.02, items: [{ text: '345,00', x: 0.25, y: 0.3, w: 0.1, h: 0.02 }], origin: 'top-left' },
  { pageNumber: 2, text: 'Netto-Summe EUR 345,00', x: 0.1, y: 0.5, w: 0.4, h: 0.02, items: [{ text: '345,00', x: 0.3, y: 0.5, w: 0.1, h: 0.02 }], origin: 'top-left' },
  { pageNumber: 1, text: 'USt.-IdNr.: DE 123 456 789', x: 0.1, y: 0.7, w: 0.4, h: 0.02, items: [{ text: 'DE', x: 0.1, y: 0.7, w: 0.04, h: 0.02 }, { text: '123 456 789', x: 0.14, y: 0.7, w: 0.25, h: 0.02 }], origin: 'top-left' },
];

test('PDF-Locator findet IBAN mit Leerzeichen', () => {
  const hit = locateFieldInPdf('iban', 'DE83506636990000602825', invoice, textIndex);
  assert.ok(hit);
  assert.equal(hit[0].pageNumber, 1);
});

test('PDF-Locator wandelt ISO-Datum in deutsches Format um', () => {
  const hit = locateFieldInPdf('rechnungsDatum', '2026-12-07', invoice, textIndex);
  assert.ok(hit);
  assert.equal(hit[0].pageNumber, 1);
});

test('PDF-Locator bevorzugt Netto-Summenzeile', () => {
  const hit = locateFieldInPdf('netto', 345, invoice, textIndex);
  assert.ok(hit);
  assert.equal(hit[0].pageNumber, 2);
  assert.ok(hit[0].y > 0.4);
});

test('PDF-Locator findet USt-IdNr. mit Leerzeichen', () => {
  const hit = locateFieldInPdf('ustIdNr', 'DE123456789', invoice, textIndex);
  assert.ok(hit);
  assert.equal(hit[0].pageNumber, 1);
});

test('PDF-Basislinie wird mit Texthöhe oberhalb der Baseline normalisiert', () => {
  const box = pdfItemBoxToNormalizedTopLeft(40, 200, 120, 12, 800, 800);
  assert.equal(box.y, 0.735);
  assert.ok(box.y < 0.75);
});
