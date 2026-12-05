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
    // Chicago/MLA: first author inverted ("Surname, Given Names"), the rest in natural order ("Given Surname")
    const GIVEN = new RegExp(`^[\\p{Lu}][\\p{L}'’-]+(?:\\s+(?:[\\p{Lu}][\\p{L}'’-]+|[\\p{Lu}]\\.?))*$`, 'u');
    if (raw.length >= 2 && /^[\p{Lu}][\p{L}'’-]+$/u.test(raw[0]) && !new RegExp(`^${INITS}$`, 'u').test(raw[1]) && GIVEN.test(raw[1]) && /^[\p{Lu}][\p{Ll}]{2,}/u.test(raw[1])) {
      const rest = raw.slice(2).map((x) => parseName(x));
      if (rest.every(Boolean)) return [{ family: raw[0], given: raw[1] }, ...rest];
    }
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

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export function parseDate(t) {
  let m = t.match(/([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})/); if (m && MONTHS[m[1].toLowerCase()]) return [Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2])];
  m = t.match(/(\d{1,2})\s+([A-Za-z]{3})[a-z]*\.?\s+(\d{4})/); if (m && MONTHS[m[2].toLowerCase()]) return [Number(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1])];
  m = t.match(/(\d{4})-(\d{2})-(\d{2})/); if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
  return null;
}

