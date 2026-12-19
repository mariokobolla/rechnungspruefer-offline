import type { Creditor, Invoice } from './types';
import { normalizeIban } from './iban';

function similarity(a: string, b: string): number {
  const left = a.toLowerCase().replace(/[^a-z0-9]/g, '');
  const right = b.toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!left || !right) return 0;
  if (left === right) return 1;
  const matrix = Array.from({ length: left.length + 1 }, () => Array(right.length + 1).fill(0));
  for (let i = 0; i <= left.length; i++) matrix[i][0] = i;
  for (let j = 0; j <= right.length; j++) matrix[0][j] = j;
  for (let i = 1; i <= left.length; i++) {
    for (let j = 1; j <= right.length; j++) {
      matrix[i][j] = Math.min(matrix[i - 1][j] + 1, matrix[i][j - 1] + 1, matrix[i - 1][j - 1] + (left[i - 1] === right[j - 1] ? 0 : 1));
    }
  }
  return 1 - matrix[left.length][right.length] / Math.max(left.length, right.length);
}

export function matchCreditor(invoice: Invoice, creditors: Creditor[]): { creditor?: Creditor; warning?: string } {
  if (!creditors.length) return {};
  const ibans = (invoice.gefundenIbans?.length
    ? invoice.gefundenIbans.map(entry => normalizeIban(entry.iban))
    : [normalizeIban(invoice.iban)]).filter(Boolean);
  let creditor = creditors.find(c => ibans.includes(normalizeIban(c.iban)));
  if (!creditor && invoice.ustIdNr) creditor = creditors.find(c => c.ustIdNr.replace(/\s/g, '').toUpperCase() === invoice.ustIdNr.replace(/\s/g, '').toUpperCase());
  if (!creditor && invoice.lieferantenName) {
    let best = 0;
    for (const c of creditors) {
      const score = Math.max(similarity(invoice.lieferantenName, c.kontoinhaber), similarity(invoice.lieferantenName, c.alias));
      if (score > best) { best = score; creditor = score >= 0.72 ? c : undefined; }
    }
  }
  if (!creditor) return {};
  const matchesStammdatenIban = ibans.some(iban => normalizeIban(creditor.iban) === iban);
  const warning = ibans.length > 0 && !matchesStammdatenIban
    ? 'Achtung: Abweichende IBAN – möglichen Betrug/Änderung prüfen!'
    : undefined;
  return { creditor, warning };
}
