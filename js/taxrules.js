/* Steuerregeln (Einkommensteuer, Veranlagungsjahr 2026) – vereinfacht für den Piloten.
   Keine Steuerberatung. Werte bitte vor der Präsentation noch einmal prüfen. */

const TAX_2026 = {
  arbeitnehmerPauschbetrag: 1230,      // § 9a Nr. 1a EStG
  sonderausgabenPauschbetrag: 36,      // § 10c EStG
  entfernungspauschaleProKm: 0.38,     // ab 2026 ab dem 1. km
  homeofficeProTag: 6,                 // § 4 Abs. 5 Nr. 6c EStG
  homeofficeMax: 1260,                 // max. 210 Tage
  kontofuehrungPauschale: 16,          // Verwaltungspraxis
  gwgGrenzeNetto: 800,                 // geringwertige Wirtschaftsgüter
  hhDienstSatz: 0.20, hhDienstMax: 4000,   // § 35a Abs. 2 EStG (Ermäßigung)
  handwerkSatz: 0.20, handwerkMax: 1200,   // § 35a Abs. 3 EStG (Ermäßigung)
  spendenVereinfachterNachweis: 300,   // § 50 Abs. 4 EStDV: Kontoauszug genügt
  sparerPauschbetrag: 1000,            // § 20 Abs. 9 EStG
};

const CATEGORIES = {
  WK_FAHRT:        { group: 'WK', label: 'Fahrten zur Arbeit', legal: '§ 9 Abs. 1 Nr. 4 EStG' },
  WK_HOMEOFFICE:   { group: 'WK', label: 'Homeoffice-Pauschale', legal: '§ 4 Abs. 5 Nr. 6c EStG' },
  WK_ARBEITSMITTEL:{ group: 'WK', label: 'Arbeitsmittel', legal: '§ 9 Abs. 1 Nr. 6 EStG' },
  WK_FORTBILDUNG:  { group: 'WK', label: 'Fortbildung', legal: '§ 9 Abs. 1 EStG' },
  WK_BEITRAEGE:    { group: 'WK', label: 'Beiträge zu Berufsverbänden', legal: '§ 9 Abs. 1 Nr. 3 EStG' },
  WK_REISE:        { group: 'WK', label: 'Reisekosten', legal: '§ 9 Abs. 1 Nr. 4a EStG' },
  WK_UMZUG:        { group: 'WK', label: 'Beruflicher Umzug', legal: '§ 9 Abs. 1 EStG / BUKG' },
  WK_SONSTIGE:     { group: 'WK', label: 'Sonstige Werbungskosten', legal: '§ 9 Abs. 1 EStG' },
  SA_SPENDEN:      { group: 'SA', label: 'Spenden', legal: '§ 10b EStG' },
  SA_VORSORGE:     { group: 'SA', label: 'Versicherungen', legal: '§ 10 Abs. 1 Nr. 3a EStG' },
  HH_DIENST:       { group: 'HH', label: 'Haushaltsnahe Dienstleistungen', legal: '§ 35a Abs. 2 EStG' },
  HH_HANDWERK:     { group: 'HH', label: 'Handwerkerleistungen', legal: '§ 35a Abs. 3 EStG' },
  AGB:             { group: 'AGB', label: 'Krankheitskosten', legal: '§ 33 EStG' },
  NONE:            { group: 'NONE', label: 'Nicht steuerrelevant', legal: '' },
};

const GROUPS = {
  WK:  { label: 'Werbungskosten', short: 'Werbungskosten' },
  SA:  { label: 'Sonderausgaben', short: 'Sonderausgaben' },
  HH:  { label: 'Steuerermäßigung § 35a', short: 'Haushalt & Handwerk' },
  AGB: { label: 'Außergewöhnliche Belastungen', short: 'Krankheitskosten' },
};

const yesNo = (cat, yesLabel = 'Ja, beruflich', noLabel = 'Nein, privat') => [
  { key: 'ja', label: yesLabel, cat, share: 1 },
  { key: 'nein', label: noLabel, cat: 'NONE', share: 0 },
];

/* Regelwerk: Händler/Verwendungszweck → steuerliche Einordnung.
   Jede Regel liefert eine Begründung, die der Agent der Kundin zeigt. */
