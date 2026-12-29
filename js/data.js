/* Demo-Daten: fiktive Kundin, fiktive Konten und Umsätze 2026.
   Keine echten Kundendaten verwenden! */

const DEMO_USER = {
  firstName: 'Maxi',
  name: 'Maxi Mustermensch',
  segment: 'Privat',
};

const ACCOUNTS = [
  { id: 'giro', group: 'Girokonto', name: 'Girokonto', owner: 'Maxi Mustermensch', iban: 'DE12 5001 0517 0123 4567 89', balance: 3214.56 },
  { id: 'extra', group: 'Sparen', name: 'Extra-Konto', owner: 'Maxi Mustermensch', iban: 'DE45 5001 0517 5823 6236 36', balance: 21400.00 },
  { id: 'vl', group: 'Sparen', name: 'VL-Sparen', owner: 'Maxi Mustermensch', iban: 'Vertrag 7741 2093', balance: 480.00 },
  { id: 'depot', group: 'Investieren', name: 'Direkt-Depot', owner: 'Maxi Mustermensch', iban: 'Depot 1234567890', balance: 14578.33 },
];

/* Umsätze Girokonto 2026 (negativ = Ausgabe).
   pay: Zahlungsart – wichtig für § 35a EStG (nur unbare Zahlung begünstigt). */
const TRANSACTIONS = [
  { id: 't01', date: '2026-01-07', merchant: 'Deutsche Bahn', purpose: 'BahnCard 50, 2. Klasse', amount: -244.00, pay: 'Karte' },
  { id: 't02', date: '2026-01-15', merchant: 'ver.di', purpose: 'Mitgliedsbeitrag 2026', amount: -342.00, pay: 'Lastschrift' },
  { id: 't03', date: '2026-01-31', merchant: 'Arbeitgeber Nordlicht GmbH', purpose: 'Gehalt Januar', amount: 3450.00, pay: 'Überweisung' },
  { id: 't04', date: '2026-02-03', merchant: 'REWE', purpose: 'Einkauf', amount: -86.40, pay: 'Karte' },
  { id: 't05', date: '2026-02-11', merchant: 'Thalia', purpose: 'Fachbuch Controlling kompakt', amount: -59.90, pay: 'Karte' },
  { id: 't06', date: '2026-02-20', merchant: 'Helpling', purpose: 'Wohnungsreinigung Februar', amount: -156.00, pay: 'Überweisung' },
  { id: 't07', date: '2026-03-02', merchant: 'Apple Store', purpose: 'MacBook Air 13"', amount: -1299.00, pay: 'Karte' },
  { id: 't08', date: '2026-03-14', merchant: 'Netflix', purpose: 'Abo', amount: -13.99, pay: 'Lastschrift' },
  { id: 't09', date: '2026-03-28', merchant: 'UNICEF', purpose: 'Spende', amount: -100.00, pay: 'Überweisung' },
  { id: 't10', date: '2026-04-09', merchant: 'Malerbetrieb Schulz GmbH', purpose: 'RE 2026-0412 Wohnzimmer', amount: -1428.00, pay: 'Überweisung' },
  { id: 't11', date: '2026-04-22', merchant: 'Udemy', purpose: 'Kurs: Python für Finance', amount: -89.99, pay: 'Karte' },
  { id: 't12', date: '2026-05-06', merchant: 'Fielmann', purpose: 'Gleitsichtbrille', amount: -420.00, pay: 'Karte' },
  { id: 't13', date: '2026-05-19', merchant: 'IKEA', purpose: 'Schreibtisch BEKANT', amount: -249.00, pay: 'Karte' },
  { id: 't14', date: '2026-06-01', merchant: 'Zalando', purpose: 'Bestellung 88213', amount: -134.00, pay: 'Lastschrift' },
  { id: 't15', date: '2026-06-15', merchant: 'Schornsteinfeger Meier', purpose: 'Feuerstättenschau 2026', amount: -98.50, pay: 'Überweisung' },
  { id: 't16', date: '2026-06-18', merchant: 'Helpling', purpose: 'Wohnungsreinigung Juni', amount: -156.00, pay: 'Überweisung' },
  { id: 't17', date: '2026-07-03', merchant: 'HUK-Coburg', purpose: 'Privathaftpflicht 2026', amount: -64.80, pay: 'Lastschrift' },
  { id: 't18', date: '2026-07-20', merchant: 'Lieferando', purpose: 'Bestellung', amount: -32.50, pay: 'Karte' },
  { id: 't19', date: '2026-08-12', merchant: 'Umzug Express GmbH', purpose: 'Umzug Hamburg → Köln', amount: -1890.00, pay: 'Überweisung' },
  { id: 't20', date: '2026-09-01', merchant: 'Ärzte ohne Grenzen', purpose: 'Spende', amount: -50.00, pay: 'Überweisung' },
  { id: 't21', date: '2026-09-15', merchant: 'Zahnarztpraxis Dr. Weber', purpose: 'Eigenanteil Krone', amount: -680.00, pay: 'Überweisung' },
  { id: 't22', date: '2026-10-02', merchant: 'Amazon', purpose: 'Logitech Headset H390', amount: -79.99, pay: 'Karte' },
  { id: 't23', date: '2026-10-18', merchant: 'Helpling', purpose: 'Wohnungsreinigung Oktober', amount: -156.00, pay: 'Überweisung' },
  { id: 't24', date: '2026-11-20', merchant: 'Buhl Data', purpose: 'WISO Steuer 2027', amount: -39.99, pay: 'Karte' },
  { id: 't25', date: '2026-11-30', merchant: 'Arbeitgeber Nordlicht GmbH', purpose: 'Gehalt November', amount: 3450.00, pay: 'Überweisung' },
  { id: 't26', date: '2026-12-01', merchant: 'EDEKA', purpose: 'Einkauf', amount: -64.20, pay: 'Karte' },
  { id: 't27', date: '2026-12-05', merchant: 'Spotify', purpose: 'Premium', amount: -10.99, pay: 'Lastschrift' },
];

