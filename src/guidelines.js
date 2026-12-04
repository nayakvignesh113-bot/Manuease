// Turn pasted author guidelines into profile settings.
// 1) Deterministic rule extraction (works offline, shows evidence for every value)
// 2) Optional: the user's own local model via Ollama (no cost), or a prompt to paste into any AI chat they already use.

const NUMW = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, fifteen: 15, twenty: 20 };
const num = (s) => (s == null ? null : /^\d/.test(s) ? Number(String(s).replace(/,/g, '')) : NUMW[String(s).toLowerCase()] ?? null);
const N = '(\\d[\\d,]*|one|two|three|four|five|six|seven|eight|nine|ten|twelve|fifteen|twenty)';

function find(text, re) {
  const m = text.match(re); if (!m) return null;
  let a = Math.max(0, m.index - 60), e = Math.min(text.length, m.index + m[0].length + 60);
  const sb = text.lastIndexOf('.', m.index); if (sb >= a) a = sb + 1; else while (a > 0 && /\S/.test(text[a - 1])) a--;
  const se = text.indexOf('.', m.index + m[0].length); if (se >= 0 && se < e) e = se + 1; else while (e < text.length && /\S/.test(text[e])) e++;
  return { m, evidence: text.slice(a, e).replace(/\s+/g, ' ').trim() };
}

