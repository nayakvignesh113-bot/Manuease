// Reference parsing (plain text and reference-manager fields) and Crossref verification.

export const DOI_RE = /\b(10\.\d{4,9}\/[^\s"<>]+)/i;
const LABEL_RE = /^\s*(\[\s*\d+\s*\]|\(\s*\d+\s*\)|\d+\s*[.)]|\d+\t|\d+\s{2,})\s*/;
const NAME = "[\\p{Lu}][\\p{L}'’\\-]+(?:[ -](?:van|von|der|de|da|del|la|le|di|du|dos|ter|ten|Mc|O['’])?[\\p{Lu}]?[\\p{L}'’\\-]+)*";
const INITS = "(?:[\\p{Lu}]\\.?(?:\\s?-?[\\p{Lu}]\\.?){0,3})";
const RE_INIT_SUR = new RegExp(`^${INITS}\\s*${NAME}$`, 'u');              // A.B. Smith
const RE_SUR_INIT = new RegExp(`^${NAME},?\\s+${INITS}$`, 'u');            // Smith, A.B. / Smith AB
const RE_SUR_FULL = new RegExp(`^${NAME},\\s+[\\p{Lu}][\\p{L}'’\\-]+(\\s${INITS})?$`, 'u'); // Smith, John A.

export function cleanDoi(d) { return d ? d.replace(/[.,;)\]]+$/, '').replace(/^https?:\/\/(dx\.)?doi\.org\//i, '').toLowerCase() : null; }

export function normTitle(s) { return (s || '').toLowerCase().normalize('NFKD').replace(/<[^>]+>/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); }
export function similarity(a, b) {
  const A = normTitle(a).split(' ').filter((w) => w.length > 2), B = normTitle(b).split(' ').filter((w) => w.length > 2);
  if (!A.length || !B.length) return 0;
  const sb = new Set(B); let hit = 0; for (const w of A) if (sb.has(w)) hit++;
  return (2 * hit) / (A.length + B.length);
}

function parseName(s) {
  s = s.trim().replace(/^(and|&)\s+/i, '').replace(/[,.;]\s*$/, (m) => (m.includes('.') ? '.' : ''));
  if (!s) return null;
  if (/^et\.? al\.?$/i.test(s) || /^others$/i.test(s)) return { literal: 'et al.' };
  let m;
  if (RE_SUR_INIT.test(s)) { m = s.match(new RegExp(`^(${NAME}),?\\s+(${INITS})$`, 'u')); if (m) return { family: m[1], given: dotInitials(m[2]) }; }
  if (RE_INIT_SUR.test(s)) { m = s.match(new RegExp(`^(${INITS})\\s*(${NAME})$`, 'u')); if (m) return { family: m[2], given: dotInitials(m[1]) }; }
  if (RE_SUR_FULL.test(s)) { const [f, g] = s.split(/,\s+/); return { family: f, given: g }; }
  const parts = s.split(/\s+/);
  if (parts.length >= 2 && parts.length <= 4 && parts.every((p) => /^[\p{Lu}]/u.test(p))) return { family: parts[parts.length - 1], given: parts.slice(0, -1).join(' ') };
  return null;
}
function dotInitials(s) {
  s = s.replace(/\s+/g, '');
  if (/^[\p{Lu}]+$/u.test(s)) return s.split('').join('.') + '.';
  return s.replace(/([\p{Lu}])(?=[\p{Lu}-]|$)/gu, '$1.').replace(/\.\./g, '.').replace(/\.(?=[\p{Lu}])/gu, '. ').trim();
}

function splitAuthors(seg) {
  seg = seg.trim().replace(/[,.;:]\s*$/, '');
  let parts;
  if (seg.includes(';')) parts = seg.split(/\s*;\s*/);
  else {
    seg = seg.replace(/,?\s+(and|&)\s+/g, ', ');
    const raw = seg.split(/\s*,\s*/);
    parts = [];
    // "Smith, A., Jones, B." -> join surname + initials pairs
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i], b = raw[i + 1];
      if (b && new RegExp(`^${NAME}$`, 'u').test(a) && new RegExp(`^${INITS}$`, 'u').test(b)) { parts.push(a + ', ' + b); i++; }
      else parts.push(a);
    }
  }
  const names = parts.map(parseName);
  return names;
}

