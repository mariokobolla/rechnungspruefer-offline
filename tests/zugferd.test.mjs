// @vitest-environment jsdom
import { assert, test, vi } from 'vitest';
import * as pdfjs from 'pdfjs-dist';
import { extractPdf } from '../src/lib/pdfExtract.ts';
import { parseInvoiceXml } from '../src/lib/zugferd.ts';
import { invoiceMarkdown, invoiceXml } from '../src/lib/exporters.ts';
import { parseInvoiceText } from '../src/lib/invoiceParser.ts';

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {}, getDocument: vi.fn() }));

function cii({ code = '58', net = '3500.00', tax = '665.00', gross = '4165.00', category = 'S' } = {}) {
  return `<rsm:CrossIndustryInvoice xmlns:rsm="urn:rsm" xmlns:ram="urn:ram" xmlns:udt="urn:udt">
    <rsm:ExchangedDocumentContext><ram:ID>profile-id</ram:ID></rsm:ExchangedDocumentContext>
    <rsm:ExchangedDocument><ram:ID>RE-01</ram:ID><ram:IssueDateTime><udt:DateTimeString format="102">20270115</udt:DateTimeString></ram:IssueDateTime></rsm:ExchangedDocument>
    <rsm:SupplyChainTradeTransaction>
      <ram:IncludedSupplyChainTradeLineItem><ram:SpecifiedTradeProduct><ram:Name>Position</ram:Name></ram:SpecifiedTradeProduct><ram:LineTotalAmount>1.00</ram:LineTotalAmount></ram:IncludedSupplyChainTradeLineItem>
      <ram:ApplicableHeaderTradeAgreement><ram:SellerTradeParty><ram:Name>Lieferant GmbH</ram:Name><ram:SpecifiedTaxRegistration><ram:ID schemeID="VA">DE123456789</ram:ID></ram:SpecifiedTaxRegistration></ram:SellerTradeParty></ram:ApplicableHeaderTradeAgreement>
      <ram:ApplicableHeaderTradeSettlement>
        <ram:InvoiceCurrencyCode>EUR</ram:InvoiceCurrencyCode><ram:PaymentReference>Referenz</ram:PaymentReference>
        <ram:SpecifiedTradeSettlementPaymentMeans><ram:TypeCode>${code}</ram:TypeCode><ram:PayeePartyCreditorFinancialAccount><ram:IBANID>DE89370400440532013000</ram:IBANID></ram:PayeePartyCreditorFinancialAccount><ram:PayerPartyDebtorFinancialAccount><ram:IBANID>DE02120300000000202051</ram:IBANID></ram:PayerPartyDebtorFinancialAccount></ram:SpecifiedTradeSettlementPaymentMeans>
        <ram:ApplicableTradeTax><ram:CategoryCode>${category}</ram:CategoryCode></ram:ApplicableTradeTax>
        <ram:SpecifiedTradePaymentTerms><ram:DueDateDateTime><udt:DateTimeString format="102">20270129</udt:DateTimeString></ram:DueDateDateTime></ram:SpecifiedTradePaymentTerms>
        <ram:SpecifiedTradeSettlementHeaderMonetarySummation><ram:LineTotalAmount>${net}</ram:LineTotalAmount><ram:TaxBasisTotalAmount>${net}</ram:TaxBasisTotalAmount><ram:TaxTotalAmount>${tax}</ram:TaxTotalAmount><ram:GrandTotalAmount>${gross}</ram:GrandTotalAmount></ram:SpecifiedTradeSettlementHeaderMonetarySummation>
      </ram:ApplicableHeaderTradeSettlement>
    </rsm:SupplyChainTradeTransaction>
  </rsm:CrossIndustryInvoice>`;
}

test('CII liest Rechnungsdaten aus den richtigen Bereichen und Dezimalbeträge korrekt', () => {
  const { found, invoice } = parseInvoiceXml(cii());
  assert.isTrue(found);
  assert.deepInclude(invoice, {
    rechnungsNr: 'RE-01', rechnungsDatum: '2027-01-15', faelligkeit: '2027-01-29',
    netto: 3500, mwst: 665, brutto: 4165, waehrung: 'EUR',
    lieferantenName: 'Lieferant GmbH', ustIdNr: 'DE123456789',
    iban: 'DE89370400440532013000', verwendungszweck: 'Referenz',
  });
});