/* Beispielbelege – die Bilder liegen in /beispiel-belege.
   "fallbackText" wird genutzt, falls die Texterkennung offline nicht läuft (z. B. file://). */
const SAMPLE_DOCS = [
  {
    key: 'maler', label: 'Malerrechnung', file: 'beispiel-belege/rechnung-malerbetrieb.png',
    fallbackText: `Malerbetrieb Schulz GmbH
Rheinstraße 12, 50667 Köln
Rechnung Nr. 2026-0412
Rechnungsdatum: 02.04.2026
Leistung: Wohnzimmer streichen, Decke und Wände
Arbeitskosten (netto) 960,00 EUR
Material (netto) 240,00 EUR
Summe netto 1.200,00 EUR
zzgl. 19% MwSt. 228,00 EUR
Rechnungsbetrag 1.428,00 EUR
Hinweis § 35a EStG: Arbeitskosten inkl. MwSt. 1.142,40 EUR
Bitte überweisen Sie den Betrag innerhalb von 14 Tagen.`,
  },
  {
    key: 'laptop', label: 'Laptop-Rechnung', file: 'beispiel-belege/rechnung-laptop.png',
    fallbackText: `Apple Store
Rechnung Nr. A-55218
Datum: 02.03.2026
1x MacBook Air 13" 16 GB / 512 GB
Nettobetrag 1.091,60 EUR
MwSt. 19% 207,40 EUR
Gesamtbetrag 1.299,00 EUR
Bezahlt mit Karte`,
  },
  {
    key: 'kurs', label: 'Kassenbon Fachbuch (bar)', file: 'beispiel-belege/kassenbon-fachbuch.png',
    fallbackText: `Buchhandlung am Dom
Kassenbon 0815
Datum: 14.11.2026
Fachbuch Steuerrecht für Einsteiger 34,90
Fachzeitschrift Finanzen 9,90
Summe 44,80 EUR
Bar gegeben 50,00
Rückgeld 5,20`,
  },
];
