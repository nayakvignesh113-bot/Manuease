// In-text citation detection, mapping to references, and re-rendering.
import { model, propsAt, ATOM } from './runs.js';
import { parseFieldInstr, normTitle, similarity, yearOfItem, firstFamily } from './refs.js';

const CITABLE_ROLES = new Set(['body', 'abstract', 'caption-figure', 'caption-table', 'table-cell', 'back-body', 'highlights']);
const UNIT_BEFORE = new Set(['m', 'mm', 'cm', 'km', 'µm', 'μm', 'nm', 's', 'ms', 'K', 'g', 'kg', 'N', 'Pa', 'MPa', 'GPa', 'J', 'W', 'mol', 'L', 'ml', 'mL', 'in', 'ft', 'rad', 'A', 'V', 'h', 'min', 'x', 'X', 'r', 'R', 'n', 'e', 'E', 'cm−', 'm−', 'mm−', 'kW', 'kJ', 'Hz', 'C', 'F', 'T', 'Ω', 'sec', 'yr', 'Nm', 'N·m', 'kPa', 'dm', 'µs', 'μs']);
const NAME = "[\\p{Lu}][\\p{L}'’\\-]+(?:\\s(?:van|von|der|de|da|del|la|le|di|du)\\s[\\p{Lu}]?[\\p{L}'’\\-]+)?";
const AUTH = `(${NAME}(?:\\s+et\\s+al\\.?|(?:,\\s*${NAME})*\\s*(?:,\\s*)?(?:and|&)\\s+${NAME})?)`;
const YEARS = '((?:19|20)\\d{2}[a-z]?(?:\\s*,\\s*(?:19|20)\\d{2}[a-z]?)*)';
const RE_NARR = new RegExp(`${AUTH}['’]?s?\\s*\\(\\s*${YEARS}\\s*(?:,\\s*(?:p|pp)\\.\\s*[\\d–-]+)?\\)`, 'gu');
const RE_PAREN = /\(([^()]{4,400}?)\)/g;
const RE_PAREN_PART = new RegExp(`^\\s*(?:(?:e\\.g\\.|i\\.e\\.|see(?: also)?|cf\\.|for example|reviewed in)[,]?\\s*)?${AUTH},?\\s+${YEARS}\\s*(?:,\\s*((?:p|pp|ch|chap|fig|table|eq)\\.?\\s*[\\w–-]+))?\\s*$`, 'iu');
const RE_BRACKET = /\[\s*(\d{1,4}(?:\s*[-–—]\s*\d{1,4})?(?:\s*[,;]\s*\d{1,4}(?:\s*[-–—]\s*\d{1,4})?)*)\s*\]/g;

function expandNums(s) {
  const out = [];
  for (const part of s.split(/\s*[,;]\s*/)) {
    const r = part.split(/\s*[-–—]\s*/).map(Number);
    if (r.length === 2 && r[1] >= r[0] && r[1] - r[0] < 200) for (let k = r[0]; k <= r[1]; k++) out.push(k);
    else if (!isNaN(r[0])) out.push(r[0]);
  }
  return out;
}

/** Build lookup structures for references. refs: [{csl, label}] */
export function buildRefIndex(refs) {
  const byNum = new Map(), byKey = new Map();
  refs.forEach((r, i) => {
    const n = r.label ? Number(r.label) : i + 1;
    if (!byNum.has(n)) byNum.set(n, i);
    const fam = firstFamily(r.csl), y = yearOfItem(r.csl);
    if (fam && y) { const k = fam + '|' + y + (r.csl['year-suffix'] || ''); if (!byKey.has(k)) byKey.set(k, []); byKey.get(k).push(i); const k2 = fam + '|' + y; if (k2 !== k) { if (!byKey.has(k2)) byKey.set(k2, []); byKey.get(k2).push(i); } }
  });
  return { byNum, byKey };
}

