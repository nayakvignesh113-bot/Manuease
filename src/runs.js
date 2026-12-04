// Paragraph text model: maps a paragraph's visible text to the w:r / w:t nodes that hold it,
// and lets us replace character ranges without disturbing equations, images, symbols or fields.
import { kids, kid, mk, remove, insertAfter, ensureFirst, ensure, all } from './xml.js';

export const ATOM = '￼'; // placeholder for equations, drawings, objects, symbols (never editable)

const ATOM_RUN_CHILDREN = new Set(['w:drawing', 'w:pict', 'w:object', 'w:sym', 'w:footnoteReference', 'w:endnoteReference', 'mc:AlternateContent', 'w:fldChar', 'w:ptab']);

// Walk the paragraph and build pieces.
export function model(p) {
  const pieces = [];
  let pos = 0;
  const fieldStack = []; // {state:'instr'|'result', id}
  let fieldSeq = 0;
  const push = (o) => { o.start = pos; pos += o.len; pieces.push(o); };

  function walk(el, ctx) {
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      const n = c.nodeName;
      if (n === 'w:pPr' || n === 'w:del' || n === 'w:moveFrom' || n === 'w:bookmarkStart' || n === 'w:bookmarkEnd' || n === 'w:proofErr' || n === 'w:commentRangeStart' || n === 'w:commentRangeEnd') continue;
      if (n === 'm:oMath' || n === 'm:oMathPara') { push({ kind: 'atom', node: c, run: null, len: 1, text: ATOM, atom: 'equation', ctx }); continue; }
      if (n === 'w:fldSimple') { const id = ++fieldSeq; walk(c, { ...ctx, field: { id, simple: true, instr: c.getAttribute('w:instr') || '', node: c } }); continue; }
      if (n === 'w:r') { handleRun(c, ctx); continue; }
      // hyperlink, ins, smartTag, sdt/sdtContent, customXml, moveTo, dir, bdo
      if (n === 'w:sdt') { const sc = kid(c, 'w:sdtContent'); if (sc) walk(sc, ctx); continue; }
      walk(c, ctx);
    }
  }
  function handleRun(r, ctx) {
    for (const c of kids(r)) {
      const n = c.nodeName;
      if (n === 'w:rPr') continue;
      if (n === 'w:fldChar') {
        const t = c.getAttribute('w:fldCharType');
        if (t === 'begin') fieldStack.push({ id: ++fieldSeq, state: 'instr', instr: '', runs: [r] });
        else if (t === 'separate') { const f = fieldStack[fieldStack.length - 1]; if (f) { f.state = 'result'; f.sepRun = r; } }
        else if (t === 'end') { const f = fieldStack.pop(); if (f) f.endRun = r; }
        continue;
      }
      const f = fieldStack[fieldStack.length - 1];
      if (n === 'w:instrText') { if (f) f.instr += c.textContent; continue; }
      if (f && f.state === 'instr') continue; // hidden instruction part
      const field = f ? { id: f.id, instr: f.instr, complex: f } : ctx.field || null;
      if (n === 'w:t') { const t = c.textContent; if (t.length) push({ kind: 't', node: c, run: r, len: t.length, text: t, field }); }
      else if (n === 'w:tab') push({ kind: 'ws', node: c, run: r, len: 1, text: '\t', field });
      else if (n === 'w:br' || n === 'w:cr') push({ kind: 'ws', node: c, run: r, len: 1, text: '\n', field });
      else if (n === 'w:noBreakHyphen') push({ kind: 'ws', node: c, run: r, len: 1, text: '-', field });
      else if (n === 'w:softHyphen') continue;
      else if (ATOM_RUN_CHILDREN.has(n) || n === 'w:drawing') push({ kind: 'atom', node: c, run: r, len: 1, text: ATOM, atom: n.replace(/^\w+:/, ''), field });
    }
  }
  walk(p, {});
  return { p, pieces, text: pieces.map((x) => x.text).join('') };
}

export function paraText(p) { return model(p).text; }

