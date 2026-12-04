// Deterministic formatting operations. Every text change goes through ctx.edit() so it is logged and auditable.
import { kid, kids, all, mk, ensure, ensureFirst, remove, insertAfter, parseXml } from './xml.js';
import { model, runProps, formatRange } from './runs.js';
import { addPart } from './docx.js';
import { intToRoman, CAPTION_FIG, CAPTION_TAB } from './structure.js';

const SYMBOL_FONTS = /^(symbol|wingdings|webdings|mt extra|cambria math|math|euclid|mathematica|mt symbol|zapf dingbats)/i;
const twips = (cm) => Math.round(cm * 566.929);

function setRunFont(r, font, sizePt) {
  const rPr = ensureFirst(r, 'w:rPr');
  const f = kid(rPr, 'w:rFonts');
  if (f) {
    const cur = f.getAttribute('w:ascii') || f.getAttribute('w:hAnsi') || '';
    if (SYMBOL_FONTS.test(cur)) return false; // protect symbol fonts
  }
  if (kid(r, 'w:sym')) return false;
  if (font) {
    const rf = ensure(rPr, 'w:rFonts');
    for (const a of ['w:asciiTheme', 'w:hAnsiTheme', 'w:cstheme']) rf.removeAttribute(a);
    rf.setAttribute('w:ascii', font); rf.setAttribute('w:hAnsi', font); rf.setAttribute('w:cs', font);
  }
  if (sizePt) { ensure(rPr, 'w:sz').setAttribute('w:val', String(Math.round(sizePt * 2))); ensure(rPr, 'w:szCs').setAttribute('w:val', String(Math.round(sizePt * 2))); }
  return true;
}
function setToggle(r, tag, on) {
  const rPr = ensureFirst(r, 'w:rPr');
  for (const t of tag === 'b' ? ['w:b', 'w:bCs'] : tag === 'i' ? ['w:i', 'w:iCs'] : tag === 'caps' ? ['w:caps'] : [tag]) {
    for (const c of kids(rPr, t)) remove(c);
    const e = ensure(rPr, t); if (!on) e.setAttribute('w:val', '0');
  }
}
function textRuns(p) { return all(p, 'w:r').filter((r) => !isInMath(r)); }
function isInMath(n) { for (let x = n.parentNode; x; x = x.parentNode) if (x.nodeName === 'm:oMath' || x.nodeName === 'm:oMathPara') return true; return false; }

function setPara(p, o) {
  const pPr = ensureFirst(p, 'w:pPr');
  if (o.style !== undefined) { const ps = ensure(pPr, 'w:pStyle'); if (o.style) ps.setAttribute('w:val', o.style); else remove(ps); }
  if (o.removeNum) for (const c of kids(pPr, 'w:numPr')) remove(c);
  if (o.keepNext) ensure(pPr, 'w:keepNext');
  if (o.line !== undefined || o.before !== undefined || o.after !== undefined) {
    const sp = ensure(pPr, 'w:spacing');
    for (const a of ['w:beforeLines', 'w:afterLines', 'w:beforeAutospacing', 'w:afterAutospacing']) sp.removeAttribute(a);
    if (o.line !== undefined && o.line !== null) { sp.setAttribute('w:line', String(Math.round(o.line * 240))); sp.setAttribute('w:lineRule', 'auto'); }
    if (o.before !== undefined && o.before !== null) sp.setAttribute('w:before', String(Math.round(o.before * 20)));
    if (o.after !== undefined && o.after !== null) sp.setAttribute('w:after', String(Math.round(o.after * 20)));
  }
  if (o.ind !== undefined) {
    for (const c of kids(pPr, 'w:ind')) remove(c);
    if (o.ind) { const ind = ensure(pPr, 'w:ind'); for (const k in o.ind) ind.setAttribute('w:' + k, String(o.ind[k])); }
  }
  if (o.jc) { const jc = ensure(pPr, 'w:jc'); jc.setAttribute('w:val', o.jc === 'justify' ? 'both' : o.jc); }
  if (o.outline !== undefined) { if (o.outline === null) for (const c of kids(pPr, 'w:outlineLvl')) remove(c); else ensure(pPr, 'w:outlineLvl').setAttribute('w:val', String(o.outline)); }
  if (o.suppressLineNumbers) ensure(pPr, 'w:suppressLineNumbers');
  // paragraph mark run properties (affects line height of empty/short lines)
  if (o.markFont || o.markSize) { const rPr = ensure(pPr, 'w:rPr'); if (o.markFont) { const rf = ensure(rPr, 'w:rFonts'); rf.setAttribute('w:ascii', o.markFont); rf.setAttribute('w:hAnsi', o.markFont); rf.setAttribute('w:cs', o.markFont); for (const a of ['w:asciiTheme', 'w:hAnsiTheme', 'w:cstheme']) rf.removeAttribute(a); } if (o.markSize) { ensure(rPr, 'w:sz').setAttribute('w:val', String(o.markSize * 2)); ensure(rPr, 'w:szCs').setAttribute('w:val', String(o.markSize * 2)); } }
}

