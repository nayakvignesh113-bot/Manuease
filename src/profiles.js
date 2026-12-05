// Journal formatting profiles. Every profile records where its rules came from and how sure we are.
// status: 'verified' = checked against the journal/publisher page on `checked`;
//         'publisher-default' = typical publisher rule, NOT checked for this journal — verify before submission;
//         'user' = created or edited by the user.

export const BASE = {
  page: { size: 'A4', margins_cm: { top: 2.54, bottom: 2.54, left: 2.54, right: 2.54 }, lineNumbers: true, pageNumbers: 'bottom-center' },
  body: { font: 'Times New Roman', size: 12, lineSpacing: 2.0, spaceAfter_pt: 0, firstLineIndent_cm: 0, align: 'justify', noIndentAfterHeading: true },
  title: { size: 14, bold: true, align: 'center' },
  headings: [
    { level: 1, numbering: 'arabic', suffix: '.', size: 12, bold: true, italic: false, case: 'asis' },
    { level: 2, numbering: 'arabic', suffix: '.', size: 12, bold: true, italic: true, case: 'asis' },
    { level: 3, numbering: 'arabic', suffix: '.', size: 12, bold: false, italic: true, case: 'asis' },
  ],
  captions: { figureLabel: 'Fig.', tableLabel: 'Table', sep: '. ', labelBold: true, tableNumbering: 'arabic', tableLabelUpper: false, size: null },
  inText: { figure: 'Fig.', figurePlural: 'Figs.', table: 'Table', tablePlural: 'Tables' },
  tables: { size: null, lineSpacing: 1.0 },
  references: { lineSpacing: null, hanging_cm: null },
  abstract: { maxWords: 250, minWords: null, structured: false, structuredHeadings: [], label: 'Abstract' },
  keywords: { min: 1, max: 7, sep: '; ', label: 'Keywords' },
  highlights: { required: false, min: 3, max: 5, maxChars: 85 },
  limits: { mainTextWords: null, totalWords: null, figures: null, tables: null, references: null, titleWords: null },
  requiredSections: [],
  figurePlacement: 'inline', tablePlacement: 'inline',
  removeFieldCodes: true,
  repairEquationMarkup: false,
  csl: 'elsevier-with-titles',
};

const deep = (a, b) => { const o = Array.isArray(a) ? [...a] : { ...a }; for (const k in b) o[k] = b[k] && typeof b[k] === 'object' && !Array.isArray(b[k]) && a && typeof a[k] === 'object' ? deep(a[k], b[k]) : b[k]; return o; };
export const mergeProfile = (base, over) => deep(base, over || {});

