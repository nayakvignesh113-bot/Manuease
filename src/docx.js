// DOCX package load/save. The original file bytes are never modified; we work on a copy.
import JSZip from 'jszip';
import { parseXml, serializeXml, kids, kid, all } from './xml.js';

export async function loadDocx(buf) {
  const zip = await JSZip.loadAsync(buf);
  const pkg = { zip, parts: {}, dirty: new Set() };
  const need = ['word/document.xml', 'word/styles.xml', '[Content_Types].xml', 'word/_rels/document.xml.rels', 'word/settings.xml', 'word/numbering.xml', 'word/footnotes.xml', 'word/endnotes.xml'];
  for (const n of need) if (zip.file(n)) pkg.parts[n] = parseXml(await zip.file(n).async('string'));
  if (!pkg.parts['word/document.xml']) throw new Error('This file is not a Word .docx document (word/document.xml missing).');
  pkg.doc = pkg.parts['word/document.xml'];
  pkg.body = all(pkg.doc, 'w:body')[0];
  pkg.styles = pkg.parts['word/styles.xml'] || null;
  pkg.rels = pkg.parts['word/_rels/document.xml.rels'];
  pkg.ct = pkg.parts['[Content_Types].xml'];
  pkg.fileList = Object.keys(zip.files);
  return pkg;
}
export function touch(pkg, name) { pkg.dirty.add(name); }

export async function saveDocx(pkg) {
  for (const name of Object.keys(pkg.parts)) pkg.zip.file(name, serializeXml(pkg.parts[name]));
  return pkg.zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export function styleMap(pkg) {
  // styleId -> {name, type, basedOn, outlineLvl}
  const map = {};
  if (!pkg.styles) return map;
  for (const s of all(pkg.styles, 'w:style')) {
    const id = s.getAttribute('w:styleId');
    const nm = kid(s, 'w:name');
    const pPr = kid(s, 'w:pPr');
    const ol = pPr && kid(pPr, 'w:outlineLvl');
    map[id] = { id, name: nm ? nm.getAttribute('w:val') : id, type: s.getAttribute('w:type'), basedOn: kid(s, 'w:basedOn') ? kid(s, 'w:basedOn').getAttribute('w:val') : null, outlineLvl: ol ? Number(ol.getAttribute('w:val')) : null, el: s };
  }
  return map;
}

export function addPart(pkg, path, xmlString, contentType, relType) {
  pkg.parts[path] = parseXml(xmlString);
  const ct = pkg.ct.documentElement;
  const pn = '/' + path;
  if (!kids(ct, 'Override').some((o) => o.getAttribute('PartName') === pn)) { const o = pkg.ct.createElementNS('http://schemas.openxmlformats.org/package/2006/content-types', 'Override'); o.setAttribute('PartName', pn); o.setAttribute('ContentType', contentType); ct.appendChild(o); }
  const relsRoot = pkg.rels.documentElement;
  const ids = kids(relsRoot, 'Relationship').map((r) => Number((r.getAttribute('Id') || '').replace(/\D/g, '')) || 0);
  const id = 'rIdMF' + (Math.max(0, ...ids) + 1);
  const rel = pkg.rels.createElementNS('http://schemas.openxmlformats.org/package/2006/relationships', 'Relationship');
  rel.setAttribute('Id', id); rel.setAttribute('Type', relType); rel.setAttribute('Target', path.replace(/^word\//, ''));
  relsRoot.appendChild(rel);
  return id;
}