// Physics/IOP/AIP forms with no article title:
//   A. Name, B. Name and C. Name 2015 J. Magnes. Alloys 3 23–28      (IOP, initials first or last)
//   A. Name, B. Name, and C. Name, J. Magnes. Alloys 3, 23 (2015).    (AIP/APS)
const JOURNAL = "([\\p{Lu}][\\p{L}&'’-]*\\.?:?(?:\\s+(?:[\\p{L}&(][\\p{L}&()'’-]*\\.?:?))*)";
const RE_IOP = new RegExp(`^(.+?),?\\s+\\(?((?:19|20)\\d{2})[a-z]?\\)?[.,]?\\s+${JOURNAL}\\s+(?:(\\d+)(?:\\s*\\((\\d+)\\)|\\s+(\\d{1,3})(?=\\s+[A-Za-z]?\\d))?[,:]?\\s+)?([A-Za-z]?\\d+(?:\\s*[-–]\\s*\\d+)?)\\s*\\.?$`, 'u');
const RE_AIP = new RegExp(`^(.+?),\\s+${JOURNAL}\\s+(\\d+)(?:\\s*\\((\\d+)\\))?,\\s+([A-Za-z]?\\d+(?:\\s*[-–]\\s*\\d+)?)\\s+\\(((?:19|20)\\d{2})\\)\\s*\\.?$`, 'u');
function authorsOk(seg) {
  if (/[“"]/.test(seg)) return null;
  const a = splitAuthors(seg);
  if (!a.length || !a.every(Boolean)) return null;
  const real = a.filter((x) => !x.literal);
  return real.length ? real : null;
}
function parseTitleless(s, base) {
  const t = s.replace(/\s+/g, ' ').trim();
  let m = t.match(RE_IOP), out = null;
  if (m) {
    // the journal must not swallow an author list or a sentence
    const au = authorsOk(m[1]);
    if (au && m[3].split(/\s+/).length <= 8 && !/\b(and|et al)\b/.test(m[3].split(/\s+/)[0])) {
      out = { ...base, type: 'article-journal', author: au, 'container-title': m[3].trim(), issued: { 'date-parts': [[Number(m[2])]] } };
      if (m[4]) out.volume = m[4]; if (m[5] || m[6]) out.issue = m[5] || m[6];
      out.page = m[7].replace(/\s*[-–]\s*/, '–');
    }
  }
  if (!out && (m = t.match(RE_AIP))) {
    const au = authorsOk(m[1]);
    if (au && m[2].split(/\s+/).length <= 8) {
      out = { ...base, type: 'article-journal', author: au, 'container-title': m[2].trim(), volume: m[3], page: m[5].replace(/\s*[-–]\s*/, '–'), issued: { 'date-parts': [[Number(m[6])]] } };
      if (m[4]) out.issue = m[4];
    }
  }
  if (out) { delete out.title; out._noTitle = true; }
  return out;
}

const STD_CODE = /\b((?:ASTM|ISO|IEC|EN|DIN|BS|JIS|IS|SAE|ASME|AISI|ANSI|API|AWS|IEEE Std\.?)(?:\/(?:IEC|ASTM|ISO))?\s*[A-Z]?\d+[\w.:/-]*(?:[-–]\d+)?)\b/;
const STD_BODIES = /(ASTM International|International Organization for Standardization|Bureau of Indian Standards|British Standards Institution|Deutsches Institut für Normung|American Society of Mechanical Engineers|SAE International|American National Standards Institute|European Committee for Standardization|IEEE)/;
function parseStandard(s, base) {
  const code = s.match(STD_CODE);
  if (!code || !/\b(standard|specification|method|practice|test|guide|code|ISO|ASTM)\b/i.test(s)) return null;
  if (!/^(\[?\d+\]?\s*)?(ASTM|ISO|IEC|EN |DIN|BS |JIS|IS |SAE|ASME|ANSI|API|AWS|IEEE Std|Standard|Bureau|International Organization)/i.test(s) && !/Standard Test Method|Standard Practice|Standard Specification/i.test(s)) return null;
  const out = { type: 'standard', number: code[1].replace(/:$/, '') };
  if (base.issued) out.issued = base.issued;
  if (base.URL) out.URL = base.URL;
  if (base.accessed) out.accessed = base.accessed;
  const body = s.match(STD_BODIES);
  if (body) { out.publisher = body[1]; out.author = [{ literal: body[1] }]; }
  // title: the longest chunk that is not the code, body, place or year
  const chunks = s.replace(code[0], '|').replace(body ? body[0] : '\u0000', '|').split(/\s*[|,.;]\s+|\s*\|\s*/).map((x) => x.replace(/^[\s|,.:;–-]+|[\s|,.:;–-]+$/g, '')).filter((x) => x && !/^\(?\d{4}\)?$/.test(x));
  const t = chunks.filter((x) => x.split(/\s+/).length >= 3).sort((a, b) => b.length - a.length)[0];
  if (t) out.title = t.replace(/\s*—\s*/g, ' — ');
  const place = s.match(/(West Conshohocken(?:, PA)?(?:, USA)?|Geneva(?:, Switzerland)?|New Delhi(?:, India)?|London(?:, UK)?|Berlin(?:, Germany)?|New York(?:, NY)?(?:, USA)?|Warrendale(?:, PA)?)/);
  if (place) out['publisher-place'] = place[1];
  return out;
}
function parseNames(seg) { return splitAuthors(seg).filter(Boolean).filter((a) => !a.literal); }
function stripPlaces(container) {
  // "Proc. X Conf., Phoenix, AZ, USA" -> container + event-place
  const parts = container.split(/,\s+/);
  let k = parts.length;
  while (k > 1 && /^[\p{Lu}][\p{L}. -]{1,30}$/u.test(parts[k - 1]) && !/(conf|proc|symp|congr|workshop|meeting|division|session|vol)/i.test(parts[k - 1]) && parts[k - 1].split(/\s+/).length <= 3) k--;
  return { container: parts.slice(0, k).join(', '), place: parts.slice(k).join(', ') || null };
}
function parseChapterOrConference(rest, base) {
  const r = rest.replace(/^\s*[.,]?\s*/, '');
  if (!/^in:?\s/i.test(r)) return null;
  const body = r.replace(/^in:?\s+/i, '');
  const out = { ...base };
  let m;
  // IEEE chapter: in Book Title (Series, vol. N), A. B. Ed and C. Ed, Eds. Place: Publisher, Year, pp. x–y.
  if ((m = body.match(/^(.+?),\s+((?:(?:[\p{Lu}]\.\s?)+[\p{Lu}][\p{L}'’-]+(?:,\s+|,?\s+and\s+)?)+),\s+Eds?\.\s+([^:]{2,60}):\s*([^,]+),\s*(\d{4})(?:,\s*pp?\.\s*([\d]+\s*[–-]\s*[\d]+))?/u))) {
    out.type = 'chapter';
    let book = m[1].trim();
    const ser = book.match(/\s*\(([^()]+?)(?:,\s*vol\.\s*(\d+))?\)\s*$/);
    if (ser) { out['collection-title'] = ser[1]; if (ser[2]) out['collection-number'] = ser[2]; book = book.slice(0, ser.index); }
    out['container-title'] = book; out.editor = parseNames(m[2]); out['publisher-place'] = m[3].trim(); out.publisher = m[4].trim();
    if (m[6]) out.page = m[6].replace(/\s*[-–]\s*/, '–');
    return out;
  }
  // Elsevier/Harvard chapter: in: Totten, G.E. (Ed.), Book Title. Publisher, Place, pp. x–y.
  if ((m = body.match(/^(.+?)\s*\((?:Eds?|eds?)\.?\),?\s*(.+?)\.\s+([^,]+),\s*([^,]+?),\s*pp?\.\s*(\d+\s*[–-]\s*\d+)/))) {
    out.type = 'chapter'; out.editor = parseNames(m[1]); out['container-title'] = m[2].trim(); out.publisher = m[3].trim(); out['publisher-place'] = m[4].trim(); out.page = m[5].replace(/\s*[-–]\s*/, '–');
    return out;
  }
  // Conference paper: in Proc. ..., Place, Year, pp. x–y   |   In: Proceedings of ..., Place, pp. x–y.
  if (/\b(proc\.?|proceedings|conference|conf\.|symposium|symp\.|congress|congr\.|workshop|meeting|trans\.)/i.test(body)) {
    out.type = 'paper-conference';
    const pg = body.match(/pp?\.\s*(\d+)\s*[–-]\s*(\d+)/);
    if (pg) out.page = `${pg[1]}–${pg[2]}`;
    let c = body.replace(/,?\s*pp?\.\s*\d+\s*[–-]\s*\d+.*$/, '').replace(/,?\s*\(?\d{4}\)?\s*\.?\s*$/, '').replace(/[.,]\s*$/, '');
    const sp = stripPlaces(c);
    out['container-title'] = sp.container; if (sp.place) out['event-place'] = sp.place;
    return out;
  }
  return null;
}
function parseThesis(rest, base) {
  const m = rest.match(/((?:Ph\.?\s?D\.?|Doctoral|M\.?\s?Tech\.?|M\.?\s?S\.?|M\.?\s?E\.?|Master['’]?s?|M\.?\s?Sc\.?|B\.?\s?Tech\.?)\s*(?:thesis|dissertation)|(?:thesis|dissertation)\s*\((?:Ph\.?D|M\.?Tech|Master)[^)]*\))/i);
  if (!m) return null;
  const out = { ...base, type: 'thesis', genre: m[1].replace(/\s+/g, ' ') };
  const after = rest.slice(m.index + m[0].length).replace(/^[\s.,]+/, '').replace(/,?\s*\(?\d{4}\)?\s*\.?\s*$/, '');
  const parts = after.split(/,\s+/).map((x) => x.replace(/\.$/, '').trim()).filter(Boolean).filter((x) => !/^(dept|department|school|faculty)\b/i.test(x));
  if (parts.length) { out.publisher = parts[0]; if (parts.length > 1) out['publisher-place'] = parts.slice(1).join(', '); }
  delete out['container-title'];
  return out;
}

/** Is a parsed reference complete enough to re-render safely? Otherwise its original text is kept. */
export function parseTrusted(csl) {
  if (csl.type === 'standard') return !!(csl.number && csl.title && csl.publisher && csl.issued);
  const hasAuthor = (csl.author || []).length > 0;
  if (!hasAuthor || !csl.title || !csl.issued) return false;
  if (csl.type === 'article-journal') return !!(csl['container-title'] && (csl.volume || csl.page));
  if (csl.type === 'book') return !!csl.publisher && !/\d{4}/.test(csl.title);
  if (csl.type === 'chapter') return !!(csl['container-title'] && csl.publisher && (csl.editor || []).length) && !/[()]/.test(csl['container-title']);
  if (csl.type === 'paper-conference') return !!csl['container-title'] && csl['container-title'].length < 200 && !/\d{4}\s*$/.test(csl['container-title']);
  if (csl.type === 'thesis') return !!(csl.publisher && csl.genre);
  if (csl.type === 'webpage' || csl.type === 'document') return !!(csl.URL && csl.title.length > 3);
  return false; // web pages, software, datasets, theses, conference papers: keep the author's text unless verified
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
  const urlM = s.match(/https?:\/\/(?!(?:dx\.)?doi\.org)[^\s)]+/i);
  if (urlM) out.URL = urlM[0].replace(/[.,;]+$/, '');
  const acc = s.match(/\((?:accessed|retrieved|viewed)(?: on)?:?\s*([^)]+)\)/i) || s.match(/(?:accessed|retrieved)(?: on)?:?\s*([A-Z][a-z]{2,8}\.? \d{1,2},? \d{4}|\d{1,2} [A-Z][a-z]{2,8}\.? \d{4})/);
  if (acc) { const d = parseDate(acc[1]); if (d) out.accessed = { 'date-parts': [d] }; s = s.replace(acc[0], ' '); }
  s = s.replace(/\[(online)\]\.?\s*(available( at)?:?)?/ig, ' ').replace(/\bavailable( at| from)?:\s*/ig, ' ');
  const mk = s.match(/\[(software|computer software|dataset|data set|data)\]/i);
  if (mk) { out.type = /soft/i.test(mk[1]) ? 'software' : 'dataset'; s = s.replace(mk[0], ' '); }
  s = s.replace(/\s*(https?:\/\/(dx\.)?doi\.org\/\S+|doi:\s*\S+|DOI:?\s*10\.\S+|https?:\/\/\S+)\s*\.?/gi, ' ').replace(/\s+/g, ' ').trim();
  const y = yearOf(s);
  if (y) { out.issued = { 'date-parts': [[y.year]] }; if (y.suffix) out['year-suffix'] = y.suffix; }
  const tl = parseTitleless(s, out);
  if (tl) return { raw, label, csl: tl, confidence: 0.7, notes: ['no article title in the original'] };
  const std = parseStandard(s, out);
  if (std) return { raw, label, csl: std, confidence: 0.8, notes };
  let authorsSeg = '', rest = s;
  const q = s.match(/[“"](.+?)[,.]?[”"]/);
  if (q) { authorsSeg = s.slice(0, q.index); out.title = q[1].replace(/[,.]$/, ''); rest = s.slice(q.index + q[0].length); }
  else if (/^[^,]*?(?:\b[\p{Lu}]\.\s?)+[\p{Lu}][\p{L}'’-]+(?:,\s+(?:and\s+)?(?:\b[\p{Lu}]\.\s?)+[\p{Lu}][\p{L}'’-]+)*(?:,?\s+and\s+(?:\b[\p{Lu}]\.\s?)+[\p{Lu}][\p{L}'’-]+)?,\s/u.test(s) && /\b(ed\.|edn|edition)\b|:\s*[\p{Lu}][^,]+,\s*\d{4}/u.test(s)) {
    // IEEE book: A. B. Name and C. Name, Title, 3rd ed. Place: Publisher, 2010.
    const parts = s.split(/,\s+/); let k = 0; const nm = [];
    while (k < parts.length && parts[k].replace(/^and\s+/, '').split(/\s+and\s+/).every((x) => RE_INIT_SUR.test(x.trim()))) { nm.push(parts[k]); k++; }
    if (nm.length) { authorsSeg = nm.join(', '); rest = parts.slice(k).join(', '); const bm = rest.match(/^(.+?)(?:,\s*(\d+)(?:st|nd|rd|th)\s+ed\.?)?\.?\s+([^.:]{2,60}):\s*([^,]+),\s*(\d{4})/u); if (bm) { out.type = 'book'; out.title = bm[1].trim(); if (bm[2]) out.edition = bm[2]; out['publisher-place'] = bm[3].trim(); out.publisher = bm[4].trim(); rest = ''; } }
  }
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
  const segClean = authorsSeg.trim().replace(/[,.;:]\s*$/, '');
  const looksOrg = segClean && !/\b[\p{Lu}]\.|\b[\p{Lu}]{1,3}\b(?=,|$|\s+and)|,\s*[\p{Lu}]{1,3}\b/u.test(segClean) && !/(?:,|\band\b|&).*(?:,|\band\b|&)/.test(segClean) && segClean.split(/\s+/).length <= 8;
  const authors = looksOrg ? [{ literal: segClean }] : authorsSeg ? splitAuthors(authorsSeg) : [];
  if (looksOrg) { out.author = [{ literal: segClean }]; authorsSeg = ''; }
  if (looksOrg) { /* set above */ } else if (authors.length && authors.every(Boolean)) out.author = authors.filter((a) => !a.literal);
  else if (authorsSeg) { notes.push('authors not parsed'); }
  if (!looksOrg && authors.some((a) => a && a.literal)) out._etal = true;
  // title + container from rest
  rest = rest.replace(/^\s*[.,:]\s*/, '');
  const inM = !out.title && rest.match(/^(.+?),\s+(in:?\s.+)$/i);
  if (inM && inM[1].split(/\s+/).length >= 2 && !/\b(vol|pp)\./i.test(inM[1])) { out.title = inM[1].trim(); rest = inM[2]; }
  if (!out.title) {
    const tm = rest.match(/^(.+?)(?:\.\s+|,\s+(?=[\p{Lu}][\p{L}.]*(?:\s[\p{Lu}&][\p{L}.]*)*\s+\d))/u);
    if (tm) { out.title = tm[1].trim(); rest = rest.slice(tm[0].length); }
  }
  const typed = parseChapterOrConference(rest, out) || parseThesis(rest, out);
  if (typed) return { raw, label, csl: typed, confidence: 0.8, notes };
  rest = rest.replace(/^\s*(in:?\s+)/i, (m) => { out.type = 'chapter'; return ''; });
  // volume / issue / pages
  let m;
  if ((m = rest.match(/vol\.?\s*(\d+)/i))) out.volume = m[1];
  if ((m = rest.match(/no\.?\s*(\d+)/i))) out.issue = m[1];
  if ((m = rest.match(/pp?\.?\s*(\d+)\s*[-–—]+\s*(\d+)/i)) || (m = rest.match(/[,:]\s*(\d+)\s*[-–—]+\s*(\d+)/)) || (m = rest.match(/\b(\d+)\s*[-–—]+\s*(\d+)\b/))) out.page = `${m[1]}–${m[2]}`;
  else if ((m = rest.match(/\b(?:art(?:icle)?\.?\s*(?:no\.?|number)?|p\.)\s*(\d+)/i))) out.page = m[1];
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
  else if ((out.URL || /accessed|retrieved/i.test(raw)) && !out.volume && !['software', 'dataset'].includes(out.type)) out.type = /data sheet|datasheet/i.test(raw) ? 'document' : 'webpage';
  if (['webpage', 'document', 'software', 'dataset'].includes(out.type)) { delete out.volume; if (out.page && !/[–-]/.test(out.page)) delete out.page; if (out['container-title'] && /^(material )?data ?sheet|^\[|online/i.test(out['container-title'])) { out.genre = out['container-title']; delete out['container-title']; } }
  const fields = ['author', 'title', 'container-title', 'issued', 'volume', 'page'].filter((f) => out[f]).length;
  return { raw, label, csl: out, confidence: fields / 6 + (out.DOI ? 0.2 : 0), notes };
}

/** Reference-manager citation fields → CSL items. Supports Zotero, Mendeley (CSL_CITATION JSON) and EndNote (EN.CITE XML). */
export function parseFieldInstr(instr) {
  const z = instr.match(/(ZOTERO_ITEM\s+)?CSL_CITATION\s*(\{[\s\S]*\})\s*$/); // tolerant: some files carry damaged ADDIN prefixes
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

// Crossref limits (Dec 2025+): public pool 1 query/s and 1 concurrent request; polite pool (mailto) 3/s, 3 concurrent.
// Exceeding them returns 429, which browsers report as "Failed to fetch". Stay well under and retry with backoff.
export function createCrossref({ fetchImpl, mailto, cache }) {
  const f = fetchImpl || (typeof fetch !== 'undefined' ? fetch.bind(globalThis) : null);
  const q = (u) => u + (mailto && u.includes('crossref.org') ? (u.includes('?') ? '&' : '?') + 'mailto=' + encodeURIComponent(mailto) : '');
  const gap = { query: mailto ? 450 : 1150, doi: mailto ? 150 : 260 };
  let chain = Promise.resolve(), last = 0;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  function slot(kind) { // serialises requests: concurrency 1, spaced by the pool's rate
    const p = chain.then(async () => { const wait = last + gap[kind] - Date.now(); if (wait > 0) await sleep(wait); last = Date.now(); });
    chain = p.catch(() => {});
    return p;
  }
  async function getJson(url, kind) {
    if (cache && cache.get(url)) return cache.get(url);
    let err;
    for (let attempt = 0; attempt < 4; attempt++) {
      await slot(kind);
      try {
        const r = await f(q(url), { headers: { Accept: 'application/json' } });
        if (r.status === 404) return null;
        if (r.status === 429 || r.status >= 500) { err = new Error('Crossref busy (HTTP ' + r.status + ')'); await sleep(1500 * 2 ** attempt); continue; }
        if (!r.ok) throw new Error('Crossref HTTP ' + r.status);
        const j = await r.json();
        if (cache) cache.set(url, j);
        return j;
      } catch (e) { err = e; await sleep(1500 * 2 ** attempt); }
    }
    throw new Error((err && err.message === 'Failed to fetch' ? 'Crossref did not answer (rate limit or network)' : err && err.message) + ' — try again in a minute');
  }
  return {
    // DataCite registers dataset, software and repository DOIs (Zenodo, Mendeley Data, figshare…). Free, no key.
    async byDataciteDoi(doi) { const j = await getJson('https://api.datacite.org/dois/' + encodeURIComponent(doi), 'doi'); return j && j.data ? j.data.attributes : null; },
    async byDoi(doi) { const j = await getJson('https://api.crossref.org/works/' + encodeURIComponent(doi), 'doi'); return j ? j.message : null; },
    async search(text, rows = 3) { const j = await getJson('https://api.crossref.org/works?rows=' + rows + '&select=DOI,title,author,container-title,short-container-title,issued,published-print,published-online,volume,issue,page,type,publisher,article-number&query.bibliographic=' + encodeURIComponent(text.slice(0, 500)), 'query'); return j ? j.message.items || [] : []; },
  };
}

const DC_TYPES = { Dataset: 'dataset', Software: 'software', JournalArticle: 'article-journal', Book: 'book', BookChapter: 'chapter', ConferencePaper: 'paper-conference', Preprint: 'article', Report: 'report', Dissertation: 'thesis', Standard: 'standard', Text: 'document', Image: 'graphic', Audiovisual: 'motion_picture', Collection: 'dataset', Model: 'dataset', Workflow: 'software', ComputationalNotebook: 'software' };
export function dataciteToCsl(a) {
  const it = { type: DC_TYPES[(a.types || {}).resourceTypeGeneral] || 'document' };
  if (a.titles && a.titles[0]) it.title = a.titles[0].title;
  it.author = (a.creators || []).map((c) => (c.nameType === 'Organizational' || (!c.familyName && !c.givenName) ? { literal: c.name } : { family: c.familyName, given: c.givenName || '' }));
  const pub = typeof a.publisher === 'object' && a.publisher ? a.publisher.name : a.publisher;
  if (pub) { it.publisher = pub; if (it.type === 'dataset' || it.type === 'software') it['container-title'] = pub; }
  if (a.publicationYear) it.issued = { 'date-parts': [[Number(a.publicationYear)]] };
  if (a.version) it.version = a.version;
  if (a.doi) it.DOI = a.doi.toLowerCase();
  return it;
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
      if (cr.byDataciteDoi) {
        const a = await cr.byDataciteDoi(p.DOI);
        if (a) { const c = dataciteToCsl(a); const issues = compareItems(p, c); return { status: issues.length ? 'verified-with-changes' : 'verified', csl: c, issues, via: 'datacite' }; }
      }
      return { status: 'doi-not-found', csl: p, issues: [`DOI ${p.DOI} is not registered with Crossref or DataCite — check it`], via: 'doi' };
    }
    const q = ref.raw.replace(LABEL_RE, '');
    const items = await cr.search(q, 3);
    let best = null, bestScore = 0;
    const noTitle = !p.title;
    for (const w of items) {
      const c = crossrefToCsl(w);
      let s = 0;
      const py = yearOfItem(p), cy = yearOfItem(c);
      const pf = firstFamily(p), cf = firstFamily(c);
      if (noTitle) {
        // title-less reference: judge by author, year, volume, first page and journal
        const firstPage = (x) => String(x || '').split(/[–-]/)[0].replace(/^[A-Za-z]/, '');
        if (py && cy) s += py === cy ? 0.8 : -0.8;
        if (pf && cf) s += pf === cf ? 0.8 : -0.6;
        if (p.volume && c.volume) s += String(p.volume) === String(c.volume) ? 0.8 : -0.6;
        if (p.page && c.page) s += firstPage(p.page) === firstPage(c.page) ? 0.8 : -0.4;
        if (p['container-title']) s += 0.4 * Math.max(similarity(p['container-title'], c['container-title-short'] || ''), similarity(p['container-title'], c['container-title'] || ''), normTitle(c['container-title-short'] || '') === normTitle(p['container-title']) ? 1 : 0);
      } else {
        s += similarity(p.title, c.title || '') * 2;
        if (py && cy) s += py === cy ? 0.5 : -0.5;
        if (pf && cf) s += pf === cf ? 0.5 : -0.3;
        if (p.volume && c.volume) s += String(p.volume) === String(c.volume) ? 0.3 : -0.2;
      }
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
