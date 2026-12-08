import { CAELUS_LOGO_SVG } from '../brand/caelusLogo';
import { getActiveLocale, pickLocaleText } from '../i18n/activeLocale';
import { formatFreshnessTr } from '../platform/freshness';
import type { BoardTable } from '../platform/types';
import { cellFormula, cellResult, escapeHtml as esc, formatCellText } from './boardPackFormat';
import { basisNoteTr, type BoardPackModel, type PackSection } from './boardPackModel';

/**
 * Kurul paketi — tek dosyalık HTML: satır içi CSS, gömülü SVG logo, açık zemin, baskı CSS'i.
 */

const CSS = `
:root{color-scheme:light;--ink:#11202e;--muted:#5b6672;--line:#d6dbe1;--brand:#0c539b;--brass:#7a6338;--soft:#f4f6f8}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:#fff;color:var(--ink);font:15px/1.55 "Segoe UI",system-ui,-apple-system,Roboto,Arial,sans-serif}
.page{max-width:980px;margin:0 auto;padding:32px 28px 56px}
.sr-only{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
header.cover{border-bottom:1px solid var(--line);padding-bottom:20px;margin-bottom:24px}
header.cover .logo svg{width:240px;height:auto;display:block}
h1{font-size:28px;line-height:1.2;margin:18px 0 6px;letter-spacing:-.01em}
h2{font-size:20px;margin:0 0 6px;color:var(--brand)}
.lead{color:var(--muted);margin:0 0 4px}
nav.toc{margin:0 0 28px;padding:12px 16px;border:1px solid var(--line);border-radius:8px;background:var(--soft)}
nav.toc ol{margin:6px 0 0;padding-left:20px}
nav.toc a{color:var(--brand)}
section.block{margin:0 0 36px;padding-top:6px;break-inside:avoid-page}
.kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));gap:10px;margin:14px 0}
.kpi{border:1px solid var(--line);border-radius:8px;padding:10px 12px;background:#fff}
.kpi .l{font-size:12px;color:var(--muted)}
.kpi .v{font-size:19px;font-weight:650;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}
dl.facts{display:grid;grid-template-columns:max-content 1fr;gap:4px 18px;margin:14px 0}
dl.facts dt{color:var(--muted)}
dl.facts dd{margin:0;overflow-wrap:anywhere}
.table-wrap{overflow-x:auto;margin:14px 0}
table{border-collapse:collapse;width:100%;font-size:13.5px;font-variant-numeric:tabular-nums}
caption{text-align:left;color:var(--muted);font-size:12px;padding-bottom:4px}
th,td{padding:7px 9px;border-bottom:1px solid var(--line);vertical-align:top;text-align:left}
th{background:var(--soft);font-weight:650;white-space:normal}
th.num,td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
tr.total td{font-weight:650;border-top:1px solid #9aa5b1}
.fresh{display:inline-block;margin:6px 0 2px;padding:3px 10px;border:1px solid var(--line);border-radius:999px;font-size:12.5px;color:var(--ink);background:var(--soft)}
.basis{color:var(--muted);font-size:12.5px;margin:4px 0 0}
footer{border-top:1px solid var(--line);margin-top:36px;padding-top:12px;color:var(--brass);font-size:12px}
@media (max-width:640px){.page{padding:20px 14px 40px}h1{font-size:23px}}
@media print{
  @page{size:A4;margin:14mm}
  body{font-size:11pt}
  .page{max-width:none;padding:0}
  nav.toc{display:none}
  section.block{break-inside:auto;page-break-inside:auto}
  tr{break-inside:avoid}
  .table-wrap{overflow:visible}
  a{color:inherit;text-decoration:none}
}
`;

function tableHtml(t: BoardTable, caption: string): string {
  const numeric = new Set(t.numericColumns ?? []);
  const head = t.headersTr
    .map((h, i) => `<th scope="col"${numeric.has(i) ? ' class="num"' : ''}>${esc(h)}</th>`)
    .join('');
  const body = t.rows
    .map((r) => {
      const isTotal = typeof r[0] === 'string' && /^(toplam|total|σύνολο)/i.test(r[0]);
      const cells = t.headersTr
        .map((_, ci) => {
          const c = r[ci];
          if (c === undefined) return '<td></td>';
          const isNum = numeric.has(ci) || typeof cellResult(c) === 'number';
          const f = cellFormula(c);
          const attrs = [isNum ? 'class="num"' : '', f ? `data-formula="=${esc(f)}"` : '']
            .filter(Boolean)
            .join(' ');
          return `<td${attrs ? ' ' + attrs : ''}>${esc(formatCellText(c, t.columnFormats?.[ci]))}</td>`;
        })
        .join('');
      return `<tr${isTotal ? ' class="total"' : ''}>${cells}</tr>`;
    })
    .join('\n');
  return `<div class="table-wrap" role="region" aria-label="${esc(caption)}" tabindex="0"><table><caption class="sr-only">${esc(caption)}</caption><thead><tr>${head}</tr></thead><tbody>\n${body}\n</tbody></table></div>`;
}

