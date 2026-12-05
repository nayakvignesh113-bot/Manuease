// Manuscript structure recognition (deterministic heuristics; every decision can be overridden in the UI).
import { kid, kids, all } from './xml.js';
import { model, runProps, ATOM, bodyParagraphs } from './runs.js';
import { styleMap } from './docx.js';

export const FRONT_HEADS = [
  ['abstract', /^abstract$/i], ['highlights', /^(research\s+)?highlights$/i], ['graphical-abstract', /^graphical\s+abstract$/i],
  ['keywords', /^(key\s*-?\s*words|index\s+terms)$/i], ['nomenclature', /^(nomenclature|abbreviations|list of symbols|notation)$/i],
];
export const BACK_HEADS = [
  ['acknowledgements', /^acknowledge?ments?$/i], ['funding', /^(funding|funding sources?|financial support)( statement| information)?$/i],
  ['credit', /^(credit authorship contribution statement|author(s'|s’|s)? contributions?( statement)?|authors?['’]? contributions?)$/i],
  ['competing-interest', /^(declaration of competing interests?|(declaration of |statement of )?(conflicts?|competing interests?)( of interests?)?( statement)?|disclosure statement)$/i],
  ['data-availability', /^(data availability( statement)?|availability of data( and materials?)?|data and code availability)$/i],
  ['ai-declaration', /^declaration of generative ai.*$/i], ['ethics', /^(ethics( approval)?( statement)?|ethical approval|institutional review board statement|informed consent statement)$/i],
  ['supplementary', /^(supplementary (materials?|data|information)|appendix [a-z]\. supplementary.*|supporting information)$/i],
  ['appendix', /^(appendix|appendices)(\s+[A-Z0-9]+)?(\s*[.:]\s*.*)?$/i], ['declarations', /^declarations$/i],
  ['references', /^(references?( cited)?|bibliography|literature cited|works cited|reference list)$/i],
  ['figures', /^(figures?|figure captions|figure legends|list of figures|tables?|list of tables|tables and figures|figures and tables)$/i],
];
const SECTION_WORDS = /^(introduction|background|literature review|materials?( and methods?)?|methods?|methodology|experimental( details| procedure| setup| work)?|experiments?|results?( and discussions?)?|discussions?|conclusions?|concluding remarks|summary|theory|model(l)?ing|numerical (model|simulation)|simulation|analysis|future (work|scope))$/i;
export const CAPTION_FIG = /^(Fig(?:ure)?s?\.?|FIG\.?|FIGURE)\s*((\d+)|([IVXLC]+))([a-z]?)\b\s*[.:\-–—|]?\s*/;
export const CAPTION_TAB = /^(Table|TABLE|Tab\.)\s*((\d+)|([IVXLC]+))([a-z]?)\b\s*[.:\-–—|]?\s*/;
const NUM_PREFIX = /^((?:\d+\.)*\d+)(\.?)(\s+|\t)(?=\S)/;
const ROMAN_PREFIX = /^([IVX]+)\.(\s+|\t)(?=\S)/;
const ALPHA_PREFIX = /^([A-H])\.(\s+|\t)(?=[A-Z])/;
const APPX_PREFIX = /^([A-Z])\.((?:\d+\.)*\d+)\.?(\s+|\t)(?=\S)/;

