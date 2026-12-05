// Score ManuEase on a private set of real manuscripts.
// Put .docx files in tests/corpus/ (git-ignored — never committed) and run:  node tests/score.mjs [folder]
// Each file is formatted into one numbered and one author–year style. Lower numbers in the "kept", "skip",
// "unres" and "probl" columns are better; "intact" must always be yes.
import fs from 'fs';
import path from 'path';
import { DOMParser, XMLSerializer } from '@xmldom/xmldom';
import { setXmlImpl } from '../src/xml.js';
setXmlImpl(DOMParser, XMLSerializer);
const { openManuscript, formatManuscript } = await import('../src/pipeline.js');
const { builtinProfiles } = await import('../src/profiles.js');
const dir = process.argv[2] || 'tests/corpus';
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter((f) => /\.docx$/i.test(f) && !f.startsWith('~$')) : [];
if (!files.length) { console.log(`No .docx files in ${dir}. Copy manuscripts there (they are git-ignored).`); process.exit(0); }
const loc = fs.readFileSync('assets/csl/locales-en-US.xml', 'utf8');
const styles = [['springer-basic-brackets', 8], ['elsevier-harvard', 0]];
const rows = [];
let failures = 0;
for (const f of files) {
  for (const [csl, pi] of styles) {
    const t0 = Date.now();
    let row = { file: f.slice(0, 28), style: csl.slice(0, 18) };
    try {
      const st = await openManuscript(fs.readFileSync(path.join(dir, f)));
      const roles = {}; for (const b of st.blocks) roles[b.role] = (roles[b.role] || 0) + 1;
      const profile = builtinProfiles()[pi]; profile.csl = csl;
      const r = await formatManuscript(st, { profile, styleXml: fs.readFileSync(`assets/csl/${csl}.csl`, 'utf8'), localeXml: loc, blind: true });
      const skipped = r.log.filter((l) => l.cat === 'skipped').length;
      row = { ...row, paras: st.blocks.length, heads: roles.heading || 0, figs: roles['caption-figure'] || 0, tabs: roles['caption-table'] || 0, eqs: r.integrity.counts.equations, refs: st.refs.length, kept: r.keptRaw.length, cites: st.cit.clusters.length, mode: st.cit.mode, unres: r.citeReport.unresolved, probl: st.cit.problems.length, skip: skipped, edits: r.edits.length, intact: r.integrity.ok ? 'yes' : 'NO', blindFlags: r.blind.report.flags.length, ms: Date.now() - t0 };
      if (!r.integrity.ok) failures++;
    } catch (e) { row.error = String(e.message || e).slice(0, 80); failures++; }
    rows.push(row);
  }
}
console.table(rows);
const ok = rows.filter((r) => !r.error);
const sum = (k) => ok.reduce((s, r) => s + (r[k] || 0), 0);
console.log(`references kept as written: ${sum('kept')}/${sum('refs')} (${((100 * sum('kept')) / Math.max(1, sum('refs'))).toFixed(1)}%) · unresolved citations: ${sum('unres')}/${sum('cites')} · skipped edits: ${sum('skip')} · integrity failures or crashes: ${failures}`);
process.exit(failures ? 1 : 0);
