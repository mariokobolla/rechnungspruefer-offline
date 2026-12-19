import { assert, test } from 'vitest';
import { parseInvoiceText } from '../src/lib/invoiceParser.ts';
import { extractValidIbans, isValidIban } from '../src/lib/iban.ts';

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
