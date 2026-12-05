// ManuEase browser UI.
import { openManuscript, formatManuscript, extractReferences } from './pipeline.js';
import { detectCitations } from './citations.js';
import { classifyHeadText, stripHeadingNumber } from './structure.js';
import { createCrossref, verifyReference, toBibTeX, toRIS, yearOfItem } from './refs.js';
import { BASE, FAMILIES, builtinProfiles, profileFromIndexEntry, profileFromCrossrefJournal, mergeProfile, SECTION_LABELS } from './profiles.js';
import { extractRules, applyFound, chatPrompt, ollamaExtract, ollamaModels, parseModelJson } from './guidelines.js';
import { parseStyleInfo } from './csl.js';
import { measure } from './compliance.js';

const BUNDLED = ['american-chemical-society', 'american-institute-of-physics', 'american-medical-association', 'american-physics-society', 'american-society-of-mechanical-engineers', 'apa', 'biomed-central', 'chicago-author-date', 'elsevier-harvard', 'elsevier-vancouver', 'elsevier-with-titles', 'emerald-harvard', 'frontiers', 'harvard-cite-them-right', 'ieee', 'institute-of-physics-numeric', 'multidisciplinary-digital-publishing-institute', 'nlm-citation-sequence-superscript', 'nlm-citation-sequence', 'royal-society-of-chemistry', 'sage-harvard', 'sage-vancouver', 'springer-basic-author-date', 'springer-basic-brackets', 'springer-mathphys-brackets', 'springer-vancouver-brackets', 'taylor-and-francis-chicago-author-date', 'taylor-and-francis-national-library-of-medicine', 'wiley-vch-books'];
const STYLE_CHOICES = [
  ['elsevier-with-titles', 'Elsevier numbered — [1] A. Name, Title, J. 12 (2020) 1–9.'], ['elsevier-vancouver', 'Elsevier Vancouver — [1] Name A. Title. J 2020;12:1–9.'], ['elsevier-harvard', 'Elsevier Harvard — (Name, 2020)'],
  ['springer-basic-brackets', 'Springer numbered — [1] Name A (2020) Title. J 12:1–9'], ['springer-basic-author-date', 'Springer author–date — (Name 2020)'], ['springer-vancouver-brackets', 'Springer Vancouver — [1]'],
  ['ieee', 'IEEE — [1] A. Name, “Title,” J., vol. 12, pp. 1–9, 2020.'], ['american-society-of-mechanical-engineers', 'ASME — [1]'], ['multidisciplinary-digital-publishing-institute', 'MDPI — [1] Name, A. Title. J. 2020, 12, 1–9.'],
  ['apa', 'APA 7 — (Name, 2020)'], ['harvard-cite-them-right', 'Harvard (Cite Them Right) — (Name, 2020)'], ['chicago-author-date', 'Chicago author–date — (Name 2020)'],
  ['taylor-and-francis-chicago-author-date', 'Taylor & Francis author–date'], ['taylor-and-francis-national-library-of-medicine', 'Taylor & Francis numbered (NLM)'], ['emerald-harvard', 'Emerald Harvard'],
  ['american-chemical-society', 'ACS — superscript numbers'], ['royal-society-of-chemistry', 'RSC — superscript numbers'], ['american-institute-of-physics', 'AIP — [1] A. Name, J. 12, 1 (2020).'],
  ['institute-of-physics-numeric', 'IOP — [1] Name A 2020 J. 12 1–9'], ['american-physics-society', 'APS (Physical Review)'], ['nlm-citation-sequence', 'Vancouver / NLM'],
  ['sage-vancouver', 'SAGE Vancouver'], ['sage-harvard', 'SAGE Harvard'], ['frontiers', 'Frontiers'], ['biomed-central', 'BioMed Central'], ['american-medical-association', 'AMA'],
];
const ROLES = ['title', 'front', 'abstract', 'keywords', 'highlights', 'heading', 'body', 'caption-figure', 'caption-table', 'figure', 'equation', 'reference', 'back-body', 'table-cell', 'empty'];
const ROLE_LABEL = { title: 'Title', front: 'Authors / affiliations', abstract: 'Abstract', keywords: 'Keywords', highlights: 'Highlights', heading: 'Heading', body: 'Body text', 'caption-figure': 'Figure caption', 'caption-table': 'Table caption', figure: 'Figure', equation: 'Equation', reference: 'Reference', 'back-body': 'Back matter text', 'table-cell': 'Table cell', empty: 'Empty' };

const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const store = {
  get(k, d) { try { const v = localStorage.getItem('manuease:' + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('manuease:' + k, JSON.stringify(v)); } catch { /* storage full or blocked */ } },
};

const S = {
  step: 1, file: null, st: null, roleOv: {}, refOv: {}, profile: null,
  library: store.get('library', []), settings: store.get('settings', { mailto: '', ollamaUrl: 'http://localhost:11434', ollamaModel: '' }),
  index: null, result: null, guideFound: null, verifying: false,
};

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('on'), 3200); }
function download(name, data, type) { const blob = data instanceof Blob ? data : new Blob([data], { type }); const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500); }
const baseName = () => (S.file ? S.file.name.replace(/\.docx$/i, '') : 'manuscript');

// ---------- state helpers ----------
function applyOverrides(st) {
  for (const [i, o] of Object.entries(S.roleOv)) {
    const b = st.blocks[Number(i)]; if (!b) continue;
    b.role = o.role; b.level = o.level || (o.role === 'heading' ? b.level || 1 : 0);
    if (o.role === 'heading') { const hk = classifyHeadText(b.trimmed); b.headKind = hk ? hk.kind : 'section'; b.headKey = hk ? hk.key : undefined; b.num = stripHeadingNumber(b.trimmed); }
    if (o.role === 'caption-figure' || o.role === 'caption-table') { const m = b.trimmed.match(/(\d+)/); b.capNum = m ? Number(m[1]) : 0; b.capSub = ''; }
  }
  // headed sections that follow role changes
  st.refs = extractReferences(st.blocks);
  st.refs.forEach((r) => { const o = S.refOv[r.raw]; if (o) { r.verified = o; } });
  st.cit = detectCitations(st.blocks, st.refs.map((r) => ({ ...r, csl: r.verified && r.verified.accept !== false ? r.verified.csl : r.csl })));
  return st;
}
const refCsl = (r) => (r.verified && r.verified.accept !== false && r.verified.csl ? r.verified.csl : r.csl);

