# Bonbuch (POC)

App: https://alexschaab.github.io/bonbuch/

PWA zum Scannen von Belegen. Bild, Daten und Texterkennung bleiben auf dem Gerät. Ein Server liefert nur die App selbst aus.

## Starten

```bash
npm install
npm start
```

Dann http://localhost:8765 öffnen. `npm install` holt die Texterkennung (tesseract.js 7 mit deutschem Sprachmodell) und kopiert sie nach `app/vendor`. Ohne sie läuft die App auch, die Felder werden dann von Hand ausgefüllt. Tests: `npm test`.

## Auf dem Handy

- **Android, alles inklusive Live-Kamera:** Handy per USB verbinden, USB-Debugging einschalten, in Chrome am Mac `chrome://inspect` öffnen, unter „Port forwarding“ 8765 auf `localhost:8765` leiten. Am Handy `http://localhost:8765` öffnen.
- **iPhone oder Android, schneller Test im WLAN:** `npm run start:lan` und die angezeigte Adresse öffnen. Ohne HTTPS öffnet „Beleg scannen“ die Foto-Aufnahme des Systems. Live-Kamera und Offline-Betrieb gibt es so nicht.
- **iPhone oder Android, dauerhaft installiert:** `npm run deploy` legt die fertige App auf den Branch `gh-pages`, GitHub Pages liefert sie per HTTPS aus. Die Seite am Handy öffnen und „Zum Home-Bildschirm“ wählen. Belege werden dabei nie hochgeladen.

Browser trennen Daten nach Adresse. Beim Wechsel der Adresse also zuerst „Alles sichern“ und dort „Sicherung einlesen“.

## Schlechte Erkennung melden

Am Beleg die richtigen Werte eintragen und „Erkennung melden“ antippen. Das Teilen-Menü bekommt Foto und Textdatei. Beides enthält echte Belegdaten und gehört nicht in dieses öffentliche Repository, auch nicht in Issues.

## Entscheidungen

- **IndexedDB** speichert Bilder direkt als Datei neben den Belegdaten, beides in einer Transaktion. `localStorage` fasst nur wenige MB Text. Das Browser-Dateisystem (OPFS) lohnt erst bei sehr großen Dateien.
- **Texterkennung läuft auf dem großen Foto**, erst danach zählt nur noch das kleine Archivbild. Aus den kleinen Bildern liest die Texterkennung merklich schlechter. Vorher wird das Papier ausgeschnitten, quer liegende Fotos werden gedreht und lange Bons in drei Abschnitten gelesen. Passen Netto, Steuer und Betrag rechnerisch nicht zusammen, liest die App ein zweites Mal. Händler und Kategorie übernimmt sie aus früheren Belegen mit derselben Umsatzsteuer-ID.
- **Doppelte Belege** erkennt die App am Text: Belegnummer, Uhrzeit auf die Sekunde, Datum, Betrag und Händler (`app/js/duplicate.js`). Sie zeigt dann die Unterschiede und bietet an, den vorhandenen Beleg zu verbessern. Selbst eingetragene Werte (`edited`) sind dabei nie vorausgewählt. Strichcodes liest sie nicht, Safari auf dem iPhone hat dafür keine eingeschaltete Schnittstelle, und die Nummer steht meist gedruckt darunter.
- **Updates:** `npm run deploy` stempelt eine Version in die App und in `version.txt`. Die App vergleicht beides beim Öffnen, beim Zurückkehren und alle 15 Minuten, zeigt einen Hinweis und startet neu, sobald kein Scan, keine Eingabe und kein Export offen ist.
- **Installieren:** Ein Link kann die App nicht selbst auf den Home-Bildschirm legen. Im Browser zeigt sie deshalb eine passende Anleitung, unter Android und in Chrome einen Knopf. Der QR-Code unter „Daten“ ist fest eingebaut und zeigt auf die Adresse bei GitHub Pages. Wer die App woanders ausliefert, muss ihn und `APP_URL` in `main.js` ersetzen.
- **Steuerjahr** ergibt sich aus dem Zahlungsdatum (§ 11 EStG). Nur bei regelmäßigen Zahlungen zwischen dem 22.12. und 10.1. fragt die App, ob sie zum anderen Jahr gehören, und merkt sich das in `taxYear`. Stehen auf dem Beleg Daten aus mehreren Jahren oder ist es eine unbezahlte Rechnung vom Jahresende, fragt sie nach dem Zahlungsdatum.
- **Archivbild:** JPEG in Farbe, 1600 Pixel lange Kante, bei langen Bons mindestens 700 Pixel breit. Safari kann aus dem Canvas kein WebP erzeugen. Farbe kostet wenig und ist nötig, wenn sie Beweisfunktion hat (GoBD Rz. 137).
- **Beträge** sind ganze Cent. Änderungen an gespeicherten Belegen landen in `history`.

## Grenzen

Kein revisionssicheres Archiv: Belege lassen sich löschen, und der Browser kann Daten verwerfen. Belegbilder müssen dem Original bildlich entsprechen und acht Jahre verfügbar bleiben (§ 147 AO). Papierbelege deshalb vorerst aufheben und regelmäßig sichern.