export function extractRules(text) {
  const t = text.replace(/ /g, ' ');
  const found = [];
  const set = (path, value, ev) => found.push({ path, value, evidence: ev });
  let r;
  // abstract
  if ((r = find(t, new RegExp(`abstract[^.]{0,120}?(?:not exceed|no more than|maximum of|max(?:imum)?\\.?|up to|limited to|fewer than|less than|of about|about|≤)\\s*${N}\\s*words`, 'i')))) set('abstract.maxWords', num(r.m[1]), r.evidence);
  else if ((r = find(t, new RegExp(`abstract[^.]{0,80}?${N}\\s*(?:–|-|to)\\s*${N}\\s*words`, 'i')))) { set('abstract.minWords', num(r.m[1]), r.evidence); set('abstract.maxWords', num(r.m[2]), r.evidence); }
  else if ((r = find(t, new RegExp(`${N}[- ]words?\\s+(?:maximum\\s+)?abstract`, 'i')))) set('abstract.maxWords', num(r.m[1]), r.evidence);
  if ((r = find(t, /structured abstract/i))) set('abstract.structured', true, r.evidence);
  // keywords
  if ((r = find(t, new RegExp(`(?:key\\s*words?|keywords)[^.]{0,80}?${N}\\s*(?:–|-|to)\\s*${N}`, 'i')))) { set('keywords.min', num(r.m[1]), r.evidence); set('keywords.max', num(r.m[2]), r.evidence); }
  else if ((r = find(t, new RegExp(`(?:maximum of|up to|no more than|not more than|max(?:imum)?\\.?)\\s*${N}\\s*key\\s*words`, 'i')))) set('keywords.max', num(r.m[1]), r.evidence);
  else if ((r = find(t, new RegExp(`${N}\\s*(?:–|-|to)\\s*${N}\\s*key\\s*words`, 'i')))) { set('keywords.min', num(r.m[1]), r.evidence); set('keywords.max', num(r.m[2]), r.evidence); }
  // highlights
  if ((r = find(t, /highlights[\s\S]{0,200}?(\d)\s*(?:–|-|to)\s*(\d)\s*bullet/i))) { set('highlights.required', true, r.evidence); set('highlights.min', Number(r.m[1]), r.evidence); set('highlights.max', Number(r.m[2]), r.evidence); }
  if ((r = find(t, /(?:maximum|max\.?|no more than|up to)\s*(\d{2,3})\s*characters?(?:,?\s*including spaces)?/i)) && /highlight/i.test(t)) set('highlights.maxChars', Number(r.m[1]), r.evidence);
  if ((r = find(t, /highlights are (?:mandatory|required|optional)/i))) set('highlights.required', !/optional/i.test(r.m[0]), r.evidence);
  // length
  if ((r = find(t, new RegExp(`(?:manuscripts?|articles?|papers?|text)[^.]{0,80}?(?:not exceed|no more than|maximum of|up to|limited to|should be under)\\s*${N}\\s*words`, 'i')))) set('limits.totalWords', num(r.m[1]), r.evidence);
  else if ((r = find(t, new RegExp(`between\\s*${N}\\s*and\\s*${N}\\s*words`, 'i')))) set('limits.totalWords', num(r.m[2]), r.evidence);
  if ((r = find(t, new RegExp(`(?:maximum of|no more than|up to|not exceed)\\s*${N}\\s*(?:figures|illustrations)`, 'i')))) set('limits.figures', num(r.m[1]), r.evidence);
  if ((r = find(t, new RegExp(`(?:maximum of|no more than|up to|not exceed)\\s*${N}\\s*tables`, 'i')))) set('limits.tables', num(r.m[1]), r.evidence);
  if ((r = find(t, new RegExp(`(?:maximum of|no more than|up to|not exceed|limited to)\\s*${N}\\s*references`, 'i')))) set('limits.references', num(r.m[1]), r.evidence);
  if ((r = find(t, new RegExp(`title[^.]{0,60}?(?:not exceed|no more than|maximum of|up to)\\s*${N}\\s*words`, 'i')))) set('limits.titleWords', num(r.m[1]), r.evidence);
  // layout
  if ((r = find(t, /double[- ]spac/i))) set('body.lineSpacing', 2, r.evidence);
  else if ((r = find(t, /1\.5[- ]line spacing|one and a half/i))) set('body.lineSpacing', 1.5, r.evidence);
  else if ((r = find(t, /single[- ]spac/i))) set('body.lineSpacing', 1, r.evidence);
  if ((r = find(t, /line numbers?|line numbering|number(?:ed)? lines/i))) set('page.lineNumbers', !/(do not|don't|without) (use )?line/i.test(r.evidence), r.evidence);
  if ((r = find(t, /(\d{1,2})[- ]?(?:pt|point)\s+(Times New Roman|Arial|Calibri|Helvetica|Palatino|Garamond)/i))) { set('body.size', Number(r.m[1]), r.evidence); set('body.font', r.m[2], r.evidence); }
  else if ((r = find(t, /(Times New Roman|Arial|Calibri|Helvetica)[^.]{0,30}?(\d{1,2})[- ]?(?:pt|point)/i))) { set('body.font', r.m[1], r.evidence); set('body.size', Number(r.m[2]), r.evidence); }
  if ((r = find(t, /(?:margins?)[^.]{0,40}?(\d(?:\.\d+)?)\s*(cm|mm|inch|in\.?|")/i))) { const v = Number(r.m[1]); const cm = /mm/.test(r.m[2]) ? v / 10 : /cm/.test(r.m[2]) ? v : v * 2.54; set('page.margins_cm', { top: cm, bottom: cm, left: cm, right: cm }, r.evidence); }
  if ((r = find(t, /\b(A4|US Letter|Letter size)\b/))) set('page.size', /A4/.test(r.m[1]) ? 'A4' : 'Letter', r.evidence);
  // figures at end
  if ((r = find(t, /(figures?|illustrations?)[^.]{0,60}?(?:at the end|after the references|separate(?:ly)? (?:file|page))/i))) set('figurePlacement', 'end', r.evidence);
  if ((r = find(t, /(?:embed|place|insert)[^.]{0,40}?(figures?|tables?)[^.]{0,40}?(?:in|within) the (?:main )?text/i))) set('figurePlacement', 'inline', r.evidence);
  // captions
  if ((r = find(t, /\b(Fig\.|Figure)\s*1[.:]?/))) set('captions.figureLabel', r.m[1], r.evidence);
  // required sections
  const req = [];
  const sec = [['competing-interest', /(declaration of competing interest|conflicts? of interest|competing interests?)/i], ['credit', /(credit|author(?:s'|s’)? contributions?)/i], ['data-availability', /data availability/i], ['funding', /\bfunding (statement|sources?|information)|\bfunding\b.{0,40}(must|should) be/i], ['ai-declaration', /declaration of generative ai|use of (?:generative )?ai/i]];
  for (const [k, re] of sec) if ((r = find(t, re))) { req.push(k); found.push({ path: 'requiredSections+', value: k, evidence: r.evidence }); }
  // reference style hints
  if ((r = find(t, /(Vancouver|Harvard|APA|IEEE|Chicago|numbered in (?:the )?order|name[- ]and[- ]year|author[- ]date)/i))) found.push({ path: 'referenceStyleHint', value: r.m[1], evidence: r.evidence });
  const seen = new Set();
  return { found: found.filter((f) => { const k = f.path + '=' + JSON.stringify(f.value); if (seen.has(k)) return false; seen.add(k); return true; }), requiredSections: req };
}

export function applyFound(profile, found, accepted) {
  const p = JSON.parse(JSON.stringify(profile));
  for (const f of found) {
    if (accepted && !accepted.has(f.path + '=' + JSON.stringify(f.value))) continue;
    if (f.path === 'referenceStyleHint') continue;
    if (f.path === 'requiredSections+') { if (!p.requiredSections.includes(f.value)) p.requiredSections.push(f.value); continue; }
    const ks = f.path.split('.'); let o = p; for (let k = 0; k < ks.length - 1; k++) o = o[ks[k]] = o[ks[k]] || {}; o[ks[ks.length - 1]] = f.value;
  }
  return p;
}

export const PROFILE_SCHEMA_HINT = `{
 "abstract": {"maxWords": number|null, "minWords": number|null, "structured": boolean, "structuredHeadings": [string]},
 "keywords": {"min": number|null, "max": number|null, "sep": "; " or ", "},
 "highlights": {"required": boolean, "min": number, "max": number, "maxChars": number},
 "limits": {"totalWords": number|null, "mainTextWords": number|null, "figures": number|null, "tables": number|null, "references": number|null, "titleWords": number|null},
 "body": {"font": string, "size": number, "lineSpacing": number},
 "page": {"size": "A4"|"Letter", "lineNumbers": boolean},
 "captions": {"figureLabel": "Fig."|"Figure"},
 "requiredSections": [ "competing-interest"|"credit"|"data-availability"|"funding"|"ai-declaration"|"acknowledgements"|"ethics" ],
 "figurePlacement": "inline"|"end",
 "referenceStyle": string,
 "evidence": {"<field>": "short quote from the guidelines"}
}`;

export function chatPrompt(journal, guidelineText) {
  return `You are extracting manuscript formatting rules for the journal "${journal}".\nReturn ONLY JSON in this shape (use null when the guidelines do not say; do not guess):\n${PROFILE_SCHEMA_HINT}\n\nAuthor guidelines:\n"""\n${guidelineText.slice(0, 60000)}\n"""`;
}

/** Call the user's own Ollama server. Requires OLLAMA_ORIGINS to allow this page's origin. */
export async function ollamaExtract({ url = 'http://localhost:11434', model, journal, text, fetchImpl }) {
  const f = fetchImpl || fetch;
  const r = await f(url.replace(/\/$/, '') + '/api/chat', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ model, stream: false, format: 'json', options: { temperature: 0, num_ctx: 16384 }, messages: [{ role: 'user', content: chatPrompt(journal, text.slice(0, 30000)) }] }),
  });
  if (!r.ok) throw new Error('Ollama HTTP ' + r.status);
  const j = await r.json();
  return parseModelJson(j.message && j.message.content);
}
export async function ollamaModels(url = 'http://localhost:11434', fetchImpl) {
  const f = fetchImpl || fetch;
  const r = await f(url.replace(/\/$/, '') + '/api/tags');
  if (!r.ok) throw new Error('HTTP ' + r.status);
  const j = await r.json();
  return (j.models || []).map((m) => m.name);
}
export function parseModelJson(s) {
  if (!s) throw new Error('Empty answer');
  const a = s.indexOf('{'), e = s.lastIndexOf('}');
  const j = JSON.parse(s.slice(a, e + 1));
  const found = [];
  const ev = j.evidence || {};
  const walk = (o, pre) => { for (const k in o) { if (k === 'evidence' || k === 'referenceStyle') continue; const v = o[k]; const path = pre ? pre + '.' + k : k; if (v === null || v === undefined) continue; if (k === 'requiredSections' && Array.isArray(v)) { for (const s2 of v) found.push({ path: 'requiredSections+', value: s2, evidence: ev[k] || 'from AI' }); continue; } if (typeof v === 'object' && !Array.isArray(v)) walk(v, path); else found.push({ path, value: v, evidence: ev[path] || ev[k] || 'from AI — verify' }); } };
  walk(j, '');
  if (j.referenceStyle) found.push({ path: 'referenceStyleHint', value: j.referenceStyle, evidence: 'from AI' });
  return { found };
}