export function runProps(run) {
  const o = { b: false, i: false, sup: false, sub: false, font: null, size: null, smallCaps: false, caps: false };
  if (!run) return o;
  const rPr = kid(run, 'w:rPr');
  if (!rPr) return o;
  const on = (n) => { const e = kid(rPr, n); if (!e) return false; const v = e.getAttribute('w:val'); return !(v === '0' || v === 'false' || v === 'none'); };
  o.b = on('w:b'); o.i = on('w:i'); o.smallCaps = on('w:smallCaps'); o.caps = on('w:caps');
  const va = kid(rPr, 'w:vertAlign'); if (va) { const v = va.getAttribute('w:val'); o.sup = v === 'superscript'; o.sub = v === 'subscript'; }
  const f = kid(rPr, 'w:rFonts'); if (f) o.font = f.getAttribute('w:ascii') || f.getAttribute('w:hAnsi') || null;
  const sz = kid(rPr, 'w:sz'); if (sz) o.size = Number(sz.getAttribute('w:val')) / 2;
  return o;
}
export function propsAt(m, pos) {
  for (const pc of m.pieces) if (pos >= pc.start && pos < pc.start + pc.len) return runProps(pc.run);
  return runProps(null);
}

// Split a run so that `pos` (paragraph offset) falls on a run boundary.
function splitAt(m, pos) {
  for (const pc of m.pieces) {
    if (!pc.run) continue;
    const runPieces = m.pieces.filter((x) => x.run === pc.run);
    const rs = runPieces[0].start, re = runPieces[runPieces.length - 1].start + runPieces[runPieces.length - 1].len;
    if (!(pos > rs && pos < re)) continue;
    const run = pc.run, doc = run.ownerDocument;
    const r2 = mk(doc, 'w:r');
    const rPr = kid(run, 'w:rPr'); if (rPr) r2.appendChild(rPr.cloneNode(true));
    // find piece containing pos
    const target = runPieces.find((x) => pos >= x.start && pos < x.start + x.len);
    let moveFrom;
    if (target.start === pos) moveFrom = target.node; // boundary between children
    else {
      // split w:t
      const off = pos - target.start;
      const t = target.node; const full = t.textContent;
      t.textContent = full.slice(0, off); t.setAttribute('xml:space', 'preserve');
      const t2 = mk(doc, 'w:t', { 'xml:space': 'preserve' }, [full.slice(off)]);
      insertAfter(t2, t);
      moveFrom = t2;
    }
    // move moveFrom and following siblings into r2
    let n = moveFrom;
    while (n) { const nx = n.nextSibling; r2.appendChild(n); n = nx; }
    insertAfter(r2, run);
    return true;
  }
  return false;
}

function rebuild(m) { const n = model(m.p); m.pieces = n.pieces; m.text = n.text; }

export function newRun(doc, baseRun, text, props = {}) {
  const r = mk(doc, 'w:r');
  let rPr = baseRun && kid(baseRun, 'w:rPr') ? kid(baseRun, 'w:rPr').cloneNode(true) : null;
  if (rPr) for (const n of ['w:vertAlign', 'w:b', 'w:bCs', 'w:i', 'w:iCs', 'w:smallCaps', 'w:caps', 'w:rStyle']) for (const c of kids(rPr, n)) remove(c);
  if (props.b || props.i || props.sup || props.sub || props.smallCaps || props.caps) {
    rPr = rPr || mk(doc, 'w:rPr');
    const add = (n, a) => { const e = ensure(rPr, n); if (a) for (const k in a) e.setAttribute(k, a[k]); };
    if (props.b) { add('w:b'); add('w:bCs'); }
    if (props.i) { add('w:i'); add('w:iCs'); }
    if (props.smallCaps) add('w:smallCaps');
    if (props.caps) add('w:caps');
    if (props.sup) add('w:vertAlign', { 'w:val': 'superscript' });
    if (props.sub) add('w:vertAlign', { 'w:val': 'subscript' });
  }
  if (rPr && rPr.firstChild) r.appendChild(rPr);
  // tabs/newlines inside text become w:tab / w:br
  const parts = String(text).split(/(\t|\n)/);
  for (const part of parts) {
    if (part === '') continue;
    if (part === '\t') r.appendChild(mk(doc, 'w:tab'));
    else if (part === '\n') r.appendChild(mk(doc, 'w:br'));
    else r.appendChild(mk(doc, 'w:t', { 'xml:space': 'preserve' }, [part]));
  }
  return r;
}

