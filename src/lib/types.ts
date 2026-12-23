export type Source = 'ZUGFeRD' | 'PDF-Text' | 'OCR' | 'XML' | 'Manuell';

export interface Invoice {
  id: string;
  dateiname: string;
  hash: string;
  quelle: Source;
  rechnungsNr: string;
  rechnungsDatum: string;
  faelligkeit: string;
  netto: number;
  mwst: number;
  brutto: number;
  waehrung: string;
  iban: string;
  bic: string;
  ustIdNr: string;
  lieferantenName: string;
  verwendungszweck: string;
  zahlungsart?: 'lastschrift';
  steuerhinweis?: 'reverse-charge';
  kreditorenNr: string;
  kontoinhaber: string;
  verarbeitungsHinweis: string;
  gefundenIbans: Array<{ iban: string; bic: string }>;
  pdfUrl?: string;
  pdfFile?: File;
  textIndex?: PdfTextLine[];
  pdfPageCount?: number;
}

export interface Creditor {
  kreditorenNr: string;
  kontoinhaber: string;
  alias: string;
  iban: string;
  bic: string;
  ustIdNr: string;
}

export interface ReconcileResult {
  rechnungsNr: string;
  kreditorenNr: string;
  brutto: number;
  status: string;
  bemerkung: string;
  invoice?: Invoice;
  source: 'Buchhaltung' | 'Rechnung';
}

export interface AccountingRow {
  rechnungsNr: string;
  kreditorenNr: string;
  brutto: number;
  buchungsdatum: string;
  status: string;
  bemerkung: string;
}

export interface PdfTextItem {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface PdfTextLine {
  pageNumber: number;
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  items: PdfTextItem[];
  origin: 'top-left';
}
