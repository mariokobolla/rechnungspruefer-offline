import JSZip from 'jszip';
import type { Invoice } from './types';

export function escapeXml(value: string | number): string {
  return String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function formatMoney(value: number): string {
  return Number.isFinite(value) ? value.toFixed(2) : '0.00';
}

export function invoiceXml(invoice: Invoice): string {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rechnungspruefer>
  <meta><dateiname>${escapeXml(invoice.dateiname)}</dateiname><sha256>${escapeXml(invoice.hash)}</sha256><quelle>${escapeXml(invoice.quelle)}</quelle></meta>
  <kreditor><kreditorenNr>${escapeXml(invoice.kreditorenNr)}</kreditorenNr><lieferantenName>${escapeXml(invoice.lieferantenName)}</lieferantenName><iban>${escapeXml(invoice.zahlungsart === 'lastschrift' ? '' : invoice.iban)}</iban><bic>${escapeXml(invoice.zahlungsart === 'lastschrift' ? '' : invoice.bic)}</bic><ustIdNr>${escapeXml(invoice.ustIdNr)}</ustIdNr></kreditor>
  <zahlung><rechnungsNr>${escapeXml(invoice.rechnungsNr)}</rechnungsNr><rechnungsDatum>${escapeXml(invoice.rechnungsDatum)}</rechnungsDatum><faelligkeit>${escapeXml(invoice.faelligkeit)}</faelligkeit><netto>${formatMoney(invoice.netto)}</netto><mwst>${formatMoney(invoice.mwst)}</mwst><brutto>${formatMoney(invoice.brutto)}</brutto><waehrung>${escapeXml(invoice.waehrung)}</waehrung><kontoinhaber>${escapeXml(invoice.kontoinhaber)}</kontoinhaber><verwendungszweck>${escapeXml(invoice.verwendungszweck)}</verwendungszweck>${invoice.zahlungsart ? `<zahlungsart>${escapeXml(invoice.zahlungsart)}</zahlungsart>` : ''}${invoice.steuerhinweis ? `<steuerhinweis>${escapeXml(invoice.steuerhinweis)}</steuerhinweis>` : ''}</zahlung>
  <buchhaltung><status>noch offen</status></buchhaltung>
</rechnungspruefer>`;
}

export function invoiceMarkdown(invoice: Invoice): string {
  if (invoice.zahlungsart === 'lastschrift') {
    return `# Lastschrift: ${invoice.rechnungsNr || invoice.dateiname}

**Betrag:** ${invoice.brutto.toFixed(2)} ${invoice.waehrung || 'EUR'}
**Fälligkeit:** ${invoice.faelligkeit || 'Nicht angegeben'}
${invoice.steuerhinweis === 'reverse-charge' ? '\nReverse Charge: Steuerschuldnerschaft des Leistungsempfängers prüfen.\n' : ''}
Der Betrag wird eingezogen. Keine Überweisung anhand dieser Rechnung veranlassen.
Originalbeleg und Lastschrift manuell prüfen.
`;
  }
  return `# Überweisungsvorlage: ${invoice.rechnungsNr || invoice.dateiname}

**Kontoinhaber:** ${invoice.kontoinhaber || 'Nicht zugeordnet'}  
**IBAN:** ${invoice.iban}  
**BIC:** ${invoice.bic}  
**Betrag:** ${invoice.brutto.toFixed(2)} ${invoice.waehrung || 'EUR'}  
**Verwendungszweck:** ${invoice.verwendungszweck}
${invoice.steuerhinweis === 'reverse-charge' ? '\nReverse Charge: Steuerschuldnerschaft des Leistungsempfängers prüfen.\n' : ''}
## Prüf-Checkliste
- [ ] Originalbeleg manuell geprüft
- [ ] Kontoinhaber per VoP bestätigt
- [ ] Betrag und Rechnungsnummer geprüft
- [ ] Freigabe erteilt

Hinweis: Vor jeder Überweisung manuell gegen den Originalbeleg prüfen.
`;
}

export function downloadText(name: string, content: string | Blob, type = 'text/plain;charset=utf-8') {
  const blob = content instanceof Blob ? content : new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = name; a.click();
  URL.revokeObjectURL(url);
}

export async function downloadZip(invoices: Invoice[]) {
  const zip = new JSZip();
  const lines = ['# Rechnungsübersicht', ''];
  invoices.forEach((invoice, index) => {
    const base = `${String(index + 1).padStart(2, '0')}-${(invoice.rechnungsNr || 'rechnung').replace(/[^a-zA-Z0-9_-]/g, '_')}`;
    zip.file(`${base}.xml`, invoiceXml(invoice));
    zip.file(`${base}.md`, invoiceMarkdown(invoice));
    lines.push(`- ${invoice.rechnungsNr || invoice.dateiname}: ${invoice.brutto.toFixed(2)} ${invoice.waehrung || 'EUR'} – ${invoice.quelle}`);
  });
  zip.file('uebersicht.md', lines.join('\n'));
  downloadText('rechnungspruefer-export.zip', await zip.generateAsync({ type: 'blob' }), 'application/zip');
}