const RULES = [
  { re: /ver\.?di|ig metall|gewerkschaft|berufsverband/i, cat: 'WK_BEITRAEGE', share: 1, conf: 0.97,
    reason: 'Gewerkschaftsbeiträge sind als Werbungskosten voll absetzbar.' },
  { re: /wiso|steuer(software|sparerklärung)|smartsteuer|taxfix|buhl/i, cat: 'WK_SONSTIGE', share: 1, conf: 0.9,
    reason: 'Steuersoftware zählt zu den Steuerberatungskosten. Bei Arbeitnehmern akzeptiert die Finanzverwaltung bis 100 € ohne Aufteilung als Werbungskosten.' },
  { re: /helpling|putz|reinigung|haushaltshilfe|gärtner|gartenpflege/i, cat: 'HH_DIENST', share: 1, conf: 0.93, labor: 1,
    reason: 'Reinigung der Wohnung ist eine haushaltsnahe Dienstleistung. 20 % der Arbeitskosten mindern direkt die Steuer – nur bei unbarer Zahlung.' },
  { re: /schornsteinfeger/i, cat: 'HH_HANDWERK', share: 1, conf: 0.9, labor: 1,
    reason: 'Schornsteinfeger-Leistungen gelten als Handwerkerleistung. Ich setze vorerst den vollen Betrag als Arbeitskosten an – bitte Lohnanteil auf der Rechnung prüfen.' },
  { re: /maler|elektro|sanitär|installateur|handwerk|tischlerei|dachdecker|fliesen/i, cat: 'HH_HANDWERK', share: 1, conf: 0.85, needsDoc: true,
    reason: 'Handwerkerleistung im Haushalt: 20 % der Arbeitskosten (nicht Material) sind direkt von der Steuer abziehbar. Dafür brauche ich die Rechnung mit ausgewiesenem Lohnanteil.' },
  { re: /unicef|ärzte ohne grenzen|spende|caritas|diakonie|rotes kreuz|wwf|greenpeace/i, cat: 'SA_SPENDEN', share: 1, conf: 0.95,
    reason: 'Spende an eine gemeinnützige Organisation. Bis 300 € reicht dein ING-Kontoauszug als Nachweis – das erledige ich für dich.' },
  { re: /haftpflicht|huk|allianz|versicherung/i, cat: 'SA_VORSORGE', share: 1, conf: 0.8, info: true,
    reason: 'Haftpflichtbeiträge sind Vorsorgeaufwendungen. Der Höchstbetrag ist bei Angestellten aber meist schon durch Kranken- und Pflegeversicherung ausgeschöpft – wirkt sich daher in der Regel nicht aus.' },
  { re: /zahnarzt|arzt|apotheke|fielmann|apollo|optik|brille|physio/i, cat: 'AGB', share: 1, conf: 0.85,
    reason: 'Krankheitskosten (z. B. Brille, Zahnersatz) sind außergewöhnliche Belastungen. Sie wirken erst oberhalb der zumutbaren Belastung – ich sammle sie trotzdem für dich.' },
  { re: /macbook|laptop|notebook|thinkpad|ipad|computer|monitor/i, cat: 'WK_ARBEITSMITTEL', share: 0, conf: 0.6,
    reason: 'Computer-Hardware kann seit 2021 mit einer Nutzungsdauer von einem Jahr voll im Kaufjahr abgesetzt werden – anteilig nach beruflicher Nutzung. Ohne Nachweis akzeptiert das Finanzamt meist 50 %.',
    question: { text: 'Nutzt du das Gerät beruflich?', options: [
      { key: '100', label: 'Ausschließlich beruflich', cat: 'WK_ARBEITSMITTEL', share: 1 },
      { key: '90', label: 'Überwiegend (ca. 90 %)', cat: 'WK_ARBEITSMITTEL', share: 0.9 },
      { key: '50', label: 'Etwa zur Hälfte', cat: 'WK_ARBEITSMITTEL', share: 0.5 },
      { key: '0', label: 'Nur privat', cat: 'NONE', share: 0 } ] } },
  { re: /headset|tastatur|maus|webcam|schreibtisch|bürostuhl|drucker/i, cat: 'WK_ARBEITSMITTEL', share: 0, conf: 0.6,
    reason: 'Büroausstattung kann ein Arbeitsmittel sein – auch zusätzlich zur Homeoffice-Pauschale. Unter 800 € netto sofort voll absetzbar.',
    question: { text: 'Nutzt du das überwiegend für die Arbeit (z. B. im Homeoffice)?', options: yesNo('WK_ARBEITSMITTEL', 'Ja, für die Arbeit') } },
  { re: /fachbuch|fachzeitschrift|fachliteratur/i, cat: 'WK_ARBEITSMITTEL', share: 0, conf: 0.65,
    reason: 'Fachliteratur ist absetzbar, wenn sie einen klaren Bezug zu deinem Beruf hat.',
    question: { text: 'Hat das Buch etwas mit deinem Job zu tun?', options: yesNo('WK_ARBEITSMITTEL', 'Ja, für den Job') } },
  { re: /udemy|coursera|kurs|seminar|weiterbildung|fortbildung|linkedin learning/i, cat: 'WK_FORTBILDUNG', share: 0, conf: 0.6,
    reason: 'Fortbildungskosten sind Werbungskosten, wenn sie deinem aktuellen oder angestrebten Beruf dienen.',
    question: { text: 'Hilft dir der Kurs im Beruf?', options: yesNo('WK_FORTBILDUNG', 'Ja, beruflich') } },
  { re: /bahncard/i, cat: 'WK_REISE', share: 0, conf: 0.5,
    reason: 'Eine BahnCard ist absetzbar, soweit du sie für Dienstreisen nutzt, die dein Arbeitgeber nicht erstattet. Für den Arbeitsweg gilt bereits die Entfernungspauschale.',
    question: { text: 'Nutzt du die BahnCard für Dienstreisen (ohne Erstattung durch den Arbeitgeber)?', options: [
      { key: 'ja', label: 'Ja, überwiegend', cat: 'WK_REISE', share: 1 },
      { key: 'teil', label: 'Teilweise (ca. 50 %)', cat: 'WK_REISE', share: 0.5 },
      { key: 'nein', label: 'Nein / wird erstattet', cat: 'NONE', share: 0 } ] } },
  { re: /umzug/i, cat: 'HH_DIENST', share: 0, conf: 0.55, labor: 1,
    reason: 'Bei einem Umzug gibt es zwei Wege: Beruflich veranlasst → voll als Werbungskosten. Privat → 20 % der Arbeitskosten als haushaltsnahe Dienstleistung.',
    question: { text: 'War der Umzug beruflich veranlasst (z. B. neuer Job, deutlich kürzerer Arbeitsweg)?', options: [
      { key: 'beruflich', label: 'Ja, wegen des Jobs', cat: 'WK_UMZUG', share: 1 },
      { key: 'privat', label: 'Nein, privat', cat: 'HH_DIENST', share: 1, labor: 1 } ] } },
];

