// Small DOM helpers that work with both the browser DOMParser and @xmldom/xmldom.
export const NS = {
  w: 'http://schemas.openxmlformats.org/wordprocessingml/2006/main',
  r: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
  m: 'http://schemas.openxmlformats.org/officeDocument/2006/math',
  rel: 'http://schemas.openxmlformats.org/package/2006/relationships',
  ct: 'http://schemas.openxmlformats.org/package/2006/content-types',
};

let _DOMParser = typeof DOMParser !== 'undefined' ? DOMParser : null;
let _XMLSerializer = typeof XMLSerializer !== 'undefined' ? XMLSerializer : null;
export function setXmlImpl(P, S) { _DOMParser = P; _XMLSerializer = S; }

export function parseXml(str) {
  const doc = new _DOMParser().parseFromString(str, 'application/xml');
  const err = doc.getElementsByTagName('parsererror');
  if (err && err.length) throw new Error('XML parse error: ' + err[0].textContent.slice(0, 200));
  return doc;
}
export function serializeXml(doc) {
  let s = new _XMLSerializer().serializeToString(doc);
  if (!s.startsWith('<?xml')) s = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s;
  return s;
}

export const isEl = (n, name) => n && n.nodeType === 1 && (name ? n.nodeName === name : true);
export function kids(el, name) {
  const out = [];
  if (!el) return out;
  for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && (!name || c.nodeName === name)) out.push(c);
  return out;
}
export const kid = (el, name) => { if (!el) return null; for (let c = el.firstChild; c; c = c.nextSibling) if (c.nodeType === 1 && c.nodeName === name) return c; return null; };
export function all(el, name) { return el ? Array.from(el.getElementsByTagName(name)) : []; }
export function attr(el, name) { if (!el) return null; const v = el.getAttribute(name); return v === '' && !el.hasAttribute(name) ? null : v; }
export function setAttr(el, name, val) { el.setAttribute(name, String(val)); }

export function mk(doc, name, attrs, children) {
  const ns = name.includes(':') ? NS[name.split(':')[0]] : null;
  const el = ns ? doc.createElementNS(ns, name) : doc.createElement(name);
  if (attrs) for (const k in attrs) if (attrs[k] !== undefined && attrs[k] !== null) el.setAttribute(k, String(attrs[k]));
  if (children) for (const c of children) if (c) el.appendChild(typeof c === 'string' ? doc.createTextNode(c) : c);
  return el;
}
export function remove(n) { if (n && n.parentNode) n.parentNode.removeChild(n); }
export function insertAfter(n, ref) { if (ref.nextSibling) ref.parentNode.insertBefore(n, ref.nextSibling); else ref.parentNode.appendChild(n); }

// Get or create a child, keeping OOXML schema order where it matters for pPr/rPr/sectPr.
const ORDER = {
  'w:pPr': ['w:pStyle','w:keepNext','w:keepLines','w:pageBreakBefore','w:framePr','w:widowControl','w:numPr','w:suppressLineNumbers','w:pBdr','w:shd','w:tabs','w:suppressAutoHyphens','w:kinsoku','w:wordWrap','w:overflowPunct','w:topLinePunct','w:autoSpaceDE','w:autoSpaceDN','w:bidi','w:adjustRightInd','w:snapToGrid','w:spacing','w:ind','w:contextualSpacing','w:mirrorIndents','w:suppressOverlap','w:jc','w:textDirection','w:textAlignment','w:textboxTightWrap','w:outlineLvl','w:divId','w:cnfStyle','w:rPr','w:sectPr','w:pPrChange'],
  'w:rPr': ['w:rStyle','w:rFonts','w:b','w:bCs','w:i','w:iCs','w:caps','w:smallCaps','w:strike','w:dstrike','w:outline','w:shadow','w:emboss','w:imprint','w:noProof','w:snapToGrid','w:vanish','w:webHidden','w:color','w:spacing','w:w','w:kern','w:position','w:sz','w:szCs','w:highlight','w:u','w:effect','w:bdr','w:shd','w:fitText','w:vertAlign','w:rtl','w:cs','w:em','w:lang','w:eastAsianLayout','w:specVanish','w:oMath'],
  'w:sectPr': ['w:headerReference','w:footerReference','w:footnotePr','w:endnotePr','w:type','w:pgSz','w:pgMar','w:paperSrc','w:pgBorders','w:lnNumType','w:pgNumType','w:cols','w:formProt','w:vAlign','w:noEndnote','w:titlePg','w:textDirection','w:bidi','w:rtlGutter','w:docGrid','w:printerSettings','w:sectPrChange'],
};
export function ensure(parent, name) {
  let c = kid(parent, name);
  if (c) return c;
  c = mk(parent.ownerDocument, name);
  const order = ORDER[parent.nodeName];
  if (order) {
    const idx = order.indexOf(name);
    for (let s = parent.firstChild; s; s = s.nextSibling) {
      if (s.nodeType !== 1) continue;
      const j = order.indexOf(s.nodeName);
      if (j > idx) { parent.insertBefore(c, s); return c; }
    }
  }
  parent.appendChild(c);
  return c;
}
// pPr must be the first child of w:p; rPr the first child of w:r.
export function ensureFirst(parent, name) {
  let c = kid(parent, name);
  if (c) return c;
  c = mk(parent.ownerDocument, name);
  parent.insertBefore(c, parent.firstChild);
  return c;
}
export function dropKids(parent, names) { for (const n of names) for (const c of kids(parent, n)) remove(c); }