function sectionHtml(s: PackSection, now: Date, anchor: string, extra = ''): string {
  const kpis =
    s.kpis.length > 0
      ? `<div class="kpis">${s.kpis
          .map(
            (k) =>
              `<div class="kpi"><div class="l">${esc(k.labelTr)}</div><div class="v">${esc(k.valueText)}</div></div>`
          )
          .join('')}</div>`
      : '';
  const sourceLabel = pickLocaleText({ tr: 'Kaynak', en: 'Source', el: 'Πηγή', fr: 'Source' });
  const basisLabel = pickLocaleText({
    tr: 'Hesap dayanağı',
    en: 'Calculation basis',
    el: 'Βάση υπολογισμού',
    fr: 'Base de calcul',
  });
  return `<section class="block" id="${anchor}" aria-labelledby="${anchor}-h">
<h2 id="${anchor}-h">${esc(s.titleTr)}</h2>
${s.summaryTr ? `<p class="lead">${esc(s.summaryTr)}</p>` : ''}
${kpis}
${extra}
${s.table && s.table.headersTr.length > 0 ? tableHtml(s.table, s.titleTr) : ''}
<p><span class="fresh" data-freshness="${s.provenance.kind}">${esc(formatFreshnessTr(s.provenance, now))} · ${esc(sourceLabel)}: ${esc(s.provenance.sourceTr)}</span></p>
<p class="basis">${esc(basisLabel)}: ${esc(basisNoteTr(s))}</p>
</section>`;
}

export function renderBoardPackHtml(model: BoardPackModel): string {
  const now = model.generatedAt;
  const lang = getActiveLocale();
  const toc = model.sections
    .map((s, i) => `<li><a href="#section-${i + 1}">${esc(s.titleTr)}</a></li>`)
    .join('');
  const facts = `<dl class="facts">${model.coverFacts
    .map((f) => `<dt>${esc(f.labelTr)}</dt><dd>${esc(f.valueText)}</dd>`)
    .join('')}</dl>`;
  const cover = sectionHtml(model.cover, now, 'summary', facts);
  const warnLabel = pickLocaleText({ tr: 'Uyarı', en: 'Warning', el: 'Προειδοποίηση', fr: 'Avertissement' });
  const warn =
    model.warnings.length > 0
      ? `<p class="basis">${esc(warnLabel)}: ${esc(model.warnings.join(' '))}</p>`
      : '';
  const headingH1 = pickLocaleText({
    tr: 'Kurul Sunumu Paketi',
    en: 'Executive Board Pack',
    el: 'Φάκελος Παρουσίασης ΔΣ',
    fr: 'Dossier de Présentation Conseil',
  });
  const tocLabel = pickLocaleText({
    tr: 'İçindekiler',
    en: 'Contents',
    el: 'Περιεχόμενα',
    fr: 'Sommaire',
  });
  const footerText = pickLocaleText({
    tr: 'CAELUS OS · Gizli — yalnızca kurul kullanımı',
    en: 'CAELUS OS · Confidential — board use only',
    el: 'CAELUS OS · Εμπιστευτικό — αποκλειστικά για χρήση ΔΣ',
    fr: 'CAELUS OS · Confidentiel — usage réservé au conseil',
  });
  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>${esc(model.titleTr)} — ${esc(model.fileDate)}</title>
<style>${CSS}</style>
</head>
<body>
<div class="page">
<header class="cover" role="banner">
<div class="logo" role="img" aria-label="CAELUS">${CAELUS_LOGO_SVG}</div>
<h1>${esc(headingH1)}</h1>
<p class="lead">${esc(model.vesselTr)}</p>
<p class="lead">${esc(model.routeTr)} · ${esc(model.dateLabelTr)}</p>
</header>
<main>
<nav class="toc" aria-label="${esc(tocLabel)}"><strong>${esc(tocLabel)}</strong><ol><li><a href="#summary">${esc(model.cover.titleTr)}</a></li>${toc}</ol></nav>
${cover}
${model.sections.map((s, i) => sectionHtml(s, now, `section-${i + 1}`)).join('\n')}
${warn}
</main>
<footer>${esc(footerText)} · ${esc(model.dateLabelTr)}</footer>
</div>
</body>
</html>
`;
}
