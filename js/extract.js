/* Beleg-Extraktion:
   - KI-Modus: Bild/PDF geht an Claude (Vision) → strukturierte JSON-Felder
   - Offline-Modus: Texterkennung im Browser (Tesseract.js für Bilder, pdf.js für PDFs) + Regeln
   Bibliotheken werden erst bei Bedarf vom CDN geladen. */

const Extract = {
  _loaded: {},
  loadScript(src) {
    if (this._loaded[src]) return this._loaded[src];
    this._loaded[src] = new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.onload = res; s.onerror = () => rej(new Error('Konnte ' + src + ' nicht laden'));
      document.head.appendChild(s);
    });
    return this._loaded[src];
  },

  fileToDataURL(file) {
    return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(file); });
  },

  async urlToFile(url, name) {
    const resp = await fetch(url);
    if (!resp.ok) throw new Error('Datei nicht gefunden');
    const blob = await resp.blob();
    return new File([blob], name, { type: blob.type || 'image/png' });
  },

  /* ---------- Offline: Texterkennung ---------- */
  async ocrImage(src, onProgress) {
    await this.loadScript('https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js');
    const out = await Tesseract.recognize(src, 'deu', {
      logger: m => { if (m.status === 'recognizing text' && onProgress) onProgress(Math.round(m.progress * 100)); },
    });
    return out.data.text;
  },

  async pdfToTextOrImage(file) {
    await this.loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js');
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js';
    const pdf = await pdfjsLib.getDocument({ data: await file.arrayBuffer() }).promise;
    const page = await pdf.getPage(1);
    const tc = await page.getTextContent();
    // Zeilen anhand der y-Position rekonstruieren
    const lines = {};
    tc.items.forEach(it => { const y = Math.round(it.transform[5]); (lines[y] = lines[y] || []).push(it.str); });
    const text = Object.keys(lines).sort((a, b) => b - a).map(y => lines[y].join(' ')).join('\n').trim();
    // Vorschaubild rendern
    const vp = page.getViewport({ scale: 1.6 });
    const canvas = document.createElement('canvas'); canvas.width = vp.width; canvas.height = vp.height;
    await page.render({ canvasContext: canvas.getContext('2d'), viewport: vp }).promise;
    return { text, image: canvas.toDataURL('image/png') };
  },

  /* ---------- Offline: Felder aus Text lesen ---------- */
  parseAmount(s) { return parseFloat(s.replace(/\./g, '').replace(',', '.')); },
  amountsIn(line) {
    const out = []; const re = /(\d{1,3}(?:\.\d{3})+|\d+),(\d{2})(?!\d)/g; let m;
    while ((m = re.exec(line))) out.push(this.parseAmount(m[0]));
    return out;
  },

  parseText(text) {
    const lines = text.split('\n').map(l => l.trim()).filter(Boolean);
    const lastAmount = (l) => { const a = this.amountsIn(l); return a.length ? a[a.length - 1] : null; };

    let total = null;
    for (const kw of [/rechnungsbetrag/i, /gesamtbetrag/i, /endbetrag/i, /zu zahlen/i, /gesamt/i, /summe(?!.*netto)/i]) {
      const l = lines.find(x => kw.test(x) && !/netto/i.test(x) && lastAmount(x) != null);
      if (l) { total = lastAmount(l); break; }
    }
    if (total == null) { const all = lines.flatMap(l => this.amountsIn(l)); if (all.length) total = Math.max(...all); }

    let laborGross = null;
    const laborLines = lines.filter(l => /arbeitskosten|lohnkosten|arbeitslohn|lohnanteil/i.test(l) && lastAmount(l) != null);
    const grossLine = laborLines.find(l => /inkl|35a|brutto/i.test(l));
    if (grossLine) laborGross = lastAmount(grossLine);
    else if (laborLines.length) laborGross = Math.round(lastAmount(laborLines[0]) * 1.19 * 100) / 100;

    const dm = text.match(/(\d{2})\.(\d{2})\.(\d{4})/);
    const date = dm ? `${dm[3]}-${dm[2]}-${dm[1]}` : null;

    const vendor = (lines.find(l => /[a-zäöü]{3,}/i.test(l) && !/rechnung|kassenbon|^datum/i.test(l)) || 'Unbekannter Händler').replace(/[|_]+/g, '').trim();
    const skip = /rechnung|datum|kassenbon|stra(ß|ss)e|str\.|nr\.|summe|mwst|netto|gesamt|bar|rückgeld|hinweis|bitte|zzgl|bezahlt|^\d{5}/i;
    const descLine = lines.slice(1).find(l => /[a-zäöü]{4,}/i.test(l) && !skip.test(l)) || '';
    const description = descLine.replace(/^leistung:\s*/i, '').replace(/(\d{1,3}(?:\.\d{3})*|\d+),\d{2}.*$/, '').trim();

    let payment = null;
    if (/bar gegeben|barzahlung|\bbar\b/i.test(text)) payment = 'Bar';
    else if (/karte|girocard|ec-|visa|mastercard/i.test(text)) payment = 'Karte';
    else if (/überweis|iban/i.test(text)) payment = 'Überweisung';

    return { vendor, date, total, laborGross, description, payment, rawText: text };
  },

  /* ---------- KI: Claude liest den Beleg ---------- */
  async withClaude(dataUrl, mediaType) {
    const b64 = dataUrl.split(',')[1];
    const block = mediaType === 'application/pdf'
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64 } }
      : { type: 'image', source: { type: 'base64', media_type: mediaType, data: b64 } };
    const out = await LLM.call({
      system: 'Du extrahierst Daten aus deutschen Rechnungen und Kassenbons für eine Steuer-App. Antworte NUR mit einem JSON-Objekt, ohne Erklärung.',
      messages: [{ role: 'user', content: [block, { type: 'text', text:
        'Extrahiere: {"vendor": string, "date": "YYYY-MM-DD"|null, "total": number (Brutto-Gesamtbetrag), "laborGross": number|null (Arbeits-/Lohnkosten inkl. MwSt., relevant für § 35a EStG; wenn nur netto angegeben, ×1,19), "description": string (kurz, was gekauft/geleistet wurde), "payment": "Bar"|"Karte"|"Überweisung"|null, "rawText": string (erkannter Text, max. 600 Zeichen)}' }] }],
      maxTokens: 900,
    });
    const json = JSON.parse(out.slice(out.indexOf('{'), out.lastIndexOf('}') + 1));
    return { ...json, ai: true };
  },

  /* ---------- Beleg einem Umsatz zuordnen ---------- */
  matchTransaction(parsed, docs) {
    if (parsed.total == null) return null;
    const taken = new Set(docs.filter(d => d.matchTxId).map(d => d.matchTxId));
    const cands = TRANSACTIONS.filter(t => t.amount < 0 && Math.abs(Math.abs(t.amount) - parsed.total) < 0.011 && !taken.has(t.id));
    if (!cands.length) return null;
    const v = (parsed.vendor || '').toLowerCase();
    return (cands.find(t => v && (v.includes(t.merchant.toLowerCase().split(' ')[0]) || t.merchant.toLowerCase().includes(v.split(' ')[0]))) || cands[0]).id;
  },

  /* ---------- Gesamter Ablauf ---------- */
  async process({ file, sample }, onStep) {
    let dataUrl = null, mediaType = file ? file.type : 'image/png', parsed = null, mode = 'offline';

    onStep('read', 'Beleg wird eingelesen …');
    if (sample) {
      try { file = await this.urlToFile(sample.file, sample.file.split('/').pop()); mediaType = file.type; }
      catch (e) { file = null; } // z. B. bei file:// – dann Fallback-Text
      dataUrl = file ? await this.fileToDataURL(file) : sample.file;
    } else {
      dataUrl = await this.fileToDataURL(file);
    }

    if (LLM.enabled() && file) {
      try {
        onStep('ocr', 'KI liest den Beleg (Claude Vision) …');
        parsed = await this.withClaude(dataUrl, mediaType);
        mode = 'ki';
      } catch (e) { console.warn('KI-Extraktion fehlgeschlagen, nutze OCR', e); }
    }

    if (!parsed) {
      let text = '';
      try {
        if (mediaType === 'application/pdf') {
          onStep('ocr', 'PDF-Text wird gelesen …');
          const r = await this.pdfToTextOrImage(file);
          dataUrl = r.image; text = r.text;
          if (text.length < 20) text = await this.ocrImage(r.image, p => onStep('ocr', `Texterkennung (OCR) … ${p} %`));
        } else if (file) {
          onStep('ocr', 'Texterkennung (OCR) startet …');
          text = await this.ocrImage(dataUrl, p => onStep('ocr', `Texterkennung (OCR) … ${p} %`));
        }
      } catch (e) { console.warn('OCR nicht verfügbar', e); }
      if ((!text || text.length < 20) && sample) { text = sample.fallbackText; mode = 'demo'; }
      if (!text) throw new Error('Kein Text erkannt. Für Bilder wird eine Internetverbindung (Tesseract.js) benötigt – oder hinterlege einen API-Key.');
      onStep('parse', 'Felder werden extrahiert …');
      parsed = this.parseText(text);
    }
    return { parsed, dataUrl, mode };
  },
};