export function romanToInt(s) { const v = { I: 1, V: 5, X: 10, L: 50, C: 100 }; let t = 0; for (let i = 0; i < s.length; i++) { const a = v[s[i]], b = v[s[i + 1]] || 0; t += a < b ? -a : a; } return t; }
export function intToRoman(n) { const t = [[100, 'C'], [90, 'XC'], [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I']]; let s = ''; for (const [v, r] of t) while (n >= v) { s += r; n -= v; } return s; }

export function classifyHeadText(t) {
  const clean = t.replace(/[:.]\s*$/, '').trim();
  for (const [k, re] of FRONT_HEADS) if (re.test(clean)) return { kind: 'front', key: k };
  for (const [k, re] of BACK_HEADS) if (re.test(clean)) return { kind: 'back', key: k };
  return null;
}

export function stripHeadingNumber(text) {
  let m;
  if ((m = text.match(APPX_PREFIX))) return { prefix: m[0], label: m[1] + '.' + m[2], depth: m[2].split('.').length + 1, body: text.slice(m[0].length), scheme: 'appendix' };
  if ((m = text.match(NUM_PREFIX))) return { prefix: m[0], label: m[1], depth: m[1].split('.').length, body: text.slice(m[0].length), scheme: 'arabic' };
  if ((m = text.match(ROMAN_PREFIX))) return { prefix: m[0], label: m[1], depth: 1, body: text.slice(m[0].length), scheme: 'roman' };
  if ((m = text.match(ALPHA_PREFIX))) return { prefix: m[0], label: m[1], depth: 2, body: text.slice(m[0].length), scheme: 'alpha' };
  return { prefix: '', label: '', depth: 0, body: text, scheme: 'none' };
}

function inlineLabel(text) {
  const m = text.match(/^(abstract|key\s*-?\s*words|index terms|highlights)\s*([:—–.-])\s*/i);
  if (!m) return null;
  const k = /^abs/i.test(m[1]) ? 'abstract' : /^high/i.test(m[1]) ? 'highlights' : 'keywords';
  return { key: k, labelLen: m[0].length };
}

export function analyse(pkg) {
  const smap = styleMap(pkg);
  const paras = bodyParagraphs(pkg.body);
  const blocks = paras.map(({ p, inTable }, i) => {
    const m = model(p);
    const text = m.text;
    const pPr = kid(p, 'w:pPr');
    const sid = pPr && kid(pPr, 'w:pStyle') ? kid(pPr, 'w:pStyle').getAttribute('w:val') : null;
    let st = sid ? smap[sid] : null;
    let sname = st ? st.name : '';
    let olvl = pPr && kid(pPr, 'w:outlineLvl') ? Number(kid(pPr, 'w:outlineLvl').getAttribute('w:val')) : null;
    for (let s = st, g = 0; s && olvl === null && g < 8; s = smap[s.basedOn], g++) if (s.outlineLvl !== null && s.outlineLvl < 9) olvl = s.outlineLvl;
    const textPieces = m.pieces.filter((x) => x.kind === 't' && x.text.trim());
    const allBold = textPieces.length > 0 && textPieces.every((x) => runProps(x.run).b || /bold|heading/i.test(sname));
    const atoms = m.pieces.filter((x) => x.kind === 'atom');
    return {
      i, p, inTable, text, trimmed: text.replace(ATOM, ' ').trim(), styleId: sid, styleName: sname, outlineLvl: olvl, allBold,
      hasNumPr: !!(pPr && kid(pPr, 'w:numPr')),
      nEq: all(p, 'm:oMath').length, hasEqPara: all(p, 'm:oMathPara').length > 0,
      nImg: atoms.filter((x) => ['drawing', 'pict', 'object', 'AlternateContent'].includes(x.atom)).length,
      role: 'body', level: 0,
    };
  });

  // Pass 1: obvious roles
  for (const b of blocks) {
    const t = b.trimmed;
    if (!t && !b.nImg && !b.nEq) { b.role = 'empty'; continue; }
    if (b.inTable) { b.role = 'table-cell'; continue; }
    if (b.nImg && t.length < 4) { b.role = 'figure'; continue; }
    if ((b.hasEqPara || b.nEq) && t.replace(/\(\s*[A-Z]?\d+[a-z]?\s*\)/, '').replace(/[\s,.;]/g, '').length === 0) { b.role = 'equation'; continue; }
    if (/^caption$/i.test(b.styleName) || CAPTION_FIG.test(t) || CAPTION_TAB.test(t)) {
      const mf = t.match(CAPTION_FIG), mt = t.match(CAPTION_TAB);
      // a caption must not be a sentence beginning "Fig. 3 shows ..."
      const m = mf || mt;
      if (m) {
        const rest = t.slice(m[0].length);
        // "Fig. 9 (a) illustrates…", "Figure 6 shown the…" are sentences, not captions: after the label (and any panel
        // letters) a caption starts with a capital letter or a symbol; a sentence continues with a lower-case word.
        const afterPanels = rest.replace(/^(\(?[a-z](?:[–,-][a-z])?\)\s*(?:and\s*\(?[a-z]\)\s*)?)+/, '');
        const looksSentence = /^(shows?|shown|presents?|depicts?|illustrates?|gives?|lists?|summari[sz]es?|compares?|reveals?|indicates?|displays?|and|demonstrates?|is|are|was|were|has|have|clearly|also)\b/i.test(afterPanels) || /^[a-z]{2,}/.test(afterPanels);
        if (!looksSentence || /^caption$/i.test(b.styleName)) { b.role = mf ? 'caption-figure' : 'caption-table'; b.capNum = m[3] ? Number(m[3]) : romanToInt(m[4]); b.capSub = m[5] || ''; continue; }
      }
    }
    if (/^title$/i.test(b.styleName)) { b.role = 'title'; continue; }
    const il = inlineLabel(t);
    if (il && t.length > il.labelLen + 2) { b.role = il.key; b.inlineLabelLen = il.labelLen; continue; }
    const hk = classifyHeadText(t);
    const headingStyle = /^heading\s*\d|^titre|^überschrift/i.test(b.styleName) || (b.outlineLvl !== null && b.outlineLvl < 6);
    if (hk && t.length < 90) { b.role = 'heading'; b.headKind = hk.kind; b.headKey = hk.key; b.level = 1; const n = stripHeadingNumber(t); b.num = n; continue; }
    const n = stripHeadingNumber(t);
    const words = t.split(/\s+/).length;
    const short = t.length <= 130 && words <= 16;
    const endsLikeSentence = /[;:,]$/.test(t) || (/\.$/.test(t) && words > 8);
    let lvl = 0;
    if (headingStyle) lvl = b.outlineLvl !== null ? b.outlineLvl + 1 : Number((b.styleName.match(/(\d)/) || [0, 1])[1]);
    else if (n.depth && short && !endsLikeSentence && /^[A-Z(]/.test(n.body) && !b.nEq) lvl = n.depth;
    else if (b.allBold && short && !endsLikeSentence && t.length < 100 && !b.nEq) lvl = SECTION_WORDS.test(n.body) ? 1 : -1; // level resolved later
    else if (SECTION_WORDS.test(n.body) && t.length < 40) lvl = 1;
    if (lvl) { b.role = 'heading'; b.level = lvl; b.num = n; b.headKind = 'section'; }
  }

  // Pass 2: front matter — title / authors before abstract
  const firstAbs = blocks.findIndex((b) => b.role === 'abstract' || (b.role === 'heading' && b.headKey === 'abstract'));
  const firstSection = blocks.findIndex((b) => b.role === 'heading' && b.headKind === 'section');
  const frontEnd = firstAbs >= 0 ? firstAbs : firstSection >= 0 ? firstSection : 0;
  let titleSet = blocks.some((b) => b.role === 'title');
  for (let k = 0; k < frontEnd; k++) {
    const b = blocks[k];
    if (b.role === 'empty') continue;
    if (!titleSet && b.trimmed.length > 10) { b.role = 'title'; titleSet = true; continue; }
    if (b.role === 'body' || b.role === 'heading') { b.role = 'front'; b.level = 0; }
  }

  // Pass 3: section ranges for headed front/back sections
  let cur = null;
  for (const b of blocks) {
    if (b.role === 'heading') { cur = b.headKind === 'section' ? null : b.headKey; continue; }
    if (b.role === 'empty' || b.role === 'table-cell') continue;
    if (cur === 'abstract' && b.role === 'body') b.role = 'abstract';
    else if (cur === 'keywords' && b.role === 'body') b.role = 'keywords';
    else if (cur === 'highlights' && b.role === 'body') b.role = 'highlights';
    else if (cur === 'references' && ['body', 'front'].includes(b.role)) b.role = 'reference';
    else if (cur && b.role === 'body') { b.role = 'back-body'; b.backKey = cur; }
  }
  // Inline "Abstract:" paragraph followed by more abstract paragraphs until keywords/heading
  // Unresolved bold headings (-1): infer level from numbering context
  for (const b of blocks) if (b.role === 'heading' && b.level === -1) b.level = 2;
  // Normalise section levels: author numbering (1, 2.1, 3.2.1) wins; otherwise shift style levels so the top level is 1
  const secs = blocks.filter((b) => b.role === 'heading' && b.headKind === 'section');
  const styleLv = secs.filter((b) => !(b.num && b.num.depth && b.num.scheme === 'arabic')).map((b) => b.level);
  const minL = styleLv.length ? Math.min(...styleLv) : 1;
  for (const b of secs) {
    if (b.num && b.num.depth && (b.num.scheme === 'arabic' || b.num.scheme === 'appendix')) b.level = b.num.depth;
    else b.level = Math.max(1, b.level - minL + 1);
  }
  // Bibliography without a heading: Zotero/Mendeley bibliography field
  const bib = detectBibField(blocks);
  if (bib.length) for (const b of bib) if (b.role !== 'heading') b.role = 'reference';
  // Body paragraphs after references that are not references are fine (figures at end etc.)
  return { blocks, styleMap: smap };
}

function detectBibField(blocks) {
  // Fields can span paragraphs (Zotero/Mendeley/EndNote bibliography). Track the field stack document-wide.
  const out = [];
  const stack = [];
  for (const b of blocks) {
    let touched = stack.some((f) => f.bib && f.state === 'result');
    for (const r of all(b.p, 'w:r')) {
      for (const c of kids(r)) {
        if (c.nodeName === 'w:fldChar') {
          const t = c.getAttribute('w:fldCharType');
          if (t === 'begin') stack.push({ instr: '', state: 'instr' });
          else if (t === 'separate' && stack.length) { const f = stack[stack.length - 1]; f.state = 'result'; f.bib = /ZOTERO_BIBL|Mendeley Bibliography|EN\.REFLIST|CSL_BIBLIOGRAPHY/i.test(f.instr); }
          else if (t === 'end') stack.pop();
        } else if (c.nodeName === 'w:instrText' && stack.length) stack[stack.length - 1].instr += c.textContent;
        else if (c.nodeName === 'w:t' && stack.some((f) => f.bib && f.state === 'result')) touched = true;
      }
    }
    for (const fs of all(b.p, 'w:fldSimple')) if (/ZOTERO_BIBL|CSL_BIBLIOGRAPHY/i.test(fs.getAttribute('w:instr') || '')) touched = true;
    if (touched && b.trimmed) out.push(b);
  }
  return out;
}

export function summarise(blocks) {
  const c = {};
  for (const b of blocks) c[b.role] = (c[b.role] || 0) + 1;
  return c;
}
export { kids };