// Publisher families: defaults applied when a journal is picked from the CSL index.
export const FAMILIES = {
  elsevier: {
    publisher: 'Elsevier', source: { status: 'publisher-default', note: 'Typical Elsevier guide-for-authors rules (highlights 3–5 bullets ≤85 characters incl. spaces). Elsevier journals with "Your Paper Your Way" accept any format at first submission; full formatting is needed at revision. Abstract length and keyword count vary by journal — check the journal guide.' },
    over: { highlights: { required: true }, keywords: { min: 1, max: 7 }, requiredSections: ['competing-interest', 'credit', 'data-availability'], captions: { figureLabel: 'Fig.', sep: '. ' }, inText: { figure: 'Fig.', figurePlural: 'Figs.' } },
  },
  mdpi: {
    publisher: 'MDPI', source: { status: 'verified', url: 'https://mdpi.com/journal/polymers/instructions', checked: '2026-12-05', note: 'MDPI shared instructions: abstract about 200 words max, single paragraph; 3–10 keywords; back matter order; numbered citations in square brackets before punctuation. References may be in any consistent style at first submission.' },
    over: { csl: 'multidisciplinary-digital-publishing-institute', abstract: { maxWords: 200 }, keywords: { min: 3, max: 10, sep: '; ' }, highlights: { required: false }, page: { lineNumbers: true }, captions: { figureLabel: 'Figure', sep: '. ' }, inText: { figure: 'Figure', figurePlural: 'Figures' }, requiredSections: ['credit', 'funding', 'data-availability', 'competing-interest'] },
  },
  springer: {
    publisher: 'Springer Nature', source: { status: 'publisher-default', note: 'Typical Springer journal rules (abstract 150–250 words, 4–6 keywords, Declarations section). Check the journal\'s Submission guidelines.' },
    over: { csl: 'springer-basic-author-date', abstract: { maxWords: 250, minWords: 150 }, keywords: { min: 4, max: 6, sep: ' · ' }, highlights: { required: false }, captions: { figureLabel: 'Fig.', sep: ' ' }, inText: { figure: 'Fig.', figurePlural: 'Figs.' }, requiredSections: ['funding', 'competing-interest', 'data-availability', 'credit'], page: { lineNumbers: true } },
  },
  ieee: {
    publisher: 'IEEE', source: { status: 'publisher-default', note: 'IEEE conventions: Roman-numeral section heads, lettered subsections, "Fig. 1." captions, "TABLE I" table labels, Index Terms.' },
    over: { csl: 'ieee', headings: [{ level: 1, numbering: 'roman', suffix: '.', bold: false, italic: false, case: 'upper', size: 10 }, { level: 2, numbering: 'alpha', suffix: '.', bold: false, italic: true, case: 'asis', size: 10 }, { level: 3, numbering: 'arabic-paren', suffix: ')', bold: false, italic: true, case: 'asis', size: 10 }], body: { size: 10, lineSpacing: 1.0 }, keywords: { label: 'Index Terms', sep: ', ', min: 3, max: 10 }, abstract: { maxWords: 250, minWords: 150 }, captions: { figureLabel: 'Fig.', tableLabel: 'TABLE', tableNumbering: 'roman', tableLabelUpper: true, sep: '. ' }, inText: { figure: 'Fig.', figurePlural: 'Figs.', table: 'Table', tableNumbering: 'roman' }, highlights: { required: false } },
  },
  asme: {
    publisher: 'ASME', source: { status: 'publisher-default', note: 'Typical ASME journal conventions (numbered references in brackets, "Fig. 1" captions, Nomenclature allowed). Check the journal page.' },
    over: { csl: 'american-society-of-mechanical-engineers', highlights: { required: false }, abstract: { maxWords: 250 }, captions: { figureLabel: 'Fig.', sep: ' ' } },
  },
  emerald: {
    publisher: 'Emerald', source: { status: 'publisher-default', note: 'Emerald structured abstract (Purpose; Design/methodology/approach; Findings; Originality/value; optional Research limitations/implications, Practical implications, Social implications), max 250 words; Emerald Harvard references. Word limits differ by journal.' },
    over: { csl: 'emerald-harvard', abstract: { maxWords: 250, structured: true, structuredHeadings: ['Purpose', 'Design/methodology/approach', 'Findings', 'Originality/value'] }, keywords: { min: 1, max: 12, sep: ', ' }, highlights: { required: false }, captions: { figureLabel: 'Figure', sep: '. ' }, inText: { figure: 'Figure', figurePlural: 'Figures' }, headings: [{ level: 1, numbering: 'none', bold: true, size: 12, case: 'asis' }, { level: 2, numbering: 'none', bold: true, italic: true, size: 12, case: 'asis' }, { level: 3, numbering: 'none', italic: true, size: 12, case: 'asis' }] },
  },
  tandf: {
    publisher: 'Taylor & Francis', source: { status: 'publisher-default', note: 'Taylor & Francis style varies by journal (reference style A–Z). Check the journal Instructions for Authors.' },
    over: { csl: 'taylor-and-francis-chicago-author-date', highlights: { required: false }, captions: { figureLabel: 'Figure', sep: '. ' }, inText: { figure: 'Figure', figurePlural: 'Figures' }, requiredSections: ['competing-interest', 'data-availability'] },
  },
  sage: { publisher: 'SAGE', source: { status: 'publisher-default', note: 'Check the journal submission guidelines.' }, over: { csl: 'sage-vancouver', highlights: { required: false }, keywords: { max: 8 }, captions: { figureLabel: 'Figure', sep: '. ' }, inText: { figure: 'Figure', figurePlural: 'Figures' } } },
  acs: { publisher: 'ACS', source: { status: 'publisher-default', note: 'ACS uses superscript numbered citations; check the journal.' }, over: { csl: 'american-chemical-society', highlights: { required: false }, captions: { figureLabel: 'Figure', sep: '. ' }, inText: { figure: 'Figure', figurePlural: 'Figures' } } },
  rsc: { publisher: 'RSC', source: { status: 'publisher-default', note: 'Check the journal guidelines.' }, over: { csl: 'royal-society-of-chemistry', highlights: { required: false }, captions: { figureLabel: 'Fig.', sep: ' ' } } },
  iop: { publisher: 'IOP', source: { status: 'publisher-default', note: 'Check the journal guidelines.' }, over: { csl: 'institute-of-physics-numeric', highlights: { required: false }, captions: { figureLabel: 'Figure', sep: '. ' }, inText: { figure: 'figure', figurePlural: 'figures' } } },
  frontiers: { publisher: 'Frontiers', source: { status: 'publisher-default', note: 'Check the journal guidelines.' }, over: { csl: 'frontiers', highlights: { required: false }, keywords: { min: 5, max: 8, sep: ', ' }, captions: { figureLabel: 'Figure', sep: ' ' }, inText: { figure: 'Figure', figurePlural: 'Figures' } } },
  generic: { publisher: '', source: { status: 'publisher-default', note: 'No publisher rules known — only the citation style is journal-specific. Check the author guidelines.' }, over: { highlights: { required: false } } },
};

