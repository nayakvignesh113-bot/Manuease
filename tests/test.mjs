// Regression test: format fixtures into several styles; fail on integrity or citation problems.
import fs from 'fs';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { setXmlImpl } from '../src/xml.js';
setXmlImpl(DOMParser, XMLSerializer);
const { openManuscript, formatManuscript } = await import('../src/pipeline.js');
const { builtinProfiles } = await import('../src/profiles.js');
const JSZip = (await import('jszip')).default;
const loc = fs.readFileSync('assets/csl/locales-en-US.xml', 'utf8');
let fail = 0;
const cases = [['test_numeric', 'elsevier-harvard', 0], ['test_numeric', 'ieee', 7], ['test_authoryear', 'elsevier-with-titles', 1], ['test_authoryear', 'apa', 9], ['test_authoryear', 'multidisciplinary-digital-publishing-institute', 4], ['test_numeric', 'emerald-harvard', 6], ['test_h2', 'springer-basic-brackets', 8], ['test_breaks', 'multidisciplinary-digital-publishing-institute', 4]];
for (const [f, csl, pi] of cases) {
  const st = await openManuscript(fs.readFileSync(`tests/fixtures/${f}.docx`));
  const profile = builtinProfiles()[pi]; profile.csl = csl;
  const r = await formatManuscript(st, { profile, styleXml: fs.readFileSync(`assets/csl/${csl}.csl`, 'utf8'), localeXml: loc });
  const zip = await JSZip.loadAsync(r.bytes);
  const xml = await zip.file('word/document.xml').async('string');
  new DOMParser({ onError: (l, m) => { if (l !== 'warning') { console.log('XML', m); fail++; } } }).parseFromString(xml, 'application/xml');
  let ok = r.integrity.ok && r.citeReport.unresolved === 0 && r.bibliography === st.refs.length + (st.cit.newRefs || []).length;
  const badHead = r.edits.filter((e) => e.reason === 'heading number' && /^0\./.test(e.to));
  if (badHead.length) { ok = false; console.log('heading level offset bug', badHead); }
  if (f === 'test_breaks') {
    const maps = st.cit.clusters.map((c) => c.refIdx.join(','));
    if (JSON.stringify(maps) !== JSON.stringify(['0,1', '2', '3'])) { ok = false; console.log('citation mapping', maps); }
    if (st.refs.length !== 4) { ok = false; console.log('broken reference not merged', st.refs.length); }
    if (r.edits.some((e) => /caption/.test(e.reason) && /shown|illustrates/.test(st.blocks[e.block].trimmed))) { ok = false; console.log('sentence treated as caption'); }
  }
  if (f === 'test_h2') {
    const want = ['1. ', '2. ', '2.1. '];
    const got = r.edits.filter((e) => e.reason === 'heading number').map((e) => e.to);
    if (JSON.stringify(got) !== JSON.stringify(want)) { ok = false; console.log('headings', got); }
    if (r.keptRaw.length !== 2) { ok = false; console.log('expected 2 references kept verbatim, got', r.keptRaw); }
  }
  console.log(ok ? 'PASS' : 'FAIL', f, '→', csl, `edits=${r.edits.length} cites=${r.citeReport.rendered} refs=${r.bibliography} eq=${r.integrity.counts.equations}`);
  if (!ok) { fail++; console.log(JSON.stringify(r.integrity, null, 1)); }
}
process.exit(fail ? 1 : 0);
