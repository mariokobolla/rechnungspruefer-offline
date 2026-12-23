# RechnungsPrüfer Offline

Eine vollständig clientseitige Web-App zur Prüfung, Aufbereitung und Überweisungsvorbereitung von Rechnungen. Die Verarbeitung läuft im Browser; es gibt kein Backend, keine Analytics und keine externen CDN-Aufrufe.

> Committen Sie keine echten Firmendaten, Rechnungen oder PDFs. Nutzen Sie ausschließlich Test- und Demo-Unterlagen oder prüfen Sie das Repository vor jedem Commit sorgfältig.

## Lokaler Start

```powershell
npm install
npm run build
npx vite preview
```

Alternativ kann der erzeugte Ordner `dist/` auf einen beliebigen lokalen statischen Webserver bereitgestellt werden. Nach dem Laden der App sind sämtliche gebündelten PDF-, Worker- und OCR-Ressourcen lokal verfügbar.

## GitHub Pages

1. Repository unter **Settings → Pages** öffnen.
2. Bei **Source** die Option **GitHub Actions** auswählen.
3. Die Datei `.github/workflows/deploy.yml` baut und veröffentlicht `main` automatisch.

Die Vite-Konfiguration verwendet `base: './'`, damit relative Pfade sowohl unter `https://<nutzer>.github.io/<repository>/` als auch auf einem lokalen Webserver funktionieren.

## Rechnungsimport

Rechnungen können als PDF oder als strukturierte CII-/UBL-XML importiert werden. Bei PDF-Rechnungen mit Factur-X-/ZUGFeRD-Anhang werden die strukturierten Daten bevorzugt; ohne erkannten Anhang erfolgt die Texterkennung. Nicht unterstützte oder fehlerhafte Rechnungs-XML wird beim Import gemeldet.

Erkannte Lastschriften werden als solche gekennzeichnet: Ein Zahlerkonto wird nicht als Empfänger-IBAN übernommen und der Markdown-Export ist keine Überweisungsvorlage. Angaben und Zahlungsart müssen dennoch stets am Originalbeleg geprüft werden.
Eine erkannte Reverse-Charge-Kategorie wird ebenfalls angezeigt und im Export gekennzeichnet.

## Datenschutz und Offline-Betrieb

- PDF-Texte, XML-Inhalte und Stammdaten werden nicht an einen Server gesendet.
- Kreditoren können nur nach ausdrücklichem Opt-in in `localStorage` gespeichert werden.
- Der Browser-Speicher lässt sich mit **„Alle lokalen Daten sofort löschen“** leeren.
- Original-PDFs werden nicht verändert.
- Prüfen Sie den Netzwerkverkehr zur Sicherheit im Browser unter Entwicklertools → Netzwerk.

## Tesseract-OCR-Dateien

Das Skript `scripts/copy-tesseract-assets.mjs` versucht, Worker- und Core-Dateien aus `tesseract.js` nach `public/tesseract/` zu kopieren. Das deutsche Sprachpaket `deu.traineddata.gz` muss lokal bereitgestellt werden, falls es nicht bereits von `tesseract.js`/Tesseract Core enthalten ist:

1. `deu.traineddata.gz` in `public/tesseract/` speichern.
2. Danach `npm run build` ausführen.
3. Ohne Dateien meldet die App einen deutlichen OCR-Hinweis und bleibt nutzbar.

Alle OCR-Konfigurationen verwenden `workerBlobURL: false`; Worker, Core und Sprachdaten werden ausschließlich über lokale Pfade geladen.

## Kreditoren-CSV

Semikolon oder Komma werden erkannt. Die Headernamen sind tolerant, zum Beispiel:

```csv
kreditorenNr;kontoinhaber;alias;iban;bic;ustIdNr
100001;Muster Bürobedarf GmbH;Muster Buero;DE89370400440532013000;COBADEFFXXX;DE123456789
```

Es werden außerdem JSON- und XML-Importe unterstützt. XML-Stammdaten werden je Kreditor als `<kreditor>`-Element mit den Feldern `kreditorenNr`, `kontoinhaber`, `alias`, `iban`, `bic` und `ustIdNr` erwartet.

## Buchhaltungs-Rückmeldung

CSV kann flexible Header mit Semikolon oder Komma verwenden. Beispiele:

```csv
KreditorenNr;RechnungsNr;Brutto;Buchungsdatum;Status;Bemerkung
100001;RE-2026-001;119,00;2026-12-05;OK;
```

XML kann `<datensatz>`-, `<rueckmeldung>`- oder `<row>`-Elemente enthalten. Unterstützte Feldnamen sind `KreditorenNr`, `RechnungsNr`, `Brutto`, `Buchungsdatum`, `Status` und `Bemerkung`.

## XML-Schema des Rechnungsexports

Jede Rechnung erzeugt eine UTF-8-XML-Datei mit:

- `<meta>`: Dateiname, SHA-256 und Extraktionsquelle
- `<kreditor>`: Kreditoren-ID, Lieferantenname, IBAN, BIC und USt-IdNr.
- `<zahlung>`: Rechnungsnummer, Daten, Netto/MwSt/Brutto, Währung, Kontoinhaber, Verwendungszweck und gegebenenfalls Zahlungsart `lastschrift` oder Steuerhinweis `reverse-charge`
- `<buchhaltung><status>`: aktueller Abgleichstatus