function txText(tx) { return `${tx.merchant} ${tx.purpose || ''}`; }

/* Basis-Klassifizierung eines Umsatzes über das Regelwerk */
function classifyTx(tx) {
  if (tx.amount > 0) return { cat: 'NONE', share: 0, conf: 1, reason: 'Eingang – keine Ausgabe.', income: true };
  const rule = RULES.find(r => r.re.test(txText(tx)));
  if (!rule) return { cat: 'NONE', share: 0, conf: 0.9, reason: 'Privater Konsum – steuerlich nicht absetzbar.' };
  return { cat: rule.cat, share: rule.share, conf: rule.conf, reason: rule.reason, question: rule.question,
           needsDoc: !!rule.needsDoc, labor: rule.labor, info: !!rule.info };
}

/* Wendet Antworten der Kundin und extrahierte Belegdaten auf die Basis-Klassifizierung an */
function resolveTx(tx, state) {
  const base = classifyTx(tx);
  const r = { ...base, tx, amount: Math.abs(tx.amount) };
  const ans = state.answers[tx.id];
  if (base.question && ans) {
    const opt = base.question.options.find(o => o.key === ans);
    if (opt) { r.cat = opt.cat; r.share = opt.share; r.answered = opt.label; if (opt.labor) r.labor = opt.labor; }
  }
  const doc = (state.docs || []).find(d => d.matchTxId === tx.id && d.accepted);
  if (doc) {
    r.doc = doc;
    if (doc.laborGross) { r.laborAmount = doc.laborGross; r.needsDoc = false; }
  }
  // Status für die UI
  if (base.question && !ans) r.status = 'ask';
  else if (r.needsDoc && !r.laborAmount) r.status = 'doc';
  else if (r.cat === 'NONE') r.status = 'none';
  else if (r.info) r.status = 'info';
  else r.status = 'ok';

  // § 35a nur bei unbarer Zahlung
  if (CATEGORIES[r.cat].group === 'HH' && /bar/i.test(tx.pay || '')) {
    r.warning = 'Barzahlung: Für § 35a EStG muss auf ein Konto überwiesen werden – diese Ausgabe ist nicht begünstigt.';
    r.share = 0;
  }
  // Ansetzbarer Betrag
  if (CATEGORIES[r.cat].group === 'HH') {
    const laborBase = r.laborAmount != null ? r.laborAmount : (r.needsDoc ? 0 : r.amount * (r.labor || 1));
    r.deductible = laborBase * r.share;
  } else {
    r.deductible = r.info ? 0 : r.amount * r.share;
  }
  return r;
}

