import { parseReference, parseTrusted } from '../src/refs.js';
for (const r of [
 '[1] J. R. Barber, Elasticity, 3rd ed. Dordrecht, Netherlands: Springer, 2010.',
 '[2] N. Noda, R. B. Hetnarski, and Y. Tanigawa, Thermal Stresses, 2nd ed. New York, NY, USA: Taylor & Francis, 2003.',
 '[20] V. Nayak Ullal, Therm-De: A Browser-Based Thermal and Structural Analysis Program, version 9 [software], 2026.',
 '[23] Y. Hu, T. Schneider, B. Wang, D. Zorin, and D. Panozzo, “Fast tetrahedral meshing in the wild,” ACM Trans. Graph., vol. 39, no. 4, art. 117, 2020.',
 '[26] Alloys International, “Titanium 6Al-4V (Grade 5) material data sheet,” 2026. [Online]. Available: https://alloysintl.com/titanium/titanium_6al-4v/ (accessed Nov. 28, 2026).',
 '[28] ASM Aerospace Specification Metals Inc., “AISI Type 304 stainless steel,” material data sheet, 2023. [Online]. Available: https://www.aerospacemetals.com/wp-content/uploads/2023/07/AISI-Type-304-Stainless-Steel.pdf (accessed Nov. 28, 2026).',
 '[30] V. Nayak Ullal, “Computed data for thermal stress at circular holes with heat-exchanging walls in uniform heat flow” [dataset], Mendeley Data, V1, 2026, doi: 10.17632/ptryrxhnnb.1.',
 '[3] A. L. Florence and J. N. Goodier, “Thermal stress at spherical cavities and circular holes in uniform heat flow,” J. Appl. Mech., vol. 26, pp. 293–294, 1959.',
]) { const p = parseReference(r); console.log(parseTrusted(p.csl) ? 'TRUST' : 'KEEP ', JSON.stringify(p.csl)); }