export function familyOf(parentSlug, title = '') {
  const s = parentSlug || '';
  if (/^elsevier/.test(s)) return 'elsevier';
  if (/^multidisciplinary-digital/.test(s)) return 'mdpi';
  if (/^springer|^biomed-central|^bmc/.test(s)) return 'springer';
  if (/^ieee/.test(s)) return 'ieee';
  if (/american-society-of-mechanical/.test(s)) return 'asme';
  if (/^emerald/.test(s)) return 'emerald';
  if (/^taylor-and-francis/.test(s)) return 'tandf';
  if (/^sage/.test(s)) return 'sage';
  if (/american-chemical-society/.test(s)) return 'acs';
  if (/royal-society-of-chemistry/.test(s)) return 'rsc';
  if (/institute-of-physics/.test(s)) return 'iop';
  if (/^frontiers/.test(s)) return 'frontiers';
  if (/^ieee/i.test(title)) return 'ieee';
  return 'generic';
}

// Journals with no CSL style of their own: pick the publisher family from Crossref's publisher name.
export function familyFromPublisher(pub = '') {
  const p = pub.toLowerCase();
  if (/elsevier/.test(p)) return 'elsevier'; if (/mdpi/.test(p)) return 'mdpi'; if (/springer|nature|biomed central/.test(p)) return 'springer';
  if (/ieee|institute of electrical/.test(p)) return 'ieee'; if (/asme|american society of mechanical/.test(p)) return 'asme'; if (/emerald/.test(p)) return 'emerald';
  if (/taylor|informa|routledge/.test(p)) return 'tandf'; if (/sage/.test(p)) return 'sage'; if (/american chemical society/.test(p)) return 'acs';
  if (/royal society of chemistry/.test(p)) return 'rsc'; if (/iop|institute of physics/.test(p)) return 'iop'; if (/frontiers/.test(p)) return 'frontiers';
  return 'generic';
}
export function profileFromCrossrefJournal(j, cslOverride) {
  const famKey = familyFromPublisher(j.publisher);
  const fam = FAMILIES[famKey];
  const csl = cslOverride || fam.over.csl || 'elsevier-with-titles';
  const p = mergeProfile(mergeProfile(BASE, fam.over), { csl });
  return { ...p, id: 'crossref:' + (j.ISSN || [j.title]).join(','), name: j.title, publisher: j.publisher, issn: (j.ISSN || []).join(' '), source: { status: 'publisher-default', note: `This journal has no citation style in the CSL project, so ManuEase uses “${csl}” (${fam.publisher || 'generic'} defaults). Check the journal's reference format and change the citation style below if it differs. Found in Crossref: ${j.title}, ${j.publisher}.` } };
}

export function profileFromIndexEntry(entry) {
  // entry: [title, slug, parent, fmt, issn]
  const [title, slug, parent, , issn] = entry;
  const fam = FAMILIES[familyOf(parent || slug, title)];
  const p = mergeProfile(mergeProfile(BASE, fam.over), { csl: parent || slug });
  return { ...p, id: 'csl:' + slug, name: title, publisher: fam.publisher, issn, cslParent: parent || null, source: { ...fam.source } };
}

// Hand-curated starting set relevant to engineering / materials / tribology authors.
export const BUILTIN = [
  ['Wear', 'wear', 'elsevier-with-titles', 'n', '0043-1648'],
  ['Tribology International', 'tribology-international', 'elsevier-vancouver', 'n', '0301-679X'],
  ['Surface and Coatings Technology', 'surface-and-coatings-technology', 'elsevier-with-titles', 'n', '0257-8972'],
  ['Journal of Tribology (ASME)', 'journal-of-tribology', 'american-society-of-mechanical-engineers', 'n', '0742-4787'],
  ['Materials (MDPI)', 'materials', 'multidisciplinary-digital-publishing-institute', 'n', '1996-1944'],
  ['Lubricants (MDPI)', 'lubricants', 'multidisciplinary-digital-publishing-institute', 'n', '2075-4442'],
  ['Industrial Lubrication and Tribology (Emerald)', 'emerald-harvard', '', 'a', '0036-8792'],
  ['IEEE journals (generic)', 'ieee', '', 'n', ''],
  ['Springer — numeric (generic)', 'springer-basic-brackets', '', 'n', ''],
  ['Springer — author–date (generic)', 'springer-basic-author-date', '', 'a', ''],
];
export function builtinProfiles() { return BUILTIN.map((e) => { const p = profileFromIndexEntry(e); if (e[1] === 'emerald-harvard') { p.id = 'builtin:ilt'; p.name = e[0]; } return p; }); }

export const SECTION_LABELS = {
  'competing-interest': 'Declaration of competing interest', credit: 'Author contributions (CRediT)', 'data-availability': 'Data availability', funding: 'Funding',
  acknowledgements: 'Acknowledgements', 'ai-declaration': 'Declaration of generative AI use', ethics: 'Ethics statement', highlights: 'Highlights', keywords: 'Keywords', abstract: 'Abstract',
};
