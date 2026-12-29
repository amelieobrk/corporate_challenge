/* ING Steuer-Agent – Pilot (Browser-Prototyp)
   Einfacher Renderer ohne Framework: Zustand → HTML-Strings → #app. */

const STORAGE_KEY = 'ing-steuer-agent-pilot-v1';
const DEFAULT_STATE = () => ({
  tab: 'home',            // home | invest | products | service
  view: null,             // null | 'agent' | 'umsaetze' | 'settings'
  agentTab: 'overview',   // overview | chat | docs | invest
  answers: {},
  docs: [],
  chat: [],
  pendingQ: null,
  agentRan: false,
  profile: { km: 18, buerotage: 130, homeofficetage: 90, brutto: 55000, grenzsteuersatz: 32, kirchensteuer: false },
  settings: { apiKey: '', model: 'claude-sonnet-5-5' },
  investAmount: null,
});

const App = {
  state: null,
  ui: { sheet: null, pipeline: null, toast: null, processing: null, typing: false, lastRefund: null },

  /* ---------- Zustand ---------- */
  load() {
    try {
      const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      this.state = Object.assign(DEFAULT_STATE(), saved || {});
      this.state.profile = Object.assign(DEFAULT_STATE().profile, (saved || {}).profile || {});
      this.state.settings = Object.assign(DEFAULT_STATE().settings, (saved || {}).settings || {});
    } catch (e) { this.state = DEFAULT_STATE(); }
  },
  save() {
    try {
      const { tab, view, agentTab, ...rest } = this.state;
      // Belegbilder nicht dauerhaft speichern (Speicherlimit)
      rest.docs = rest.docs.map(d => ({ ...d, dataUrl: d.dataUrl && d.dataUrl.length < 200 ? d.dataUrl : null }));
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rest));
    } catch (e) { /* localStorage evtl. nicht verfügbar */ }
  },

  /* ---------- Navigation ---------- */
  go(tab) { this.state.tab = tab; this.state.view = null; this.render({ resetScroll: true }); },
  open(view, opts = {}) { this.state.view = view; Object.assign(this.state, opts); this.render({ resetScroll: true, animate: true }); },
  back() { this.state.view = null; this.render({ resetScroll: true }); },
  openAgent(tab = 'overview') {
    if (!this.state.agentRan) { this.runPipeline(tab); return; }
    this.open('agent', { agentTab: tab });
    if (tab === 'chat') this.ensureChat();
  },

  toast(msg) {
    this.ui.toast = msg; this.render();
    clearTimeout(this._tt); this._tt = setTimeout(() => { this.ui.toast = null; this.render(); }, 2600);
  },

  /* ---------- Agent-Aktionen ---------- */
  applyAnswer(txId, optKey, { silent } = {}) {
    const before = computeTax(this.state).refund;
    this.state.answers[txId] = optKey;
    const after = computeTax(this.state).refund;
    if (!silent) this.toast(after - before >= 1 ? `Erstattung +${fmtEUR(after - before, 0)}` : 'Gespeichert');
    this.save();
    return after - before;
  },

  ensureChat() {
    if (this.state.chat.length) return;
    this.state.chat.push(Agent.greeting());
    this.state.chat.push(Agent.nextQuestionMessage());
    this.save();
  },

  async sendChat(text) {
    text = (text || '').trim(); if (!text) return;
    this.state.chat.push({ role: 'user', text });
    this.ui.typing = true; this.render({ scrollBottom: true });
    const msg = await Agent.respond(text);
    this.ui.typing = false;
    this.state.chat.push(msg);
    if (msg.then === 'next') this.state.chat.push(Agent.nextQuestionMessage());
    this.save(); this.render({ scrollBottom: true });
    const inp = document.getElementById('chatInput'); if (inp) inp.focus();
  },

  chatAnswer(txId, optKey) {
    const r = computeTax(this.state);
    const item = r.items.find(i => i.tx.id === txId);
    const opt = item && item.question && item.question.options.find(o => o.key === optKey);
    if (!opt) return;
    // Chips der beantworteten Frage entfernen
    this.state.chat.forEach(m => { if (m.txId === txId || (m.chips || []).some(c => c.arg && String(c.arg).startsWith(txId + '|'))) m.chips = null; });
    this.state.chat.push({ role: 'user', text: opt.label });
    const fb = Agent.answerFeedback(txId, optKey);
    this.state.chat.push(fb);
    this.state.chat.push(Agent.nextQuestionMessage());
    this.save(); this.render({ scrollBottom: true });
  },

  runPipeline(targetTab = 'overview') {
    const r = computeTax(this.state);
    const steps = [
      ['Umsätze 2026 laden', `${r.analysedCount} Buchungen vom Girokonto`],
      ['Händler & Verwendungszweck erkennen', LLM.enabled() ? 'Regelwerk + KI-Modell (Claude)' : 'Regelwerk & Händler-Kategorien'],
      ['Steuerregeln 2026 anwenden', '§ 9, § 10, § 10b, § 33, § 35a EStG'],
      ['Zahlungsart & Belege prüfen', '§ 35a nur bei Überweisung · Spenden ≤ 300 € per Kontoauszug'],
      ['Rückfragen formulieren', `${r.open.length} Käufe brauchen deine Einschätzung`],
      ['Erstattung schätzen', `Grenzsteuersatz ${this.state.profile.grenzsteuersatz} % (anpassbar)`],
    ];
    this.ui.pipeline = { steps, idx: 0 };
    this.render();
    const tick = () => {
      this.ui.pipeline.idx++;
      this.render();
      if (this.ui.pipeline.idx <= steps.length) setTimeout(tick, this.ui.pipeline.idx === steps.length ? 500 : 650);
      else {
        this.ui.pipeline = null; this.state.agentRan = true; this.save();
        this.open('agent', { agentTab: targetTab });
        if (targetTab === 'chat') { this.ensureChat(); this.render(); }
      }
    };
    setTimeout(tick, 500);
  },

  async handleFile(file, sample) {
    if (!file && !sample) return;
    this.state.agentTab = 'docs';
    this.ui.processing = { step: 'read', label: 'Beleg wird eingelesen …', name: sample ? sample.label : file.name };
    this.render();
    try {
      const res = await Extract.process({ file, sample }, (step, label) => { this.ui.processing = { ...this.ui.processing, step, label }; this.render(); });
      this.ui.processing = { ...this.ui.processing, step: 'match', label: 'Umsatz wird zugeordnet …' }; this.render();
      await new Promise(r => setTimeout(r, 450));
      const p = res.parsed;
      const matchTxId = Extract.matchTransaction(p, this.state.docs);
      const doc = {
        id: 'd' + Date.now(), name: sample ? sample.label : file.name, mode: res.mode, dataUrl: res.dataUrl,
        vendor: p.vendor, date: p.date, total: p.total, laborGross: p.laborGross, description: p.description,
        payment: p.payment, rawText: (p.rawText || '').slice(0, 800), matchTxId, accepted: false,
      };
      if (!matchTxId && p.total) {
        doc.manualTx = { id: 'm' + Date.now(), date: p.date || new Date().toISOString().slice(0, 10), merchant: p.vendor || 'Beleg',
          purpose: p.description || 'Aus Beleg', amount: -Math.abs(p.total), pay: p.payment || 'Bar', fromDoc: true };
      }
      this.state.docs.unshift(doc);
      this.ui.processing = null; this.save(); this.render();
    } catch (e) {
      console.error(e); this.ui.processing = null; this.toast(e.message || 'Beleg konnte nicht gelesen werden');
    }
  },

  acceptDoc(id) {
    const d = this.state.docs.find(x => x.id === id); if (!d) return;
    const before = computeTax(this.state).refund;
    d.accepted = true; this.save();
    const after = computeTax(this.state).refund;
    const delta = after - before;
    // Agent meldet sich im Chat
    if (this.state.chat.length) {
      const tx = d.matchTxId ? TRANSACTIONS.find(t => t.id === d.matchTxId) : d.manualTx;
      this.state.chat.push({ role: 'agent', text: `📄 Beleg „${d.name}“ übernommen und ${d.matchTxId ? `dem Umsatz bei ${tx.merchant} zugeordnet` : 'als neuer Posten angelegt'}.${d.laborGross ? ` Lohnanteil: ${fmtEUR(d.laborGross)}.` : ''}${Math.abs(delta) >= 1 ? ` Erstattung ${delta > 0 ? '+' : ''}${fmtEUR(delta, 0)}.` : ''}` });
      if (d.manualTx) this.state.chat.push(Agent.nextQuestionMessage());
    }
    this.toast(Math.abs(delta) >= 1 ? `Beleg übernommen · Erstattung ${delta > 0 ? '+' : ''}${fmtEUR(delta, 0)}` : 'Beleg übernommen');
  },

  exportCSV() {
    const r = computeTax(this.state);
    const rows = [['Datum', 'Händler', 'Beschreibung', 'Kategorie', 'Rechtsgrundlage', 'Betrag', 'Ansetzbar', 'Status', 'Beleg']];
    r.virtual.forEach(v => rows.push(['2026', '-', v.label, CATEGORIES[v.cat].label, CATEGORIES[v.cat].legal, '', v.deductible.toFixed(2).replace('.', ','), 'Pauschale', '']));
    r.relevant.forEach(i => rows.push([fmtDate(i.tx.date), i.tx.merchant, i.tx.purpose, CATEGORIES[i.cat].label, CATEGORIES[i.cat].legal,
      i.amount.toFixed(2).replace('.', ','), i.deductible.toFixed(2).replace('.', ','), i.status, i.doc ? i.doc.name : '']));
    rows.push([]); rows.push(['Geschätzte Erstattung', '', '', '', '', '', r.refund.toFixed(2).replace('.', ',')]);
    const csv = '﻿' + rows.map(r => r.map(c => `"${String(c ?? '').replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
    a.download = 'Steuerübersicht_2026.csv'; a.click();
    this.toast('CSV für die Steuererklärung exportiert');
  },

  /* ---------- Rendering ---------- */
  render(opts = {}) {
    const root = document.getElementById('app');
    const oldScreen = root.querySelector('.screen');
    const key = `${this.state.tab}|${this.state.view}|${this.state.agentTab}`;
    const keepScroll = oldScreen && this._lastKey === key && !opts.resetScroll ? oldScreen.scrollTop : 0;
    const focusedId = document.activeElement && document.activeElement.id;
    const inputVal = document.getElementById('chatInput') ? document.getElementById('chatInput').value : '';

    const r = computeTax(this.state);
    let screen;
    if (this.state.view === 'agent') screen = Screens.agent(r);
    else if (this.state.view === 'umsaetze') screen = Screens.umsaetze(r);
    else if (this.state.view === 'settings') screen = Screens.settings();
    else screen = Screens[this.state.tab](r);

    root.innerHTML = `
      ${Screens.statusbar()}
      <div class="screen ${opts.animate ? 'slide-in' : ''} ${['invest', 'products'].includes(this.state.tab) && !this.state.view ? 'white' : ''}">${screen}</div>
      ${this.state.view === 'agent' && this.state.agentTab === 'chat' ? Screens.chatbar() : ''}
      ${Screens.tabbar()}
      ${this.ui.sheet ? Screens.sheet(r) : ''}
      ${this.ui.pipeline ? Screens.pipeline() : ''}
      ${this.ui.toast ? `<div class="toast">${this.ui.toast}</div>` : ''}
    `;
    const sc = root.querySelector('.screen');
    if (opts.scrollBottom) sc.scrollTop = sc.scrollHeight; else sc.scrollTop = keepScroll;
    if (focusedId === 'chatInput') { const i = document.getElementById('chatInput'); if (i) { i.value = inputVal; i.focus(); } }
    this._lastKey = key;

    // Erstattung "springt", wenn sie sich ändert
    const val = root.querySelector('.hero .val');
    if (val && this.ui.lastRefund != null && Math.round(this.ui.lastRefund) !== Math.round(r.refund)) val.classList.add('bump');
    this.ui.lastRefund = r.refund;
  },

  /* ---------- Events (Delegation) ---------- */
  bind() {
    document.addEventListener('click', (e) => {
      const el = e.target.closest('[data-action]'); if (!el) return;
      const a = el.dataset.action, arg = el.dataset.arg;
      switch (a) {
        case 'tab': this.go(arg); break;
        case 'back': this.back(); break;
        case 'open': this.open(arg); break;
        case 'agent': this.openAgent(arg || 'overview'); break;
        case 'agent-tab':
          if (this.state.view !== 'agent') { this.openAgent(arg); break; }
          this.ui.sheet = null; this.state.agentTab = arg; if (arg === 'chat') this.ensureChat(); this.render({ resetScroll: true, scrollBottom: arg === 'chat' }); break;
        case 'demo': this.toast(arg || 'In diesem Piloten nicht umgesetzt'); break;
        case 'tx': this.ui.sheet = { type: 'tx', id: arg }; this.render(); break;
        case 'virtual': this.ui.sheet = { type: 'virtual', cat: arg }; this.render(); break;
        case 'close-sheet': if (e.target === el || el.classList.contains('closer')) { this.ui.sheet = null; this.render(); } break;
        case 'sheet-answer': { const [id, k] = arg.split('|'); this.applyAnswer(id, k);
          this.state.chat.forEach(m => { if ((m.chips || []).some(c => c.arg && String(c.arg).startsWith(id + '|'))) m.chips = null; });
          if (this.state.pendingQ === id && this.state.chat.length) this.state.chat.push(Agent.nextQuestionMessage());
          this.render(); break; }
        case 'answer': { const [id, k] = arg.split('|'); this.chatAnswer(id, k); break; }
        case 'chat-send': this.sendChat(arg); break;
        case 'chat-submit': { const i = document.getElementById('chatInput'); const v = i.value; i.value = ''; this.sendChat(v); break; }
        case 'pick-file': document.getElementById('fileInput').click(); break;
        case 'sample': this.handleFile(null, SAMPLE_DOCS.find(s => s.key === arg)); break;
        case 'accept-doc': this.acceptDoc(arg); break;
        case 'remove-doc': this.state.docs = this.state.docs.filter(d => d.id !== arg); this.save(); this.render(); break;
        case 'rerun': this.state.agentRan = false; this.state.view = null; this.runPipeline('overview'); break;
        case 'export': this.exportCSV(); break;
        case 'reset': if (confirm('Demo zurücksetzen? Antworten, Belege und Chat werden gelöscht.')) {
          const s = this.state.settings; this.state = DEFAULT_STATE(); this.state.settings = s; this.save(); this.ui = { ...this.ui, sheet: null }; this.render({ resetScroll: true }); this.toast('Demo zurückgesetzt'); } break;
        case 'test-key': this.testKey(); break;
        case 'set-invest': this.state.investAmount = Number(arg); this.render(); break;
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && e.target.id === 'chatInput') { const v = e.target.value; e.target.value = ''; this.sendChat(v); }
    });
    document.addEventListener('change', (e) => {
      if (e.target.id === 'fileInput' && e.target.files[0]) { this.handleFile(e.target.files[0]); e.target.value = ''; }
      const f = e.target.dataset.profile, s = e.target.dataset.setting;
      if (f) { this.state.profile[f] = e.target.type === 'checkbox' ? e.target.checked : Number(e.target.value); this.save(); this.render(); }
      if (s) { this.state.settings[s] = e.target.value.trim(); this.save(); this.render(); }
    });
    document.addEventListener('input', (e) => {
      if (e.target.id === 'investRange') { this.state.investAmount = Number(e.target.value); Screens.updateInvest(); }
    });
    // Drag & Drop für Belege
    document.addEventListener('dragover', (e) => { const d = e.target.closest('.drop'); if (d) { e.preventDefault(); d.classList.add('over'); } });
    document.addEventListener('dragleave', (e) => { const d = e.target.closest('.drop'); if (d) d.classList.remove('over'); });
    document.addEventListener('drop', (e) => { const d = e.target.closest('.drop'); if (d) { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) this.handleFile(f); } });
  },

  async testKey() {
    if (!LLM.enabled()) { this.toast('Bitte zuerst einen API-Key eintragen'); return; }
    this.toast('Teste Verbindung …');
    try {
      const out = await LLM.call({ system: 'Antworte mit genau einem Wort.', messages: [{ role: 'user', content: 'Sag "Verbunden".' }], maxTokens: 10 });
      this.toast('✓ KI verbunden: ' + out.trim());
    } catch (e) { this.toast('Fehler: ' + e.message.slice(0, 90)); }
  },
};

/* ===================== Screens ===================== */
const Screens = {
  statusbar() {
    const t = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
    return `<div class="statusbar"><span>${t}</span><span class="icons">
      <svg width="18" height="12" viewBox="0 0 18 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="#000"/><rect x="5" y="5" width="3" height="7" rx="1" fill="#000"/><rect x="10" y="2" width="3" height="10" rx="1" fill="#000"/><rect x="15" y="0" width="3" height="12" rx="1" fill="#bbb"/></svg>
      <svg width="16" height="12" viewBox="0 0 16 12"><path d="M8 11.5l2.3-2.6a3.3 3.3 0 0 0-4.6 0zM3.4 6.6a6.6 6.6 0 0 1 9.2 0l1.5-1.6a8.8 8.8 0 0 0-12.2 0zM.3 3.4a11 11 0 0 1 15.4 0" fill="none" stroke="#000" stroke-width="1.8"/></svg>
      <span class="battery">80</span></span></div>`;
  },

  tabbar() {
    const t = App.state.tab;
    const b = (id, ic, label) => `<button class="${t === id ? 'active' : ''}" data-action="tab" data-arg="${id}">${ICONS[ic]}<span>${label}</span></button>`;
    return `<nav class="tabbar">${b('home', 'home', 'Übersicht')}${b('invest', 'trend', 'Investieren')}${b('products', 'basket', 'Produkte')}${b('service', 'service', 'Service')}</nav>`;
  },

  /* ---------- Übersicht ---------- */
  home(r) {
    const st = App.state;
    const total = ACCOUNTS.reduce((s, a) => s + a.balance, 0);
    const acc = (a) => `<div class="acc" data-action="${a.id === 'giro' ? 'open' : 'demo'}" data-arg="${a.id === 'giro' ? 'umsaetze' : 'Kontodetails sind im Piloten nicht umgesetzt'}">
        <div><div class="name">${a.name}</div><div class="sub">${a.owner}</div><div class="sub">${a.iban}</div></div>
        <div class="amt">${fmtEUR(a.balance).replace(' €', ' EUR')}</div></div>`;
    const group = (g, color = 'var(--orange)') => `<div class="card"><h3 class="section-title" style="color:${color}">${g}</h3>${ACCOUNTS.filter(a => a.group === g).map(acc).join('')}</div>`;

    const teaser = !st.agentRan ? `
      <div class="card card-pad agent-teaser">
        <div class="kicker"><span class="pulse"></span>Neu · Dein Steuer-Agent</div>
        <h3 style="margin-top:8px">Holt sich der Fiskus zu viel?</h3>
        <p>Ich prüfe deine Umsätze 2026 automatisch auf absetzbare Ausgaben – inklusive Belege, Rückfragen und Anlage-Tipps.</p>
        <button class="btn primary" data-action="agent">Analyse starten</button>
      </div>` : `
      <div class="card card-pad agent-teaser" data-action="agent" style="cursor:pointer">
        <div class="kicker"><span class="pulse"></span>Steuer-Agent · Steuerjahr 2026</div>
        <div class="big">≈ ${fmtEUR(r.refund, 0)}</div>
        <p style="margin-bottom:10px">voraussichtliche Erstattung · ${r.relevant.length} absetzbare Posten gefunden${r.open.length ? ` · <b>${r.open.length} Rückfragen offen</b>` : ''}</p>
        <div class="row" style="justify-content:flex-start;gap:16px">
          <button class="btn" data-action="agent">Zur Steuerübersicht</button>
          ${r.open.length ? `<button class="link" data-action="agent" data-arg="chat">Rückfragen beantworten</button>` : ''}
        </div>
      </div>`;

    return `
      <div class="white-block">
        <div class="topbar">
          <button class="round-btn" data-action="demo" data-arg="Filter: im Piloten nicht umgesetzt">${ICONS.filter}</button>
          <h2>Übersicht</h2>
          <button class="round-btn" data-action="demo" data-arg="Logout ist im Piloten deaktiviert">${ICONS.logout}</button>
        </div>
        <div class="search" data-action="demo" data-arg="Suche: im Piloten nicht umgesetzt">${ICONS.search}Hilfe und Servicethemen</div>
        <div class="greeting">Guten Tag, ${DEMO_USER.firstName}</div>
        <div class="quick">
          <button data-action="demo" data-arg="Überweisung: im Piloten nicht umgesetzt"><span class="circle">${ICONS.up}</span>Geld senden</button>
          <button data-action="demo" data-arg="Wero: im Piloten nicht umgesetzt"><span class="circle">${ICONS.wero}</span>Wero</button>
          <button data-action="agent"><span class="circle highlight">${ICONS.tax}</span>Steuern${st.agentRan && r.open.length ? `<span class="badge-dot">${r.open.length}</span>` : ''}</button>
          <button data-action="demo" data-arg="Karten: im Piloten nicht umgesetzt"><span class="circle">${ICONS.cards}</span>Karten</button>
        </div>
      </div>
      ${teaser}
      <div class="card total"><div><div class="t1">Gesamtsaldo</div><div class="t2">${ACCOUNTS.length} Konten enthalten</div></div><div class="amt">${fmtEUR(total).replace(' €', ' EUR')}</div></div>
      ${group('Girokonto')}${group('Sparen')}${group('Investieren')}
    `;
  },

  /* ---------- Umsätze Girokonto ---------- */
  umsaetze(r) {
    const st = App.state, acc = ACCOUNTS[0];
    const byId = Object.fromEntries(r.items.map(i => [i.tx.id, i]));
    const sorted = [...TRANSACTIONS].sort((a, b) => b.date.localeCompare(a.date));
    let lastMonth = '', html = '';
    sorted.forEach(t => {
      const m = new Date(t.date).toLocaleDateString('de-DE', { month: 'long', year: 'numeric' });
      if (m !== lastMonth) { html += `<div class="date-sep">${m}</div>`; lastMonth = m; }
      const i = byId[t.id];
      html += Screens.txRow(t, i, st.agentRan);
    });
    return `
      <div class="subhead"><button class="back" data-action="back">${ICONS.back}Zurück</button><h2>Girokonto</h2><div style="width:80px"></div></div>
      <div class="card card-pad" style="margin-top:10px"><div class="sub" style="color:var(--muted);font-size:13px">${acc.iban}</div>
        <div style="font-size:28px;font-weight:800;margin-top:6px">${fmtEUR(acc.balance).replace(' €', ' EUR')}</div></div>
      ${st.agentRan ? `<div class="callout indigo" data-action="agent">${ICONS.sparkle}<div><b>Steuer-Agent aktiv:</b> ${r.relevant.length} Umsätze sind markiert. Tippe auf einen Umsatz für die Begründung.</div></div>`
                    : `<div class="callout" data-action="agent">${ICONS.sparkle}<div><b>Tipp:</b> Lass den Steuer-Agenten prüfen, welche dieser Umsätze du absetzen kannst.</div></div>`}
      <div>${html}</div>`;
  },

  txRow(t, i, showTags = true) {
    const initials = t.merchant.replace(/[^A-Za-zÄÖÜäöü ]/g, '').split(' ').filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
    let tag = '';
    if (showTags && i && i.status !== 'none') {
      const c = CATEGORIES[i.cat];
      if (i.status === 'ask') tag = `<span class="tag ask">? Rückfrage · ${c.group === 'NONE' ? 'prüfen' : CATEGORIES[classifyTx(t).cat].label}</span>`;
      else if (i.status === 'doc') tag = `<span class="tag doc">📄 Beleg fehlt · ${c.label}</span>`;
      else if (i.status === 'info') tag = `<span class="tag info">ⓘ ${c.label} · meist ohne Wirkung</span>`;
      else tag = `<span class="tag ok">✓ ${c.label} · ${fmtEUR(i.deductible, 0)}</span>`;
    }
    return `<div class="tx" data-action="${showTags && i ? 'tx' : 'demo'}" data-arg="${showTags && i ? t.id : 'Umsatzdetails: Steuer-Agent zuerst starten'}">
      <div class="ico">${initials}</div>
      <div class="mid"><div class="m1">${t.merchant}</div><div class="m2">${fmtDate(t.date)} · ${t.purpose}</div>${tag}</div>
      <div class="a ${t.amount > 0 ? 'pos' : ''}">${t.amount > 0 ? '+' : ''}${fmtEUR(t.amount)}</div></div>`;
  },

  /* ---------- Investieren ---------- */
  invest(r) {
    return `
      <div class="page-title">Investieren</div>
      <div class="purple-search" data-action="demo" data-arg="Wertpapiersuche: im Piloten nicht umgesetzt">
        <span style="width:34px">${ICONS.search}</span><div><div class="tt">Wertpapiersuche</div><div class="ss">Kaufinspiration, Filtersuche uvm.</div></div><span class="chev" style="margin-left:auto;width:20px">${ICONS.chev}</span></div>
      ${App.state.agentRan ? `<div class="list-card" data-action="agent" data-arg="invest" style="border-color:var(--orange);background:var(--orange-soft);margin-top:18px">
        <span class="ic">${ICONS.sparkle}</span><div><div class="tt">Steuererstattung anlegen</div><div class="ss">≈ ${fmtEUR(r.refund, 0)} erwartet – Ideen vom Steuer-Agenten</div></div><span class="chev">${ICONS.chev}</span></div>` : ''}
      <div class="orange-h">Unsere Anlagemöglichkeiten</div>
      <div class="list-card" data-action="demo" data-arg="Direkt-Depot: im Piloten nicht umgesetzt"><span class="ic">${ICONS.trend}</span><div><div class="tt">Kostenloses Direkt-Depot</div><div class="ss">Wertpapiere selbst handeln.</div></div><span class="chev">${ICONS.chev}</span></div>
      <div class="list-card" data-action="demo" data-arg="Smart Invest: externer Link im Piloten deaktiviert"><span class="ic">${ICONS.robot}</span><div><div class="tt">Smart Invest</div><div class="ss">ETF-Portfolio erstellen und automatisch optimieren lassen.</div></div><span class="chev">${ICONS.ext}</span></div>
      <div class="orange-h">Direkt-Depot Tour</div>
      <div class="card card-pad" style="margin:0 20px;background:#e3eaf3;box-shadow:none;border-radius:16px">
        <div style="background:#fff;border-radius:22px;padding:16px">
          <div style="font-weight:700">Direkt-Depot</div><div style="font-size:13px;color:var(--muted)">${DEMO_USER.name} · 1234567890</div>
          <div style="font-size:22px;font-weight:800;margin-top:10px">14.578,33 EUR</div></div>
        <button class="link" data-action="demo" data-arg="Tour: im Piloten nicht umgesetzt">Direkt-Depot kennenlernen ›</button>
      </div>`;
  },

  /* ---------- Produkte ---------- */
  products() {
    const promo = (bg, title, head, bullets, action, arg) => `<div class="promo" data-action="${action}" ${arg ? `data-arg="${arg}"` : ''}>
      <div class="img" style="background:${bg}">${title}</div><div class="body"><b>${head}</b><ul>${bullets.map(b => `<li>${b}</li>`).join('')}</ul></div></div>`;
    const cat = (ic, label) => `<div class="cat-row" data-action="demo" data-arg="${label}: im Piloten nicht umgesetzt"><span class="ic">${ICONS[ic]}</span>${label}<span class="chev">${ICONS.chev}</span></div>`;
    return `
      <div class="page-title">Produkte</div>
      <div class="orange-h" style="margin-top:0">Empfehlungen für Sie</div>
      <div class="carousel">
        ${promo('linear-gradient(135deg,#525199,#7b7ac4)', '✦ Neu in der App', 'Steuer-Agent', ['Absetzbare Käufe automatisch erkennen', 'Belege per Foto erfassen', 'Erstattung clever anlegen'], 'agent')}
        ${promo('linear-gradient(135deg,#ff6200,#ff9a52)', 'Ab 2027', 'Altersvorsorge-Depot', ['Bis zu 540 € staatliche Zulage im Jahr', 'Jetzt auf Starteliste eintragen', 'Informiert bleiben mit Newsletter, Videos, Webinaren'], 'demo', 'Starteliste: im Piloten nicht umgesetzt')}
        ${promo('linear-gradient(135deg,#8fd3f4,#84fab0)', 'App-Update', 'Was ist neu?', ['Schneller zum Ziel mit dem Update', 'Neue Funktionen kennenlernen', 'Antworten auf häufige Fragen'], 'demo')}
      </div>
      <div class="orange-h">Kategorien</div>
      ${cat('piggy', 'Sparen & Anlegen')}${cat('loan', 'Kredite')}${cat('card', 'Girokonto & Karten')}${cat('house', 'Baufinanzierung')}${cat('shield', 'Versicherungen')}`;
  },

  /* ---------- Service ---------- */
  service() {
    const tile = (ic, label, action, arg, hl) => `<button class="tile ${hl ? 'hl' : ''}" data-action="${action}" ${arg ? `data-arg="${arg}"` : ''}>${ICONS[ic]}<span>${label}</span></button>`;
    return `
      <div class="topbar" style="border-bottom:1px solid var(--line)"><div class="spacer44"></div><h2>Service</h2><button class="round-btn" data-action="demo" data-arg="Logout ist im Piloten deaktiviert">${ICONS.logout}</button></div>
      <div class="profile"><div class="avatar">${ICONS.camera}</div><div style="flex:1"><div style="font-weight:700;font-size:18px">${DEMO_USER.name}</div><div style="color:var(--muted);margin-top:4px">${DEMO_USER.segment}</div></div><button class="link" data-action="demo">Bearbeiten</button></div>
      <div class="acc" data-action="demo" data-arg="Logout ist im Piloten deaktiviert" style="background:#fff;justify-content:flex-start;gap:16px"><span style="width:26px;color:var(--orange)">${ICONS.logout}</span>Logout</div>
      <div class="card"><h3 class="section-title">Finden Sie, was Sie suchen</h3><div style="padding:6px 0 20px"><div class="search" data-action="demo">${ICONS.search}Geben Sie ein, was Sie suchen.</div></div></div>
      <h3 style="margin:18px 20px 12px;font-size:18px">Schnellzugriffe</h3>
      <div class="tiles">
        ${tile('tax', 'Steuer-Agent', 'agent', '', true)}
        ${tile('gear', 'Steuer-Agent Einstellungen', 'open', 'settings', true)}
        ${tile('mail', 'Post-Box', 'demo')}${tile('card', 'Karten', 'demo')}
        ${tile('accounts', 'Konten verwalten', 'demo')}${tile('calendar', 'Termin- und Daueraufträge', 'demo')}
      </div>`;
  },

  /* ---------- Einstellungen ---------- */
  settings() {
    const p = App.state.profile, s = App.state.settings;
    const num = (f, label, hint, min = 0, max = 999999) => `<div class="field"><label>${label}</label><input type="number" min="${min}" max="${max}" value="${p[f]}" data-profile="${f}">${hint ? `<div class="hint">${hint}</div>` : ''}</div>`;
    return `
      <div class="subhead"><button class="back" data-action="back">${ICONS.back}Zurück</button><h2>Einstellungen</h2><div style="width:80px"></div></div>
      <div class="card"><h3 class="section-title">Dein Steuerprofil</h3><div class="form">
        ${num('km', 'Einfache Entfernung zur Arbeit (km)', 'Entfernungspauschale 2026: 0,38 € ab dem 1. km')}
        ${num('buerotage', 'Bürotage pro Jahr', '', 0, 260)}
        ${num('homeofficetage', 'Homeoffice-Tage pro Jahr', '6 € pro Tag, max. 1.260 €', 0, 366)}
        ${num('brutto', 'Bruttojahresgehalt (€)', 'Für die zumutbare Belastung bei Krankheitskosten')}
        <div class="field"><label>Grenzsteuersatz (geschätzt)</label><select data-profile="grenzsteuersatz">
          ${[14, 20, 24, 28, 30, 32, 35, 38, 42, 45].map(v => `<option value="${v}" ${p.grenzsteuersatz === v ? 'selected' : ''}>${v} %</option>`).join('')}</select>
          <div class="hint">Vereinfachte Annahme für die Schätzung. Später aus dem Gehaltseingang ableitbar.</div></div>
        <label class="switch">Kirchensteuer (9 %)<input type="checkbox" data-profile="kirchensteuer" ${p.kirchensteuer ? 'checked' : ''}></label>
      </div></div>
      <div class="card"><h3 class="section-title">KI-Modus (optional)</h3><div class="form">
        <p style="font-size:13.5px;color:#555;margin:0 0 6px">Ohne Key läuft der Agent im Offline-Modus mit Regelwerk und Texterkennung. Mit Anthropic-API-Key beantwortet er Freitext per Claude und liest Belege per KI.</p>
        <div class="field"><label>Anthropic API-Key</label><input type="password" placeholder="sk-ant-…" value="${s.apiKey}" data-setting="apiKey">
          <div class="hint">Wird nur lokal in deinem Browser gespeichert. Nur für die Demo – in Produktion läuft das über ein Backend.</div></div>
        <div class="field"><label>Modell</label><input type="text" value="${s.model}" data-setting="model"></div>
        <button class="btn small" data-action="test-key">Verbindung testen</button>
        <span style="font-size:13px;margin-left:8px">${LLM.enabled() ? '🟢 KI-Modus aktiv' : '⚪ Offline-Modus'}</span>
      </div></div>
      <div class="card card-pad"><button class="btn block" data-action="reset">Demo zurücksetzen</button></div>`;
  },

  /* ---------- Steuer-Agent ---------- */
  agent(r) {
    const st = App.state;
    const totalQ = r.items.filter(i => classifyTx(i.tx).question).length + r.items.filter(i => classifyTx(i.tx).needsDoc).length;
    const doneQ = totalQ - r.open.length - r.openDocs.length;
    const pct = totalQ ? Math.round((doneQ / totalQ) * 100) : 100;
    const tabs = [['overview', 'Übersicht', 0], ['chat', 'Assistent', r.open.length], ['docs', 'Belege', r.openDocs.length], ['invest', 'Anlegen', 0]];
    const body = { overview: this.agentOverview, chat: this.agentChat, docs: this.agentDocs, invest: this.agentInvest }[st.agentTab].call(this, r);
    return `
      <div class="subhead"><button class="back" data-action="back">${ICONS.back}Zurück</button><h2>Steuer-Agent</h2>
        <div style="width:80px;display:flex;justify-content:flex-end"><button class="round-btn" style="width:36px;height:36px" data-action="open" data-arg="settings">${ICONS.gear}</button></div></div>
      <div class="hero">
        <div class="lbl">Geschätzte Erstattung · Steuerjahr 2026 ${LLM.enabled() ? '<span class="ai-pill" style="margin-left:6px">KI aktiv</span>' : ''}</div>
        <div class="val">${fmtEUR(r.refund, 0)}</div>
        <div class="meta"><span>${r.analysedCount} Umsätze geprüft</span><span>${r.relevant.length} relevant</span><span>${r.open.length + r.openDocs.length} offen</span></div>
        <div class="bar"><div style="width:${pct}%"></div></div>
        <div class="barlbl">Analyse ${pct} % vollständig${pct < 100 ? ' – beantworte die Rückfragen für eine genauere Schätzung' : ' ✓'}</div>
      </div>
      <div class="segtabs">${tabs.map(([id, l, c]) => `<button class="${st.agentTab === id ? 'active' : ''}" data-action="agent-tab" data-arg="${id}">${l}${c ? `<span class="cnt">${c}</span>` : ''}</button>`).join('')}</div>
      ${body}`;
  },

  potential(r) {
    // Wie viel mehr wäre möglich, wenn alle offenen Fragen mit der "höchsten" Option beantwortet würden?
    const sim = JSON.parse(JSON.stringify({ ...App.state, chat: [] }));
    r.open.forEach(i => { sim.answers[i.tx.id] = i.question.options[0].key; });
    return Math.max(0, computeTax(sim).refund - r.refund);
  },

  agentOverview(r) {
    const pot = this.potential(r);
    const wkPct = Math.min(100, (r.wk.total / Math.max(r.wk.total, r.wk.pausch * 1.6)) * 100);
    const markPct = (r.wk.pausch / Math.max(r.wk.total, r.wk.pausch * 1.6)) * 100;
    const agbPct = Math.min(100, (r.agb.total / r.agb.zumutbar) * 100);
    const items = [...r.relevant].sort((a, b) => ({ ask: 0, doc: 1, ok: 2, info: 3 }[a.status] - { ask: 0, doc: 1, ok: 2, info: 3 }[b.status]));
    return `
      ${r.open.length ? `<div class="callout" data-action="agent-tab" data-arg="chat">${ICONS.chat}<div><b>${r.open.length} Rückfragen offen</b><br>Beantworte sie im Chat – Potenzial bis zu <b>+${fmtEUR(pot, 0)}</b>.</div></div>` : ''}
      ${r.openDocs.length ? `<div class="callout indigo" data-action="agent-tab" data-arg="docs">${ICONS.doc}<div><b>Beleg fehlt:</b> ${r.openDocs.map(d => d.tx.merchant).join(', ')}<br>Ich brauche den Lohnanteil aus der Rechnung (§ 35a EStG).</div></div>` : ''}
      ${!r.open.length && !r.openDocs.length ? `<div class="callout green">${ICONS.check}<div><b>Alles geprüft.</b> Deine Übersicht ist bereit für die Steuererklärung.</div></div>` : ''}

      <div class="card">
        <h3 class="section-title">Deine Steuerübersicht 2026</h3>
        <div class="cat"><div class="h"><span>Werbungskosten</span><span>${fmtEUR(r.wk.total, 0)}</span></div>
          <div class="meter"><div style="width:${wkPct}%"></div><span class="mark" style="left:${markPct}%"></span></div>
          <div class="s">${r.wk.extra > 0 ? `Pauschbetrag (1.230 €) um <b>${fmtEUR(r.wk.extra, 0)}</b> überschritten → senkt dein zu versteuerndes Einkommen.` : `Noch ${fmtEUR(r.wk.pausch - r.wk.total, 0)} bis zum Pauschbetrag von 1.230 € – darunter wirkt sich nichts aus.`}</div></div>
        <div class="cat"><div class="h"><span>Sonderausgaben</span><span>${fmtEUR(r.sa.total, 0)}</span></div>
          <div class="s">Spenden & Versicherungen. Spenden bis 300 € weist dein ING-Kontoauszug nach.</div></div>
        <div class="cat"><div class="h"><span>Haushalt & Handwerker (§ 35a)</span><span>−${fmtEUR(r.hh.reduction, 0)}</span></div>
          <div class="s">20 % von ${fmtEUR(r.hh.dienst + r.hh.handwerk, 0)} Arbeitskosten – wird <b>direkt von der Steuer</b> abgezogen.</div></div>
        <div class="cat"><div class="h"><span>Krankheitskosten</span><span>${fmtEUR(r.agb.total, 0)}</span></div>
          <div class="meter"><div style="width:${agbPct}%;background:#b9b8dd"></div></div>
          <div class="s">${r.agb.extra > 0 ? `Über der zumutbaren Belastung: ${fmtEUR(r.agb.extra, 0)} wirken steuerlich.` : `Zumutbare Belastung ≈ ${fmtEUR(r.agb.zumutbar, 0)} noch nicht erreicht. Ich sammle die Belege trotzdem – falls noch etwas dazukommt.`}</div></div>
      </div>

      <div class="card">
        <h3 class="section-title">Pauschalen aus deinem Profil</h3>
        ${r.virtual.map(v => `<div class="tx" data-action="virtual" data-arg="${v.cat}"><div class="ico" style="background:var(--indigo-soft);color:var(--indigo)">∑</div>
          <div class="mid"><div class="m1">${CATEGORIES[v.cat].label}</div><div class="m2">${v.label}</div></div><div class="a">${fmtEUR(v.deductible, 0)}</div></div>`).join('')}
      </div>

      <div class="card">
        <h3 class="section-title">Erkannte Umsätze</h3>
        ${items.map(i => this.txRow(i.tx, i, true)).join('')}
      </div>

      <div class="card card-pad" style="display:flex;gap:10px">
        <button class="btn block" data-action="export">${'⤓'} Export (CSV)</button>
        <button class="btn block" data-action="rerun">↻ Neu analysieren</button>
      </div>
      <div class="disclaimer">Prototyp · keine Steuer- oder Anlageberatung. Schätzung mit vereinfachten Annahmen (ledig, keine Kinder, Grenzsteuersatz ${App.state.profile.grenzsteuersatz} %), Steuerregeln für 2026.</div>`;
  },

  agentChat() {
    const msgs = App.state.chat.map(m => {
      const bubble = `<div class="msg ${m.role}">${m.role === 'agent' ? `<div class="who">${'Steuer-Agent'}${m.ai ? '<span class="ai-pill">KI</span>' : ''}</div>` : ''}${escapeHTML(m.text)}</div>`;
      const chips = m.chips && m.chips.length ? `<div class="chips">${m.chips.map(c => `<button class="chip" data-action="${c.action}" data-arg="${escapeHTML(c.arg || '')}">${c.label}</button>`).join('')}</div>` : '';
      return bubble + chips;
    }).join('');
    return `<div class="chat">${msgs}${App.ui.typing ? '<div class="msg agent typing">Steuer-Agent schreibt …</div>' : ''}</div>`;
  },

  chatbar() {
    return `<div class="chatbar"><input id="chatInput" placeholder="${LLM.enabled() ? 'Frag mich alles zu deiner Steuer …' : 'z. B. „Mein Arbeitsweg ist 25 km“'}" autocomplete="off"><button data-action="chat-submit">${ICONS.send}</button></div>`;
  },

  agentDocs(r) {
    const pr = App.ui.processing;
    const steps = [['read', 'Beleg einlesen'], ['ocr', LLM.enabled() ? 'KI-Texterkennung' : 'Texterkennung (OCR)'], ['parse', 'Felder extrahieren'], ['match', 'Umsatz zuordnen']];
    const order = steps.map(s => s[0]);
    const processing = pr ? `<div class="card card-pad"><h3>${escapeHTML(pr.name)}</h3>
      ${steps.map(([k, l]) => { const idx = order.indexOf(k), cur = order.indexOf(pr.step === 'parse' && LLM.enabled() ? 'parse' : pr.step);
        const cls = idx < cur ? 'done' : idx === cur ? 'run' : ''; return `<div class="step ${cls}"><span class="dot">${cls === 'done' ? '✓' : ''}</span><div>${l}${idx === cur ? `<div class="detail">${escapeHTML(pr.label)}</div>` : ''}</div></div>`; }).join('')}</div>` : '';

    const docCard = (d) => {
      const tx = d.matchTxId ? TRANSACTIONS.find(t => t.id === d.matchTxId) : null;
      const it = d.manualTx ? computeTax(App.state).items.find(i => i.tx.id === d.manualTx.id) : null;
      const cls = d.manualTx ? classifyTx(d.manualTx) : tx ? classifyTx(tx) : null;
      return `<div class="card card-pad">
        ${d.dataUrl ? `<img class="doc-thumb" src="${d.dataUrl}" alt="Beleg">` : ''}
        <div class="row" style="margin-bottom:10px"><b>${escapeHTML(d.name)}</b><span class="tag ${d.accepted ? 'ok' : 'doc'}" style="margin:0">${d.accepted ? '✓ übernommen' : 'neu'}</span></div>
        <div class="kv">
          <span class="k">Händler</span><span class="v">${escapeHTML(d.vendor || '–')}</span>
          <span class="k">Datum</span><span class="v">${d.date ? fmtDate(d.date) : '–'}</span>
          <span class="k">Betrag</span><span class="v">${d.total != null ? fmtEUR(d.total) : '–'}</span>
          ${d.laborGross ? `<span class="k">Lohnanteil</span><span class="v" style="color:var(--green)">${fmtEUR(d.laborGross)} (§ 35a)</span>` : ''}
          <span class="k">Beschreibung</span><span class="v">${escapeHTML(d.description || '–')}</span>
          <span class="k">Zahlung</span><span class="v">${escapeHTML(d.payment || '–')}</span>
          <span class="k">Zuordnung</span><span class="v">${tx ? `✓ Umsatz ${fmtDate(tx.date)} · ${tx.merchant}` : d.manualTx ? 'Kein Kontoumsatz → neuer Posten' : '–'}</span>
          <span class="k">Einordnung</span><span class="v">${cls ? CATEGORIES[cls.cat].label : '–'}${cls && cls.question ? ' (Rückfrage)' : ''}</span>
        </div>
        ${d.manualTx && /bar/i.test(d.payment || '') && cls && CATEGORIES[cls.cat].group === 'HH' ? `<div class="callout" style="margin:12px 0 0">${ICONS.alert}<div>Barzahlung – für § 35a nicht begünstigt.</div></div>` : ''}
        <div style="font-size:12px;color:var(--muted);margin-top:10px">Erkannt per ${d.mode === 'ki' ? 'KI (Claude Vision)' : d.mode === 'demo' ? 'Demo-Text (OCR offline nicht verfügbar)' : 'Texterkennung im Browser (Tesseract.js)'}</div>
        ${d.rawText ? `<details><summary style="font-size:12px;color:var(--indigo);margin-top:6px;cursor:pointer">Erkannter Text</summary><div class="ocr-text">${escapeHTML(d.rawText)}</div></details>` : ''}
        <div style="display:flex;gap:10px;margin-top:14px">
          ${!d.accepted ? `<button class="btn primary block" data-action="accept-doc" data-arg="${d.id}">Übernehmen</button>` : it && it.status === 'ask' ? `<button class="btn block" data-action="tx" data-arg="${it.tx.id}">Rückfrage beantworten</button>` : ''}
          <button class="btn ${d.accepted ? 'block' : ''}" data-action="remove-doc" data-arg="${d.id}">Entfernen</button>
        </div></div>`;
    };

    return `
      ${r.openDocs.length ? `<div class="callout indigo">${ICONS.doc}<div><b>Gesucht:</b> ${r.openDocs.map(d => `Rechnung von ${d.tx.merchant} (${fmtEUR(d.amount)})`).join(', ')}</div></div>` : ''}
      <div class="drop" data-action="pick-file">${ICONS.upload}<b>Foto oder PDF hochladen</b><span>Rechnung, Kassenbon, Spendenquittung – ich lese Händler, Datum, Betrag und Lohnanteil aus.</span></div>
      <input type="file" id="fileInput" accept="image/*,application/pdf" capture="environment" hidden>
      <div style="font-size:13px;color:var(--muted);padding:2px 14px 8px">Oder Beispielbeleg für die Demo:</div>
      <div class="samples">${SAMPLE_DOCS.map(s => `<button class="chip" data-action="sample" data-arg="${s.key}">${s.label}</button>`).join('')}</div>
      ${processing}
      ${App.state.docs.map(docCard).join('') || (!pr ? '<div class="empty">Noch keine Belege. Tipp: Lade die Malerrechnung – dann kann ich den Handwerkerbonus berechnen.</div>' : '')}`;
  },

  agentInvest(r) {
    const amt = App.state.investAmount ?? Math.max(100, Math.round(r.refund / 50) * 50);
    return `
      <div class="card card-pad">
        <h3 style="margin-bottom:4px">Was mache ich mit ≈ ${fmtEUR(r.refund, 0)}?</h3>
        <p style="font-size:14px;color:#555">Die Erstattung kommt meist einige Wochen nach der Abgabe. Statt sie im Alltag versickern zu lassen, kannst du sie gezielt einsetzen. Schieb den Regler auf den Betrag, den du anlegen möchtest:</p>
        <div class="row"><span style="font-size:14px">Anlagebetrag</span><span class="num" id="investAmt">${fmtEUR(amt, 0)}</span></div>
        <input type="range" id="investRange" min="50" max="${Math.max(2000, Math.ceil(r.refund / 100) * 100)}" step="50" value="${amt}">
      </div>
      <div class="card">
        <div class="invest"><div class="h">${ICONS.coins}<div class="t">1 · Puffer aufs Extra-Konto</div></div>
          <div class="d">Flexibel verfügbar, täglich kündbar. Sinnvoll, wenn dein Notgroschen (ca. 3 Netto-Monatsgehälter) noch nicht steht. Dein Extra-Konto hat bereits ${fmtEUR(ACCOUNTS[1].balance, 0)} – <b>der Puffer steht also schon</b>.</div>
          <button class="btn small" data-action="demo" data-arg="Würde Übertrag aufs Extra-Konto öffnen">Übertrag vorbereiten</button></div>
        <div class="invest"><div class="h">${ICONS.chart}<div class="t">2 · Einmalanlage in einen ETF</div></div>
          <div class="d">Breit gestreut über das Direkt-Depot. Beispielrechnung mit angenommenen 5 % p. a. (keine Garantie, Kurse schwanken):</div>
          <div class="proj" id="etfProj">${this.etfProj(amt)}</div>
          <button class="btn small" style="margin-top:10px" data-action="tab" data-arg="invest">Zum Direkt-Depot</button></div>
        <div class="invest"><div class="h">${ICONS.umbrella}<div class="t">3 · Altersvorsorge-Depot (ab 2027)</div></div>
          <div class="d" id="avText">${this.avText(amt)}</div>
          <button class="btn small" data-action="demo" data-arg="Würde zur Starteliste Altersvorsorge-Depot führen">Auf Starteliste setzen</button></div>
        <div class="invest"><div class="h">${ICONS.shield}<div class="t">Bonus · Freistellungsauftrag prüfen</div></div>
          <div class="d">Zinsen und Erträge bis 1.000 € im Jahr bleiben steuerfrei (Sparer-Pauschbetrag) – aber nur mit Freistellungsauftrag. Bei ${fmtEUR(ACCOUNTS[1].balance, 0)} auf dem Extra-Konto lohnt sich ein Blick.</div>
          <button class="btn small" data-action="demo" data-arg="Würde den Freistellungsauftrag öffnen">Freistellungsauftrag öffnen</button></div>
      </div>
      <div class="disclaimer">Keine Anlageberatung. Die Beispielrechnung ist eine Illustration; Wertpapiere können an Wert verlieren. Altersvorsorge-Depot: Zulage 50 % auf die ersten 360 € Eigenbeitrag, 25 % bis 1.800 € (max. 540 €/Jahr), Auszahlung frühestens zum Rentenbeginn.</div>`;
  },

  etfProj(amt) {
    return [5, 10, 20].map(y => `<div>${y} Jahre<b>${fmtEUR(amt * Math.pow(1.05, y), 0)}</b></div>`).join('');
  },
  avText(amt) {
    const z = avZulage(amt);
    return `Wenn du ${fmtEUR(amt, 0)} als Eigenbeitrag einzahlst, legt der Staat <b class="num">${fmtEUR(z, 0)}</b> Zulage obendrauf – das sind ${Math.round((z / amt) * 100)} % sofortige „Rendite“. ${amt < 1800 ? `Die volle Zulage von 540 € gibt es ab 1.800 € Eigenbeitrag.` : 'Damit holst du die volle Zulage.'}`;
  },
  updateInvest() {
    const amt = App.state.investAmount;
    const a = document.getElementById('investAmt'); if (a) a.textContent = fmtEUR(amt, 0);
    const e = document.getElementById('etfProj'); if (e) e.innerHTML = this.etfProj(amt);
    const v = document.getElementById('avText'); if (v) v.innerHTML = this.avText(amt);
  },

  /* ---------- Detail-Sheet ---------- */
  sheet(r) {
    const sh = App.ui.sheet;
    let inner = '';
    if (sh.type === 'tx') {
      const i = r.items.find(x => x.tx.id === sh.id); if (!i) return '';
      const base = classifyTx(i.tx), c = CATEGORIES[i.cat], bc = CATEGORIES[base.cat];
      const ans = App.state.answers[i.tx.id];
      inner = `
        <h3>${i.tx.merchant}</h3>
        <div style="color:var(--muted);font-size:14px">${fmtDate(i.tx.date)} · ${i.tx.purpose} · ${i.tx.pay}${i.tx.fromDoc ? ' · aus Beleg' : ''}</div>
        <div style="font-size:26px;font-weight:800;margin:10px 0">${fmtEUR(i.tx.amount)}</div>
        <div class="reason"><b>Einordnung des Agenten:</b> ${base.question && !ans ? 'Noch offen – hängt von deiner Antwort ab' : (i.cat === 'NONE' && base.cat !== 'NONE') ? bc.label + ' (nicht angesetzt)' : c.label + (c.legal ? ` · ${c.legal}` : '')}<br><br>${base.reason}
          ${base.conf ? `<div style="margin-top:8px;font-size:12px;color:var(--muted)">Sicherheit der Erkennung: ${Math.round(base.conf * 100)} %</div>` : ''}</div>
        ${i.warning ? `<div class="callout" style="margin:0 0 12px">${ICONS.alert}<div>${i.warning}</div></div>` : ''}
        ${base.question ? `<b style="font-size:15px">${base.question.text}</b>
          <div class="opt-list">${base.question.options.map(o => `<button class="opt ${ans === o.key ? 'sel' : ''}" data-action="sheet-answer" data-arg="${i.tx.id}|${o.key}">${o.label}</button>`).join('')}</div>` : ''}
        <div class="row" style="padding:12px 0;border-top:1px solid var(--line);margin-top:8px"><span>${c.group === 'HH' && i.deductible > 0 ? 'Begünstigte Arbeitskosten' : 'Ansetzbarer Betrag'}</span><b>${fmtEUR(i.deductible)}</b></div>
        ${c.group === 'HH' && i.deductible > 0 ? `<div class="row" style="padding:0 0 12px"><span>Steuerermäßigung (20 %)</span><b style="color:var(--green)">−${fmtEUR(i.deductible * 0.2)}</b></div>` : ''}
        ${i.doc ? `<div class="callout green" style="margin:0 0 10px">${ICONS.check}<div>Beleg „${escapeHTML(i.doc.name)}“ verknüpft${i.doc.laborGross ? ` · Lohnanteil ${fmtEUR(i.doc.laborGross)}` : ''}</div></div>`
                : (i.cat !== 'NONE' ? `<button class="btn block" data-action="agent-tab" data-arg="docs">📄 Beleg hinzufügen</button>` : '')}`;
    } else {
      const v = r.virtual.find(x => x.cat === sh.cat), c = CATEGORIES[sh.cat];
      const text = {
        WK_FAHRT: 'Seit 2026 gilt die Entfernungspauschale einheitlich mit 0,38 € je Kilometer der einfachen Strecke – ab dem ersten Kilometer, egal ob Auto, Bahn oder Rad. Die Bürotage leite ich später automatisch aus Tank- und Ticket-Umsätzen ab.',
        WK_HOMEOFFICE: 'Für jeden Tag, an dem du überwiegend zu Hause arbeitest, gibt es 6 € – maximal 1.260 € im Jahr (210 Tage). An diesen Tagen zählt keine Entfernungspauschale.',
        WK_SONSTIGE: 'Für Kontoführungsgebühren akzeptiert das Finanzamt ohne Nachweis pauschal 16 € als Werbungskosten.',
      }[sh.cat];
      inner = `<h3>${c.label}</h3><div style="color:var(--muted);font-size:14px">${c.legal} · Pauschale</div>
        <div style="font-size:26px;font-weight:800;margin:10px 0">${fmtEUR(v.deductible)}</div>
        <div class="reason">${text}<br><br><b>Berechnung:</b> ${v.label}</div>
        ${sh.cat !== 'WK_SONSTIGE' ? `<button class="btn block" data-action="open" data-arg="settings">Werte im Profil anpassen</button>` : ''}`;
    }
    return `<div class="sheet-bg closer" data-action="close-sheet"></div><div class="sheet"><div class="grab"></div>${inner}
      <button class="link closer" data-action="close-sheet" style="width:100%;margin-top:8px">Schließen</button></div>`;
  },

  pipeline() {
    const p = App.ui.pipeline;
    return `<div class="pipeline"><div style="color:var(--orange);margin-bottom:12px;width:36px">${ICONS.sparkle}</div>
      <h3>Steuer-Agent arbeitet …</h3><div class="sub">Analyse deiner Umsätze für das Steuerjahr 2026</div>
      ${p.steps.map(([t, d], i) => { const cls = i < p.idx ? 'done' : i === p.idx ? 'run' : '';
        return `<div class="step ${cls}"><span class="dot">${cls === 'done' ? '✓' : ''}</span><div>${t}${cls ? `<div class="detail">${d}</div>` : ''}</div></div>`; }).join('')}</div>`;
  },
};

function escapeHTML(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

/* Start */
App.load();
App.bind();
App.render();
setInterval(() => { const s = document.querySelector('.statusbar span'); if (s) s.textContent = new Date().toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }); }, 30000);
