// Title-less (physics/IOP/AIP) reference forms
import { parseReference } from '../src/refs.js';
const C = [
 ['[1] L. Wen, Z. Liu, Y. Wang, and W. Du 2015 J. Magnes. Alloy 3 23–28', { 'container-title': 'J. Magnes. Alloy', volume: '3', page: '23–28', year: 2015, n: 4 }],
 ['[2] Y. Miura, K. Kobayashi, and T. Benjanarasuth 2016 Mater. Trans. 57 1418–1423', { 'container-title': 'Mater. Trans.', volume: '57', page: '1418–1423', year: 2016, n: 3 }],
 ['[3] N. Anjan and G.V. Preetham Kumar 2018 Mater. Res. Express 5 10', { 'container-title': 'Mater. Res. Express', volume: '5', page: '10', year: 2018, n: 2 }],
 ['[4] N. Anjan and G. V. Preetham Kumar 2019 Trans. Indian Inst. Met. 1-5', { 'container-title': 'Trans. Indian Inst. Met.', page: '1–5', year: 2019, n: 2 }],
 ['Wen L, Liu Z, Wang Y and Du W 2015 J. Magnes. Alloys 3 23–8', { 'container-title': 'J. Magnes. Alloys', volume: '3', page: '23–8', year: 2015, n: 4 }],
 ['L. Wen, Z. Liu, and W. Du, J. Magnes. Alloys 3, 23 (2015).', { 'container-title': 'J. Magnes. Alloys', volume: '3', page: '23', year: 2015, n: 3 }],
 ['[5] Q. Zhu, L. Li, J. Zhang, and J. Cui 2014 Mater. Trans. 55 270–274', { 'container-title': 'Mater. Trans.', volume: '55', page: '270–274', year: 2014, n: 4 }],
];
let bad = 0;
for (const [r, w] of C) {
  const c = parseReference(r).csl;
  const got = { 'container-title': c['container-title'], volume: c.volume, page: c.page, year: c.issued && c.issued['date-parts'][0][0], n: (c.author || []).length };
  const ok = Object.keys(w).every((k) => String(got[k]) === String(w[k])) && !c.title;
  if (!ok) bad++;
  console.log(ok ? 'ok ' : 'BAD', JSON.stringify(got), c.title ? 'title=' + c.title : '');
}
process.exit(bad ? 1 : 0);