function yearOf(s) {
  const maxY = new Date().getFullYear() + 1;
  for (const re of [/\((\d{4})([a-z]?)\)/g, /[,.]\s*(\d{4})([a-z]?)\s*[.,;]/g, /\b(\d{4})([a-z]?)\b/g]) {
    for (const yp of s.matchAll(re)) {
      const y = Number(yp[1]);
      if (y >= 1800 && y <= maxY) return { year: y, suffix: yp[2] || '', index: yp.index, match: yp[0] };
    }
  }
  return null;
}

/** Heuristic parse of a formatted reference string into CSL-JSON. */
export function parseReference(raw0) {
  const raw = raw0.replace(/\s+/g, ' ').trim();
  const labelM = raw.match(LABEL_RE);
  const label = labelM ? labelM[1].replace(/[^\d]/g, '') : null;
  let s = labelM ? raw.slice(labelM[0].length) : raw;
  const out = { type: 'article-journal' };
  const notes = [];
  const doiM = s.match(DOI_RE);
  if (doiM) { out.DOI = cleanDoi(doiM[1]); }
  s = s.replace(/\s*(https?:\/\/(dx\.)?doi\.org\/\S+|doi:\s*\S+|DOI:?\s*10\.\S+|https?:\/\/\S+)\s*\.?/gi, ' ').replace(/\s+/g, ' ').trim();
  const y = yearOf(s);
  if (y) { out.issued = { 'date-parts': [[y.year]] }; if (y.suffix) out['year-suffix'] = y.suffix; }
  let authorsSeg = '', rest = s;
  const q = s.match(/[“"](.+?)[,.]?[”"]/);
  if (q) { authorsSeg = s.slice(0, q.index); out.title = q[1].replace(/[,.]$/, ''); rest = s.slice(q.index + q[0].length); }
  else if (y && y.match.startsWith('(') && y.index < s.length * 0.5) { authorsSeg = s.slice(0, y.index); rest = s.slice(y.index + y.match.length).replace(/^[\s.,:]+/, ''); }
  else if (y && /^[,.]\s*\d{4}[a-z]?\s*\./.test(y.match) && y.index < s.length * 0.5) { authorsSeg = s.slice(0, y.index); rest = s.slice(y.index + y.match.length).replace(/^[\s.,:]+/, ''); }
  else {
    // Vancouver / MDPI: authors up to first ". " that follows an initial
    const vm = s.match(new RegExp(`^(.*?${INITS})\\.?\\s(?=[\\p{Lu}\\d])`, 'u'));
    const chunks = s.split(/,\s+/);
    // Elsevier numeric: leading comma chunks that look like names
    let k = 0; const names = [];
    while (k < chunks.length) {
      const c = chunks[k].replace(/^(and|&)\s+/, '');
      const sub = c.split(/\s+(?:and|&)\s+/);
      if (sub.every((x) => RE_INIT_SUR.test(x.trim()) || /^et al\.?$/.test(x.trim()))) { names.push(...sub); k++; } else break;
    }
    if (names.length) { authorsSeg = names.join(', '); rest = chunks.slice(k).join(', '); }
    else if (vm && vm[1].length < s.length * 0.6) { authorsSeg = vm[1]; rest = s.slice(vm[0].length); }
  }
  const authors = authorsSeg ? splitAuthors(authorsSeg) : [];
  if (authors.length && authors.every(Boolean)) out.author = authors.filter((a) => !a.literal);
  else if (authorsSeg) { notes.push('authors not parsed'); }
  if (authors.some((a) => a && a.literal)) out._etal = true;
  // title + container from rest
  rest = rest.replace(/^\s*[.,:]\s*/, '');
  if (!out.title) {
    const tm = rest.match(/^(.+?)(?:\.\s+|,\s+(?=[\p{Lu}][\p{L}.]*(?:\s[\p{Lu}&][\p{L}.]*)*\s+\d))/u);
    if (tm) { out.title = tm[1].trim(); rest = rest.slice(tm[0].length); }
  }
  rest = rest.replace(/^\s*(in:?\s+)/i, (m) => { out.type = 'chapter'; return ''; });
  // volume / issue / pages
  let m;
  if ((m = rest.match(/vol\.?\s*(\d+)/i))) out.volume = m[1];
  if ((m = rest.match(/no\.?\s*(\d+)/i))) out.issue = m[1];
  if ((m = rest.match(/pp?\.?\s*(\d+)\s*[-–—]+\s*(\d+)/i)) || (m = rest.match(/[,:]\s*(\d+)\s*[-–—]+\s*(\d+)/)) || (m = rest.match(/\b(\d+)\s*[-–—]+\s*(\d+)\b/))) out.page = `${m[1]}–${m[2]}`;
  else if ((m = rest.match(/(?:Article\s*(?:No\.?|number)?\s*|,\s*)(\d{5,7}|e\d+)\s*\.?\s*$/i))) out.page = m[1];
  if ((m = rest.match(/^(.*?\p{L}\.?)\s+(\d{4})[a-z]?,\s*(\d+)(?:\s*\((\d+)\))?,\s*([\dA-Za-z]+(?:\s*[-–]\s*\d+)?)\s*\.?\s*$/u))) { // MDPI/ACS: Journal 2022, 12 (3), 1450
    out['container-title'] = m[1].replace(/,$/, ''); out.volume = m[3]; if (m[4]) out.issue = m[4]; out.page = m[5].replace(/\s*-\s*/, '–');
  }
  if (!out.volume && ((m = rest.match(/(?:^|[\s,])(\d{1,4})\s*\((\d{1,3}(?:[-–]\d{1,3})?|[A-Za-z]+)\)/)))) { out.volume = m[1]; out.issue = m[2]; }
  if (!out.volume && ((m = rest.match(/(?:^|\s|,)(\d{1,4})\s*(?:\(\d{4}\)|:|,)/)))) out.volume = m[1];
  let cont = rest.split(/\s*(?:,\s*)?(?:vol\.|\d{1,4}\s*[(:,]|\d{4},|\(\d{4}\)|\d{1,4}\s*$)/)[0].replace(/,\s*$/, '').trim();
  if (/\.$/.test(cont) && !/\b[\p{Lu}][\p{L}]{0,8}\.$/u.test(cont)) cont = cont.slice(0, -1);
  if (!out['container-title'] && cont && cont.length < 140 && !/^\d/.test(cont)) out['container-title'] = cont;
  if (/proceedings|conference|symposium|congress|workshop/i.test(rest)) out.type = 'paper-conference';
  else if (/\b(press|publishers?|springer|wiley|elsevier|crc|mcgraw|pearson|butterworth|academic|edn|edition)\b/i.test(rest) && !out.volume) {
    out.type = out.type === 'chapter' ? 'chapter' : 'book';
    const pm = rest.match(/((?:[A-Z][\w&.\-]*\s)*?(?:Press|Publishers?|Springer|Wiley|Elsevier|CRC|McGraw[- ]Hill|Pearson|Butterworth[- ]Heinemann|Academic Press)[\w ]*)(?:,\s*([A-Z][\w ]+))?/);
    if (pm) { out.publisher = pm[1].trim(); if (pm[2]) out['publisher-place'] = pm[2].trim(); if (out.type === 'book') delete out['container-title']; }
    const ed = (out.title || '').match(/,\s*(\d+)(?:st|nd|rd|th)\s+edn?\.?|,\s*(\d+)(?:st|nd|rd|th)\s+edition/i);
    if (ed) { out.edition = ed[1] || ed[2]; out.title = out.title.slice(0, ed.index); }
  }
  else if (/thesis|dissertation/i.test(rest)) out.type = 'thesis';
  else if (/patent/i.test(rest)) out.type = 'patent';
  else if (/https?:|accessed|retrieved/i.test(raw) && !out.volume) out.type = 'webpage';
  const fields = ['author', 'title', 'container-title', 'issued', 'volume', 'page'].filter((f) => out[f]).length;
  return { raw, label, csl: out, confidence: fields / 6 + (out.DOI ? 0.2 : 0), notes };
}

/** Reference-manager citation fields → CSL items. Supports Zotero, Mendeley (CSL_CITATION JSON) and EndNote (EN.CITE XML). */
export function parseFieldInstr(instr) {
  const z = instr.match(/ADDIN\s+(ZOTERO_ITEM\s+)?CSL_CITATION\s+(\{[\s\S]*\})\s*$/);
  if (z) {
    try {
      const j = JSON.parse(z[2]);
      return { source: z[1] ? 'zotero' : 'mendeley', items: (j.citationItems || []).map((ci) => ({ ...(ci.itemData || {}), _uri: (ci.uris || ci.uri || [])[0] || null, _locator: ci.locator || null, _label: ci.label || null, _prefix: ci.prefix || null, _suffix: ci.suffix || null, _suppressAuthor: !!ci['suppress-author'] })), formatted: j.properties && j.properties.formattedCitation };
    } catch (e) { return { source: 'csl-broken', items: [], error: String(e) }; }
  }
  if (/ADDIN\s+EN\.CITE/.test(instr)) {
    const recs = [...instr.matchAll(/<record>([\s\S]*?)<\/record>/g)].map((m) => endnoteRecord(m[1]));
    return { source: 'endnote', items: recs };
  }
  return null;
}
function tag(x, t) { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? m[1].replace(/<[^>]+>/g, '').trim() : null; }
function endnoteRecord(x) {
  const authors = [...x.matchAll(/<author>([\s\S]*?)<\/author>/g)].map((m) => m[1].replace(/<[^>]+>/g, '').trim()).map((a) => { const [f, g] = a.split(/,\s*/); return { family: f, given: g || '' }; });
  const it = { type: 'article-journal', author: authors, title: tag(x, 'title'), 'container-title': tag(x, 'secondary-title') || tag(x, 'full-title'), volume: tag(x, 'volume'), issue: tag(x, 'number'), page: tag(x, 'pages') };
  const y = tag(x, 'year'); if (y) it.issued = { 'date-parts': [[Number(y)]] };
  const d = tag(x, 'electronic-resource-num'); if (d) it.DOI = cleanDoi(d);
  return it;
}

// ---------------- Crossref ----------------
const CR_TYPES = { 'journal-article': 'article-journal', 'proceedings-article': 'paper-conference', 'book-chapter': 'chapter', book: 'book', 'edited-book': 'book', monograph: 'book', 'reference-entry': 'entry', 'posted-content': 'article', dissertation: 'thesis', report: 'report', standard: 'standard', dataset: 'dataset' };
export function crossrefToCsl(w) {
  const it = { type: CR_TYPES[w.type] || 'article-journal' };
  if (w.title && w.title[0]) it.title = w.title[0].replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim();
  if (w.author) it.author = w.author.map((a) => (a.family ? { family: a.family, given: a.given || '' } : { literal: a.name || '' }));
  if (w.editor) it.editor = w.editor.map((a) => ({ family: a.family, given: a.given || '' }));
  if (w['container-title'] && w['container-title'][0]) it['container-title'] = w['container-title'][0];
  if (w['short-container-title'] && w['short-container-title'][0]) it['container-title-short'] = w['short-container-title'][0];
  const dp = (w['published-print'] || w.issued || w['published-online'] || w.created || {})['date-parts'];
  if (dp && dp[0] && dp[0][0]) it.issued = { 'date-parts': [[dp[0][0]]] };
  for (const k of ['volume', 'issue', 'page', 'publisher', 'ISBN']) if (w[k]) it[k] = Array.isArray(w[k]) ? w[k][0] : w[k];
  if (!it.page && w['article-number']) it.page = w['article-number'];
  if (w['publisher-location']) it['publisher-place'] = w['publisher-location'];
  if (w.DOI) it.DOI = w.DOI.toLowerCase();
  if (it.page) it.page = String(it.page).replace(/-/g, '–');
  return it;
}

export function createCrossref({ fetchImpl, mailto, cache }) {
  const f = fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
  const q = (u) => u + (mailto ? (u.includes('?') ? '&' : '?') + 'mailto=' + encodeURIComponent(mailto) : '');
  async function getJson(url) {
    if (cache && cache.get(url)) return cache.get(url);
    const r = await f(q(url), { headers: { Accept: 'application/json' } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('Crossref HTTP ' + r.status);
    const j = await r.json();
    if (cache) cache.set(url, j);
    return j;
  }
  return {
    async byDoi(doi) { const j = await getJson('https://api.crossref.org/works/' + encodeURIComponent(doi)); return j ? j.message : null; },
    async search(text, rows = 3) { const j = await getJson('https://api.crossref.org/works?rows=' + rows + '&select=DOI,title,author,container-title,short-container-title,issued,published-print,published-online,volume,issue,page,type,publisher,article-number,score&query.bibliographic=' + encodeURIComponent(text.slice(0, 500))); return j ? j.message.items || [] : []; },
  };
}

function firstFamily(it) { const a = (it.author || [])[0]; return a ? normTitle(a.family || a.literal || '') : ''; }
function yearOfItem(it) { return it.issued && it.issued['date-parts'] && it.issued['date-parts'][0] ? Number(it.issued['date-parts'][0][0]) : null; }

/** Compare parsed vs Crossref; return list of discrepancies the author should know about. */
export function compareItems(parsed, cr) {
  const d = [];
  const py = yearOfItem(parsed), cy = yearOfItem(cr);
  if (py && cy && py !== cy) d.push(`year ${py} → ${cy}`);
  if (parsed.volume && cr.volume && String(parsed.volume) !== String(cr.volume)) d.push(`volume ${parsed.volume} → ${cr.volume}`);
  if (parsed.page && cr.page) { const a = String(parsed.page).split(/[–-]/)[0], b = String(cr.page).split(/[–-]/)[0]; if (a !== b) d.push(`pages ${parsed.page} → ${cr.page}`); }
  if (parsed.title && cr.title && similarity(parsed.title, cr.title) < 0.75) d.push('title differs');
  const pf = firstFamily(parsed), cf = firstFamily(cr);
  if (pf && cf && pf !== cf && !cf.includes(pf) && !pf.includes(cf)) d.push(`first author ${parsed.author[0].family} → ${cr.author[0].family || cr.author[0].literal}`);
  return d;
}

/** Verify one reference. Returns {status, csl, crossref, issues}. status: verified | matched | ambiguous | not-found | error */
export async function verifyReference(ref, cr) {
  const p = ref.csl;
  try {
    if (p.DOI) {
      const w = await cr.byDoi(p.DOI);
      if (w) {
        const c = crossrefToCsl(w);
        const issues = compareItems(p, c);
        return { status: issues.length ? 'verified-with-changes' : 'verified', csl: c, issues, via: 'doi' };
      }
      return { status: 'doi-not-found', csl: p, issues: [`DOI ${p.DOI} not registered with Crossref`], via: 'doi' };
    }
    const q = ref.raw.replace(LABEL_RE, '');
    const items = await cr.search(q, 3);
    let best = null, bestScore = 0;
    for (const w of items) {
      const c = crossrefToCsl(w);
      let s = 0;
      if (p.title && c.title) s += similarity(p.title, c.title) * 2; else s += similarity(q, (c.title || '') + ' ' + (c['container-title'] || '')) * 1.5;
      const py = yearOfItem(p), cy = yearOfItem(c);
      if (py && cy) s += py === cy ? 0.5 : -0.5;
      const pf = firstFamily(p), cf = firstFamily(c);
      if (pf && cf) s += pf === cf ? 0.5 : -0.3;
      if (p.volume && c.volume) s += String(p.volume) === String(c.volume) ? 0.3 : -0.2;
      if (s > bestScore) { bestScore = s; best = c; }
    }
    if (best && bestScore >= 2.2) { const issues = compareItems(p, best); return { status: issues.length ? 'matched-with-changes' : 'matched', csl: best, issues, via: 'search', score: bestScore }; }
    if (best && bestScore >= 1.4) return { status: 'ambiguous', csl: p, candidate: best, issues: ['possible match: ' + (best.title || '') + ' (' + (best.DOI || '') + ')'], via: 'search', score: bestScore };
    return { status: 'not-found', csl: p, issues: [], via: 'search' };
  } catch (e) { return { status: 'error', csl: p, issues: [String(e.message || e)] }; }
}

// ---------------- Exports ----------------
export function toBibTeX(items) {
  return items.map((it, i) => {
    const a = it.author || [];
    const key = ((a[0] && (a[0].family || a[0].literal)) || 'ref').replace(/[^A-Za-z]/g, '') + (yearOfItem(it) || '') + '_' + (i + 1);
    const type = { 'article-journal': 'article', book: 'book', chapter: 'incollection', 'paper-conference': 'inproceedings', thesis: 'phdthesis', report: 'techreport' }[it.type] || 'misc';
    const f = [];
    const esc = (s) => String(s).replace(/[{}]/g, '');
    if (a.length) f.push(`  author = {${a.map((x) => x.literal ? x.literal : `${x.family}, ${x.given || ''}`).join(' and ')}}`);
    if (it.title) f.push(`  title = {{${esc(it.title)}}}`);
    if (it['container-title']) f.push(`  ${type === 'article' ? 'journal' : 'booktitle'} = {${esc(it['container-title'])}}`);
    if (yearOfItem(it)) f.push(`  year = {${yearOfItem(it)}}`);
    for (const k of ['volume', 'issue', 'page', 'publisher', 'DOI']) if (it[k]) f.push(`  ${k === 'issue' ? 'number' : k === 'page' ? 'pages' : k.toLowerCase()} = {${esc(String(it[k]).replace('–', '--'))}}`);
    return `@${type}{${key},\n${f.join(',\n')}\n}`;
  }).join('\n\n');
}
export function toRIS(items) {
  return items.map((it) => {
    const t = { 'article-journal': 'JOUR', book: 'BOOK', chapter: 'CHAP', 'paper-conference': 'CONF', thesis: 'THES', report: 'RPRT' }[it.type] || 'GEN';
    const L = [`TY  - ${t}`];
    for (const a of it.author || []) L.push(`AU  - ${a.literal || `${a.family}, ${a.given || ''}`}`);
    if (it.title) L.push(`TI  - ${it.title}`);
    if (it['container-title']) L.push(`T2  - ${it['container-title']}`);
    if (yearOfItem(it)) L.push(`PY  - ${yearOfItem(it)}`);
    if (it.volume) L.push(`VL  - ${it.volume}`);
    if (it.issue) L.push(`IS  - ${it.issue}`);
    if (it.page) { const [sp, ep] = String(it.page).split(/[–-]/); L.push(`SP  - ${sp}`); if (ep) L.push(`EP  - ${ep}`); }
    if (it.DOI) L.push(`DO  - ${it.DOI}`);
    L.push('ER  - ');
    return L.join('\n');
  }).join('\n\n');
}
export { yearOfItem, firstFamily };
