/* Agent-Logik: KI-Modus (Claude API, optional) + regelbasierter Offline-Modus.
   Der Offline-Modus sorgt dafür, dass die Demo IMMER läuft – auch ohne API-Key und ohne Internet. */

const LLM = {
  enabled() { return !!(App.state.settings.apiKey || '').trim(); },

  async call({ system, messages, maxTokens = 900 }) {
    const s = App.state.settings;
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': s.apiKey.trim(),
        'anthropic-version': '2023-06-01',
        // Nur für den Prototyp: erlaubt den Aufruf direkt aus dem Browser.
        // In Produktion läuft der Aufruf über ein Bank-Backend, der Key liegt nie im Client.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({ model: s.model || 'claude-sonnet-5-5', max_tokens: maxTokens, system, messages }),
    });
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`API ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = await res.json();
    return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n');
  },
};

const Agent = {
  /* ---------- Kontext, den das Sprachmodell bekommt ---------- */
  buildContext() {
    const st = App.state, r = computeTax(st);
    const open = r.open.map(i => ({
      txId: i.tx.id, datum: fmtDate(i.tx.date), haendler: i.tx.merchant, zweck: i.tx.purpose, betrag: i.amount,
      frage: i.question.text, optionen: i.question.options.map(o => ({ key: o.key, label: o.label })),
    }));
    const posten = r.relevant.map(i => ({ txId: i.tx.id, haendler: i.tx.merchant, zweck: i.tx.purpose, betrag: i.amount,
      kategorie: CATEGORIES[i.cat].label, ansetzbar: Math.round(i.deductible * 100) / 100, status: i.status }));
    return {
      profil: st.profile,
      schaetzung: {
        erstattung: Math.round(r.refund), werbungskosten: Math.round(r.wk.total), pauschbetrag: r.wk.pausch,
        sonderausgaben: Math.round(r.sa.total), steuerermaessigung35a: Math.round(r.hh.reduction),
        krankheitskosten: Math.round(r.agb.total), zumutbareBelastung: Math.round(r.agb.zumutbar),
      },
      offeneRueckfragen: open,
      fehlendeBelege: r.openDocs.map(i => ({ txId: i.tx.id, haendler: i.tx.merchant, betrag: i.amount })),
      erkanntePosten: posten,
      bankprodukte: ['Extra-Konto (Tagesgeld, flexibel)', 'Direkt-Depot mit ETF-Sparplan', 'Altersvorsorge-Depot (ab 01.01.2027, bis zu 540 € Zulage/Jahr)', 'Freistellungsauftrag (Sparer-Pauschbetrag 1.000 €)'],
    };
  },

  systemPrompt() {
    return `Du bist der "Steuer-Agent" in der Banking-App der ING Deutschland (Prototyp für eine Hackathon-Demo).
Du hilfst Privatkund:innen, aus ihren Kontoumsätzen 2026 steuerlich absetzbare Ausgaben zu finden (Einkommensteuer Deutschland, Veranlagungsjahr 2026).
Regeln:
- Antworte auf Deutsch, duze die Kundin, kurz und freundlich (max. 5 Sätze), ohne Markdown-Überschriften.
- Nenne bei Einordnungen die Rechtsgrundlage knapp (z. B. § 35a EStG).
- Du gibst keine verbindliche Steuer- oder Anlageberatung; weise bei Unsicherheit darauf hin.
- Wenn die Kundin eine offene Rückfrage beantwortet, führe die Aktion aus, indem du am ENDE deiner Antwort eine Zeile im Format
  [[ACTION {"type":"answer","txId":"t07","option":"90"}]] ausgibst (option = key aus den Optionen).