function zumutbareBelastung(einkuenfte) {
  // ledig, ohne Kinder: 5 % / 6 % / 7 % (stufenweise, BFH 2017)
  const t1 = 15340, t2 = 51130;
  let z = Math.min(einkuenfte, t1) * 0.05;
  if (einkuenfte > t1) z += (Math.min(einkuenfte, t2) - t1) * 0.06;
  if (einkuenfte > t2) z += (einkuenfte - t2) * 0.07;
  return z;
}

/* Gesamtauswertung → Steuerübersicht + geschätzte Erstattung */
function computeTax(state) {
  const p = state.profile;
  const allTx = [...TRANSACTIONS, ...(state.docs || []).filter(d => d.accepted && d.manualTx).map(d => d.manualTx)];
  const items = allTx.filter(t => t.amount < 0).map(t => resolveTx(t, state));

  // Virtuelle Posten aus dem Profil
  const fahrt = p.km * p.buerotage * TAX_2026.entfernungspauschaleProKm;
  const homeoffice = Math.min(p.homeofficetage * TAX_2026.homeofficeProTag, TAX_2026.homeofficeMax);
  const virtual = [
    { label: `Fahrten zur Arbeit (${p.km} km × ${p.buerotage} Tage × 0,38 €)`, cat: 'WK_FAHRT', deductible: fahrt, virtual: true },
    { label: `Homeoffice-Pauschale (${p.homeofficetage} Tage × 6 €)`, cat: 'WK_HOMEOFFICE', deductible: homeoffice, virtual: true },
    { label: 'Kontoführungspauschale', cat: 'WK_SONSTIGE', deductible: TAX_2026.kontofuehrungPauschale, virtual: true },
  ];

  const sumCat = (grp) => [...items, ...virtual].filter(i => CATEGORIES[i.cat].group === grp)
    .reduce((s, i) => s + (i.deductible || 0), 0);

  const wkTotal = sumCat('WK');
  const wkExtra = Math.max(0, wkTotal - TAX_2026.arbeitnehmerPauschbetrag);
  const saTotal = sumCat('SA');
  const saExtra = Math.max(0, saTotal - TAX_2026.sonderausgabenPauschbetrag);

  const hhDienst = items.filter(i => i.cat === 'HH_DIENST').reduce((s, i) => s + i.deductible, 0);
  const hhHandwerk = items.filter(i => i.cat === 'HH_HANDWERK').reduce((s, i) => s + i.deductible, 0);
  const hhReduction = Math.min(hhDienst * TAX_2026.hhDienstSatz, TAX_2026.hhDienstMax)
                    + Math.min(hhHandwerk * TAX_2026.handwerkSatz, TAX_2026.handwerkMax);

  const agbTotal = sumCat('AGB');
  const einkuenfte = p.brutto - Math.max(wkTotal, TAX_2026.arbeitnehmerPauschbetrag);
  const zumutbar = zumutbareBelastung(einkuenfte);
  const agbExtra = Math.max(0, agbTotal - zumutbar);

  const rate = p.grenzsteuersatz / 100;
  const kist = p.kirchensteuer ? 0.09 : 0;
  const incomeEffect = (wkExtra + saExtra + agbExtra) * rate * (1 + kist);
  const refund = incomeEffect + hhReduction;

  const open = items.filter(i => i.status === 'ask');
  const openDocs = items.filter(i => i.status === 'doc');
  const relevant = items.filter(i => i.cat !== 'NONE');

  return {
    items, virtual, relevant, open, openDocs,
    wk: { total: wkTotal, extra: wkExtra, pausch: TAX_2026.arbeitnehmerPauschbetrag },
    sa: { total: saTotal, extra: saExtra },
    hh: { dienst: hhDienst, handwerk: hhHandwerk, reduction: hhReduction },
    agb: { total: agbTotal, zumutbar, extra: agbExtra },
    rate, refund, incomeEffect,
    analysedCount: allTx.length,
  };
}

/* Zulage Altersvorsorgedepot ab 2027: 50 % auf die ersten 360 €, 25 % bis 1.800 € → max. 540 € */
function avZulage(eigenbeitrag) {
  const e = Math.max(0, Math.min(eigenbeitrag, 1800));
  return Math.min(e, 360) * 0.5 + Math.max(0, e - 360) * 0.25;
}

const fmtEUR = (n, dec = 2) => (n || 0).toLocaleString('de-DE', { minimumFractionDigits: dec, maximumFractionDigits: dec }) + ' €';
const fmtDate = (iso) => { const [y, m, d] = iso.split('-'); return `${d}.${m}.${y}`; };