function matchAuthorYear(refs, idx, authText, yearTok) {
  const y = Number(yearTok.slice(0, 4)), suf = yearTok.slice(4);
  const names = authText.replace(/\s+et\s+al\.?/, '').split(/\s*(?:,|\band\b|&)\s*/).filter(Boolean);
  const fam = normTitle(names[0]);
  let cands = idx.byKey.get(fam + '|' + y + suf) || idx.byKey.get(fam + '|' + y) || [];
  if (!cands.length) { // tolerate diacritics / compound surnames
    cands = refs.map((r, i) => i).filter((i) => yearOfItem(refs[i].csl) === y && firstFamily(refs[i].csl).split(' ').includes(fam.split(' ').pop()));
  }
  if (cands.length > 1 && names[1]) { const f2 = normTitle(names[1]); const c2 = cands.filter((i) => (refs[i].csl.author || [])[1] && normTitle(refs[i].csl.author[1].family || '') === f2); if (c2.length) cands = c2; }
  if (cands.length > 1 && /et\s+al/.test(authText)) { const c3 = cands.filter((i) => (refs[i].csl.author || []).length >= 3); if (c3.length) cands = c3; }
  if (cands.length > 1 && !/et\s+al/.test(authText) && names.length <= 2) { const c4 = cands.filter((i) => (refs[i].csl.author || []).length === names.length); if (c4.length) cands = c4; }
  return { idx: cands.length ? cands[0] : -1, ambiguous: cands.length > 1 };
}

function matchFieldItem(refs, item) {
  if (item.DOI) { const d = item.DOI.toLowerCase(); const i = refs.findIndex((r) => r.csl.DOI && r.csl.DOI.toLowerCase() === d); if (i >= 0) return i; }
  let best = -1, bs = 0;
  refs.forEach((r, i) => { const s = similarity(item.title || '', r.csl.title || r.raw || ''); if (s > bs) { bs = s; best = i; } });
  if (bs >= 0.8) return best;
  const fam = firstFamily(item), y = yearOfItem(item);
  const i = refs.findIndex((r) => firstFamily(r.csl) === fam && yearOfItem(r.csl) === y && fam);
  return i;
}

/**
 * Detect citations. Returns {clusters, mode, problems, newRefs}
 * cluster: {block, start, end, refIdx:[..], kind, narrative?:bool, locator?, raw}
 */
