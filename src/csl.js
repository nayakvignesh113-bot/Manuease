// citeproc-js wrapper + conversion of citeproc HTML output to Word run segments.
import CSL from 'citeproc';

export function parseStyleInfo(xml) {
  const g = (re) => { const m = xml.match(re); return m ? m[1] : null; };
  return {
    title: g(/<title>([^<]*)<\/title>/),
    format: g(/citation-format="([^"]+)"/),
    parent: g(/<link href="http:\/\/www\.zotero\.org\/styles\/([^"]+)" rel="independent-parent"/),
    isDependent: /rel="independent-parent"/.test(xml),
    superscript: /<citation[\s\S]*?<layout[^>]*vertical-align="sup"/.test(xml),
    sortsBibliography: /<bibliography[\s\S]*?<sort>/.test(xml),
  };
}

export function makeEngine(styleXml, localeXml, items) {
  const byId = {};
  for (const it of items) byId[it.id] = it;
  const sys = { retrieveLocale: () => localeXml, retrieveItem: (id) => byId[id] };
  const eng = new CSL.Engine(sys, styleXml, 'en-US', true);
  eng.opt.development_extensions.wrap_url_and_doi = false;
  return eng;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#38': '&', '#60': '<', '#62': '>', '#39': "'", '#160': ' ' };
export function decode(s) { return s.replace(/&(#x?[0-9a-f]+|\w+);/gi, (m, e) => { if (ENT[e] !== undefined) return ENT[e]; if (e[0] === '#') return String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)); return m; }); }

/** Convert citeproc HTML to [{text, b, i, sup, sub, smallCaps}] */
export function htmlToSegments(html) {
  const segs = [];
  const st = { b: 0, i: 0, sup: 0, sub: 0, smallCaps: 0 };
  const stack = [];
  const re = /<(\/?)([a-z]+)([^>]*)>|([^<]+)/gi;
  let m;
  while ((m = re.exec(html))) {
    if (m[4] !== undefined) { const text = decode(m[4]); if (text) segs.push({ text, b: !!st.b, i: !!st.i, sup: !!st.sup, sub: !!st.sub, smallCaps: !!st.smallCaps }); continue; }
    const close = !!m[1], tag = m[2].toLowerCase(), attrs = m[3] || '';
    if (!close) {
      let key = null;
      if (tag === 'b' || tag === 'strong') key = 'b';
      else if (tag === 'i' || tag === 'em') key = 'i';
      else if (tag === 'sup') key = 'sup';
      else if (tag === 'sub') key = 'sub';
      else if (tag === 'span' && /small-caps/.test(attrs)) key = 'smallCaps';
      else if (tag === 'span' && /font-style:\s*italic/.test(attrs)) key = 'i';
      else if (tag === 'span' && /font-weight:\s*bold/.test(attrs)) key = 'b';
      else if (tag === 'span' && /font-style:\s*normal/.test(attrs)) key = '-i';
      else if (tag === 'div' && /csl-right-inline/.test(attrs) && segs.length) segs.push({ text: '\t' });
      else if (tag === 'br') { segs.push({ text: '\n' }); continue; }
      if (key === '-i') { stack.push({ tag, key: 'i', neg: st.i }); st.i = 0; }
      else { stack.push({ tag, key }); if (key) st[key]++; }
    } else {
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].tag === tag) { const e = stack.splice(k, 1)[0]; if (e.neg !== undefined) st.i = e.neg; else if (e.key) st[e.key]--; break; }
      }
    }
  }
  // merge adjacent identical
  const out = [];
  for (const s of segs) { const p = out[out.length - 1]; if (p && ['b', 'i', 'sup', 'sub', 'smallCaps'].every((k) => !!p[k] === !!s[k])) p.text += s.text; else out.push({ ...s }); }
  return out.map((s) => ({ ...s, text: s.text.replace(/\s*\t\s*/g, '\t') }));
}
export function segmentsText(segs) { return segs.map((s) => s.text).join(''); }
