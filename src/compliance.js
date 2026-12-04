// Journal compliance checks. Each check returns {id, level: 'pass'|'warn'|'fail'|'info', msg}.
import { model, ATOM } from './runs.js';
import { SECTION_LABELS } from './profiles.js';
import { CAPTION_FIG, CAPTION_TAB } from './structure.js';

export const words = (s) => (s.replace(new RegExp(ATOM, 'g'), ' ').match(/[\p{L}\p{N}][\p{L}\p{N}'’\-.]*/gu) || []).length;

export function measure(blocks) {
  const t = (role) => blocks.filter((b) => b.role === role).map((b) => model(b.p).text).join('\n');
  const abstractText = blocks.filter((b) => b.role === 'abstract').map((b) => { const x = model(b.p).text; return b.inlineLabelLen ? x.slice(b.inlineLabelLen) : x; }).join(' ');
  const kwBlocks = blocks.filter((b) => b.role === 'keywords');
  let kwText = kwBlocks.map((b) => { const x = model(b.p).text; return b.inlineLabelLen ? x.slice(b.inlineLabelLen) : x.replace(/^(key\s*-?\s*words|index terms)\s*[:—–-]?\s*/i, ''); }).join('; ');
  const keywords = kwText.split(/\s*[;,·•|]\s*/).map((s) => s.replace(/\.$/, '').trim()).filter(Boolean);
  const highlights = blocks.filter((b) => b.role === 'highlights').map((b) => model(b.p).text.replace(/^[•\-–*\s]+/, '').trim()).filter(Boolean);
  // main text = section headings + body paragraphs between first section heading and references/back matter
  let inMain = false; let main = 0;
  for (const b of blocks) {
    if (b.role === 'heading') { inMain = b.headKind === 'section'; if (inMain) main += words(b.trimmed); continue; }
    if (inMain && b.role === 'body') main += words(model(b.p).text);
  }
  const total = blocks.filter((b) => !['reference', 'empty'].includes(b.role)).reduce((s, b) => s + words(model(b.p).text), 0);
  return {
    title: t('title'), titleWords: words(t('title')),
    abstractWords: words(abstractText), abstractText,
    keywords, highlights, mainWords: main, totalWords: total,
    figures: blocks.filter((b) => b.role === 'caption-figure'), tables: blocks.filter((b) => b.role === 'caption-table'),
    equations: blocks.reduce((s, b) => s + b.nEq, 0),
  };
}

export function checkCompliance(state, profile, extra = {}) {
  const { blocks } = state;
  const M = measure(blocks);
  const out = [];
  const add = (id, level, msg) => out.push({ id, level, msg });
  const P = profile;
  // title
  if (!M.title) add('title', 'warn', 'No title paragraph detected — set it in the Structure tab.');
  else if (P.limits.titleWords && M.titleWords > P.limits.titleWords) add('title', 'fail', `Title has ${M.titleWords} words; limit ${P.limits.titleWords}.`);
  // abstract
  if (!M.abstractWords) add('abstract', 'fail', 'No abstract detected.');
  else {
    const A = P.abstract;
    if (A.maxWords && M.abstractWords > A.maxWords) add('abstract', 'fail', `Abstract has ${M.abstractWords} words; limit ${A.maxWords}. Cut ${M.abstractWords - A.maxWords}.`);
    else if (A.minWords && M.abstractWords < A.minWords) add('abstract', 'warn', `Abstract has ${M.abstractWords} words; minimum ${A.minWords}.`);
    else add('abstract', 'pass', `Abstract: ${M.abstractWords} words${A.maxWords ? ` (limit ${A.maxWords})` : ''}.`);
    if (A.structured && A.structuredHeadings.length) {
      const missing = A.structuredHeadings.filter((h) => !new RegExp('\\b' + h.replace(/[/]/g, '\\/').replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\b', 'i').test(M.abstractText));
      if (missing.length) add('abstract-structure', 'fail', `Structured abstract required — missing: ${missing.join(', ')}.`);
      else add('abstract-structure', 'pass', 'Structured abstract headings present.');
    }
    if (/\[\d+\]|\(\w+ et al\.?,? \d{4}\)/.test(M.abstractText)) add('abstract-cite', 'warn', 'Abstract contains citations; most journals do not allow them.');
  }
  // keywords
  const K = P.keywords;
  if (!M.keywords.length) add('keywords', 'fail', 'No keywords detected.');
  else if ((K.max && M.keywords.length > K.max) || (K.min && M.keywords.length < K.min)) add('keywords', 'fail', `${M.keywords.length} keywords; required ${K.min || 1}–${K.max}.`);
  else add('keywords', 'pass', `${M.keywords.length} keywords (allowed ${K.min || 1}–${K.max}).`);
  // highlights
  const H = P.highlights;
  if (H.required) {
    if (!M.highlights.length) add('highlights', 'fail', `Highlights are required (${H.min}–${H.max} bullets, ≤${H.maxChars} characters each incl. spaces). Usually uploaded as a separate file.`);
    else {
      const long = M.highlights.filter((h) => h.length > H.maxChars);
      if (M.highlights.length < H.min || M.highlights.length > H.max) add('highlights', 'fail', `${M.highlights.length} highlights; required ${H.min}–${H.max}.`);
      if (long.length) add('highlights-len', 'fail', `${long.length} highlight(s) exceed ${H.maxChars} characters: ${long.map((h) => `“${h.slice(0, 40)}…” (${h.length})`).join('; ')}`);
      if (!long.length && M.highlights.length >= H.min && M.highlights.length <= H.max) add('highlights', 'pass', `${M.highlights.length} highlights within ${H.maxChars} characters.`);
    }
  }
  // lengths
  const L = P.limits;
  if (L.mainTextWords) add('length', M.mainWords > L.mainTextWords ? 'fail' : 'pass', `Main text ${M.mainWords} words (limit ${L.mainTextWords}).`);
  else add('length', 'info', `Main text ≈ ${M.mainWords} words; whole manuscript (excl. references) ≈ ${M.totalWords} words.`);
  if (L.totalWords && M.totalWords > L.totalWords) add('length-total', 'fail', `Total ${M.totalWords} words exceeds ${L.totalWords}.`);
  if (L.figures && M.figures.length > L.figures) add('figures-max', 'fail', `${M.figures.length} figures; limit ${L.figures}.`);
  if (L.tables && M.tables.length > L.tables) add('tables-max', 'fail', `${M.tables.length} tables; limit ${L.tables}.`);
  // figure/table numbering & citation order
  for (const [kind, list, re] of [['Figure', M.figures, /\b(?:Fig(?:ure)?s?\.?)\s*(\d+)(?:\s*(?:[–-]|and|,)\s*(\d+))?/gi], ['Table', M.tables, /\bTables?\s*(\d+)(?:\s*(?:[–-]|and|,)\s*(\d+))?/gi]]) {
    const nums = list.map((b) => b.capNum).filter((n) => n);
    const uniq = [...new Set(nums)];
    const gaps = []; for (let k = 1; k <= Math.max(0, ...uniq); k++) if (!uniq.includes(k)) gaps.push(k);
    const dups = nums.filter((n, i) => nums.indexOf(n) !== i && !list[i].capSub);
    if (gaps.length) add(kind + '-gaps', 'fail', `${kind} numbering has gaps: missing ${gaps.join(', ')}.`);
    if (dups.length) add(kind + '-dups', 'fail', `${kind} numbers used twice: ${[...new Set(dups)].join(', ')}.`);
    // first mention order in text
    const firstSeen = [];
    for (const b of blocks) {
      if (!['body', 'abstract', 'back-body'].includes(b.role)) continue;
      for (const m of model(b.p).text.matchAll(re)) { const a = Number(m[1]), e = m[2] ? Number(m[2]) : a; for (let k = a; k <= Math.min(e, a + 50); k++) if (!firstSeen.includes(k)) firstSeen.push(k); }
    }
    const notCited = uniq.filter((n) => !firstSeen.includes(n));
    if (notCited.length) add(kind + '-uncited', 'fail', `${kind}(s) never mentioned in the text: ${notCited.join(', ')}.`);
    const outOfOrder = firstSeen.filter((n, i) => i > 0 && n < Math.max(...firstSeen.slice(0, i)));
    if (outOfOrder.length) add(kind + '-order', 'warn', `${kind}s first mentioned out of order (${firstSeen.slice(0, 12).join(', ')}). Most journals require ${kind.toLowerCase()}s to be cited in numerical order.`);
    if (uniq.length && !gaps.length && !notCited.length && !dups.length) add(kind + '-ok', 'pass', `${uniq.length} ${kind.toLowerCase()}(s), numbered consecutively and all cited.`);
    const missingNums = firstSeen.filter((n) => !uniq.includes(n) && uniq.length);
    if (missingNums.length) add(kind + '-dangling', 'fail', `Text mentions ${kind} ${missingNums.join(', ')} but no such caption exists.`);
  }
  // required sections
  const present = new Set(blocks.filter((b) => b.role === 'heading' && b.headKey).map((b) => b.headKey));
  for (const s of P.requiredSections || []) {
    if (present.has(s)) add('sec-' + s, 'pass', `${SECTION_LABELS[s] || s} section present.`);
    else add('sec-' + s, 'fail', `Missing section: ${SECTION_LABELS[s] || s}.`);
  }
  // references
  if (extra.items) {
    const n = extra.items.length;
    if (P.limits.references && n > P.limits.references) add('refs-max', 'fail', `${n} references; limit ${P.limits.references}.`);
    if (extra.uncited && extra.uncited.length) add('refs-uncited', 'fail', `${extra.uncited.length} reference(s) never cited: ${extra.uncited.slice(0, 6).map((i) => '#' + (i + 1)).join(', ')}${extra.uncited.length > 6 ? '…' : ''}.`);
    const noDoi = extra.items.filter((it) => !it.DOI && it.type === 'article-journal').length;
    if (noDoi) add('refs-doi', 'warn', `${noDoi} journal reference(s) have no DOI.`);
    const old = extra.items.filter((it) => it.issued && it.issued['date-parts'][0][0] < new Date().getFullYear() - 10).length;
    if (n) add('refs-age', 'info', `${n} references; ${Math.round((100 * old) / n)}% are older than 10 years.`);
  }
  if (state.cit) for (const pr of state.cit.problems.slice(0, 20)) add('cite-problem', 'fail', `Citation “${pr.text}”: ${pr.msg}.`);
  // units: number immediately followed by unit without space
  const unitHits = [];
  for (const b of blocks) {
    if (!['body', 'abstract', 'caption-figure', 'caption-table'].includes(b.role)) continue;
    for (const m of model(b.p).text.matchAll(/\b\d+(?:\.\d+)?(mm|cm|µm|μm|nm|km|kg|mg|MPa|GPa|kPa|Pa|kN|N|rpm|Hz|kHz|kW|W|kJ|J|min|ms|K|°C|wt\.?%|vol\.?%|mL|ml|L)\b/g)) unitHits.push(m[0]);
  }
  if (unitHits.length) add('units', 'warn', `${unitHits.length} value(s) without a space before the unit (SI style needs one): ${[...new Set(unitHits)].slice(0, 8).join(', ')}. Not changed automatically.`);
  // equations
  if (M.equations) add('equations', 'info', `${M.equations} equation object(s) preserved untouched.`);
  return { checks: out, metrics: { abstractWords: M.abstractWords, keywords: M.keywords, highlights: M.highlights.length, mainWords: M.mainWords, totalWords: M.totalWords, figures: M.figures.length, tables: M.tables.length, equations: M.equations } };
}
export { CAPTION_FIG, CAPTION_TAB };
