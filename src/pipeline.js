// Orchestrates analysis → references → citations → formatting → integrity verification → report.
import { loadDocx, saveDocx } from './docx.js';
import { analyse } from './structure.js';
import { model, replaceRange, formatRange, runProps, ATOM, bodyParagraphs } from './runs.js';
import { parseReference, parseTrusted, cleanDoi, yearOfItem } from './refs.js';
import { detectCitations, narrativeFromBefore, firstAppearanceOrder } from './citations.js';
import { makeEngine, htmlToSegments, parseStyleInfo, segmentsText } from './csl.js';
import { applyPage, applyStyles, applyHeadings, applyBody, applyCaptions, applyInTextRefs, applyKeywordsAbstract, applyPlacement, setRunFont, setPara, twips } from './format.js';
import { all, kids, kid, mk, remove } from './xml.js';
import { checkCompliance } from './compliance.js';
import { planBlind, makeBlind } from './blind.js';

const STRUCT_TAGS = ['m:oMath', 'm:oMathPara', 'w:drawing', 'w:pict', 'w:object', 'w:tbl', 'w:tr', 'w:tc', 'w:sym', 'w:footnoteReference', 'w:endnoteReference', 'w:sectPr'];

export async function openManuscript(buf) {
  const pkg = await loadDocx(buf);
  const { blocks } = analyse(pkg);
  const refs = extractReferences(blocks);
  const cit = detectCitations(blocks, refs);
  return { pkg, blocks, refs, cit };
}

export function extractReferences(blocks) {
  const refBlocks = blocks.filter((b) => b.role === 'reference' && b.trimmed.length);
  const LABEL = /^\s*(\[\s*\d+\s*\]|\(\s*\d+\s*\)|\d+\s*[.)]\s|\d+\t)/;
  const labelled = refBlocks.filter((b) => LABEL.test(b.trimmed) || b.hasNumPr).length;
  const numberedList = refBlocks.length && labelled / refBlocks.length >= 0.7;
  const refs = [];
  for (const b of refBlocks) {
    const t = b.trimmed;
    const hasLabel = LABEL.test(t) || b.hasNumPr;
    // In a numbered list, an unnumbered paragraph is the rest of the previous reference (a hard line break in the source)
    if (numberedList && !hasLabel && refs.length) {
      const prev = refs[refs.length - 1];
      const joined = prev.raw.replace(/-$/, '') + (prev.raw.endsWith('-') ? '' : ' ') + t;
      const r = parseReference(joined); r.block = prev.block; r.blocks = [...(prev.blocks || [prev.block]), b.i]; r.label = prev.label; r.merged = true;
      refs[refs.length - 1] = r;
      continue;
    }
    if (t.length < 15) continue;
    const r = parseReference(t);
    r.block = b.i;
    if (!r.label && b.hasNumPr) r.label = String(refs.length + 1);
    refs.push(r);
  }
  return refs;
}

/** Re-run citation detection after the user edits roles/references in the UI. */
export function reanalyse(state) {
  state.refs = state.refs.length ? state.refs : extractReferences(state.blocks);
  state.cit = detectCitations(state.blocks, state.refs);
  return state;
}

function charBag(s) { const o = new Map(); for (const ch of s.toLowerCase()) if (/[\p{L}\p{N}]/u.test(ch)) o.set(ch, (o.get(ch) || 0) + 1); return o; }
function bagMinus(a, b) { const o = new Map(a); for (const [k, v] of b) o.set(k, (o.get(k) || 0) - v); return o; }
function bagEq(a, b) { const keys = new Set([...a.keys(), ...b.keys()]); const diff = []; for (const k of keys) { const x = a.get(k) || 0, y = b.get(k) || 0; if (x !== y) diff.push(`${k}:${x}→${y}`); } return diff; }
function subText(m) { return m.pieces.filter((pc) => pc.run && runProps(pc.run).sub).map((pc) => pc.text).join(''); }

/**
 * Format the manuscript.
 * opts: {profile, styleXml, localeXml, refItems (final CSL items aligned with state.refs + newRefs), onProgress}
 */
