import { parseReference, verifyReference } from '../src/refs.js';
const W = { DOI: '10.1016/j.wear.2020.203210', type: 'journal-article', title: ['Dry sliding wear of Al–SiC composites'], author: [{ family: 'Smith', given: 'Anna' }, { family: 'Jones', given: 'Ben K.' }], 'container-title': ['Wear'], 'short-container-title': ['Wear'], issued: { 'date-parts': [[2020]] }, volume: '452', page: '203210' };
const cr = { byDoi: async (d) => (d === W.DOI ? W : null), search: async () => [{ ...W, DOI: '10.1/x', volume: '450' }] };
const a = await verifyReference(parseReference('[1] A. Smith, B.K. Jones, Dry sliding wear of Al–SiC composites, Wear 450 (2020) 203–210. https://doi.org/10.1016/j.wear.2020.203210.'), cr);
console.log(a.status, a.issues);
const b = await verifyReference(parseReference('Smith, A., Jones, B., 2020. Dry sliding wear of Al-SiC composites. Wear 450, 203210.'), cr);
console.log(b.status, b.issues, b.csl.DOI);
const DC = { doi: '10.17632/PTRYRXHNNB.1', types: { resourceTypeGeneral: 'Dataset' }, titles: [{ title: 'Computed data for thermal stress at circular holes with heat-exchanging walls in uniform heat flow' }], creators: [{ name: 'Nayak Ullal, Vignesh', nameType: 'Personal', givenName: 'Vignesh', familyName: 'Nayak Ullal' }], publisher: 'Mendeley Data', publicationYear: '2026', version: '1' };
const cr2 = { ...cr, byDoi: async () => null, byDataciteDoi: async (d) => (d === '10.17632/ptryrxhnnb.1' ? DC : null) };
const c = await verifyReference(parseReference('[30] V. Nayak Ullal, “Computed data for thermal stress at circular holes with heat-exchanging walls in uniform heat flow” [dataset], Mendeley Data, V1, 2026, doi: 10.17632/ptryrxhnnb.1.'), cr2);
console.log(c.status, c.via, JSON.stringify(c.csl));
// title-less physics reference matched by author/year/volume/page
const W3 = { DOI: '10.1016/j.jma.2015.02.001', type: 'journal-article', title: ['Effect of Ca on microstructure of AZ91'], author: [{ family: 'Wen', given: 'Lihong' }, { family: 'Du', given: 'Wei' }], 'container-title': ['Journal of Magnesium and Alloys'], 'short-container-title': ['J. Magnes. Alloys'], issued: { 'date-parts': [[2015]] }, volume: '3', page: '23-28' };
const cr3 = { byDoi: async () => null, search: async () => [W3] };
const t = await verifyReference(parseReference('[1] L. Wen, Z. Liu, Y. Wang, and W. Du 2015 J. Magnes. Alloy 3 23–28'), cr3);
console.log(t.status, t.csl.title, t.issues);