/** Replace text range [a,b) with styled segments [{text, b,i,sup,sub,smallCaps}]. Returns false if range touches an atom. */
export function replaceRange(m, a, b, segments, opts = {}) {
  if (a > b) return false;
  for (const pc of m.pieces) if (pc.kind === 'atom' && pc.start < b && pc.start + pc.len > a) return false;
  if (a < b) {
    splitAt(m, a); rebuild(m); splitAt(m, b); rebuild(m);
  } else { splitAt(m, a); rebuild(m); }
  const covered = [];
  for (const pc of m.pieces) if (pc.run && pc.start >= a && pc.start + pc.len <= b && !covered.includes(pc.run)) covered.push(pc.run);
  let anchor, base;
  if (covered.length) { anchor = covered[0]; base = opts.baseRun || covered[0]; }
  else {
    // insertion point: run starting at a, else after run ending at a
    const after = m.pieces.find((x) => x.run && x.start === a);
    const before = [...m.pieces].reverse().find((x) => x.run && x.start + x.len === a);
    base = opts.baseRun || (before && before.run) || (after && after.run) || null;
    if (after) anchor = after.run;
    else if (before) { const doc = m.p.ownerDocument; const runs = segments.filter((s) => s.text !== '').map((s) => newRun(doc, base, s.text, s)); let ref = before.run; for (const r of runs) { insertAfter(r, ref); ref = r; if (opts.created) opts.created.push(r); } rebuild(m); return true; }
    else { const doc = m.p.ownerDocument; for (const s of segments) if (s.text !== '') { const r = newRun(doc, base, s.text, s); m.p.appendChild(r); if (opts.created) opts.created.push(r); } rebuild(m); return true; }
  }
  const doc = m.p.ownerDocument;
  for (const s of segments) if (s.text !== '') { const r = newRun(doc, base, s.text, s); anchor.parentNode.insertBefore(r, anchor); if (opts.created) opts.created.push(r); }
  for (const r of covered) remove(r);
  rebuild(m);
  return true;
}

/** Apply run formatting (bold etc.) to range without changing text. */
export function formatRange(m, a, b, props) {
  for (const pc of m.pieces) if (pc.run && pc.start < b && pc.start + pc.len > a && pc.kind === 'atom') return false;
  splitAt(m, a); rebuild(m); splitAt(m, b); rebuild(m);
  for (const pc of m.pieces) {
    if (!pc.run || pc.start < a || pc.start + pc.len > b) continue;
    const rPr = ensureFirst(pc.run, 'w:rPr');
    for (const [k, v] of Object.entries(props)) {
      const tag = { b: ['w:b', 'w:bCs'], i: ['w:i', 'w:iCs'], smallCaps: ['w:smallCaps'], caps: ['w:caps'] }[k];
      if (!tag) continue;
      for (const t of tag) { for (const c of kids(rPr, t)) remove(c); if (v) ensure(rPr, t); else { const e = ensure(rPr, t); e.setAttribute('w:val', '0'); } }
    }
  }
  return true;
}

/** Collect every w:p in body order including inside tables, with a flag for table membership. */
export function bodyParagraphs(body) {
  const out = [];
  function walk(el, inTable) {
    for (let c = el.firstChild; c; c = c.nextSibling) {
      if (c.nodeType !== 1) continue;
      if (c.nodeName === 'w:p') out.push({ p: c, inTable });
      else if (c.nodeName === 'w:tbl') walk(c, true);
      else if (['w:tr', 'w:tc', 'w:sdt', 'w:sdtContent', 'w:customXml', 'w:ins', 'w:moveTo'].includes(c.nodeName)) walk(c, inTable);
    }
  }
  walk(body, false);
  return out;
}
export function countIn(el, names) { const o = {}; for (const n of names) o[n] = all(el, n).length; return o; }