// ---------- page setup ----------
export function applyPage(ctx) {
  const { pkg, profile } = ctx;
  const P = profile.page;
  const sects = [...all(pkg.body, 'w:sectPr')];
  if (!sects.length) { const s = mk(pkg.doc, 'w:sectPr'); pkg.body.appendChild(s); sects.push(s); }
  let footerId = null;
  if (P.pageNumbers && P.pageNumbers !== 'none') {
    const jc = P.pageNumbers === 'bottom-right' ? 'right' : 'center';
    const n = Object.keys(pkg.parts).filter((k) => /word\/footer\d*\.xml/.test(k)).length + kids(pkg.ct.documentElement).filter((o) => /footer/.test(o.getAttribute('PartName') || '')).length;
    const path = `word/footerMF${n + 1}.xml`;
    const xml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:ftr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:p><w:pPr><w:jc w:val="${jc}"/></w:pPr><w:r><w:rPr><w:rFonts w:ascii="${profile.body.font}" w:hAnsi="${profile.body.font}"/><w:sz w:val="${profile.body.size * 2}"/></w:rPr><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r><w:fldChar w:fldCharType="separate"/></w:r><w:r><w:t>1</w:t></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:ftr>`;
    footerId = addPart(pkg, path, xml, 'application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml', 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer');
    ctx.log('page', `Added page numbers (${P.pageNumbers}).`);
  }
  for (const s of sects) {
    const sz = ensure(s, 'w:pgSz');
    const land = sz.getAttribute('w:orient') === 'landscape';
    const [W, H] = P.size === 'Letter' ? [12240, 15840] : [11906, 16838];
    sz.setAttribute('w:w', String(land ? H : W)); sz.setAttribute('w:h', String(land ? W : H));
    const mg = ensure(s, 'w:pgMar');
    const M = P.margins_cm;
    mg.setAttribute('w:top', String(twips(M.top))); mg.setAttribute('w:bottom', String(twips(M.bottom))); mg.setAttribute('w:left', String(twips(M.left))); mg.setAttribute('w:right', String(twips(M.right)));
    if (!mg.getAttribute('w:header')) mg.setAttribute('w:header', '708'); if (!mg.getAttribute('w:footer')) mg.setAttribute('w:footer', '708'); if (!mg.getAttribute('w:gutter')) mg.setAttribute('w:gutter', '0');
    for (const c of kids(s, 'w:lnNumType')) remove(c);
    if (P.lineNumbers) { const ln = ensure(s, 'w:lnNumType'); ln.setAttribute('w:countBy', '1'); ln.setAttribute('w:restart', 'continuous'); ln.setAttribute('w:distance', '283'); }
    if (footerId) {
      for (const fr of kids(s, 'w:footerReference')) if (fr.getAttribute('w:type') === 'default') remove(fr);
      const fr = mk(pkg.doc, 'w:footerReference', { 'w:type': 'default', 'r:id': footerId });
      s.insertBefore(fr, s.firstChild);
      // keep header references first in schema order
      for (const hr of kids(s, 'w:headerReference')) s.insertBefore(hr, s.firstChild);
    }
  }
  ctx.log('page', `Page ${P.size}, margins ${Object.values(P.margins_cm).join('/')} cm${P.lineNumbers ? ', continuous line numbers' : ''}.`);
}

// ---------- styles ----------
function ensureStyle(pkg, id, name, level, profile) {
  const root = pkg.styles.documentElement;
  let st = all(pkg.styles, 'w:style').find((s) => s.getAttribute('w:styleId') === id);
  if (!st) {
    st = mk(pkg.styles, 'w:style', { 'w:type': 'paragraph', 'w:styleId': id }, [mk(pkg.styles, 'w:name', { 'w:val': name }), mk(pkg.styles, 'w:basedOn', { 'w:val': 'Normal' }), mk(pkg.styles, 'w:next', { 'w:val': 'Normal' }), mk(pkg.styles, 'w:qFormat')]);
    root.appendChild(st);
  }
  // reset style formatting to profile
  for (const c of kids(st, 'w:pPr').concat(kids(st, 'w:rPr'))) remove(c);
  const pPr = mk(pkg.styles, 'w:pPr'); st.appendChild(pPr);
  const rPr = mk(pkg.styles, 'w:rPr'); st.appendChild(rPr);
  if (level) {
    const h = profile.headings[level - 1] || profile.headings[profile.headings.length - 1];
    ensure(pPr, 'w:keepNext'); ensure(pPr, 'w:keepLines');
    const sp = ensure(pPr, 'w:spacing'); sp.setAttribute('w:before', '240'); sp.setAttribute('w:after', '120'); sp.setAttribute('w:line', String(Math.round(profile.body.lineSpacing * 240))); sp.setAttribute('w:lineRule', 'auto');
    ensure(pPr, 'w:outlineLvl').setAttribute('w:val', String(level - 1));
    const rf = ensure(rPr, 'w:rFonts'); rf.setAttribute('w:ascii', profile.body.font); rf.setAttribute('w:hAnsi', profile.body.font); rf.setAttribute('w:cs', profile.body.font);
    ensure(rPr, 'w:b').setAttribute('w:val', h.bold ? '1' : '0'); ensure(rPr, 'w:i').setAttribute('w:val', h.italic ? '1' : '0');
    ensure(rPr, 'w:color').setAttribute('w:val', '000000');
    ensure(rPr, 'w:sz').setAttribute('w:val', String((h.size || profile.body.size) * 2)); ensure(rPr, 'w:szCs').setAttribute('w:val', String((h.size || profile.body.size) * 2));
  }
  return st;
}

export function applyStyles(ctx) {
  const { pkg, profile } = ctx;
  if (!pkg.styles) return;
  const B = profile.body;
  // docDefaults
  const dd = all(pkg.styles, 'w:docDefaults')[0];
  if (dd) {
    const rPrD = kid(dd, 'w:rPrDefault') || dd.appendChild(mk(pkg.styles, 'w:rPrDefault'));
    const rPr = kid(rPrD, 'w:rPr') || rPrD.appendChild(mk(pkg.styles, 'w:rPr'));
    const rf = ensure(rPr, 'w:rFonts'); for (const a of ['w:asciiTheme', 'w:hAnsiTheme', 'w:cstheme']) rf.removeAttribute(a);
    rf.setAttribute('w:ascii', B.font); rf.setAttribute('w:hAnsi', B.font); rf.setAttribute('w:cs', B.font);
    ensure(rPr, 'w:sz').setAttribute('w:val', String(B.size * 2)); ensure(rPr, 'w:szCs').setAttribute('w:val', String(B.size * 2));
  }
  const normal = all(pkg.styles, 'w:style').find((s) => s.getAttribute('w:type') === 'paragraph' && s.getAttribute('w:default') === '1');
  if (normal) {
    const pPr = kid(normal, 'w:pPr') || normal.appendChild(mk(pkg.styles, 'w:pPr'));
    const sp = ensure(pPr, 'w:spacing'); sp.setAttribute('w:line', String(Math.round(B.lineSpacing * 240))); sp.setAttribute('w:lineRule', 'auto'); sp.setAttribute('w:after', String(B.spaceAfter_pt * 20)); sp.setAttribute('w:before', '0');
    const rPr = kid(normal, 'w:rPr') || normal.appendChild(mk(pkg.styles, 'w:rPr'));
    const rf = ensure(rPr, 'w:rFonts'); for (const a of ['w:asciiTheme', 'w:hAnsiTheme', 'w:cstheme', 'w:eastAsiaTheme']) rf.removeAttribute(a);
    rf.setAttribute('w:ascii', B.font); rf.setAttribute('w:hAnsi', B.font); rf.setAttribute('w:cs', B.font);
    ensure(rPr, 'w:sz').setAttribute('w:val', String(B.size * 2)); ensure(rPr, 'w:szCs').setAttribute('w:val', String(B.size * 2));
  }
  for (let l = 1; l <= 4; l++) ensureStyle(pkg, 'Heading' + l, 'heading ' + l, l, profile);
  ctx.log('style', `Body text ${B.font} ${B.size} pt, line spacing ${B.lineSpacing}, ${B.align}.`);
}

// ---------- case helpers ----------
const SMALL = new Set(['a', 'an', 'and', 'as', 'at', 'but', 'by', 'for', 'in', 'nor', 'of', 'on', 'or', 'per', 'the', 'to', 'vs', 'via', 'with', 'from', 'into', 'over', 'under']);
export function recase(text, mode) {
  if (mode === 'upper') return text.toUpperCase();
  const words = text.split(/(\s+|[-/–])/);
  let first = true;
  return words.map((w) => {
    if (!/\p{L}/u.test(w)) return w;
    const keep = /\d/.test(w) || /^[\p{Lu}\d]{2,}s?$/u.test(w) || /\p{Ll}\p{Lu}/u.test(w) || /^[\p{Lu}]\.?$/u.test(w) && !first; // acronyms, formulas, camel, single caps
    let out = w;
    if (!keep) {
      if (mode === 'sentence') out = first ? w[0].toUpperCase() + w.slice(1).toLowerCase() : w.toLowerCase();
      else if (mode === 'title') out = !first && SMALL.has(w.toLowerCase()) ? w.toLowerCase() : w[0].toUpperCase() + w.slice(1).toLowerCase();
    }
    first = false;
    return out;
  }).join('');
}
function recaseParagraph(ctx, b, mode, startOffset) {
  if (!mode || mode === 'asis') return;
  const m = model(b.p);
  const full = m.text.slice(startOffset);
  const nu = recase(full, mode);
  if (nu === full || nu.length !== full.length) return;
  for (const pc of m.pieces) {
    if (pc.kind !== 't' || pc.start + pc.len <= startOffset) continue;
    const a = Math.max(0, startOffset - pc.start);
    const seg = nu.slice(pc.start + a - startOffset, pc.start + pc.len - startOffset);
    if (!pc.node.firstChild) continue;
    const old = pc.node.textContent;
    const next = old.slice(0, a) + seg;
    if (next !== old) pc.node.textContent = next;
  }
  ctx.recased.push({ block: b.i, from: full, to: nu });
}

// ---------- headings ----------
function fmtNumber(scheme, counters, level, suffix) {
  const c = counters.slice(0, level);
  if (scheme === 'roman') return level === 1 ? intToRoman(c[0]) + (suffix || '.') : null;
  if (scheme === 'alpha') return String.fromCharCode(64 + c[level - 1]) + (suffix || '.');
  if (scheme === 'arabic-paren') return c[level - 1] + (suffix || ')');
  if (scheme === 'arabic') return c.join('.') + (level === 1 ? suffix ?? '.' : suffix === '.' ? '.' : '');
  return null;
}

export function applyHeadings(ctx) {
  const { blocks, profile } = ctx;
  const counters = [0, 0, 0, 0, 0, 0];
  let appendixMode = false;
  for (const b of blocks) {
    if (b.role === 'title') {
      setPara(b.p, { jc: profile.title.align, line: profile.body.lineSpacing, after: 12, ind: null, removeNum: true });
      for (const r of textRuns(b.p)) { setRunFont(r, profile.body.font, profile.title.size); if (profile.title.bold) setToggle(r, 'b', true); }
      continue;
    }
    if (b.role !== 'heading') continue;
    const unnumbered = b.headKind && b.headKind !== 'section' && b.headKey !== 'appendix';
    if (b.headKey === 'appendix') appendixMode = true;
    const level = unnumbered ? 1 : Math.min(Math.max(b.level || 1, 1), 4);
    const h = profile.headings[level - 1] || profile.headings[profile.headings.length - 1];
    setPara(b.p, { style: 'Heading' + level, removeNum: true, keepNext: true, line: profile.body.lineSpacing, before: 12, after: 6, ind: null, jc: h.align || 'left', outline: null });
    // strip existing manual number
    const m = model(b.p);
    const prefix = b.num && b.num.prefix ? b.num.prefix : '';
    let label = null;
    if (!unnumbered && !appendixMode && h.numbering && h.numbering !== 'none') {
      counters[level - 1]++; for (let k = level; k < counters.length; k++) counters[k] = 0;
      label = fmtNumber(h.numbering, counters, level, h.suffix);
    } else if (!unnumbered && !appendixMode) { counters[level - 1]++; for (let k = level; k < counters.length; k++) counters[k] = 0; }
    if (appendixMode && !unnumbered) label = null; // keep author's appendix labelling
    const newPrefix = label ? label + ' ' : '';
    if (appendixMode && prefix) { /* keep */ }
    else if (prefix !== newPrefix && m.text.startsWith(prefix)) ctx.edit(b, 0, prefix.length, newPrefix ? [{ text: newPrefix }] : [], 'heading number');
    // formatting of runs
    for (const r of textRuns(b.p)) {
      setRunFont(r, profile.body.font, h.size || profile.body.size);
      const pr = runProps(r);
      setToggle(r, 'b', !!h.bold);
      if (h.italic) setToggle(r, 'i', true); else if (!pr.i) setToggle(r, 'i', false);
      // keep author italics (e.g. species, variables) when heading style is upright
    }
    if (!unnumbered) recaseParagraph(ctx, b, h.case, newPrefix.length && !appendixMode ? newPrefix.length : prefix.length);
  }
}

// ---------- body paragraphs ----------
export function applyBody(ctx) {
  const { blocks, profile } = ctx;
  const B = profile.body;
  let prevHeading = false;
  for (const b of blocks) {
    const r = b.role;
    if (r === 'heading' || r === 'title') { prevHeading = true; continue; }
    if (r === 'reference') continue;
    if (r === 'table-cell') {
      setPara(b.p, { line: profile.tables.lineSpacing, before: 0, after: 0 });
      for (const run of textRuns(b.p)) setRunFont(run, B.font, profile.tables.size || null);
      continue;
    }
    if (r === 'figure') { setPara(b.p, { jc: 'center', line: 1, ind: null, keepNext: true }); prevHeading = false; continue; }
    if (r === 'equation') { setPara(b.p, { line: B.lineSpacing, ind: null }); prevHeading = false; continue; }
    if (r === 'empty') continue;
    const isCaption = r === 'caption-figure' || r === 'caption-table';
    for (const run of textRuns(b.p)) setRunFont(run, B.font, isCaption && profile.captions.size ? profile.captions.size : B.size);
    const firstInd = r === 'body' && !(prevHeading && B.noIndentAfterHeading) && B.firstLineIndent_cm ? { firstLine: twips(B.firstLineIndent_cm) } : null;
    if (isCaption) setPara(b.p, { line: B.lineSpacing, before: 6, after: 6, ind: null, jc: 'justify', keepNext: r === 'caption-table' });
    else if (r === 'front') setPara(b.p, { line: B.lineSpacing, after: B.spaceAfter_pt, jc: 'center' });
    else if (['body', 'abstract', 'back-body', 'highlights', 'keywords'].includes(r)) setPara(b.p, { line: B.lineSpacing, after: B.spaceAfter_pt, before: 0, ind: b.hasNumPr ? undefined : firstInd, jc: B.align });
    prevHeading = false;
  }
}

// ---------- captions & cross-references ----------
export function applyCaptions(ctx) {
  const { blocks, profile } = ctx;
  const C = profile.captions;
  for (const b of blocks) {
    if (b.role !== 'caption-figure' && b.role !== 'caption-table') continue;
    const isTab = b.role === 'caption-table';
    let m = model(b.p);
    const mm = m.text.match(isTab ? CAPTION_TAB : CAPTION_FIG);
    if (!mm) continue;
    // positions inside the matched label: word | spaces | number | sub | separator
    const word0 = mm[1];
    const numStart = mm[0].indexOf(mm[2], word0.length);
    const numEnd = numStart + mm[2].length + (mm[5] || '').length;
    const rest = m.text.slice(mm[0].length);
    const sep = rest.trim() ? C.sep : '';
    const n = b.capNum;
    const wantNum = (isTab && C.tableNumbering === 'roman' ? intToRoman(n) : String(n)) + (b.capSub || '');
    const word = isTab ? (C.tableLabelUpper ? C.tableLabel.toUpperCase() : C.tableLabel) : C.figureLabel;
    // 1. separator (after number)
    if (m.text.slice(numEnd, mm[0].length) !== sep) ctx.edit(b, numEnd, mm[0].length, [{ text: sep }], 'caption separator');
    // 2. number (only when the numbering system changes)
    m = model(b.p);
    if (m.text.slice(numStart, numEnd) !== wantNum) ctx.edit(b, numStart, numEnd, [{ text: wantNum, b: !!C.labelBold }], 'caption number');
    // 3. label word + one space
    m = model(b.p);
    if (m.text.slice(0, numStart) !== word + ' ') ctx.edit(b, 0, numStart, [{ text: word + ' ', b: !!C.labelBold }], 'caption label');
    // 4. bold/plain label without changing text
    m = model(b.p);
    const lblEnd = word.length + 1 + wantNum.length;
    formatRange(m, 0, lblEnd, { b: !!C.labelBold });
  }
}

export function applyInTextRefs(ctx) {
  const { blocks, profile } = ctx;
  const T = profile.inText, C = profile.captions;
  const RE = /\b(Fig(?:ure)?s?\.?|FIGS?\.?|FIGURES?|Tables?|TABLES?|Tab\.)(\s*)(\d+|[IVX]+)(?=[a-z]?\b)/g;
  for (const b of blocks) {
    if (!['body', 'abstract', 'back-body', 'caption-figure', 'caption-table', 'table-cell'].includes(b.role)) continue;
    const m = model(b.p);
    const start = (b.role === 'caption-figure' || b.role === 'caption-table') ? (m.text.match(b.role === 'caption-figure' ? CAPTION_FIG : CAPTION_TAB) || [''])[0].length : 0;
    const hits = [...m.text.matchAll(RE)].filter((x) => x.index >= start).reverse();
    for (const h of hits) {
      const isFig = /^fig/i.test(h[1]);
      const plural = /s\.?$/i.test(h[1].replace(/\.$/, '')) && !/^tab\.$/i.test(h[1]) || /^figs/i.test(h[1]);
      let word = isFig ? (plural ? T.figurePlural : T.figure) : (plural ? T.tablePlural : T.table);
      // sentence-initial: capitalise
      const pre = m.text.slice(0, h.index).replace(/\s+$/, '');
      if (!pre || /[.!?]$/.test(pre)) word = word[0].toUpperCase() + word.slice(1);
      let num = h[3];
      if (!isFig && (C.tableNumbering === 'roman' || T.tableNumbering === 'roman') && /^\d+$/.test(num)) num = intToRoman(Number(num));
      if (!isFig && C.tableNumbering !== 'roman' && /^[IVX]+$/.test(num)) continue; // leave roman → arabic to the author
      const want = word + ' ' + num;
      if (h[0] !== want) ctx.edit(b, h.index, h.index + h[0].length, [{ text: want }], isFig ? 'figure cross-reference' : 'table cross-reference');
    }
  }
}

export function applyKeywordsAbstract(ctx) {
  const { blocks, profile } = ctx;
  for (const b of blocks) {
    if (b.role === 'keywords') {
      const m = model(b.p);
      let s = b.inlineLabelLen || 0;
      if (s) ctx.edit(b, 0, s, [{ text: profile.keywords.label + ':', b: true }, { text: ' ' }], 'keywords label');
      const m2 = model(b.p);
      s = s ? profile.keywords.label.length + 2 : 0;
      const seps = [...m2.text.slice(s).matchAll(/\s*[;,·•|]\s*/g)].reverse();
      const want = profile.keywords.sep;
      for (const x of seps) { if (x[0] === want) continue; if (x.index + s + x[0].length >= m2.text.replace(/[\s.]+$/, '').length) continue; ctx.edit(b, s + x.index, s + x.index + x[0].length, [{ text: want }], 'keyword separator'); }
      void m;
    }
    if (b.role === 'abstract' && b.inlineLabelLen) {
      ctx.edit(b, 0, b.inlineLabelLen, [{ text: profile.abstract.label + ':', b: true }, { text: ' ' }], 'abstract label');
      b.inlineLabelLen = profile.abstract.label.length + 2;
    }
  }
}

// Move figure+caption (and optionally tables) to the end of the manuscript, after references.
export function applyPlacement(ctx) {
  const { blocks, profile, pkg } = ctx;
  if (profile.figurePlacement !== 'end' && profile.tablePlacement !== 'end') return;
  const sect = kids(pkg.body, 'w:sectPr')[0];
  const moved = [];
  for (let k = 0; k < blocks.length; k++) {
    const b = blocks[k];
    if (profile.figurePlacement === 'end' && b.role === 'caption-figure') {
      const group = [b.p];
      const prev = blocks[k - 1], prev2 = blocks[k - 2];
      if (prev && prev.role === 'figure') group.unshift(prev.p); else if (prev && prev.role === 'empty' && prev2 && prev2.role === 'figure') group.unshift(prev2.p);
      moved.push(group);
    }
    if (profile.tablePlacement === 'end' && b.role === 'caption-table') {
      let tbl = b.p.nextSibling; while (tbl && tbl.nodeType !== 1) tbl = tbl.nextSibling;
      if (tbl && tbl.nodeName === 'w:tbl') moved.push([b.p, tbl]);
    }
  }
  for (const g of moved) for (const n of g) { if (sect) pkg.body.insertBefore(n, sect); else pkg.body.appendChild(n); }
  if (moved.length) ctx.log('layout', `Moved ${moved.length} figure/table block(s) to the end of the manuscript.`);
}

export { setPara, setRunFont, twips, textRuns, insertAfter, parseXml };