async function loadIndex() {
  if (S.index) return S.index;
  const r = await fetch('assets/csl_index.json');
  S.index = await r.json();
  return S.index;
}
async function getStyle(slug) {
  const cached = store.get('csl:' + slug, null);
  if (cached) return cached;
  let xml;
  if (BUNDLED.includes(slug)) xml = await (await fetch(`assets/csl/${slug}.csl`)).text();
  else {
    let r = await fetch(`https://raw.githubusercontent.com/citation-style-language/styles/master/${slug}.csl`);
    if (!r.ok) r = await fetch(`https://raw.githubusercontent.com/citation-style-language/styles/master/dependent/${slug}.csl`);
    if (!r.ok) throw new Error(`Citation style "${slug}" could not be downloaded (offline?). Pick a bundled style in the journal profile.`);
    xml = await r.text();
  }
  const info = parseStyleInfo(xml);
  if (info.isDependent && info.parent) return getStyle(info.parent);
  store.set('csl:' + slug, xml);
  return xml;
}
let localeXml = null;
async function getLocale() { if (!localeXml) localeXml = await (await fetch('assets/csl/locales-en-US.xml')).text(); return localeXml; }

// ---------- navigation ----------
function go(step) { S.step = step; render(); $('#main').focus(); window.scrollTo(0, 0); }
document.addEventListener('click', (e) => { const b = e.target.closest('[data-step]'); if (b) go(b.dataset.step === 'settings' ? 'settings' : Number(b.dataset.step)); });

function render() {
  for (const b of document.querySelectorAll('#steps button')) {
    const n = Number(b.dataset.step);
    b.toggleAttribute('aria-current', n === S.step); if (n === S.step) b.setAttribute('aria-current', 'step');
    b.dataset.done = (n === 1 && S.st) || (n === 2 && S.profile) || (n === 5 && S.result) ? '1' : '0';
  }
  const m = $('#main');
  const views = { 1: viewUpload, 2: viewJournal, 3: viewStructure, 4: viewReferences, 5: viewFormat, settings: viewSettings };
  m.innerHTML = '';
  views[S.step](m);
}

// ---------- step 1: manuscript ----------
function viewUpload(m) {
  m.innerHTML = `
    <h1>Format a manuscript for any journal</h1>
    <p class="lede">Load your Word file, pick the journal, and get back a formatted .docx with the reference list restyled, citations renumbered, headings and captions fixed, and a report of everything that changed.</p>
    <label class="drop" id="drop" tabindex="0">
      <strong>${S.file ? esc(S.file.name) : 'Choose a .docx manuscript'}</strong>
      <span class="muted">${S.file ? 'Choose another file to replace it' : 'or drop it here. The original file is never modified.'}</span>
      <input type="file" id="fileIn" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" hidden>
    </label>
    <div id="summary"></div>`;
  const drop = $('#drop'), inp = $('#fileIn');
  drop.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); inp.click(); } });
  inp.addEventListener('change', () => inp.files[0] && loadFile(inp.files[0]));
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('over'); const f = e.dataTransfer.files[0]; if (f) loadFile(f); });
  if (S.st) renderSummary($('#summary'));
}
async function loadFile(f) {
  if (!/\.docx$/i.test(f.name)) { toast('Use a .docx file. Save .doc or .odt files as .docx in Word or LibreOffice first.'); return; }
  try {
    const buf = await f.arrayBuffer();
    S.file = { name: f.name, buf }; S.roleOv = {}; S.refOv = {}; S.result = null;
    S.st = applyOverrides(await openManuscript(buf.slice(0)));
    render();
  } catch (e) { console.error(e); toast('Could not read this file: ' + e.message); }
}
function renderSummary(el) {
  const st = S.st, B = st.blocks;
  const cnt = (r) => B.filter((b) => b.role === r).length;
  const M = measure(B);
  const modeText = { field: 'reference-manager fields (Zotero/Mendeley/EndNote)', 'author-year': 'author–year', superscript: 'superscript numbers', bracket: 'numbers in brackets', none: 'none detected' }[st.cit.mode];
  el.innerHTML = `
    <div class="sheet">
      <div class="spread"><h2 style="margin-top:0">${esc(B.find((b) => b.role === 'title')?.trimmed || 'Untitled manuscript')}</h2></div>
      <div class="facts">
        <div><b>${B.filter((b) => b.role === 'heading').length}</b><span>headings</span></div>
        <div><b>${M.abstractWords}</b><span>words in abstract</span></div>
        <div><b>${M.mainWords}</b><span>words in main text</span></div>
        <div><b>${cnt('caption-figure')}</b><span>figures</span></div>
        <div><b>${cnt('caption-table')}</b><span>tables</span></div>
        <div><b>${M.equations}</b><span>equations</span></div>
        <div><b>${st.refs.length}</b><span>references</span></div>
        <div><b>${st.cit.clusters.length}</b><span>citations</span></div>
      </div>
      <p>Citations found as ${esc(modeText)}.${st.cit.problems.length ? ` <strong>${st.cit.problems.length} citation problem(s)</strong> will be listed in the report.` : ''}</p>
      <p class="muted">Check the detected structure in step 3 if anything looks off. Wrong labels there are the main cause of wrong output.</p>
      <div class="row"><button class="btn" data-step="2">Choose the journal</button><button class="btn secondary" data-step="3">Review structure</button></div>
    </div>`;
}

