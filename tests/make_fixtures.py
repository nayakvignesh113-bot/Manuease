"""Build deliberately awkward test manuscripts: split runs, equations, images, symbols, Zotero fields, tables."""
import copy, json, sys, os
from docx import Document
from docx.shared import Pt, Inches
from docx.oxml.ns import qn
from docx.oxml import parse_xml
from PIL import Image, ImageDraw

OUT = sys.argv[1] if len(sys.argv) > 1 else 'tests/fixtures'
os.makedirs(OUT, exist_ok=True)
W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
M = 'xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"'

img = Image.new('RGB', (600, 400), 'white'); d = ImageDraw.Draw(img)
for i in range(0, 600, 30): d.ellipse((i, 150 + (i % 90), i + 25, 175 + (i % 90)), outline='black')
img.save(f'{OUT}/sem.png')

def runs(p, parts):
    """parts: list of (text, dict(b,i,sup,sub,font,size))"""
    for t, f in parts:
        r = p.add_run(t)
        if f.get('b'): r.bold = True
        if f.get('i'): r.italic = True
        if f.get('sup'): r.font.superscript = True
        if f.get('sub'): r.font.subscript = True
        if f.get('font'): r.font.name = f['font']
        if f.get('size'): r.font.size = Pt(f['size'])
    return p

def mr(t): return f'<m:r><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/></w:rPr><m:t>{t}</m:t></m:r>'

def omml_inline(p):
    p._p.append(parse_xml(f'<m:oMath {M} {W}>{mr("W=")}<m:f><m:fPr><m:ctrlPr><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/><w:i/></w:rPr></m:ctrlPr></m:fPr><m:num>{mr("V")}</m:num><m:den>{mr("FL")}</m:den></m:f></m:oMath>'))

def omml_display(doc, num):
    p = doc.add_paragraph()
    p._p.append(parse_xml(f'<m:oMathPara {M} {W}><m:oMath>{mr("q=-k")}<m:f><m:fPr><m:ctrlPr><w:rPr><w:rFonts w:ascii="Cambria Math" w:hAnsi="Cambria Math"/><w:i/></w:rPr></m:ctrlPr></m:fPr><m:num>{mr("∂T")}</m:num><m:den>{mr("∂x")}</m:den></m:f></m:oMath></m:oMathPara>'))
    p.add_run(f'\t({num})')
    return p

def sym(p, char='F061'):
    p._p.append(parse_xml(f'<w:r {W}><w:sym w:font="Symbol" w:char="{char}"/></w:r>'))

def zotero_field(p, items, shown):
    data = {"citationID": "abc", "properties": {"formattedCitation": shown, "plainCitation": shown}, "citationItems": [{"id": i, "uris": [f"http://zotero.org/users/1/items/X{i}"], "itemData": it} for i, it in enumerate(items)], "schema": "https://github.com/citation-style-language/schema/raw/master/csl-citation.json"}
    instr = ' ADDIN ZOTERO_ITEM CSL_CITATION ' + json.dumps(data) + ' '
    for x in [f'<w:r {W}><w:fldChar w:fldCharType="begin"/></w:r>', f'<w:r {W}><w:instrText xml:space="preserve">{instr.replace("&", "&amp;").replace("<", "&lt;")}</w:instrText></w:r>', f'<w:r {W}><w:fldChar w:fldCharType="separate"/></w:r>', f'<w:r {W}><w:t xml:space="preserve">{shown}</w:t></w:r>', f'<w:r {W}><w:fldChar w:fldCharType="end"/></w:r>']:
        p._p.append(parse_xml(x))

REFS_NUMERIC = [
    'A. Smith, B.K. Jones, Dry sliding wear of Al–SiC composites, Wear 450 (2020) 203–210. https://doi.org/10.1016/j.wear.2020.203210.',
    'Kumar, R. S., & Patel, D. (2021). Nanofluid quenching of AISI 4140 steel. International Journal of Heat and Mass Transfer, 170(3), 121–130.',
    'V. N. Ullal and K. Rao, "Inverse heat conduction in quenching," IEEE Trans. Compon. Packag. Technol., vol. 12, no. 3, pp. 45–56, 2018.',
    'Smith, A.; Lee, B. Wear of HVOF coatings. Coatings 2022, 12, 1450.',
    'Rao P, Shetty M (2017) Slurry erosion of SS304. J Mater Eng Perform 26:3345–3356',
    'Callister WD, Rethwisch DG (2018) Materials science and engineering: an introduction, 10th edn. Wiley, New York',
    'Zhang, H., Li, Q., Wang, Y., 2019. Tribological behaviour of WS2 nanoparticles in oil. Tribol. Int. 135, 12–25.',
    'M. Fernandes, C. Gomes, Unused reference that is never cited, Surf. Coat. Technol. 400 (2020) 126–135.',
]

