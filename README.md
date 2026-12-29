# Steuer-Agent – Pilot (Finance in Future Challenge)

Browser-Prototyp der Banking-App mit integriertem **Steuer-Agenten**: erkennt absetzbare Käufe in den Kontoumsätzen, stellt Rückfragen per Chat, liest Rechnungen aus und gibt Tipps, wie man die Erstattung mit Bankprodukten anlegt.

Reines HTML/CSS/JavaScript – **kein Build, kein npm install nötig.**

---

## Starten in VS Code

1. Ordner entpacken und in VS Code öffnen: *Datei → Ordner öffnen …* → `steuer-agent`
2. Erweiterung **Live Server** (Ritwick Dey) installieren – VS Code schlägt sie beim Öffnen automatisch vor.
3. Rechtsklick auf `index.html` → **„Open with Live Server“**
4. Der Browser öffnet `http://127.0.0.1:5500` – fertig.

**Alternative ohne Erweiterung** (Terminal in VS Code: *Terminal → Neues Terminal*):

```bash
python -m http.server 8000      # Windows / Mac mit Python
# oder
npx serve .                     # mit Node.js
```

Dann `http://localhost:8000` im Browser öffnen.

> Doppelklick auf `index.html` geht auch, aber dann funktioniert die Texterkennung der Beispielbelege nicht (der Browser blockiert `file://`-Zugriffe). Die Demo fällt dann auf den hinterlegten Belegtext zurück.

**Handy-Ansicht:** In Chrome `F12` → Gerätesymbol (Strg+Shift+M) → „iPhone 14 Pro“. Auf schmalen Bildschirmen läuft die App automatisch im Vollbild.

---

## Demo-Ablauf (ca. 3 Minuten)

1. **Übersicht** → runder orangener Button **„Steuern“** → der Agent analysiert die Umsätze sichtbar in 6 Schritten.
2. **Übersicht im Agenten**: geschätzte Erstattung, Werbungskosten vs. Pauschbetrag, § 35a, Krankheitskosten, Pauschalen.
3. **Assistent**: Rückfragen per Chip beantworten (z. B. Laptop „Überwiegend 90 %“) → Erstattung springt hoch.
   Freitext funktioniert auch offline, z. B.:
   - „Mein Arbeitsweg ist 25 km“
   - „120 Tage Homeoffice“
   - „Der Kurs war beruflich“
   - „Wie viel bekomme ich zurück?“
4. **Belege** → „Malerrechnung“ → Agent extrahiert Betrag + **Lohnanteil** und ordnet die Rechnung dem Umsatz zu → „Übernehmen“ → Handwerkerbonus wird berechnet.
   Bonus: „Kassenbon Fachbuch (bar)“ zeigt einen Beleg **ohne** Kontoumsatz → wird als neuer Posten angelegt.
5. **Anlegen** → Regler: Extra-Konto, ETF-Einmalanlage, Altersvorsorge-Depot (Zulage-Rechner), Freistellungsauftrag.
6. **Übersicht → Girokonto**: Umsätze tragen jetzt Steuer-Tags.
7. **Export (CSV)** für die Steuererklärung.

Funktionierende Navigation: alle 4 Tabs unten, Girokonto-Umsätze, Steuer-Agent (4 Bereiche), Einstellungen (Service → „Steuer-Agent Einstellungen“). Andere Buttons zeigen einen Hinweis „im Piloten nicht umgesetzt“.

**Demo zurücksetzen:** Service → Steuer-Agent Einstellungen → „Demo zurücksetzen“.

---

## Zwei Modi

| | Offline-Modus (Standard) | KI-Modus (optional) |
|---|---|---|
| Umsatz-Klassifizierung | Regelwerk (`js/taxrules.js`) | Regelwerk |
| Chat | Regelbasierte Absichtserkennung | Claude beantwortet Freitext **und führt Aktionen aus** (Antworten setzen, Profil ändern) |
| Belege | Texterkennung im Browser (Tesseract.js / pdf.js vom CDN) + Regeln | Claude Vision liest Bild/PDF und liefert strukturierte Felder |
| Braucht | Nichts (Internet nur für OCR-Bibliothek) | Anthropic-API-Key |

**KI-Modus aktivieren:** Service → Steuer-Agent Einstellungen → API-Key eintragen → „Verbindung testen“.
Der Key wird nur im `localStorage` des Browsers gespeichert. ⚠️ Nur für die Demo – in einer echten App läuft der Aufruf über ein Bank-Backend, der Key liegt nie im Client. Den Key nicht ins Repo committen.

Der Offline-Modus ist bewusst so gebaut, dass die Präsentation auch ohne WLAN und ohne Key durchläuft.

---

## Projektstruktur

```
index.html            Einstieg (Phone-Rahmen + Pitch-Text links)
css/styles.css        Look & Feel der App
js/data.js            Fiktive Kundin, Konten, Umsätze 2026, Beispielbelege
js/taxrules.js        Steuerregeln 2026, Klassifizierung, Berechnung der Erstattung
js/agent.js           Agent: Rückfragen, Chat (offline + Claude), Aktionen
js/extract.js         Beleg-Extraktion (OCR / Claude Vision) und Zuordnung zum Umsatz
js/icons.js           Icons
js/app.js             Screens, Navigation, Zustand
beispiel-belege/      Bilder zum Hochladen in der Demo
```

**Eigene Umsätze/Fälle ergänzen:** `TRANSACTIONS` in `js/data.js` erweitern. Passt kein Muster, in `RULES` (`js/taxrules.js`) eine Regel mit Regex, Kategorie, Begründung und optional einer Rückfrage hinzufügen.

---

## Steuerliche Annahmen (Stand 2026, vereinfacht)

- Arbeitnehmer-Pauschbetrag 1.230 € · Entfernungspauschale 0,38 € ab dem 1. km (neu ab 2026)
- Homeoffice-Pauschale 6 €/Tag, max. 1.260 € · Kontoführung pauschal 16 €
- Computer-Hardware: Nutzungsdauer 1 Jahr → voll im Kaufjahr, anteilig nach beruflicher Nutzung
- § 35a EStG: 20 % der Arbeitskosten, max. 4.000 € (haushaltsnah) bzw. 1.200 € (Handwerker), nur bei Überweisung
- Spenden bis 300 €: Kontoauszug genügt als Nachweis
- Zumutbare Belastung: ledig, ohne Kinder (5/6/7 %, stufenweise)
- Erstattung = (Betrag über Pauschbeträgen) × Grenzsteuersatz + § 35a-Ermäßigung
- Altersvorsorge-Depot ab 01.01.2027: 50 % Zulage auf die ersten 360 €, 25 % bis 1.800 € (max. 540 €/Jahr)

Alles fiktive Daten. Prototyp – keine Steuer- oder Anlageberatung.