test('CII erhält Reverse Charge und Lastschriftbeträge ohne Zahlerkonto als Empfängerkonto', () => {
  const reverse = parseInvoiceXml(cii({ net: '10000.00', tax: '0.00', gross: '10000.00', category: 'AE' })).invoice;
  assert.deepInclude(reverse, { netto: 10000, mwst: 0, brutto: 10000, steuerhinweis: 'reverse-charge' });
  const debit = parseInvoiceXml(cii({ code: '59', net: '11250.50', tax: '2137.60', gross: '13388.10' })).invoice;
  assert.deepInclude(debit, { netto: 11250.5, mwst: 2137.6, brutto: 13388.1, iban: '', zahlungsart: 'lastschrift' });
});

test('UBL-Rechnung nutzt die Daten des Lieferanten und das Empfängerkonto', () => {
  const result = parseInvoiceXml(`<Invoice xmlns="urn:ubl" xmlns:cac="urn:cac" xmlns:cbc="urn:cbc">
    <cbc:ID>UBL-1</cbc:ID><cbc:IssueDate>2027-01-20</cbc:IssueDate><cbc:DueDate>2027-02-19</cbc:DueDate><cbc:DocumentCurrencyCode>EUR</cbc:DocumentCurrencyCode>
    <cac:AccountingSupplierParty><cac:Party><cac:PartyLegalEntity><cbc:RegistrationName>Lieferant GmbH</cbc:RegistrationName></cac:PartyLegalEntity><cac:PartyTaxScheme><cbc:CompanyID>DE123456789</cbc:CompanyID></cac:PartyTaxScheme></cac:Party></cac:AccountingSupplierParty>
    <cac:PaymentMeans><cbc:PaymentMeansCode>58</cbc:PaymentMeansCode><cac:PayeeFinancialAccount><cbc:ID>DE89370400440532013000</cbc:ID></cac:PayeeFinancialAccount></cac:PaymentMeans>
    <cac:TaxTotal><cbc:TaxAmount>19.00</cbc:TaxAmount></cac:TaxTotal><cac:LegalMonetaryTotal><cbc:TaxExclusiveAmount>100.00</cbc:TaxExclusiveAmount><cbc:TaxInclusiveAmount>119.00</cbc:TaxInclusiveAmount></cac:LegalMonetaryTotal>
  </Invoice>`);
  assert.deepInclude(result.invoice, { rechnungsNr: 'UBL-1', netto: 100, mwst: 19, brutto: 119, lieferantenName: 'Lieferant GmbH', iban: 'DE89370400440532013000' });
});

test('Ungültige oder fremde XML-Dokumente werden nicht als Rechnung übernommen', () => {
  assert.isFalse(parseInvoiceXml('<fremd/>').found);
  assert.isFalse(parseInvoiceXml('<broken>').found);
  assert.throws(() => parseInvoiceXml(cii({ gross: '1,00' })), /Brutto/);
  assert.throws(() => parseInvoiceXml(cii().replace('20270115', '20270230')), /Datum/);
});

test('PDF.js-Anhänge werden über Map und verzögertes Laden ausgelesen', async () => {
  const content = new TextEncoder().encode('<invoice/>');
  const getAttachmentContent = vi.fn().mockResolvedValue(content);
  vi.mocked(pdfjs.getDocument).mockReturnValue({ promise: Promise.resolve({
    getAttachments: async () => new Map([['attachment-id', { filename: 'factur-x.xml' }]]),
    getAttachmentContent, numPages: 0,
  }) });
  vi.stubGlobal('URL', { createObjectURL: () => 'blob:test' });
  try {
    const pdf = await extractPdf({ arrayBuffer: async () => new ArrayBuffer(0) });
    assert.equal(pdf.attachments.get('factur-x.xml'), '<invoice/>');
    assert.deepEqual(getAttachmentContent.mock.calls, [['attachment-id']]);
  } finally {
    vi.unstubAllGlobals();
  }
});

test('Lastschrift bleibt auch beim PDF-Text und Export als solche gekennzeichnet', () => {
  const invoice = parseInvoiceText('SEPA-Basislastschrift von Ihrem Konto DE89 3704 0044 0532 0130 00', {
    id: '1', dateiname: 'rechnung.pdf', hash: '1', quelle: 'PDF-Text',
  });
  assert.equal(invoice.zahlungsart, 'lastschrift');
  assert.equal(invoice.iban, '');
  assert.isEmpty(invoice.gefundenIbans);
  assert.include(invoiceXml(invoice), '<zahlungsart>lastschrift</zahlungsart>');
  assert.include(invoiceMarkdown(invoice), 'Keine Überweisung');
  assert.notInclude(invoiceMarkdown(invoice), 'Überweisungsvorlage');
});
