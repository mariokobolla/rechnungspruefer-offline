import { assert, test } from 'vitest';
import { parseInvoiceText } from '../src/lib/invoiceParser.ts';
import { extractValidIbans, isValidIban } from '../src/lib/iban.ts';
import { invoiceXml } from '../src/lib/exporters.ts';

const text = `
R E C H N U N G - Nr.: 99001122
Kunden-Nr.: 55443
Datum : 07.12.2026
Erteilt per: E-Mail 09.11.2026
Netto-Summe   EUR   300,00
19,00 % USt.   EUR   57,00
Gesamt-Betrag   EUR   357,00
IBAN DE83 5066 3699 0000 6028 25 Frankfurter Bank
IBAN DE89 3704 0044 0532 0130 00
BIC COBADEFFXXX
USt.-IdNr.: DE 123 456 789
Zahlungsbedingungen
gegeben: 14 Tage netto
Muster Büro GmbH
Musterstraße 12
`;

test('extrahiert fiktive Rechnungsfelder robust', () => {
const invoice = parseInvoiceText(text, { id: 'fiktiv-test', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text' });

assert.equal(invoice.rechnungsNr, '99001122');
assert.equal(invoice.verwendungszweck, '99001122 KdNr 55443');
assert.equal(invoice.rechnungsDatum, '2026-12-07');
assert.equal(invoice.faelligkeit, '2026-12-21');
assert.equal(invoice.netto, 300);
assert.equal(invoice.mwst, 57);
assert.equal(invoice.brutto, 357);
assert.equal(invoice.ustIdNr, 'DE123456789');
assert.equal(invoice.lieferantenName, 'Muster Büro GmbH');

const ibans = extractValidIbans(text);
assert.equal(ibans.length, 2);
assert.equal(ibans[0], 'DE83506636990000602825');
assert.equal(ibans[1], 'DE89370400440532013000');
assert.ok(!ibans[0].includes('F'));
assert.ok(ibans.every(isValidIban));
assert.equal(invoice.gefundenIbans.length, 2);

console.log('Parser-Selbsttest erfolgreich');
});

test('Rechnungsnummer nimmt nur explizites Nummern-Label', () => {
  const withLabel = parseInvoiceText(`R E C H N U N G - Nr.: 99001122\ndiese Rechnung\nzwei Jahre zusammen mit dem Zahlungsbeleg aufzubewahren`, {
    id: 'fiktiv-label', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text',
  });
  assert.equal(withLabel.rechnungsNr, '99001122');
  assert.equal(withLabel.verwendungszweck, '99001122');

  const withoutLabel = parseInvoiceText(`diese Rechnung\nzwei Jahre zusammen mit dem Zahlungsbeleg aufzubewahren`, {
    id: 'fiktiv-ohne-label', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text',
  });
  assert.equal(withoutLabel.rechnungsNr, '');
  assert.equal(withoutLabel.verwendungszweck, '');
});

test('MwSt-Betrag wird aus gängiger Zeile direkt geparst', () => {
  const invoice = parseInvoiceText(`19,00 % USt.   EUR   57,00`, {
    id: 'fiktiv-mwst', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text',
  });
  assert.equal(invoice.mwst, 57);

  const xml = invoiceXml({ ...invoice, netto: 345, mwst: 57, brutto: 402 });
  assert.match(xml, /<netto>345\.00<\/netto>/);
  assert.match(xml, /<mwst>57\.00<\/mwst>/);
  assert.match(xml, /<brutto>402\.00<\/brutto>/);
});

test('Mehrspaltige Fußzeile überschreibt keinen Lieferantenname', () => {
  const invoice = parseInvoiceText(`Muster Klima GmbH & Co. KG   Raiffeisenbank Beispiel   Registergericht Test
PhG: Muster Verwaltungs-GmbH BIC: GENODEF1XXX HRA 9999`, {
    id: 'fiktiv-lieferant', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text',
  });
  assert.equal(invoice.lieferantenName, 'Muster Klima GmbH & Co. KG');
  assert.ok(!invoice.lieferantenName.includes('PhG'));
  assert.ok(!invoice.lieferantenName.includes('BIC'));
  assert.ok(!invoice.lieferantenName.includes('HRA'));
});

test('Netto wird nur aus derselben Label-Zeile extrahiert', () => {
  const invoice = parseInvoiceText(`Netto-Summe   EUR   300,00
19,00 % USt.   EUR   57,00
Gesamt-Betrag   EUR   357,00
Zahlungsbedingungen: 14 Tage netto`, {
    id: 'fiktiv-netto', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text',
  });
  assert.equal(invoice.netto, 300);
  assert.equal(invoice.mwst, 57);
  assert.equal(invoice.brutto, 357);
  assert.notEqual(invoice.netto, 357);
});

test('Lieferantenname wird direkt hinter der Rechtsform abgeschnitten', () => {
  const invoice = parseInvoiceText(`Muster Klima GmbH & Co. KG Raiffeisenbank Beispiel`, {
    id: 'fiktiv-lieferant-bank', dateiname: 'fiktiv.pdf', hash: 'fiktiv', quelle: 'PDF-Text',
  });
  assert.equal(invoice.lieferantenName, 'Muster Klima GmbH & Co. KG');
});
