import { parseReference, verifyReference } from '../src/refs.js';
const W = { DOI: '10.1016/j.wear.2020.203210', type: 'journal-article', title: ['Dry sliding wear of Al–SiC composites'], author: [{ family: 'Smith', given: 'Anna' }, { family: 'Jones', given: 'Ben K.' }], 'container-title': ['Wear'], 'short-container-title': ['Wear'], issued: { 'date-parts': [[2020]] }, volume: '452', page: '203210' };
const cr = { byDoi: async (d) => (d === W.DOI ? W : null), search: async () => [{ ...W, DOI: '10.1/x', volume: '450' }] };
const a = await verifyReference(parseReference('[1] A. Smith, B.K. Jones, Dry sliding wear of Al–SiC composites, Wear 450 (2020) 203–210. https://doi.org/10.1016/j.wear.2020.203210.'), cr);
console.log(a.status, a.issues);
const b = await verifyReference(parseReference('Smith, A., Jones, B., 2020. Dry sliding wear of Al-SiC composites. Wear 450, 203210.'), cr);
console.log(b.status, b.issues, b.csl.DOI);