// ---------- step 2: journal ----------
function viewJournal(m) {
  const builtins = builtinProfiles();
  m.innerHTML = `
    <h1>Journal</h1>
    <p class="lede">Search ${S.index ? S.index.length.toLocaleString() : 'about 10,800'} journals and styles from the Citation Style Language project. The citation style is exact for every listed journal; layout rules come from the publisher's usual rules until you import the journal's own author guidelines.</p>
    <div class="sheet">
      <label class="f">Journal name or ISSN<input type="text" id="jq" placeholder="e.g. Wear, Tribology International, 0043-1648" autocomplete="off"></label>
      <ul class="results" id="jres" hidden></ul>
      <h3>Common choices</h3>
      <div class="row" id="quick">${builtins.map((p, i) => `<button class="btn secondary" data-builtin="${i}">${esc(p.name)}</button>`).join('')}</div>
      ${S.library.length ? `<h3>Your saved profiles</h3><div class="row">${S.library.map((p, i) => `<button class="btn secondary" data-lib="${i}">${esc(p.name)}</button>`).join('')}</div>` : ''}
    </div>
    <div id="prof"></div>`;
  loadIndex().then(() => { const p = $('.lede'); if (p) p.innerHTML = p.innerHTML.replace('about 10,800', S.index.length.toLocaleString()); });
  const q = $('#jq'), res = $('#jres');
  q.addEventListener('input', async () => {
    const v = q.value.trim().toLowerCase();
    if (v.length < 2) { res.hidden = true; return; }
    const idx = await loadIndex();
    const hits = [];
    const vIssn = v.replace(/[^0-9x]/g, '');
    const isIssn = /^\d{7}[\dx]$/.test(vIssn);
    for (const e of idx) { const t = e[0].toLowerCase(); if (isIssn ? e[4].replace(/-/g, '').toLowerCase().includes(vIssn) : t.includes(v) || e[1].includes(v.replace(/\s+/g, '-'))) { hits.push(e); if (hits.length > 60) break; } }
    hits.sort((a, b) => (a[0].toLowerCase().startsWith(v) ? 0 : 1) - (b[0].toLowerCase().startsWith(v) ? 0 : 1) || a[0].length - b[0].length);
    res.hidden = false;
    const seq = (q.dataset.seq = String(Number(q.dataset.seq || 0) + 1));
    res.innerHTML = hits.slice(0, 40).map((e) => `<li><button data-entry='${esc(JSON.stringify(e))}'>${esc(e[0])}<small>${esc(e[2] ? 'style: ' + e[2] : 'independent style')}${e[4] ? ' · ISSN ' + esc(e[4]) : ''}</small></button></li>`).join('') + `<li class="empty" id="crx">${hits.length ? '' : 'Not in the citation-style list. '}Searching Crossref for more journals…</li>`;
    // Fallback: any journal registered with Crossref (most journals with DOIs), even without its own citation style
    clearTimeout(q._t);
    q._t = setTimeout(async () => {
      try {
        const url = isIssn ? `https://api.crossref.org/journals/${vIssn.slice(0, 4)}-${vIssn.slice(4)}` : `https://api.crossref.org/journals?rows=8&query=${encodeURIComponent(v)}`;
        const r = await fetch(url + (S.settings.mailto ? (url.includes('?') ? '&' : '?') + 'mailto=' + encodeURIComponent(S.settings.mailto) : ''));
        if (q.dataset.seq !== seq) return;
        const el = $('#crx'); if (!el) return;
        if (r.status === 404) { el.textContent = hits.length ? '' : 'No journal with this ISSN in Crossref either. Pick the publisher’s style from “Common choices” below, or choose “Springer — numeric (generic)” and set the citation style by hand.'; return; }
        const j = await r.json();
        const list = (isIssn ? [j.message] : j.message.items || []).filter((x) => x && x.title && !hits.some((h) => h[0].toLowerCase() === x.title.toLowerCase()));
        el.outerHTML = list.length ? list.map((x) => `<li><button data-crj='${esc(JSON.stringify({ title: x.title, publisher: x.publisher, ISSN: x.ISSN }))}'>${esc(x.title)}<small>${esc(x.publisher || '')} · ISSN ${esc((x.ISSN || []).join(', '))} · no journal-specific citation style; you choose one</small></button></li>`).join('') : (hits.length ? '' : '<li class="empty">No journal matches in the style list or Crossref. Try fewer words or the ISSN.</li>');
      } catch { const el = $('#crx'); if (el) el.textContent = hits.length ? '' : 'Not in the citation-style list, and Crossref could not be reached. Try again, or pick a publisher style below.'; }
    }, 450);
  });
  res.addEventListener('click', (e) => {
    const b = e.target.closest('[data-entry]');
    if (b) { S.profile = profileFromIndexEntry(JSON.parse(b.dataset.entry)); res.hidden = true; q.value = S.profile.name; renderProfile(); return; }
    const c = e.target.closest('[data-crj]');
    if (c) { S.profile = profileFromCrossrefJournal(JSON.parse(c.dataset.crj)); res.hidden = true; q.value = S.profile.name; renderProfile(); const d = $('#cslDetails'); if (d) { d.open = true; d.scrollIntoView({ block: 'center' }); } }
  });
  $('#quick').addEventListener('click', (e) => { const b = e.target.closest('[data-builtin]'); if (b) { S.profile = builtins[Number(b.dataset.builtin)]; renderProfile(); } });
  m.addEventListener('click', (e) => { const b = e.target.closest('[data-lib]'); if (b) { S.profile = JSON.parse(JSON.stringify(S.library[Number(b.dataset.lib)])); renderProfile(); } });
  if (S.profile) renderProfile();
}