def build(kind):
    doc = Document()
    st = doc.styles['Normal']; st.font.name = 'Calibri'; st.font.size = Pt(11)
    runs(doc.add_paragraph(), [('Effect of WS', {'b': True, 'size': 16}), ('2', {'b': True, 'sub': True, 'size': 16}), (' nanoparticles on wear of Al–SiC composites', {'b': True, 'size': 16})])
    doc.add_paragraph('Vignesh N. Ullal¹, A. Researcher²')
    doc.add_paragraph('¹ Department of Mechanical Engineering, MITE, Moodbidri, India')
    runs(doc.add_paragraph(), [('Abstract', {'b': True})])
    runs(doc.add_paragraph(), [('Aluminium composites reinforced with SiC were tested at 25 °C and 0.35 µm roughness. The wear rate fell to 3.2 × 10', {}), ('−4', {'sup': True}), (' mm', {}), ('3', {'sup': True}), ('/N·m with 2 wt.% WS', {}), ('2', {'sub': True}), ('. Friction coefficient μ = 0.42 ± 0.03.', {})])
    runs(doc.add_paragraph(), [('Keywords: ', {'b': True}), ('Wear; Al–SiC, Friction; Nanoparticles', {})])
    runs(doc.add_paragraph(), [('1. ', {'b': True}), ('INTRODUCTION', {'b': True})])
    p = doc.add_paragraph()
    if kind == 'numeric':
        # citation split over three runs with different formatting
        runs(p, [('Metal matrix composites are widely studied ', {}), ('[', {}), ('1', {'i': True}), (']', {}), ('. Quenching studies ', {}), ('[2,3]', {}), (' and coatings [4–6] show similar trends. Smith et al. [7] reported 12.5% lower wear at 25mm sliding distance.', {})])
    else:
        runs(p, [('Metal matrix composites are widely studied (Smith and Jones, 2020)', {}), ('. Quenching studies (Kumar and Patel, 2021; Ullal and Rao, 2018)', {}), (' and coatings (Smith and Lee, 2022; Rao and Shetty, 2017; Callister and Rethwisch, 2018) show similar trends. Zhang et al. (2019) reported 12.5% lower wear at 25mm sliding distance.', {})])
    p = doc.add_paragraph('The thermal conductivity term ')
    sym(p); p.add_run(' (Symbol font alpha) and inline equation ')
    omml_inline(p); p.add_run(' are preserved. See Figure 1 and Figs. 1 and 2 for SEM images, and Table 1 for composition.')
    runs(doc.add_paragraph(), [('2. Materials and methods', {'b': True})])
    runs(doc.add_paragraph(), [('2.1 Sample preparation', {'b': True, 'i': True})])
    p = doc.add_paragraph('Samples were stir cast at 750 °C for 15 min. A Zotero citation follows ')
    zotero_field(p, [{"type": "article-journal", "title": "Tribological behaviour of WS2 nanoparticles in oil", "author": [{"family": "Zhang", "given": "H."}, {"family": "Li", "given": "Q."}, {"family": "Wang", "given": "Y."}], "container-title": "Tribology International", "volume": "135", "page": "12-25", "issued": {"date-parts": [[2019]]}}], '(Zhang et al., 2019)' if kind != 'numeric' else '[7]')
    p.add_run(' and the heat flux is given by Eq. (1).')
    omml_display(doc, 1)
    doc.add_picture(f'{OUT}/sem.png', width=Inches(3))
    runs(doc.add_paragraph(), [('Figure 1: ', {'b': True}), ('SEM micrograph of Al–SiC after wear at 50 N.', {})])
    doc.add_picture(f'{OUT}/sem.png', width=Inches(3))
    doc.add_paragraph('Fig 2. Worn surface showing WS₂ tribofilm.')
    doc.add_paragraph('Table 1 - Chemical composition (wt.%) of Al1100.')
    t = doc.add_table(rows=3, cols=3)
    for i, row in enumerate([['Element', 'Si', 'Fe'], ['Al1100', '0.25', '0.35'], ['Measured', '0.21 ± 0.02', '0.33']]):
        for j, v in enumerate(row): t.cell(i, j).text = v
    h = doc.add_heading('Results and discussion', level=1)
    doc.add_paragraph('The wear rate decreased with load as shown in Fig. 2 and Table 1. ' + ('Earlier work [1] agrees.' if kind == 'numeric' else 'Earlier work (Smith and Jones, 2020) agrees.'))
    runs(doc.add_paragraph(), [('3.1. Wear mechanism', {'b': True})])
    doc.add_paragraph('Delamination dominated above 40 N, consistent with ' + ('[3]' if kind == 'numeric' else 'Ullal and Rao (2018)') + '.')
    runs(doc.add_paragraph(), [('4. Conclusions', {'b': True})])
    doc.add_paragraph('WS₂ addition reduced wear by 12.5%.')
    runs(doc.add_paragraph(), [('Acknowledgements', {'b': True})])
    doc.add_paragraph('The authors thank MITE.')
    runs(doc.add_paragraph(), [('References', {'b': True})])
    for k, r in enumerate(REFS_NUMERIC):
        if kind == 'numeric': doc.add_paragraph(f'[{k + 1}] {r}')
        else: doc.add_paragraph(r)
    doc.save(f'{OUT}/test_{kind}.docx')

