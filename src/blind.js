// Blind-review output: an anonymised manuscript and a separate title page, made from the formatted file.
// Nothing is reworded. Paragraphs that identify the authors are moved to the title page; text that may
// still identify them (self-citations, names, institutions) is only flagged.
import { loadDocx, saveDocx } from './docx.js';
import { bodyParagraphs, model, ATOM } from './runs.js';
import { all, kids, remove, parseXml } from './xml.js';

export const MOVE_TO_TITLE_PAGE = new Set(['acknowledgements', 'credit', 'funding', 'competing-interest']);
const SELF_CITE = /\b(?:(?:in\s+)?our\s+(?:previous|earlier|prior|recent|own)\s+(?:work|study|studies|paper|papers|research|investigation|article)|we\s+(?:have\s+)?(?:previously|earlier|recently)\s+(?:reported|shown|showed|demonstrated|developed|proposed|studied|published)|(?:the|our)\s+authors['’]?\s+(?:previous|earlier|prior)\s+(?:work|study))\b/gi;

/** Decide which body paragraphs (by index in bodyParagraphs order) go to the title page. */
export function planBlind(blocks, pkgBody) {
  const order = bodyParagraphs(pkgBody).map((x) => x.p);
  const idx = new Map(order.map((p, i) => [p, i]));
  const move = new Set();
  let inMoved = false;
  for (const b of blocks) {
    if (!idx.has(b.p)) continue;
    if (b.role === 'heading') inMoved = MOVE_TO_TITLE_PAGE.has(b.headKey);
    if (b.role === 'front' || inMoved) move.add(idx.get(b.p));
  }
  const title = blocks.filter((b) => b.role === 'title' && idx.has(b.p)).map((b) => idx.get(b.p));
  const names = new Set(), places = new Set();
  for (const b of blocks) {
    if (b.role !== 'front') continue;
    const t = b.trimmed.replace(/[¹²³⁴⁵⁶⁷⁸⁹⁰*†‡§,;]|\d/g, ' ');
    if (/(univ|institut|college|department|dept|school|faculty|laborator|centre|center|company|ltd|inc\b|gmbh|pvt)/i.test(t)) {
      for (const w of t.split(/\s{2,}|\(|\)/)) { const acr = w.match(/\b[A-Z]{3,}\b/g); if (acr) acr.forEach((a) => places.add(a)); }
    } else {
      for (const m of t.matchAll(/\b([\p{Lu}][\p{Ll}'’-]{2,})\b/gu)) if (!/^(Corresponding|Author|Email|Department|And|The)$/.test(m[1])) names.add(m[1]);
    }
  }
  return { move, title, names: [...names], places: [...places] };
}

function scrubMetadata(pkg, zipFiles) {
  const changed = [];
  // tracked-change and comment authors
  const fix = (doc) => { let n = 0; for (const tag of ['w:ins', 'w:del', 'w:rPrChange', 'w:pPrChange', 'w:moveFrom', 'w:moveTo', 'w:comment', 'w:sectPrChange', 'w:tblPrChange', 'w:trPrChange', 'w:tcPrChange', 'w:numberingChange']) for (const e of all(doc, tag)) { if (e.getAttribute('w:author')) { e.setAttribute('w:author', 'Author'); n++; } if (e.getAttribute('w:initials')) e.setAttribute('w:initials', 'A'); } return n; };
  let n = fix(pkg.doc);
  if (pkg.parts['word/comments.xml']) n += fix(pkg.parts['word/comments.xml']);
  if (n) changed.push(`${n} tracked change(s)/comment(s) now credited to “Author”`);
  return changed;
}

async function scrubDocProps(zip) {
  const changed = [];
  const core = zip.file('docProps/core.xml');
  if (core) {
    let x = await core.async('string');
    const before = x;
    x = x.replace(/<dc:creator>[\s\S]*?<\/dc:creator>/, '<dc:creator></dc:creator>').replace(/<cp:lastModifiedBy>[\s\S]*?<\/cp:lastModifiedBy>/, '<cp:lastModifiedBy></cp:lastModifiedBy>');
    if (x !== before) { zip.file('docProps/core.xml', x); changed.push('file properties: author and “last modified by” cleared'); }
  }
  const app = zip.file('docProps/app.xml');
  if (app) {
    let x = await app.async('string');
    const before = x;
    x = x.replace(/<Company>[\s\S]*?<\/Company>/, '<Company></Company>').replace(/<Manager>[\s\S]*?<\/Manager>/, '<Manager></Manager>');
    if (x !== before) { zip.file('docProps/app.xml', x); changed.push('file properties: company and manager cleared'); }
  }
  // custom properties sometimes hold reference-manager user IDs
  if (zip.file('word/people.xml')) { zip.remove('word/people.xml'); changed.push('reviewer/author list (people.xml) removed'); }
  return changed;
}

function dropBodyChildrenExcept(pkg, keepParas) {
  for (const c of kids(pkg.body)) {
    if (c.nodeName === 'w:sectPr') continue;
    if (c.nodeName === 'w:p' && keepParas.has(c)) continue;
    remove(c);
  }
}

/** bytes: formatted manuscript. plan: from planBlind. Returns {anon, titlePage, report}. */
export async function makeBlind(bytes, plan) {
  const report = { moved: [], flags: [], metadata: [] };
  // ---- anonymised manuscript
  const A = await loadDocx(bytes.slice ? bytes.slice(0) : bytes);
  const pa = bodyParagraphs(A.body).map((x) => x.p);
  for (const i of [...plan.move].sort((a, b) => b - a)) { const p = pa[i]; if (!p) continue; report.moved.push({ para: i + 1, text: model(p).text.replace(new RegExp(ATOM, 'g'), '').slice(0, 140) }); remove(p); }
  report.moved.reverse();
  report.metadata.push(...scrubMetadata(A));
  // flags on what remains
  const rest = bodyParagraphs(A.body).map((x) => x.p);
  const nameRe = plan.names.length ? new RegExp(`\\b(${plan.names.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})\\b`, 'g') : null;
  const placeRe = plan.places.length ? new RegExp(`\\b(${plan.places.join('|')})\\b`, 'g') : null;
  rest.forEach((p, k) => {
    const t = model(p).text;
    for (const m of t.matchAll(SELF_CITE)) report.flags.push({ para: k + 1, kind: 'self-reference wording', text: around(t, m.index, m[0].length) });
    if (nameRe) for (const m of t.matchAll(nameRe)) report.flags.push({ para: k + 1, kind: 'author name', text: around(t, m.index, m[0].length) });
    if (placeRe) for (const m of t.matchAll(placeRe)) report.flags.push({ para: k + 1, kind: 'institution', text: around(t, m.index, m[0].length) });
    for (const m of t.matchAll(/\b(?:grant|project|sanction)\s*(?:no\.?|number|ref\.?)\s*[:#]?\s*[A-Z0-9/().-]{4,}/gi)) report.flags.push({ para: k + 1, kind: 'grant number', text: around(t, m.index, m[0].length) });
  });
  for (const pc of ['word/header1.xml', 'word/header2.xml', 'word/header3.xml', 'word/footer1.xml', 'word/footer2.xml', 'word/footer3.xml']) {
    const f = A.zip.file(pc); if (!f) continue;
    const x = (await f.async('string')).replace(/<[^>]+>/g, ' ');
    if (nameRe && nameRe.test(x)) report.flags.push({ para: 0, kind: 'header/footer', text: `${pc.replace('word/', '')} contains an author name` });
  }
  report.metadata.push(...(await scrubDocProps(A.zip)));
  const anon = await saveDocx(A);
  // ---- title page
  const T = await loadDocx(bytes.slice ? bytes.slice(0) : bytes);
  const pt = bodyParagraphs(T.body).map((x) => x.p);
  const keep = new Set([...plan.title, ...plan.move].map((i) => pt[i]).filter(Boolean));
  dropBodyChildrenExcept(T, keep);
  // body-level paragraphs only survive; nested ones (in tables) were removed with their table
  const titlePage = await saveDocx(T);
  return { anon, titlePage, report };
}
function around(t, i, n) { return (i > 30 ? '…' : '') + t.slice(Math.max(0, i - 30), i + n + 30).replace(new RegExp(ATOM, 'g'), '') + (i + n + 30 < t.length ? '…' : ''); }
export { parseXml };
