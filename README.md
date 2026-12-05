# ManuEase

Reformat a Word manuscript for a journal, in the browser, at no cost per use.

Load a `.docx`, choose a journal, and get back a new `.docx` plus a report. Your manuscript never leaves your computer. The only network calls are optional: citation styles fetched from the CSL project, and reference text sent to Crossref for checking.

## What it does

- **References.** Reads typed reference lists in any common format, and Zotero, Mendeley and EndNote citation fields. Checks each reference against Crossref (DOI lookup or bibliographic search, paced to Crossref's rate limits) and DataCite (dataset and software DOIs) and shows every correction it would make, for example `volume 450 → 452`. Reads journal articles, books, chapters, conference papers, theses, standards and web pages. A reference is re-rendered only when it was read completely and the citation style keeps its title, year and web address; otherwise it is kept exactly as written, renumbered, and flagged. Rebuilds the list in the journal's citation style using [citeproc-js](https://github.com/Juris-M/citeproc-js) and the [CSL style repository](https://github.com/citation-style-language/styles) (about 10,800 journals and styles).
- **In-text citations.** Converts between numbered (`[1]`, `[2,3]`, `[4–6]`, superscript) and author–year (`(Smith et al., 2020)`, `Smith et al. (2020)`) forms. Renumbers by first appearance. Flags citations that point to missing references, uncited references, ambiguous author–year citations, and text such as “Smith et al. [7]” where reference 7 is not by Smith.
- **Layout.** Page size, margins, font, line spacing, line numbers, page numbers. Heading numbering (1 / 1.1, I / A, none) and case. Figure and table caption labels (“Fig. 1.” or “Figure 1:”, “TABLE I”), in-text figure and table references, keyword separators. Optionally moves figures and tables to the end.
- **Blind review.** Optionally produces an anonymised manuscript and a separate title page. Author lines, affiliations, acknowledgements, author contributions, funding and competing-interest sections move to the title page. File properties and tracked-change/comment authors are cleared. Self-referencing wording ("our previous work"), author names, institution names and grant numbers left in the text are flagged, not reworded.
- **Journal checks.** Abstract and keyword limits, structured abstract headings, highlights (count and character limit), word, figure, table and reference limits, required sections (competing interest, CRediT, data availability and others), figure and table numbering gaps, figures never cited or cited out of order, and values written without a space before the unit.
- **Integrity proof.** Every text change goes through one logged function. After formatting, ManuEase checks, paragraph by paragraph, that every letter and digit outside the logged edits is unchanged, including subscripts. It also checks that the number of equations, images, tables and symbol characters is the same. Equations (OMML), images, OLE objects and Symbol-font characters are never edited. If a change would touch one, it is skipped and reported.

## Journal profiles

A profile holds the journal's layout rules and its citation style. Picking a journal from the list gives you the exact CSL citation style plus the publisher's usual rules (Elsevier, Springer, MDPI, IEEE, ASME, Emerald, Taylor & Francis, SAGE, ACS, RSC, IOP, Frontiers). Each profile is labelled with where its rules came from:

- *Checked*: compared with the publisher page on the date shown (MDPI instructions, checked 2026-12-05).
- *Publisher defaults*: typical rules for that publisher, not checked for the specific journal.
- *Edited by you*.

To get the journal's own limits, paste its author guidelines into **Import author guidelines**. The rule finder works offline and shows the sentence each rule came from. Two optional helpers handle long or unusual guideline pages:

1. **Your local AI through [Ollama](https://ollama.com).** It runs on your own computer, so there is no per-use cost. Start Ollama with `OLLAMA_ORIGINS=https://<your-username>.github.io` so the page can reach it. A small model such as `qwen3:8b` is enough for this task.
2. **Copy prompt for my AI chat.** Paste the prompt into any AI chat you already use, then paste the JSON answer back.

You can save profiles in the browser, or export them as `.manuease.json` files to share with colleagues.

## Run it

The site is static files only.

- **GitHub Pages:** Settings → Pages → Deploy from branch → `main`, folder `/` (root). Pages on a free account needs a public repository.
- **Locally:** `python3 -m http.server` in this folder, then open http://localhost:8000. The page must be served over HTTP, not opened as a file.

Development:

```
npm ci
npm run build   # bundles src/ into dist/app.js
npm test        # builds test manuscripts and formats them into seven style/fixture combinations; fails on any integrity or citation error
npm run score   # scores every .docx in tests/corpus/ (git-ignored, for your own manuscripts)
```

`npm run score` prints, per manuscript and style: paragraphs, headings, figures, tables, equations, references, references kept as written, citations, unresolved citations, citation problems, skipped edits, integrity, and blind-review flags. Keep real manuscripts in `tests/corpus/`; that folder is never committed.

`dist/app.js` is committed so that Pages can serve it without a build step. The workflow checks that it matches `src/`.

## Limits worth knowing

- Supports `.docx` only. Save `.doc` or `.odt` files as `.docx` first.
- Phone document viewers often show equation brackets as empty, even for the original file. Check equations in Word. An optional "repair equation markup" setting removes an empty bracket-separator setting that some files carry; it has no visible effect in Word.
- Word cross-reference fields (REF, SEQ) are left untouched, because Word would overwrite edits to them on the next field update. They are listed in the report.
- Detection of the reference list and headings is heuristic. Check step 3 (Structure) before formatting a manuscript you have not tested before.
- ManuEase does not write missing sections, shorten text or rewrite language.
- The output is a Word file. Make the PDF in Word or LibreOffice.

## Licences of bundled components

- Citation styles and locales: CSL project, CC BY-SA 3.0 (see `assets/csl/NOTICE.md`).
- citeproc-js: dual-licensed CPAL 1.0 / AGPL 3.0.
- JSZip: MIT (dual MIT/GPLv3).