export function detectCitations(blocks, refs) {
  const idx = buildRefIndex(refs);
  const clusters = [], problems = [];
  const counts = { bracket: 0, sup: 0, authorYear: 0, field: 0 };
  const newRefs = [];
  const refCount = refs.length;
  for (const b of blocks) {
    if (!CITABLE_ROLES.has(b.role)) continue;
    const m = model(b.p);
    const t = m.text;
    const taken = new Array(t.length).fill(false);
    const take = (a, e) => { for (let k = a; k < e; k++) if (taken[k]) return false; for (let k = a; k < e; k++) taken[k] = true; return true; };
    // 1. reference-manager fields
    const fieldRanges = new Map();
    for (const pc of m.pieces) {
      if (!pc.field || !pc.field.instr) continue;
      const id = pc.field.id;
      if (!fieldRanges.has(id)) fieldRanges.set(id, { start: pc.start, end: pc.start + pc.len, instr: pc.field.instr });
      else fieldRanges.get(id).end = pc.start + pc.len;
    }
    for (const [, fr] of fieldRanges) {
      const parsed = parseFieldInstr(fr.instr);
      if (!parsed) continue;
      const refIdx = [];
      const visible = t.slice(fr.start, fr.end).trim();
      const vm = visible.match(/^\[?\s*(\d{1,4}(?:\s*[-–—,;]\s*\d{1,4})*)\s*\]?$/);
      const hasLabels = refs.some((r) => r.label);
      if (vm && hasLabels) {
        // Numbered references: the number the author sees decides which reference it is.
        const nums = expandNums(vm[1]);
        for (const n of nums) refIdx.push(idx.byNum.has(n) ? idx.byNum.get(n) : -1);
        if (refIdx.includes(-1)) problems.push({ block: b.i, text: visible, msg: 'cites a reference number that does not exist in the list' });
        if (parsed.items.length && parsed.items.length !== nums.length) problems.push({ block: b.i, text: visible, msg: `the reference-manager field holds ${parsed.items.length} item(s) but shows ${nums.length} number(s); the visible numbers were used` });
        else parsed.items.forEach((it, k) => { const r = refs[refIdx[k]]; const fi = firstFamily(it), fr2 = r ? firstFamily(r.csl) : ''; if (fi && fr2 && fi !== fr2 && !fr2.includes(fi) && !fi.includes(fr2)) problems.push({ block: b.i, text: visible, msg: `the field says this is ${it.author[0].family} (${yearOfItem(it) || 'n.d.'}) but reference ${nums[k]} in your list is ${r.csl.author[0].family || r.csl.author[0].literal} — check the list order` }); });
        if (take(fr.start, fr.end)) { clusters.push({ block: b.i, start: fr.start, end: fr.end, refIdx, kind: 'field', source: parsed.source, raw: visible, before: t.slice(Math.max(0, fr.start - 60), fr.start), locators: [] }); counts.field++; }
        continue;
      }
      for (const it of parsed.items) {
        let i = matchFieldItem(refs, it);
        if (i < 0) { i = refs.length + newRefs.findIndex((r) => similarity(r.csl.title || '', it.title || '') > 0.9); if (i < refs.length) { newRefs.push({ raw: '', csl: cleanItem(it), source: parsed.source, fromField: true }); i = refs.length + newRefs.length - 1; } }
        refIdx.push(i);
      }
      if (take(fr.start, fr.end)) { clusters.push({ block: b.i, start: fr.start, end: fr.end, refIdx, kind: 'field', source: parsed.source, raw: t.slice(fr.start, fr.end), locators: parsed.items.map((x) => x._locator ? { locator: x._locator, label: x._label || 'page' } : null) }); counts.field++; }
    }
    // 2. bracket numeric
    for (const mm of t.matchAll(RE_BRACKET)) {
      const nums = expandNums(mm[1]);
      if (!nums.length || nums.some((n) => n < 1 || (refCount && n > refCount + 5))) continue;
      const a = mm.index, e = a + mm[0].length;
      if (!take(a, e)) continue;
      const refIdx = nums.map((n) => (idx.byNum.has(n) ? idx.byNum.get(n) : -1));
      if (refIdx.includes(-1)) problems.push({ block: b.i, text: mm[0], msg: 'cites a reference number that does not exist in the list' });
      const before = t.slice(Math.max(0, a - 60), a);
      clusters.push({ block: b.i, start: a, end: e, refIdx, kind: 'bracket', raw: mm[0], before });
      counts.bracket++;
    }
    // 3. superscript numeric
    let k = 0;
    while (k < t.length) {
      const pr = propsAt(m, k);
      if (!pr.sup || !/[\d[]/.test(t[k])) { k++; continue; }
      let e = k; while (e < t.length && propsAt(m, e).sup && /[\d,\s–\-—[\]]/.test(t[e])) e++;
      const s = t.slice(k, e).replace(/[[\]]/g, '').trim();
      const prev = t.slice(0, k).match(/([\p{L}µμΩ·−-]+)\s*$/u);
      const prevChar = t[k - 1] || ' ';
      const nextChar = t[e] || ' ';
      const nums = /^\d+(\s*[,–\-—]\s*\d+)*$/.test(s) ? expandNums(s) : [];
      const prevSup = k > 0 && propsAt(m, k - 1).sup;
      const unitLike = prev && (UNIT_BEFORE.has(prev[1]) || /^\d/.test(prev[1]));
      if (nums.length && !prevSup && !/[\d+−\-–]/.test(prevChar) && !unitLike && !/[\p{L}\d]/u.test(nextChar) && nums.every((n) => n >= 1 && (!refCount || n <= refCount)) && take(k, e)) {
        clusters.push({ block: b.i, start: k, end: e, refIdx: nums.map((n) => (idx.byNum.has(n) ? idx.byNum.get(n) : -1)), kind: 'sup', raw: t.slice(k, e), before: t.slice(Math.max(0, k - 60), k) });
        counts.sup++;
      }
      k = e > k ? e : k + 1;
    }
    // 4. author–year narrative: Smith et al. (2020)
    for (const mm of t.matchAll(RE_NARR)) {
      const yearsStart = mm.index + mm[0].indexOf('(', mm[1].length);
      const a = yearsStart, e = mm.index + mm[0].length;
      const refIdx = []; let amb = false;
      for (const y of mm[2].split(/\s*,\s*/)) { const r = matchAuthorYear(refs, idx, mm[1], y); refIdx.push(r.idx); amb = amb || r.ambiguous; }
      if (refIdx.every((x) => x < 0)) continue;
      if (!take(mm.index, e)) continue;
      clusters.push({ block: b.i, start: a, end: e, refIdx, kind: 'narrative', authorText: mm[1], authorStart: mm.index, raw: mm[0] });
      if (refIdx.includes(-1)) problems.push({ block: b.i, text: mm[0], msg: 'no matching reference found' });
      if (amb) problems.push({ block: b.i, text: mm[0], msg: 'ambiguous: several references share this author and year (add a/b suffix)' });
      counts.authorYear++;
    }
    // 5. parenthetical author–year: (Smith et al., 2020; Jones and Lee, 2019a)
    for (const mm of t.matchAll(RE_PAREN)) {
      if (!/(19|20)\d{2}/.test(mm[1])) continue;
      const parts = mm[1].split(/\s*;\s*/);
      const refIdx = [], locs = []; let ok = true, amb = false;
      for (const p of parts) {
        const pm = p.match(RE_PAREN_PART);
        if (!pm) { ok = false; break; }
        for (const y of pm[2].split(/\s*,\s*/)) { const r = matchAuthorYear(refs, idx, pm[1], y); refIdx.push(r.idx); locs.push(pm[3] || null); amb = amb || r.ambiguous; }
      }
      if (!ok || !refIdx.length) continue;
      const a = mm.index, e = a + mm[0].length;
      if (!take(a, e)) continue;
      if (refIdx.includes(-1)) problems.push({ block: b.i, text: mm[0], msg: 'no matching reference found for part of this citation' });
      if (amb) problems.push({ block: b.i, text: mm[0], msg: 'ambiguous author–year citation' });
      clusters.push({ block: b.i, start: a, end: e, refIdx, kind: 'paren', raw: mm[0], locators: locs.map((l) => (l ? parseLocator(l) : null)) });
      counts.authorYear++;
    }
  }
  // numeric citation preceded by an author name that does not match the cited reference
  for (const c of clusters) {
    if ((c.kind !== 'bracket' && c.kind !== 'sup' && c.kind !== 'field') || c.refIdx.length !== 1 || c.refIdx[0] < 0 || !c.before) continue;
    const nm = c.before.match(/([\p{Lu}][\p{L}'’-]+)(?:\s+et\s+al\.?|\s+(?:and|&)\s+[\p{Lu}][\p{L}'’-]+)\s*$/u);
    if (!nm) continue;
    const r = refs[c.refIdx[0]];
    const fam = r && r.csl.author && r.csl.author[0] && (r.csl.author[0].family || '');
    // accept a match on any author's family or given name (East Asian names are often written given-name first)
    const anyName = (r && r.csl.author || []).some((a) => [a.family, a.given].filter(Boolean).some((x) => normTitle(x).split(' ').includes(normTitle(nm[1]))));
    if (fam && !anyName) problems.push({ block: c.block, text: nm[0].trim() + ' ' + c.raw, msg: `the text names ${nm[1]}, but the first author of reference ${c.raw} is ${fam} (${yearOfItem(r.csl) || 'n.d.'}). If ${nm[1]} is a first name, write “${fam} et al.”; otherwise check the number` });
  }
  clusters.sort((x, y) => x.block - y.block || x.start - y.start);
  const mode = counts.field ? 'field' : counts.authorYear > Math.max(counts.bracket, counts.sup) ? 'author-year' : counts.sup > counts.bracket ? 'superscript' : counts.bracket ? 'bracket' : 'none';
  return { clusters, counts, mode, problems, newRefs };
}
function parseLocator(l) { const m = l.match(/^(p|pp|ch|chap|fig|table|eq)\.?\s*(.+)$/i); if (!m) return null; const lab = { p: 'page', pp: 'page', ch: 'chapter', chap: 'chapter', fig: 'figure', table: 'table', eq: 'equation' }[m[1].toLowerCase()]; return { label: lab, locator: m[2] }; }
function cleanItem(it) { const o = {}; for (const k in it) if (!k.startsWith('_') && k !== 'id') o[k] = it[k]; return o; }

/** Narrative detection for numeric sources: "Smith et al. [5]" → narrative */
export function narrativeFromBefore(cluster, refs) {
  if (cluster.refIdx.length !== 1 || cluster.refIdx[0] < 0 || !cluster.before) return null;
  const r = refs[cluster.refIdx[0]]; if (!r) return null;
  const fam = (r.csl.author && r.csl.author[0] && r.csl.author[0].family) || '';
  if (!fam) return null;
  const re = new RegExp(`${fam.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(\\s+et\\s+al\\.?|\\s+(and|&)\\s+[\\p{Lu}][\\p{L}'’-]+)?\\s*$`, 'u');
  return re.test(cluster.before.replace(ATOM, '')) ? true : null;
}

/** Order references by first citation (for numeric styles). */
export function firstAppearanceOrder(clusters, nRefs) {
  const seen = new Set(), order = [];
  for (const c of clusters) for (const i of c.refIdx) if (i >= 0 && !seen.has(i)) { seen.add(i); order.push(i); }
  const uncited = [];
  for (let i = 0; i < nRefs; i++) if (!seen.has(i)) uncited.push(i);
  return { order, uncited };
}