build('numeric'); build('authoryear')

# Sections styled Heading 2 / subsections Heading 3 (common in real manuscripts), plus a "Figures" heading and web/software references
def build_h2():
    doc = Document()
    doc.add_paragraph('Thermal stress at holes in uniform heat flow')
    doc.add_heading('Abstract', level=1)
    doc.add_paragraph('A hole in a plate under heat flow carries thermal stress [1].')
    doc.add_paragraph('Keywords: thermal stress; hole; Biot number')
    doc.add_heading('1 Introduction', level=2)
    doc.add_paragraph('Prior work [1,2] and software [3] and a data sheet [4] are cited here.')
    doc.add_heading('2 Method', level=2)
    doc.add_heading('2.1 Model', level=3)
    doc.add_paragraph('The model is described in Fig. 1.')
    doc.add_heading('References', level=1)
    for r in ['[1] A. L. Florence and J. N. Goodier, “Thermal stress at spherical cavities and circular holes in uniform heat flow,” J. Appl. Mech., vol. 26, pp. 293–294, 1959.',
              '[2] J. R. Barber, Elasticity, 3rd ed. Dordrecht, Netherlands: Springer, 2010.',
              '[3] V. Nayak Ullal, Therm-De: A Browser-Based Thermal and Structural Analysis Program, version 9 [software], 2026.',
              '[4] Alloys International, “Titanium 6Al-4V (Grade 5) material data sheet,” 2026. [Online]. Available: https://alloysintl.com/titanium/titanium_6al-4v/ (accessed Nov. 28, 2026).']:
        doc.add_paragraph(r)
    doc.add_heading('Figures', level=2)
    doc.add_picture(f'{OUT}/sem.png', width=Inches(2))
    doc.add_paragraph('Figure 1. Model geometry.')
    doc.save(f'{OUT}/test_h2.docx')
build_h2()
print('ok')

# Numbered list with a reference broken over two paragraphs, a Mendeley field showing two numbers but holding one item,
# and body sentences that start like captions ("Figure 1 shown the…", "Fig. 2 (a) illustrates…")
def build_breaks():
    doc = Document()
    doc.add_paragraph('Severe plastic deformation of AZ80 magnesium alloy')
    doc.add_heading('Introduction', level=1)
    p = doc.add_paragraph('Grain refinement was reported ')
    zotero_field(p, [{"type": "article-journal", "title": "x", "author": [{"family": "Avvari", "given": "M."}], "issued": {"date-parts": [[2015]]}}], '[1, 2]')
    p.add_run(' and later [3] and [4].')
    doc.add_paragraph('Figure 1 shown the EBSD map of the as-received specimen. Fig. 2 (a) illustrates the stress–strain curves.')
    doc.add_picture(f'{OUT}/sem.png', width=Inches(2))
    doc.add_paragraph('Fig. 1. EBSD map of AZ80.')
    doc.add_picture(f'{OUT}/sem.png', width=Inches(2))
    doc.add_paragraph('Fig. 2. Stress–strain curves.')
    doc.add_heading('References', level=1)
    for r in ['[1] M. Avvari, S. Narendranath, and H. Shivananda Nayaka 2015 Int. J. Mater. Prod. Technol. 51 139–164',
              '[2] Naik, G. M., Gote, G. D., & Narendranath, S 2018 Mater. today: Proc. 5 17763-17768',
              '[3] Liao, Qiyu, Xingrui Chen, Qing Lan, Fangkun Ning, and Qichi Le 2018 Mater. Res.',
              'Express 5 12 126510',
              '[4] Kim, W. J., Hong, S. I., & Lee, J. D 2003 Acta Mater. 51 3293-3307']:
        doc.add_paragraph(r)
    doc.save(f'{OUT}/test_breaks.docx')
build_breaks()
