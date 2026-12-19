import type { Invoice, ReconcileResult } from './types';

export interface AccountingRow { rechnungsNr: string; kreditorenNr: string; brutto: number; buchungsdatum: string; status: string; bemerkung: string; }

export function reconcile(invoices: Invoice[], accounting: AccountingRow[]): ReconcileResult[] {
  const results: ReconcileResult[] = [];
  const used = new Set<number>();
  for (const invoice of invoices) {
    const idx = accounting.findIndex((row, i) => !used.has(i) && row.rechnungsNr === invoice.rechnungsNr && row.kreditorenNr === invoice.kreditorenNr);
    if (idx < 0) {
      results.push({ rechnungsNr: invoice.rechnungsNr, kreditorenNr: invoice.kreditorenNr, brutto: invoice.brutto, status: 'Fehlt in Buchhaltung', bemerkung: 'Noch offen oder nicht übernommen', invoice, source: 'Rechnung' });
      continue;
    }
    used.add(idx);
    const row = accounting[idx];
    const diff = Math.abs(row.brutto - invoice.brutto);
    let status = 'OK';
    let bemerkung = row.bemerkung || '';
    if (row.kreditorenNr && invoice.kreditorenNr && row.kreditorenNr !== invoice.kreditorenNr) {
      status = 'Abweichender Kreditor';
    } else if (diff > 0.02 && diff <= 5) {
      status = 'Abweichung Betrag / Skonto prüfen';
      bemerkung = `Betragsdifferenz ${diff.toFixed(2)} EUR`;
    } else if (diff > 5) {
      status = 'Abweichung Betrag / Skonto prüfen';
      bemerkung = `Betragsdifferenz ${diff.toFixed(2)} EUR`;
    }
    results.push({ rechnungsNr: invoice.rechnungsNr, kreditorenNr: invoice.kreditorenNr, brutto: invoice.brutto, status, bemerkung, invoice, source: 'Rechnung' });
  }
  accounting.forEach((row, i) => {
    if (!used.has(i)) results.push({ rechnungsNr: row.rechnungsNr, kreditorenNr: row.kreditorenNr, brutto: row.brutto, status: 'Nur in Buchhaltung (XML fehlt)', bemerkung: row.bemerkung, source: 'Buchhaltung' });
  });
  return results;
}

export function parseFlexibleCsv(text: string, separatorHint?: string): Record<string, string>[] {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/).filter(Boolean);
  if (!lines.length) return [];
  const separator = separatorHint || (lines[0].includes(';') ? ';' : ',');
  const split = (line: string) => {
    const values: string[] = []; let value = ''; let quoted = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') quoted = !quoted;
      else if (ch === separator && !quoted) { values.push(value.trim()); value = ''; }
      else value += ch;
    }
    values.push(value.trim());
    return values;
  };
  const headers = split(lines[0]).map(h => h.trim().replace(/^"|"$/g, '').toLowerCase());
  return lines.slice(1).map(line => {
    const values = split(line);
    return Object.fromEntries(headers.map((h, i) => [h, (values[i] || '').replace(/^"|"$/g, '')]));
  });
}