function field(path, label, type = 'text', opts) {
  const v = path.split('.').reduce((o, k) => (o ? o[k] : undefined), S.profile);
  if (type === 'bool') return `<label class="check"><input type="checkbox" data-path="${path}" ${v ? 'checked' : ''}> ${esc(label)}</label>`;
  if (type === 'select') return `<label class="f">${esc(label)}<select data-path="${path}">${opts.map((o) => `<option value="${esc(o[0])}" ${String(v) === String(o[0]) ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select></label>`;
  return `<label class="f">${esc(label)}<input type="${type}" data-path="${path}" value="${esc(v ?? '')}" ${type === 'number' ? 'step="any"' : ''}></label>`;
}
function renderProfile() {
  const P = S.profile; const el = $('#prof'); if (!el) return;
  const src = P.source || {};
  const status = src.status || 'user';
  const statusText = { verified: `Checked against the publisher page on ${src.checked || '—'}`, 'publisher-default': 'Publisher defaults — not checked for this journal', user: 'Edited by you' }[status];
  const H = (i) => `<fieldset><legend>Heading level ${i + 1}</legend><div class="grid2">
      ${field(`headings.${i}.numbering`, 'Numbering', 'select', [['arabic', '1, 1.1, 1.1.1'], ['roman', 'I, II, III'], ['alpha', 'A, B, C'], ['arabic-paren', '1), 2)'], ['none', 'None']])}
      ${field(`headings.${i}.case`, 'Case', 'select', [['asis', 'As written'], ['sentence', 'Sentence case'], ['title', 'Title Case'], ['upper', 'UPPER CASE']])}
      ${field(`headings.${i}.size`, 'Size (pt)', 'number')}
      ${field(`headings.${i}.bold`, 'Bold', 'bool')}${field(`headings.${i}.italic`, 'Italic', 'bool')}</div></fieldset>`;
  el.innerHTML = `
    <div class="sheet">
      <div class="spread"><h2 style="margin-top:0">${esc(P.name)}</h2><span class="badge b-${status}">${esc(statusText)}</span></div>
      ${src.note ? `<p class="muted">${esc(src.note)}${src.url ? ` <a href="${esc(src.url)}" target="_blank" rel="noopener">Source</a>` : ''}</p>` : ''}
      <p>Citation style: <code>${esc(P.csl)}</code>. Import the journal's author guidelines below to replace the publisher defaults with this journal's own limits.</p>
      <details open><summary>Limits and required parts</summary><div class="grid2">
        ${field('abstract.maxWords', 'Abstract: max words', 'number')}${field('abstract.minWords', 'Abstract: min words', 'number')}
        ${field('keywords.min', 'Keywords: min', 'number')}${field('keywords.max', 'Keywords: max', 'number')}
        ${field('keywords.sep', 'Keyword separator')}${field('keywords.label', 'Keywords label')}
        ${field('limits.totalWords', 'Total words (max)', 'number')}${field('limits.mainTextWords', 'Main text words (max)', 'number')}
        ${field('limits.figures', 'Figures (max)', 'number')}${field('limits.tables', 'Tables (max)', 'number')}
        ${field('limits.references', 'References (max)', 'number')}${field('limits.titleWords', 'Title words (max)', 'number')}
        ${field('highlights.required', 'Highlights required', 'bool')}${field('highlights.maxChars', 'Highlight max characters', 'number')}
        ${field('abstract.structured', 'Structured abstract', 'bool')}
      </div>
      <p style="margin-top:12px">Required sections:</p>
      <div class="row">${['competing-interest', 'credit', 'data-availability', 'funding', 'acknowledgements', 'ai-declaration', 'ethics'].map((k) => `<label class="check"><input type="checkbox" data-req="${k}" ${P.requiredSections.includes(k) ? 'checked' : ''}> ${esc(SECTION_LABELS[k])}</label>`).join('')}</div></details>
      <details><summary>Page and text</summary><div class="grid2">
        ${field('page.size', 'Paper', 'select', [['A4', 'A4'], ['Letter', 'US Letter']])}
        ${field('page.margins_cm.top', 'Margin top (cm)', 'number')}${field('page.margins_cm.bottom', 'Margin bottom (cm)', 'number')}${field('page.margins_cm.left', 'Margin left (cm)', 'number')}${field('page.margins_cm.right', 'Margin right (cm)', 'number')}
        ${field('page.lineNumbers', 'Line numbers', 'bool')}
        ${field('page.pageNumbers', 'Page numbers', 'select', [['bottom-center', 'Bottom centre'], ['bottom-right', 'Bottom right'], ['none', 'None']])}
        ${field('body.font', 'Font')}${field('body.size', 'Font size (pt)', 'number')}${field('body.lineSpacing', 'Line spacing (1, 1.5, 2)', 'number')}
        ${field('body.align', 'Alignment', 'select', [['justify', 'Justified'], ['left', 'Left']])}${field('body.firstLineIndent_cm', 'First-line indent (cm)', 'number')}
        ${field('figurePlacement', 'Figures', 'select', [['inline', 'In the text'], ['end', 'At the end']])}${field('tablePlacement', 'Tables', 'select', [['inline', 'In the text'], ['end', 'At the end']])}
        ${field('removeFieldCodes', 'Convert Zotero/Mendeley/EndNote fields to plain text', 'bool')}
        ${field('repairEquationMarkup', 'Repair equation markup that some viewers show as empty brackets', 'bool')}
      </div></details>
      <details><summary>Headings and captions</summary>
        ${[0, 1, 2].map(H).join('')}
        <div class="grid2">${field('captions.figureLabel', 'Figure caption label')}${field('captions.tableLabel', 'Table caption label')}${field('captions.sep', 'Caption separator')}
        ${field('captions.tableNumbering', 'Table numbers', 'select', [['arabic', '1, 2, 3'], ['roman', 'I, II, III']])}${field('captions.labelBold', 'Bold caption label', 'bool')}
        ${field('inText.figure', 'In-text: figure')}${field('inText.figurePlural', 'In-text: figures')}</div>
      </details>
      <details id="cslDetails"><summary>Citation style</summary>
        <div>${field('csl', 'Citation style', 'select', STYLE_CHOICES.some((x) => x[0] === P.csl) ? STYLE_CHOICES : [[P.csl, P.csl + ' (this journal)'], ...STYLE_CHOICES])}</div>
        <p class="muted">Pick the style whose example matches the journal's reference list. Any style id from the CSL project also works if typed here:</p>
        <div class="grid2">${field('csl', 'Style id')}</div></details>
      <div class="row" style="margin-top:14px"><button class="btn" id="useProf">Use this profile</button><button class="btn secondary" id="saveProf">Save to my profiles</button><button class="btn secondary" id="expProf">Export profile</button><label class="btn secondary">Import profile<input type="file" id="impProf" accept=".json" hidden></label></div>
    </div>
    <div class="sheet" id="guide">
      <h2 style="margin-top:0">Import author guidelines</h2>
      <p>Copy the journal's “Guide for authors” page text and paste it here. Rules are read out of the text with the sentence they came from, so you can check each one before applying it.</p>
      <textarea id="gtext" placeholder="Paste the author guidelines text…"></textarea>
      <div class="row" style="margin-top:10px"><button class="btn" id="gExtract">Find rules</button><button class="btn secondary" id="gOllama">Use my local AI (Ollama)</button><button class="btn secondary" id="gPrompt">Copy prompt for my AI chat</button></div>
      <details><summary>Paste an AI chat's JSON answer</summary><textarea id="gjson" placeholder='{"abstract": {"maxWords": 250}, …}'></textarea><button class="btn secondary" id="gJsonApply" style="margin-top:8px">Read JSON</button></details>
      <div id="gres"></div>
    </div>`;
  el.addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.req) { const s = new Set(P.requiredSections); t.checked ? s.add(t.dataset.req) : s.delete(t.dataset.req); P.requiredSections = [...s]; return markUser(); }
    if (!t.dataset.path) return;
    const ks = t.dataset.path.split('.'); let o = P; for (let k = 0; k < ks.length - 1; k++) o = o[ks[k]] = o[ks[k]] ?? {};
    const last = ks[ks.length - 1];
    o[last] = t.type === 'checkbox' ? t.checked : t.type === 'number' ? (t.value === '' ? null : Number(t.value)) : t.value;
    markUser();
    if (t.dataset.path === 'csl') { const open = $('#cslDetails') && $('#cslDetails').open; renderProfile(); if (open) $('#cslDetails').open = true; }
  });
  $('#useProf').onclick = () => { S.result = null; go(S.st ? 3 : 1); };
  $('#saveProf').onclick = () => { const i = S.library.findIndex((x) => x.id === P.id && x.name === P.name); const copy = JSON.parse(JSON.stringify(P)); if (i >= 0) S.library[i] = copy; else S.library.push(copy); store.set('library', S.library); toast('Saved to your profiles in this browser.'); };
  $('#expProf').onclick = () => download(`${P.name.replace(/[^\w]+/g, '-')}.manuease.json`, JSON.stringify(P, null, 2), 'application/json');
  $('#impProf').onchange = async (e) => { try { S.profile = mergeProfile(BASE, JSON.parse(await e.target.files[0].text())); renderProfile(); toast('Profile imported.'); } catch (err) { toast('Not a ManuEase profile file: ' + err.message); } };
  $('#gExtract').onclick = () => { const txt = $('#gtext').value; if (!txt.trim()) return toast('Paste the guidelines text first.'); S.guideFound = extractRules(txt).found; renderFound(); };
  $('#gPrompt').onclick = async () => { const txt = $('#gtext').value; if (!txt.trim()) return toast('Paste the guidelines text first.'); await navigator.clipboard.writeText(chatPrompt(P.name, txt)); toast('Prompt copied. Paste it into any AI chat you use, then paste its JSON answer below.'); };
  $('#gJsonApply').onclick = () => { try { S.guideFound = parseModelJson($('#gjson').value).found; renderFound(); } catch (err) { toast('Could not read that JSON: ' + err.message); } };
  $('#gOllama').onclick = async () => {
    const txt = $('#gtext').value; if (!txt.trim()) return toast('Paste the guidelines text first.');
    const gres = $('#gres'); gres.innerHTML = '<p class="muted">Asking your local model… this can take a minute on a laptop.</p>';
    try {
      let model = S.settings.ollamaModel;
      if (!model) { const ms = await ollamaModels(S.settings.ollamaUrl); if (!ms.length) throw new Error('No models installed. Run: ollama pull qwen3:8b'); model = ms[0]; }
      S.guideFound = (await ollamaExtract({ url: S.settings.ollamaUrl, model, journal: P.name, text: txt })).found; renderFound();
    } catch (err) { gres.innerHTML = `<p><strong>Ollama did not answer.</strong> ${esc(err.message)}</p><p class="muted">Start Ollama and allow this page to reach it: set <code>OLLAMA_ORIGINS=${esc(location.origin)}</code> before starting it. See Settings. The rule finder and the copy-prompt option work without it.</p>`; }
  };
  if (S.guideFound) renderFound();
}
function markUser() { if (S.profile.source) S.profile.source.status = 'user'; S.result = null; }
function renderFound() {
  const el = $('#gres'); const F = S.guideFound || [];
  if (!F.length) { el.innerHTML = '<p class="muted">No rules recognised in this text. Set the limits by hand above, or use the AI options.</p>'; return; }
  el.innerHTML = `<h3>${F.length} rule(s) found</h3><table class="t"><thead><tr><th></th><th>Setting</th><th>Value</th><th>From the text</th></tr></thead><tbody>
    ${F.map((f, i) => `<tr><td><input type="checkbox" data-f="${i}" ${f.path === 'referenceStyleHint' ? 'disabled' : 'checked'} aria-label="apply"></td><td><code>${esc(f.path)}</code></td><td>${esc(typeof f.value === 'object' ? JSON.stringify(f.value) : f.value)}</td><td class="evidence">${esc(f.evidence)}</td></tr>`).join('')}
    </tbody></table><button class="btn" id="gApply" style="margin-top:10px">Apply selected rules</button>`;
  $('#gApply').onclick = () => {
    const acc = new Set(); el.querySelectorAll('[data-f]').forEach((c) => { if (c.checked) { const f = F[Number(c.dataset.f)]; acc.add(f.path + '=' + JSON.stringify(f.value)); } });
    const src = S.profile.source;
    S.profile = applyFound(S.profile, F, acc);
    S.profile.source = { ...src, status: 'user', note: (src.note || '') + ' Updated from pasted author guidelines on ' + new Date().toISOString().slice(0, 10) + '.' };
    S.guideFound = null; renderProfile(); toast('Rules applied to the profile.');
  };
}

// ---------- step 3: structure ----------
function viewStructure(m) {
  if (!S.st) { m.innerHTML = '<h1>Structure</h1><p class="empty">Load a manuscript first.</p><button class="btn" data-step="1">Load a manuscript</button>'; return; }
  const B = S.st.blocks;
  m.innerHTML = `
    <h1>Structure</h1>
    <p class="lede">Each paragraph has a role. Headings, captions and the reference list drive the formatting, so correct any wrong label here.</p>
    <div class="row" style="margin:10px 0"><label class="check"><input type="checkbox" id="showall"> Show empty paragraphs and table cells</label></div>
    <div class="scroll"><table class="t struct" id="struct"><thead><tr><th>#</th><th>Role</th><th>Level</th><th>Text</th></tr></thead><tbody>
    ${B.map((b) => `<tr class="r-${b.role}"><td class="num">${b.i + 1}</td><td><select data-i="${b.i}" aria-label="Role of paragraph ${b.i + 1}">${ROLES.map((r) => `<option value="${r}" ${r === b.role ? 'selected' : ''}>${ROLE_LABEL[r]}</option>`).join('')}</select></td>
      <td>${b.role === 'heading' ? `<select data-lvl="${b.i}" aria-label="Heading level">${[1, 2, 3, 4].map((l) => `<option ${l === b.level ? 'selected' : ''}>${l}</option>`).join('')}</select>` : ''}</td>
      <td class="txt">${esc(b.trimmed.slice(0, 160)) || (b.nImg ? '<span class="muted">[image]</span>' : b.nEq ? '<span class="muted">[equation]</span>' : '')}</td></tr>`).join('')}
    </tbody></table></div>
    <div class="row" style="margin-top:14px"><button class="btn" data-step="4">Next: references</button></div>`;
  $('#showall').onchange = (e) => $('#struct').classList.toggle('showall', e.target.checked);
  $('#struct').addEventListener('change', (e) => {
    const t = e.target;
    if (t.dataset.i) { const i = Number(t.dataset.i); S.roleOv[i] = { role: t.value, level: t.value === 'heading' ? 1 : 0 }; }
    if (t.dataset.lvl) { const i = Number(t.dataset.lvl); S.roleOv[i] = { role: 'heading', level: Number(t.value) }; }
    S.result = null;
    reopen().then(() => { const y = window.scrollY; render(); window.scrollTo(0, y); });
  });
}
async function reopen() { S.st = applyOverrides(await openManuscript(S.file.buf.slice(0))); }

// ---------- step 4: references ----------
function viewReferences(m) {
  if (!S.st) { m.innerHTML = '<h1>References</h1><p class="empty">Load a manuscript first.</p><button class="btn" data-step="1">Load a manuscript</button>'; return; }
  const R = S.st.refs, C = S.st.cit;
  const statusOf = (r) => (r.verified ? r.verified.status : 'unchecked');
  m.innerHTML = `
    <h1>References</h1>
    <p class="lede">${R.length} references and ${C.clusters.length} in-text citations found. Checking against Crossref corrects authors, years, volumes and pages, and finds DOIs. Only the reference text is sent. Crossref allows about one search per second without an email (add yours in Settings to go faster), so 30 references take about a minute.</p>
    <div class="row"><button class="btn" id="verify" ${S.verifying ? 'disabled' : ''}>${R.some((r) => r.verified && r.verified.status === 'error') ? 'Retry the ones that failed' : R.some((r) => r.verified) ? 'Check the rest with Crossref' : 'Check all with Crossref'}</button>
      <button class="btn secondary" id="bib">Download BibTeX</button><button class="btn secondary" id="ris">Download RIS</button><button class="btn secondary" id="cslj">Download CSL-JSON</button></div>
    <div class="progress" id="prog" hidden><i></i></div>
    ${C.problems.length ? `<div class="verdict bad"><h3>Citation problems</h3><ul>${C.problems.map((p) => `<li>${esc(p.text)} — ${esc(p.msg)}</li>`).join('')}</ul></div>` : ''}
    ${C.newRefs.length ? `<p>${C.newRefs.length} reference(s) exist only inside Zotero/Mendeley/EndNote citation fields and will be added to the list.</p>` : ''}
    <div class="scroll"><table class="t"><thead><tr><th>#</th><th>Reference as read</th><th>Status</th></tr></thead><tbody>
      ${R.map((r, i) => { const c = refCsl(r); const v = r.verified; return `<tr><td class="num">${i + 1}</td><td>
        <div>${esc((c.author || []).slice(0, 3).map((a) => a.family || a.literal).join(', '))}${(c.author || []).length > 3 ? ' et al.' : ''} (${esc(yearOfItem(c) || 'n.d.')}). ${c.title ? `<em>${esc(c.title)}</em>. ` : '<span class="muted">[no article title]</span> '}${esc(c['container-title'] || c.publisher || '')} ${esc(c.volume || '')}${c.issue ? '(' + esc(c.issue) + ')' : ''}${c.page ? ', ' + esc(c.page) : ''}${c.DOI ? ` · <a href="https://doi.org/${esc(c.DOI)}" target="_blank" rel="noopener">${esc(c.DOI)}</a>` : ''}</div>
        <details><summary class="muted" style="font-weight:400">Original text and fields</summary><p class="muted">${esc(r.raw)}</p><textarea data-edit="${i}">${esc(JSON.stringify(c, null, 1))}</textarea><button class="btn secondary" data-save="${i}">Save fields</button></details>
        ${v && v.issues && v.issues.length ? `<div class="evidence">${esc(v.issues.join('; '))}</div>` : ''}
        ${v && v.status === 'ambiguous' ? `<button class="btn secondary" data-accept="${i}">Use the Crossref match</button>` : ''}
        ${v && /with-changes/.test(v.status) ? `<label class="check"><input type="checkbox" data-keep="${i}" ${v.accept === false ? 'checked' : ''}> Keep my version instead of the Crossref record</label>` : ''}
      </td><td><span class="badge b-${statusOf(r)}">${esc(statusOf(r).replace(/-/g, ' '))}</span></td></tr>`; }).join('')}
    </tbody></table></div>
    <div class="row" style="margin-top:14px"><button class="btn" data-step="5">Next: format and check</button></div>`;
  const items = () => R.map(refCsl).concat(C.newRefs.map((r) => r.csl));
  $('#bib').onclick = () => download(baseName() + '.bib', toBibTeX(items()), 'text/plain');
  $('#ris').onclick = () => download(baseName() + '.ris', toRIS(items()), 'text/plain');
  $('#cslj').onclick = () => download(baseName() + '.json', JSON.stringify(items(), null, 1), 'application/json');
  $('#verify').onclick = verifyAll;
  m.addEventListener('click', (e) => {
    const s = e.target.closest('[data-save]');
    if (s) { const i = Number(s.dataset.save); try { const csl = JSON.parse(m.querySelector(`[data-edit="${i}"]`).value); const r = R[i]; r.verified = { status: 'verified', csl, issues: ['edited by you'], accept: true }; S.refOv[r.raw] = r.verified; S.result = null; reopen().then(render); toast('Reference updated.'); } catch (err) { toast('That is not valid JSON: ' + err.message); } }
    const a = e.target.closest('[data-accept]');
    if (a) { const r = R[Number(a.dataset.accept)]; r.verified = { status: 'matched', csl: r.verified.candidate, issues: ['accepted by you'], accept: true }; S.refOv[r.raw] = r.verified; S.result = null; reopen().then(render); }
  });
  m.addEventListener('change', (e) => { const k = e.target.closest('[data-keep]'); if (k) { const r = R[Number(k.dataset.keep)]; r.verified.accept = !k.checked; S.refOv[r.raw] = r.verified; S.result = null; reopen(); } });
}
async function verifyAll() {
  const R = S.st.refs; if (!R.length) return toast('No references to check.');
  S.verifying = true; $('#verify').disabled = true;
  const prog = $('#prog'); prog.hidden = false; const bar = prog.firstElementChild;
  const cache = { get: (k) => store.get('cr:' + k, null), set: (k, v) => store.set('cr:' + k, v) };
  const cr = createCrossref({ mailto: S.settings.mailto, cache });
  let done = 0, failed = 0;
  const queue = R.map((r, i) => i).filter((i) => !(R[i].verified && /^(verified|matched|ambiguous|not-found|doi-not-found)/.test(R[i].verified.status)));
  if (!queue.length) { S.verifying = false; $('#verify').disabled = false; prog.hidden = true; return toast('Every reference has already been checked.'); }
  const total = queue.length;
  async function worker() { while (queue.length) { const i = queue.shift(); const r = R[i]; const v = await verifyReference(r, cr); if (v.status === 'error') failed++; r.verified = v; S.refOv[r.raw] = v; done++; bar.style.width = (100 * done) / total + '%'; } }
  await worker(); // requests are paced inside the Crossref client to respect its rate limits
  S.verifying = false; S.result = null;
  await reopen(); render();
  toast(failed ? `${failed} reference(s) could not be checked (network). The rest are done.` : 'All references checked.');
}

// ---------- step 5: format ----------
function viewFormat(m) {
  if (!S.st) { m.innerHTML = '<h1>Format and check</h1><p class="empty">Load a manuscript first.</p><button class="btn" data-step="1">Load a manuscript</button>'; return; }
  if (!S.profile) { m.innerHTML = '<h1>Format and check</h1><p class="empty">Choose a journal first.</p><button class="btn" data-step="2">Choose the journal</button>'; return; }
  m.innerHTML = `
    <h1>Format and check</h1>
    <p class="lede">Formats <strong>${esc(S.file.name)}</strong> for <strong>${esc(S.profile.name)}</strong>. You get a new file; the original stays as it is.</p>
    <label class="check" style="margin:6px 0 12px"><input type="checkbox" id="blindOpt" ${S.blindOpt ? 'checked' : ''}> Also make a blind-review version: an anonymised manuscript and a separate title page</label>
    <div class="row"><button class="btn" id="run">Format manuscript</button></div>
    <div id="out"></div>`;
  $('#run').onclick = runFormat;
  $('#blindOpt').onchange = (e) => { S.blindOpt = e.target.checked; };
  if (S.result) renderResult();
}
async function runFormat() {
  const out = $('#out'); out.innerHTML = '<p class="muted">Formatting…</p>'; $('#run').disabled = true;
  try {
    const [styleXml, loc] = await Promise.all([getStyle(S.profile.csl), getLocale()]);
    const st = applyOverrides(await openManuscript(S.file.buf.slice(0)));
    const refItems = st.refs.map((r) => JSON.parse(JSON.stringify(refCsl(r)))).concat(st.cit.newRefs.map((r) => JSON.parse(JSON.stringify(r.csl))));
    const res = await formatManuscript(st, { profile: S.profile, styleXml, localeXml: loc, refItems, blind: !!S.blindOpt });
    S.result = res; S.resultState = st;
    renderResult();
  } catch (e) { console.error(e); out.innerHTML = `<div class="verdict bad"><h3>Formatting stopped</h3><p>${esc(e.message)}</p></div>`; }
  $('#run').disabled = false;
}
function groupEdits(edits) { const g = {}; for (const e of edits) (g[e.reason] = g[e.reason] || []).push(e); return g; }
function renderResult() {
  const R = S.result, I = R.integrity, out = $('#out');
  const checks = R.compliance.checks;
  const fails = checks.filter((c) => c.level === 'fail').length, warns = checks.filter((c) => c.level === 'warn').length;
  const g = groupEdits(R.edits);
  out.innerHTML = `
    <div class="verdict ${I.ok ? '' : 'bad'}">
      <h3>${I.ok ? 'Scientific content intact' : 'Check these paragraphs'}</h3>
      <p>${I.ok ? `Every letter and digit of ${I.checkedChars.toLocaleString()} characters outside the listed edits is unchanged. ${I.counts.equations} equation(s), ${I.counts.images} image(s), ${I.counts.tables} table(s) and ${I.counts.symbols} symbol character(s) are all still in place.` : `The text check found differences that are not in the change list: ${esc(JSON.stringify(I.blockIssues.slice(0, 3)))} ${esc(I.structural.join('; '))}. Please compare these paragraphs with your original before submitting.`}</p>
    </div>
    <div class="row"><button class="btn" id="dlDocx">Download formatted .docx</button><button class="btn secondary" id="dlRep">Download report</button><button class="btn secondary" id="dlBib">References as BibTeX</button></div>
    ${R.blind ? `<h2>Blind-review version</h2>
      <div class="row"><button class="btn" id="dlAnon">Download anonymised manuscript</button><button class="btn secondary" id="dlTitle">Download title page</button></div>
      <p>Moved to the title page: ${R.blind.report.moved.length} paragraph(s) (author list, affiliations, acknowledgements, author contributions, funding, competing interests). ${R.blind.report.metadata.map(esc).join('; ') || 'No identifying file properties found.'}</p>
      ${R.blind.report.flags.length ? `<div class="verdict bad"><h3>Check these before submitting (${R.blind.report.flags.length})</h3><p>These may still identify you. They are not changed automatically, because rewording is your decision.</p><ul>${R.blind.report.flags.slice(0, 60).map((f) => `<li><span class="muted">${f.para ? '¶' + f.para : ''} ${esc(f.kind)}:</span> ${esc(f.text)}</li>`).join('')}</ul></div>` : '<p>No self-referencing wording, author names or institution names found in the remaining text.</p>'}` : ''}
    <h2>Journal requirements</h2>
    <p class="muted">${fails} to fix, ${warns} to review. ManuEase does not write missing sections or cut text for you.</p>
    <ul class="checks">${checks.map((c) => `<li><span><span class="badge b-${c.level}">${c.level === 'pass' ? 'OK' : c.level === 'fail' ? 'Fix' : c.level === 'warn' ? 'Review' : 'Note'}</span></span><span>${esc(c.msg)}</span></li>`).join('')}</ul>
    <h2>What changed</h2>
    <p class="muted">Removed text is struck through, inserted text is underlined.</p>
    ${Object.entries(g).map(([k, list]) => `<details ${list.length < 12 ? 'open' : ''}><summary>${esc(k[0].toUpperCase() + k.slice(1))} (${list.length})</summary><ul class="edits">${list.slice(0, 300).map((e) => `<li><span class="muted">¶${e.block + 1}</span> ${e.from ? `<span class="del">${esc(e.from)}</span>` : ''} <span class="ins">${esc(e.to)}</span></li>`).join('')}</ul></details>`).join('')}
    ${R.recased.length ? `<details><summary>Heading case (${R.recased.length})</summary><ul class="edits">${R.recased.map((e) => `<li><span class="del">${esc(e.from)}</span> <span class="ins">${esc(e.to)}</span></li>`).join('')}</ul></details>` : ''}
    <details open><summary>Layout and styles</summary><ul>${R.log.map((l) => `<li>${esc(l.msg)}</li>`).join('')}</ul></details>`;
  $('#dlDocx').onclick = () => download(`${baseName()} - ${S.profile.name.replace(/[^\w\s-]+/g, '').trim()}.docx`, new Blob([R.bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }));
  $('#dlRep').onclick = () => download(`${baseName()} - ManuEase report.html`, reportHtml(), 'text/html');
  $('#dlBib').onclick = () => download(baseName() + '.bib', toBibTeX(R.orderedItems), 'text/plain');
  if (R.blind) {
    const t = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    $('#dlAnon').onclick = () => download(`${baseName()} - anonymised.docx`, new Blob([R.blind.anon], { type: t }));
    $('#dlTitle').onclick = () => download(`${baseName()} - title page.docx`, new Blob([R.blind.titlePage], { type: t }));
  }
}
function reportHtml() {
  const R = S.result, P = S.profile, I = R.integrity;
  const rows = R.compliance.checks.map((c) => `<tr><td>${c.level}</td><td>${esc(c.msg)}</td></tr>`).join('');
  const edits = R.edits.map((e) => `<tr><td>¶${e.block + 1}</td><td>${esc(e.reason)}</td><td><del>${esc(e.from)}</del></td><td><ins>${esc(e.to)}</ins></td></tr>`).join('');
  const refs = S.resultState.refs.map((r, i) => `<tr><td>${i + 1}</td><td>${esc(r.raw)}</td><td>${esc(r.verified ? r.verified.status : 'not checked')}</td><td>${esc(r.verified && r.verified.issues ? r.verified.issues.join('; ') : '')}</td></tr>`).join('');
  return `<!doctype html><meta charset="utf-8"><title>ManuEase report — ${esc(S.file.name)}</title><style>body{font:14px/1.5 Georgia,serif;max-width:900px;margin:30px auto;padding:0 16px;color:#1B2A3A}table{border-collapse:collapse;width:100%;margin:10px 0}td,th{border-bottom:1px solid #D5DBE1;padding:5px;text-align:left;vertical-align:top}del{color:#B3261E}ins{color:#2F5DA8}h1{font-size:22px}h2{font-size:17px;margin-top:28px}</style>
  <h1>Formatting report</h1><p><b>Manuscript:</b> ${esc(S.file.name)}<br><b>Journal profile:</b> ${esc(P.name)} (${esc((P.source || {}).status || 'user')})<br><b>Citation style:</b> ${esc(R.styleInfo.title)}<br><b>Date:</b> ${new Date().toISOString().slice(0, 16).replace('T', ' ')}</p>
  <h2>Integrity</h2><p>${I.ok ? `Passed: every letter and digit of ${I.checkedChars} characters outside the listed edits is unchanged; ${I.counts.equations} equations, ${I.counts.images} images, ${I.counts.tables} tables, ${I.counts.symbols} symbol characters preserved.` : 'Differences found: ' + esc(JSON.stringify(I))}</p>
  <h2>Journal requirements</h2><table>${rows}</table>
  <h2>Text changes (${R.edits.length})</h2><table><tr><th>Para</th><th>Reason</th><th>Removed</th><th>Inserted</th></tr>${edits}</table>
  <h2>Layout</h2><ul>${R.log.map((l) => `<li>${esc(l.msg)}</li>`).join('')}</ul>
  <h2>References as found</h2><table><tr><th>#</th><th>Original text</th><th>Crossref</th><th>Corrections</th></tr>${refs}</table>`;
}

// ---------- settings ----------
function viewSettings(m) {
  const s = S.settings;
  m.innerHTML = `
    <h1>Settings</h1>
    <div class="sheet"><h2 style="margin-top:0">Crossref</h2>
      <p>Crossref is free. Adding your email puts your checks in Crossref's faster “polite” pool. It is sent only to Crossref.</p>
      <label class="f">Email (optional)<input type="email" id="mailto" value="${esc(s.mailto)}"></label></div>
    <div class="sheet"><h2 style="margin-top:0">Local AI (optional)</h2>
      <p>ManuEase does all formatting without AI. A local model only helps read long author-guideline pages. It runs on your own computer through <a href="https://ollama.com" target="_blank" rel="noopener">Ollama</a>, so there is no cost per use.</p>
      <p>Allow this page to talk to Ollama by starting it with <code>OLLAMA_ORIGINS=${esc(location.origin)}</code>. On Windows: set it under System → Environment Variables, then restart Ollama.</p>
      <div class="grid2"><label class="f">Ollama address<input type="url" id="ourl" value="${esc(s.ollamaUrl)}"></label><label class="f">Model (blank = first installed)<input type="text" id="omodel" value="${esc(s.ollamaModel)}" placeholder="qwen3:8b"></label></div>
      <div class="row" style="margin-top:10px"><button class="btn secondary" id="otest">Test connection</button><span id="ores" class="muted"></span></div></div>
    <div class="sheet"><h2 style="margin-top:0">Stored data</h2><p>Saved profiles, downloaded citation styles and Crossref answers are kept in this browser only.</p><button class="btn secondary" id="clear">Clear stored data</button></div>`;
  const save = () => { s.mailto = $('#mailto').value.trim(); s.ollamaUrl = $('#ourl').value.trim(); s.ollamaModel = $('#omodel').value.trim(); store.set('settings', s); };
  m.addEventListener('change', save);
  $('#otest').onclick = async () => { save(); try { const ms = await ollamaModels(s.ollamaUrl); $('#ores').textContent = ms.length ? 'Connected. Models: ' + ms.join(', ') : 'Connected, but no models installed. Run: ollama pull qwen3:8b'; } catch (e) { $('#ores').textContent = 'No answer: ' + e.message + '. Is Ollama running with OLLAMA_ORIGINS set?'; } };
  $('#clear').onclick = () => { for (const k of Object.keys(localStorage)) if (k.startsWith('manuease:')) localStorage.removeItem(k); S.library = []; toast('Stored data cleared.'); };
}

render();
void FAMILIES;
