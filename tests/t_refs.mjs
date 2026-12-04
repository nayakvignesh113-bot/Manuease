import { parseReference } from '../src/refs.js';
const R = [
 '[1] A. Smith, B.K. Jones, Dry sliding wear of Al–SiC composites, Wear 450 (2020) 203–210. https://doi.org/10.1016/j.wear.2020.203210.',
 'Smith, A., Jones, B., 2019. Friction of steels under boundary lubrication. Tribol. Int. 135, 12–25.',
 'Kumar, R. S., & Patel, D. (2021). Nanofluid quenching of AISI 4140 steel. International Journal of Heat and Mass Transfer, 170(3), 121–130.',
 '[4] V. N. Ullal and K. Rao, "Inverse heat conduction in quenching," IEEE Trans. Compon. Packag. Technol., vol. 12, no. 3, pp. 45–56, 2018.',
 '5. Smith, A.; Jones, B. Wear of HVOF coatings. Coatings 2022, 12, 1450.',
 'Rao P, Shetty M (2017) Slurry erosion of SS304. J Mater Eng Perform 26:3345–3356',
 'Callister WD, Rethwisch DG (2018) Materials science and engineering: an introduction, 10th edn. Wiley, New York',
];
for (const r of R) { const p = parseReference(r); console.log(JSON.stringify(p.csl), p.confidence.toFixed(2), p.notes); }