export async function formatManuscript(state, opts) {
  const { pkg, blocks } = state;
  const profile = opts.profile;
  const logLines = [];
  const edits = [];
  const created = new Set();
  const ctx = {
    pkg, blocks, profile, recased: [],
    log: (cat, msg) => logLines.push({ cat, msg }),
    edit(b, a, e, segs, reason) {
      const m = model(b.p);
      const old = m.text.slice(a, e);
      const newText = segmentsText(segs);
      const lockedField = m.pieces.find((pc) => pc.field && pc.start < Math.max(e, a + 1) && pc.start + pc.len > a && !/ZOTERO|CSL_CITATION|EN\.CITE|Mendeley/i.test(pc.field.instr || ''));
      if (lockedField) { ctx.log('skipped', `Left "${old || m.text.slice(a, a + 20)}" in paragraph ${b.i + 1} unchanged: it is a Word field (${(lockedField.field.instr || '').trim().split(/\s+/)[0] || 'field'}) that Word would overwrite. Update it in Word if needed.`); return false; }
      if (old === newText) { const bold = segs.some((s) => s.b); if (bold && segs.length) { let pos = a; for (const sg of segs) { if (sg.b) formatRange(m, pos, pos + sg.text.length, { b: true }); pos += sg.text.length; } } return true; }
      const removedSub = m.pieces.filter((pc) => pc.run && pc.start >= a && pc.start + pc.len <= e && runProps(pc.run).sub).map((pc) => pc.text).join('');
      const out = [];
      const ok = replaceRange(m, a, e, segs, { created: out });
      if (!ok) { ctx.log('skipped', `Could not change "${old}" in paragraph ${b.i + 1} (it touches an equation, image or symbol).`); return false; }
      out.forEach((r) => created.add(r));
      edits.push({ block: b.i, role: b.role, reason, from: old, to: newText, removedSub });
      return true;
    },
  };

  // ---------- integrity snapshot (before) ----------
  const refBlocks = new Set(blocks.filter((b) => b.role === 'reference').map((b) => b.p));
  const before = new Map();
  for (const b of blocks) { if (refBlocks.has(b.p)) continue; const m = model(b.p); before.set(b.p, { text: m.text, sub: subText(m) }); }
  const structBefore = {}; for (const t of STRUCT_TAGS) structBefore[t] = all(pkg.body, t).length;
  const structRefs = {}; for (const t of STRUCT_TAGS) structRefs[t] = 0;
  for (const p of refBlocks) for (const t of STRUCT_TAGS) structRefs[t] += all(p, t).length;

  // ---------- citations & bibliography ----------
  const allRefs = state.refs.concat(state.cit.newRefs || []);
  const items = opts.refItems || allRefs.map((r) => r.csl);
  items.forEach((it, i) => { it.id = 'r' + i; if (it.DOI) it.DOI = cleanDoi(it.DOI); });
  const info = parseStyleInfo(opts.styleXml);
  const { order, uncited } = firstAppearanceOrder(state.cit.clusters, items.length);
  const engine = makeEngine(opts.styleXml, opts.localeXml, items);
  const regOrder = order.concat(uncited).map((i) => 'r' + i);
  engine.updateItems(regOrder);
  const citeReport = { rendered: 0, unresolved: 0, keptAsIs: [] };

  // render clusters, last to first within each block
  const byBlock = new Map();
  for (const c of state.cit.clusters) { if (!byBlock.has(c.block)) byBlock.set(c.block, []); byBlock.get(c.block).push(c); }
  const numericTarget = info.format === 'numeric';
  for (const [bi, cl] of byBlock) {
    const b = blocks[bi];
    cl.sort((x, y) => y.start - x.start);
    for (const c of cl) {
      if (c.refIdx.some((i) => i < 0)) { citeReport.unresolved++; citeReport.keptAsIs.push(c.raw); continue; }
      let narrative = c.kind === 'narrative' || (c.kind !== 'paren' && !numericTarget && narrativeFromBefore(c, allRefs));
      const citeItems = c.refIdx.map((i, k) => { const o = { id: 'r' + i }; const L = c.locators && c.locators[k]; if (L && L.locator) { o.locator = L.locator; o.label = L.label || 'page'; } if (narrative && !numericTarget) o['suppress-author'] = true; return o; });
      let html;
      try { html = engine.makeCitationCluster(citeItems); } catch (e) { ctx.log('error', 'citeproc: ' + e.message); continue; }
      let segs = htmlToSegments(html);
      // Guard: a numbered citation must still cite the same number of works after rendering
      if (numericTarget) {
        const shown = segmentsText(segs).replace(/[^\d,;–\-\s]/g, ' ').trim();
        const n = shown ? shown.split(/[,;\s]+/).filter(Boolean).reduce((acc, part) => { const r = part.split(/[–-]/).map(Number); return acc + (r.length === 2 && r[1] >= r[0] ? r[1] - r[0] + 1 : 1); }, 0) : 0;
        const want = new Set(c.refIdx).size;
        if (n !== want) { ctx.log('skipped', `Left citation "${c.raw}" in paragraph ${b.i + 1} unchanged: re-rendering it would cite ${n} work(s) instead of ${want}.`); citeReport.keptAsIs.push(c.raw); continue; }
      }
      if (info.superscript) segs = segs.map((s) => ({ ...s, sup: true }));
      const m = model(b.p);
      let a = c.start, e = c.end;
      const prev = m.text[a - 1] || '';
      const isSup = segs.every((s) => s.sup);
      if (isSup) { if (prev === ' ' || prev === ' ') a -= 1; }
      else if (c.kind === 'sup' && prev && /[.,;:]/.test(prev) && !/\s/.test(m.text[a - 2] || ' ')) {
        // "text.12 More" → "text [12]. More"
        a -= 1; segs = [{ text: ' ' }, ...segs, { text: prev }];
      } else if (prev && !/[\s(\[–-]/.test(prev)) segs = [{ text: ' ' }, ...segs];
      if (narrative && numericTarget && c.kind === 'narrative') { /* keep author text, replace "(year)" */ }
      if (ctx.edit(b, a, e, segs, 'citation')) citeReport.rendered++;
    }
  }

  // bibliography
  const bib = engine.makeBibliography();
  const refParas = blocks.filter((b) => b.role === 'reference');
  let insertBefore = refParas.length ? refParas[0].p : null;
  const refHeading = blocks.find((b) => b.role === 'heading' && b.headKey === 'references');
  const doc = pkg.doc;
  const sect = kids(pkg.body, 'w:sectPr')[0];
  if (!insertBefore) {
    // no reference section: append heading + list before sectPr
    if (!refHeading) {
      const hp = mk(doc, 'w:p', null, [mk(doc, 'w:pPr', null, [mk(doc, 'w:pStyle', { 'w:val': 'Heading1' })]), mk(doc, 'w:r', null, [mk(doc, 'w:t', null, ['References'])])]);
      pkg.body.insertBefore(hp, sect || null);
      ctx.log('references', 'No reference section was found — added a "References" heading at the end.');
    }
    insertBefore = sect || null;
  }
  const parent = insertBefore ? insertBefore.parentNode : pkg.body;
  const meta = bib && bib[0] ? bib[0] : {};
  const entries = bib && bib[1] ? bib[1] : [];
  const maxLbl = Math.max(0, ...entries.map((h) => ((h.match(/csl-left-margin">([^<]*)</) || [0, ''])[1]).length));
  const hang = profile.references.hanging_cm ?? (meta['second-field-align'] ? Math.max(0.8, 0.25 * maxLbl + 0.3) : meta.hangingindent ? 1.27 : 0);
  const newRefParas = [];
  const trusted = (i) => {
    if (i >= state.refs.length) return true; // from Zotero/Mendeley/EndNote field data
    const r = state.refs[i];
    if (r.verified && r.verified.accept !== false && /^(verified|matched)/.test(r.verified.status)) return true;
    return parseTrusted(items[i]);
  };
  const keptRaw = [];
  entries.forEach((h, k) => {
    const id = meta.entry_ids && meta.entry_ids[k] ? meta.entry_ids[k][0] : null;
    const i = id ? Number(String(id).slice(1)) : -1;
    const html = h.replace(/\n\s*/g, '').replace(/^<div class="csl-entry">/, '').replace(/<\/div>$/, '');
    let segs = htmlToSegments(html).filter((s) => s.text !== '');
    { const t = segs.findIndex((x) => x.text.includes('\t')); if (t >= 0) { for (let j = 0; j <= t; j++) segs[j] = { ...segs[j], text: segs[j].text.replace(/^\s+/, '').replace(/\s+\t/, '\t') }; } }
    // tidy punctuation artefacts some CSL styles produce with missing fields (". ," / " ,")
    segs = segs.map((x) => ({ ...x, text: x.text.replace(/\.\s*,\s*/g, '. ').replace(/\s+,/g, ',').replace(/\s{2,}/g, ' ') }));
    // completeness guard: if the style dropped the title, year or (for web sources) the URL, keep the author's text instead
    let dropped = null;
    if (i >= 0 && i < state.refs.length && trusted(i)) {
      const txt = segmentsText(segs).toLowerCase();
      const it = items[i];
      const tw = (it.title || '').toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 3);
      if (tw.length && tw.filter((w) => txt.includes(w)).length / tw.length < 0.6) dropped = 'title';
      else if (yearOfItem(it) && !txt.includes(String(yearOfItem(it)))) dropped = 'year';
      else if (it.URL && ['webpage', 'document'].includes(it.type) && !txt.includes(it.URL.toLowerCase().slice(0, 30))) dropped = 'web address';
    }
    if (i >= 0 && (!trusted(i) || dropped)) {
      const lbl = (html.match(/<div class="csl-left-margin">([\s\S]*?)<\/div>/) || [])[1];
      const raw = state.refs[i].raw.replace(/^\s*(\[\s*\d+\s*\]|\(\s*\d+\s*\)|\d+\s*[.)]|\d+\t)\s*/, '');
      segs = lbl !== undefined ? [{ text: segmentsText(htmlToSegments(lbl)).trim() + '\t' }, { text: raw }] : [{ text: raw }];
      keptRaw.push({ n: k + 1, raw, why: dropped ? `this citation style leaves out the ${dropped}` : items[i] && items[i]._noTitle ? 'no article title; run the Crossref check to fill it in' : 'could not be read reliably' });
    }
    const p = mk(doc, 'w:p');
    const pPr = mk(doc, 'w:pPr'); p.appendChild(pPr);
    for (const s of segs) {
      const r = mk(doc, 'w:r');
      const rPr = mk(doc, 'w:rPr'); r.appendChild(rPr);
      if (s.i) rPr.appendChild(mk(doc, 'w:i'));
      if (s.b) rPr.appendChild(mk(doc, 'w:b'));
      if (s.smallCaps) rPr.appendChild(mk(doc, 'w:smallCaps'));
      if (s.sup || s.sub) rPr.appendChild(mk(doc, 'w:vertAlign', { 'w:val': s.sup ? 'superscript' : 'subscript' }));
      for (const part of s.text.split(/(\t)/)) { if (!part) continue; r.appendChild(part === '\t' ? mk(doc, 'w:tab') : mk(doc, 'w:t', { 'xml:space': 'preserve' }, [part])); }
      p.appendChild(r);
      setRunFont(r, profile.body.font, profile.body.size);
    }
    setPara(p, { line: profile.references.lineSpacing || profile.body.lineSpacing, after: 0, before: 0, jc: 'left', ind: hang ? { left: twips(hang), hanging: twips(hang) } : null });
    if (meta['second-field-align']) { const tabs = mk(doc, 'w:tabs', null, [mk(doc, 'w:tab', { 'w:val': 'left', 'w:pos': String(twips(hang)) })]); const sp = kid(pPr, 'w:spacing'); pPr.insertBefore(tabs, sp || null); }
    parent.insertBefore(p, insertBefore);
    newRefParas.push(p);
  });
  for (const b of refParas) remove(b.p);
  const groupWhy = (list) => Object.entries(list.reduce((g, x) => { (g[x.why] = g[x.why] || []).push(x.n); return g; }, {})).map(([why, ns]) => `${why[0].toUpperCase() + why.slice(1)}: #${ns.join(', #')}`).join('. ');
  if (keptRaw.length) ctx.log('references', `${keptRaw.length} of ${entries.length} reference(s) kept exactly as you wrote them, renumbered only — ${groupWhy(keptRaw)}.`);
  ctx.log('references', `Reference list rebuilt in "${info.title}" style: ${entries.length} entries${numericTarget ? ', numbered in order of first citation' : ''}.`);
  if (uncited.length) ctx.log('references', `${uncited.length} reference(s) are never cited in the text — kept at the end of the list and flagged for you.`);

  // ---------- remove reference-manager field codes ----------
  if (profile.removeFieldCodes) {
    const n = unlinkCitationFields(pkg);
    if (n) ctx.log('fields', `Converted ${n} reference-manager field(s) (Zotero/Mendeley/EndNote) to plain text.`);
  }
  repairFields(pkg, ctx);

  // ---------- optional equation markup repair ----------
  if (profile.repairEquationMarkup) {
    let n = 0;
    for (const d of all(pkg.body, 'm:d')) {
      const dPr = kid(d, 'm:dPr'); if (!dPr) continue;
      const sep = kid(dPr, 'm:sepChr');
      // An empty separator is meaningless when the bracket holds one element; some viewers then drop the bracket's contents.
      if (sep && (sep.getAttribute('m:val') || '') === '' && kids(d, 'm:e').length === 1) { remove(sep); n++; }
    }
    if (n) ctx.log('equations', `Equation markup repair: removed an empty separator setting from ${n} bracket(s). This has no visible effect in Word; it lets some phone and web viewers show the bracket contents.`);
  }

  // ---------- formatting ----------
  applyPage(ctx);
  applyStyles(ctx);
  applyKeywordsAbstract(ctx);
  applyCaptions(ctx);
  applyInTextRefs(ctx);
  applyHeadings(ctx);
  applyBody(ctx);
  applyPlacement(ctx);

  // ---------- integrity verification ----------
  const removedByBlock = new Map();
  for (const ed of edits) { const p = blocks[ed.block].p; if (!removedByBlock.has(p)) removedByBlock.set(p, { text: '', sub: '' }); const r = removedByBlock.get(p); r.text += ed.from; r.sub += ed.removedSub; }
  const integrity = { checkedChars: 0, blockIssues: [], structural: [] };
  for (const b of blocks) {
    const snap = before.get(b.p); if (!snap) continue;
    const m = model(b.p);
    const afterText = m.pieces.filter((pc) => !(pc.run && created.has(pc.run))).map((pc) => pc.text).join('');
    const rem = removedByBlock.get(b.p) || { text: '', sub: '' };
    const expect = bagMinus(charBag(snap.text), charBag(rem.text));
    const diff = bagEq(expect, charBag(afterText));
    integrity.checkedChars += snap.text.length;
    if (diff.length) integrity.blockIssues.push({ block: b.i, text: snap.text.slice(0, 80), diff: diff.slice(0, 10) });
    const subAfter = m.pieces.filter((pc) => pc.run && !created.has(pc.run) && runProps(pc.run).sub).map((pc) => pc.text).join('');
    const subExpect = bagMinus(charBag(snap.sub), charBag(rem.sub));
    const sd = bagEq(subExpect, charBag(subAfter));
    if (sd.length) integrity.blockIssues.push({ block: b.i, text: 'subscript text: ' + snap.text.slice(0, 60), diff: sd });
    const eqB = (snap.text.match(new RegExp(ATOM, 'g')) || []).length, eqA = (m.text.match(new RegExp(ATOM, 'g')) || []).length;
    if (eqB !== eqA) integrity.blockIssues.push({ block: b.i, text: snap.text.slice(0, 80), diff: [`objects ${eqB}→${eqA}`] });
  }
  for (const t of STRUCT_TAGS) {
    const a = all(pkg.body, t).length;
    const expectN = structBefore[t] - structRefs[t] + newRefParas.reduce((s, p) => s + all(p, t).length, 0);
    if (t === 'w:sectPr') continue;
    if (a !== expectN) integrity.structural.push(`${t}: ${structBefore[t]} before → ${a} after`);
  }
  integrity.ok = !integrity.blockIssues.length && !integrity.structural.length;
  integrity.counts = { equations: all(pkg.body, 'm:oMath').length, images: all(pkg.body, 'w:drawing').length + all(pkg.body, 'w:pict').length, objects: all(pkg.body, 'w:object').length, tables: all(pkg.body, 'w:tbl').length, symbols: all(pkg.body, 'w:sym').length };

  // ---------- compliance on the result ----------
  const compliance = checkCompliance(state, profile, { items, order, uncited, engineInfo: info, edits });
  if (keptRaw.length) compliance.checks.unshift({ id: 'refs-kept', level: 'warn', msg: `${keptRaw.length} of ${entries.length} references kept exactly as written (only renumbered, not restyled). ${groupWhy(keptRaw)}. Check them with Crossref or edit their fields in step 4, then format again.` });

  const blindPlan = opts.blind ? planBlind(blocks, pkg.body) : null;
  const bytes = await saveDocx(pkg);
  const blind = blindPlan ? await makeBlind(bytes, blindPlan) : null;
  return { blind, keptRaw, bytes, edits, recased: ctx.recased, log: logLines, integrity, compliance, citeReport, bibliography: entries.length, uncited: uncited.map((i) => items[i]), orderedItems: order.concat(uncited).map((i) => items[i]), styleInfo: info };
}

// Remove field machinery of reference-manager citations (keep the visible result text).
export function unlinkCitationFields(pkg) {
  let n = 0;
  // complex fields
  const runs = all(pkg.body, 'w:r');
  const stack = [];
  for (const r of runs) {
    for (const c of kids(r)) {
      if (c.nodeName === 'w:fldChar') {
        const t = c.getAttribute('w:fldCharType');
        if (t === 'begin') stack.push({ instr: '', nodes: [c], instrNodes: [] });
        else if (stack.length) { const f = stack[stack.length - 1]; f.nodes.push(c); if (t === 'end') { stack.pop(); if (/ADDIN\s+(ZOTERO_ITEM|CSL_CITATION|EN\.CITE|ZOTERO_BIBL|Mendeley|EN\.REFLIST)/i.test(f.instr)) { for (const x of f.nodes.concat(f.instrNodes)) { const rr = x.parentNode; remove(x); if (rr && kids(rr).every((k) => k.nodeName === 'w:rPr')) remove(rr); } n++; } } }
      } else if (c.nodeName === 'w:instrText' && stack.length) { const f = stack[stack.length - 1]; f.instr += c.textContent; f.instrNodes.push(c); }
    }
  }
  for (const fs of all(pkg.body, 'w:fldSimple')) {
    if (!/ADDIN\s+(ZOTERO|CSL_CITATION|EN\.CITE)/i.test(fs.getAttribute('w:instr') || '')) continue;
    while (fs.firstChild) fs.parentNode.insertBefore(fs.firstChild, fs);
    remove(fs); n++;
  }
  return n;
}

// After paragraphs are removed, a field may have lost its begin or end. Remove orphan field chars so Word opens cleanly.
export function repairFields(pkg, ctx) {
  const chars = [];
  for (const r of all(pkg.body, 'w:r')) for (const c of kids(r)) if (c.nodeName === 'w:fldChar' || c.nodeName === 'w:instrText') chars.push(c);
  const stack = []; const orphans = [];
  for (const c of chars) {
    if (c.nodeName === 'w:instrText') { if (!stack.length) orphans.push(c); else stack[stack.length - 1].push(c); continue; }
    const t = c.getAttribute('w:fldCharType');
    if (t === 'begin') stack.push([c]);
    else if (!stack.length) orphans.push(c);
    else { stack[stack.length - 1].push(c); if (t === 'end') stack.pop(); }
  }
  for (const s of stack) orphans.push(...s);
  for (const c of orphans) { const rr = c.parentNode; remove(c); if (rr && kids(rr).every((k) => k.nodeName === 'w:rPr')) remove(rr); }
  if (orphans.length && ctx) ctx.log('fields', `Repaired ${orphans.length} broken field marker(s).`);
}

export { bodyParagraphs, yearOfItem };