- Profilwerte änderst du mit [[ACTION {"type":"profile","field":"km|buerotage|homeofficetage|grenzsteuersatz|brutto","value":Zahl}]].
- Zum Wechseln eines Bereichs: [[ACTION {"type":"goto","tab":"overview|docs|invest"}]].
- Mehrere ACTION-Zeilen sind erlaubt. Erfinde keine txIds.
- Wenn noch Rückfragen offen sind, stelle am Ende die nächste Rückfrage.
Aktueller Stand (JSON):
${JSON.stringify(this.buildContext())}`;
  },

  /* ---------- Aktionen aus Antworten anwenden ---------- */
  applyActions(text) {
    const re = /\[\[ACTION\s+(\{[\s\S]*?\})\s*\]\]/g;
    let m; const applied = [];
    while ((m = re.exec(text))) {
      try {
        const a = JSON.parse(m[1]);
        if (a.type === 'answer' && a.txId && a.option != null) { App.applyAnswer(a.txId, String(a.option), { silent: true }); applied.push(a); }
        if (a.type === 'profile' && a.field in App.state.profile) { App.state.profile[a.field] = Number(a.value); applied.push(a); }
        if (a.type === 'goto') applied.push(a);
      } catch (e) { console.warn('Aktion nicht lesbar', m[1]); }
    }
    return { clean: text.replace(re, '').trim(), applied };
  },

  /* ---------- Nächste offene Rückfrage als Chat-Nachricht ---------- */
  nextQuestionMessage() {
    const r = computeTax(App.state);
    const q = r.open[0];
    if (!q) {
      if (r.openDocs.length) {
        const d = r.openDocs[0];
        return { role: 'agent', text: `Alle Fragen beantwortet – danke! 🙌 Eine Sache fehlt noch: Für „${d.tx.merchant}“ (${fmtEUR(d.amount)}) brauche ich die Rechnung, um den Lohnanteil zu ermitteln. Den Rest erledige ich.`,
          chips: [{ label: '📄 Rechnung hochladen', action: 'agent-tab', arg: 'docs' }, { label: 'Wie lege ich die Erstattung an?', action: 'chat-send', arg: 'Wie kann ich die Erstattung anlegen?' }] };
      }
      return { role: 'agent', text: `Alles erledigt! Deine geschätzte Erstattung liegt bei ${fmtEUR(r.refund, 0)}. Soll ich dir zeigen, wie du sie sinnvoll anlegen kannst?`,
        chips: [{ label: 'Ja, zeig mir Ideen', action: 'agent-tab', arg: 'invest' }, { label: 'Übersicht ansehen', action: 'agent-tab', arg: 'overview' }] };
    }
    App.state.pendingQ = q.tx.id;
    return {
      role: 'agent', txId: q.tx.id,
      text: `Mir ist am ${fmtDate(q.tx.date)} ein Kauf bei ${q.tx.merchant} über ${fmtEUR(q.amount)} aufgefallen („${q.tx.purpose}“).\n\n${q.question.text}`,
      chips: q.question.options.map(o => ({ label: o.label, action: 'answer', arg: `${q.tx.id}|${o.key}` })),
    };
  },

  greeting() {
    const r = computeTax(App.state);
    return { role: 'agent', text: `Hi ${DEMO_USER.firstName}! Ich habe ${r.analysedCount} Umsätze aus 2026 geprüft und ${r.relevant.length} steuerlich relevante Ausgaben gefunden. Bei ${r.open.length} Käufen brauche ich kurz deine Einschätzung – dauert unter einer Minute.` };
  },

  /* ---------- Freitext-Nachricht der Kundin beantworten ---------- */
  async respond(userText) {
    if (LLM.enabled()) {
      try {
        const history = App.state.chat.filter(m => m.role === 'user' || m.role === 'agent').slice(-12)
          .map(m => ({ role: m.role === 'user' ? 'user' : 'assistant', content: m.text }));
        // API verlangt, dass die Unterhaltung mit "user" beginnt
        while (history.length && history[0].role !== 'user') history.shift();
        const out = await LLM.call({ system: this.systemPrompt(), messages: history });
        const { clean, applied } = this.applyActions(out);
        const goto = applied.find(a => a.type === 'goto');
        const msg = { role: 'agent', text: clean || 'Erledigt.', ai: true };
        const r = computeTax(App.state);
        if (r.open[0]) {
          App.state.pendingQ = r.open[0].tx.id;
          msg.chips = r.open[0].question.options.map(o => ({ label: o.label, action: 'answer', arg: `${r.open[0].tx.id}|${o.key}` }));
        }
        if (goto) msg.chips = [...(msg.chips || []), { label: 'Öffnen →', action: 'agent-tab', arg: goto.tab }];
        return msg;
      } catch (e) {
        console.error(e);
        const fb = this.respondOffline(userText);
        fb.text = `(KI nicht erreichbar – Offline-Modus)\n${fb.text}`;
        return fb;
      }
    }
    return this.respondOffline(userText);
  },

  respondOffline(text) {
    const t = text.toLowerCase();
    const st = App.state;
    const r = computeTax(st);
    const num = (t.match(/(\d+[.,]?\d*)/) || [])[1];
    const n = num ? parseFloat(num.replace(',', '.')) : null;

    // 1) Profilangaben: Pendelstrecke / Homeoffice-Tage
    if (/km|kilometer|pendel|arbeitsweg/.test(t) && n != null) {
      const before = r.refund; st.profile.km = Math.round(n);
      const after = computeTax(st).refund;
      return { role: 'agent', text: `Notiert: ${st.profile.km} km einfacher Arbeitsweg. Mit 0,38 € ab dem ersten Kilometer (neu seit 2026) ergibt das ${fmtEUR(st.profile.km * st.profile.buerotage * 0.38, 0)} Fahrtkosten. Erstattung jetzt: ${fmtEUR(after, 0)} (${after >= before ? '+' : ''}${fmtEUR(after - before, 0)}).` };
    }
    if (/homeoffice|home office|zu hause gearbeitet/.test(t) && n != null) {
      const before = r.refund; st.profile.homeofficetage = Math.min(Math.round(n), 366);
      const after = computeTax(st).refund;
      return { role: 'agent', text: `Ok, ${st.profile.homeofficetage} Homeoffice-Tage × 6 € = ${fmtEUR(Math.min(st.profile.homeofficetage * 6, 1260), 0)} (max. 1.260 €). Erstattung jetzt: ${fmtEUR(after, 0)} (${after >= before ? '+' : ''}${fmtEUR(after - before, 0)}).` };
    }

    // 2) Antwort auf eine offene Rückfrage
    const target = this.findTxInText(t, r.open) || r.open.find(i => i.tx.id === st.pendingQ);
    if (target) {
      const opts = target.question.options;
      let opt = null;
      const pct = (t.match(/(\d{1,3})\s*(%|prozent)/) || [])[1];
      if (pct != null) {
        const p = Number(pct) / 100;
        opt = opts.reduce((best, o) => Math.abs(o.share - p) < Math.abs(best.share - p) ? o : best, opts[0]);
      } else if (/\b(nein|privat|nicht|nö|ne)\b/.test(t)) opt = opts.find(o => o.share === 0);
      else if (/hälfte|teilweise|teils/.test(t)) opt = opts.find(o => o.share === 0.5) || opts[0];
      else if (/\b(ja|beruflich|arbeit|job|dienst|klar|genau)\b/.test(t)) opt = opts[0];
      if (opt) return this.answerFeedback(target.tx.id, opt.key, `${text}`);
    }

    // 3) Allgemeine Fragen
    if (/erstattung|wie ?viel|bekomm|zurück/.test(t)) {
      return { role: 'agent', text: `Aktuelle Schätzung: ${fmtEUR(r.refund, 0)} Erstattung.\n• Werbungskosten: ${fmtEUR(r.wk.total, 0)} (Pauschbetrag 1.230 € ${r.wk.extra > 0 ? 'überschritten um ' + fmtEUR(r.wk.extra, 0) : 'noch nicht erreicht'})\n• Spenden & Co.: ${fmtEUR(r.sa.total, 0)}\n• § 35a-Ermäßigung: −${fmtEUR(r.hh.reduction, 0)} direkt auf die Steuer\n${r.open.length ? `Noch ${r.open.length} Rückfragen offen – das kann den Betrag erhöhen.` : ''}`,
        chips: [{ label: 'Übersicht öffnen', action: 'agent-tab', arg: 'overview' }] };
    }
    if (/anleg|invest|spar|etf|depot|altersvorsorge|rente|tipp/.test(t)) {
      return { role: 'agent', text: `Für deine ~${fmtEUR(r.refund, 0)} habe ich drei Ideen: Puffer aufs Extra-Konto, als Einmalanlage in einen ETF-Sparplan im Direkt-Depot oder – ab 2027 – ins neue Altersvorsorge-Depot, wo der Staat bis zu 540 € Zulage pro Jahr dazugibt. Rechne es im Bereich „Anlegen“ durch.`,
        chips: [{ label: 'Zu „Anlegen“', action: 'agent-tab', arg: 'invest' }] };
    }
    if (/beleg|rechnung|quittung|hochlad|foto|scan/.test(t)) {
      return { role: 'agent', text: 'Lade einfach ein Foto oder PDF hoch. Ich lese Händler, Datum, Betrag und – bei Handwerkern – den Lohnanteil aus und ordne den Beleg automatisch dem passenden Umsatz zu.',
        chips: [{ label: '📄 Beleg hochladen', action: 'agent-tab', arg: 'docs' }] };
    }
    if (/pendler|entfernung|fahrt/.test(t)) {
      return { role: 'agent', text: `Seit 2026 gilt die Entfernungspauschale einheitlich mit 0,38 € ab dem ersten Kilometer. Aktuell rechne ich mit ${st.profile.km} km und ${st.profile.buerotage} Bürotagen. Schreib mir z. B. „Mein Arbeitsweg ist 25 km“, dann passe ich es an.` };
    }
    if (/homeoffice/.test(t)) {
      return { role: 'agent', text: `Die Homeoffice-Pauschale beträgt 6 € pro Tag, max. 1.260 € (210 Tage). Ich rechne aktuell mit ${st.profile.homeofficetage} Tagen. Schreib z. B. „120 Tage Homeoffice“.` };
    }
    if (/§ ?35a|handwerker|haushaltsnah/.test(t)) {
      return { role: 'agent', text: '§ 35a EStG: 20 % der Arbeitskosten (nicht Material) ziehe ich direkt von deiner Steuer ab – bis 4.000 € für haushaltsnahe Dienstleistungen und bis 1.200 € für Handwerker. Wichtig: Die Rechnung muss per Überweisung bezahlt sein. Barzahlung zählt nicht.' };
    }
    return { role: 'agent', text: 'Das kann ich im Offline-Modus noch nicht beantworten. Probier z. B.:\n• „Wie viel bekomme ich zurück?“\n• „Mein Arbeitsweg ist 25 km“\n• „Der Laptop ist zu 90 % beruflich“\n• „Wie lege ich die Erstattung an?“\n\nTipp: Mit einem API-Key in den Einstellungen antworte ich frei per KI.',
      chips: [{ label: 'Wie viel bekomme ich zurück?', action: 'chat-send', arg: 'Wie viel bekomme ich zurück?' }] };
  },

  findTxInText(t, list) {
    const syn = { laptop: 'macbook', notebook: 'macbook', rechner: 'macbook', buch: 'fachbuch', kurs: 'kurs', bahn: 'bahncard', tisch: 'schreibtisch', kopfhörer: 'headset', umzug: 'umzug' };
    for (const [k, v] of Object.entries(syn)) if (t.includes(k)) { const f = list.find(i => txText(i.tx).toLowerCase().includes(v)); if (f) return f; }
    return list.find(i => txText(i.tx).toLowerCase().split(/\W+/).some(w => w.length >= 5 && t.includes(w)));
  },

  answerFeedback(txId, optKey, _userText) {
    const delta = App.applyAnswer(txId, optKey, { silent: true });
    const r = computeTax(App.state);
    const item = r.items.find(i => i.tx.id === txId);
    const cat = CATEGORIES[item.cat];
    let text;
    if (item.cat === 'NONE' || item.deductible === 0) text = `Alles klar, dann bleibt „${item.tx.purpose}“ privat.`;
    else if (cat.group === 'HH') text = `Danke! Ich setze ${fmtEUR(item.deductible)} als ${cat.label} an (${cat.legal}) – davon gehen 20 % direkt von deiner Steuer ab.`;
    else text = `Danke! Ich setze ${fmtEUR(item.deductible)} als ${cat.label} an (${cat.legal}).`;
    if (Math.abs(delta) >= 1) text += `\nNeue Schätzung: ${fmtEUR(r.refund, 0)} (${delta > 0 ? '+' : ''}${fmtEUR(delta, 0)}).`;
    return { role: 'agent', text, then: 'next' };
  },
};
