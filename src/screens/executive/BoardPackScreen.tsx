import React, { useState } from 'react';
import { pickLocaleText, useI18n } from '../../i18n';
import { isOptimizationUnconfigured } from '../../core/deterministicQuadEngine';
import { useFinding } from '../finding';
import { REPORT_FINDINGS } from '../reportFindings';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import {
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
} from '../../ui/primitives';
import {
  boardPackFileName,
  buildBoardPackHtml,
  buildBoardPackPdf,
  buildBoardPackXlsx,
} from '../../exports/boardPack';
import type { FontLoader } from '../../exports/pdfKit';
import { MIME, downloadBytes } from '../../exports/download';
import { fmtLocaleEur, fmtLocalePct } from '../screenLocale';

// Brand wordmark on the cover preview; a proper name, not translated.
const THUMB_BRAND = 'CAELUS';

export const BoardPackScreen: React.FC<{ fontLoader?: FontLoader }> = ({ fontLoader }) => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const [busy, setBusy] = useState<'pdf' | 'html' | 'xlsx' | null>(null);
  const [pack, setPack] = useState<{
    sectionCount: number;
    sections: { id: string; titleTr: string; badgeTr: string }[];
    warnings: string[];
  } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');

  const originCode =
    ctx.route?.origin.unlocode ??
    ctx.originPort?.unlocode ??
    pickLocaleText({ tr: 'ROTA', en: 'ROUTE', el: 'ΔΙΑΔΡΟΜΗ', fr: 'ROUTE' }, locale);
  const destCode =
    ctx.route?.destination.unlocode ??
    ctx.destinationPort?.unlocode ??
    pickLocaleText({ tr: 'GENEL', en: 'GENERAL', el: 'ΓΕΝΙΚΟ', fr: 'GÉNÉRAL' }, locale);

  const handleDownload = async (kind: 'pdf' | 'html' | 'xlsx') => {
    setBusy(kind);
    setError(null);
    setStatusMsg(
      pickLocaleText(
        {
          tr: `${kind.toUpperCase()} dosyası hazırlanıyor…`,
          en: `Preparing ${kind.toUpperCase()} file…`,
        },
        locale
      )
    );
    try {
      const stamp = ctx.now();
      const fileName = boardPackFileName(ctx, stamp, kind);
      let summary: {
        sectionCount: number;
        sections: { id: string; titleTr: string; badgeTr: string }[];
        warnings: string[];
      };
      if (kind === 'pdf') {
        const res = await buildBoardPackPdf(ctx, { fontLoader, now: stamp });
        downloadBytes(res.pdf, fileName, MIME.pdf);
        summary = res;
      } else if (kind === 'html') {
        const res = await buildBoardPackHtml(ctx, { fontLoader, now: stamp });
        downloadBytes(res.html, fileName, MIME.html);
        summary = res;
      } else {
        const res = await buildBoardPackXlsx(ctx, { fontLoader, now: stamp });
        downloadBytes(res.xlsx, fileName, MIME.xlsx);
        summary = res;
      }
      setPack(summary);
      setStatusMsg(
        pickLocaleText(
          {
            tr: `${fileName} indirildi (${summary.sectionCount} bölüm).`,
            en: `Downloaded ${fileName} (${summary.sectionCount} sections).`,
          },
          locale
        )
      );
    } catch (err) {
      const detail = err instanceof Error ? err.message : String(err ?? '');
      setError(
        pickLocaleText(
          {
            tr: `Kurul paketi (${kind.toUpperCase()}) oluşturulamadı${detail ? `: ${detail}` : '. Lütfen tekrar deneyin.'}`,
            en: `Could not generate board pack (${kind.toUpperCase()})${detail ? `: ${detail}` : '. Please retry.'}`,
          },
          locale
        )
      );
      setStatusMsg('');
    } finally {
      setBusy(null);
    }
  };

  // Zeros of a calculation that never ran are not a result.
  const result = ctx.evalBundle?.optimization;
  const opt = result && !isOptimizationUnconfigured(result) ? result : undefined;
  const say = REPORT_FINDINGS[locale].pack;
  useFinding({ title: pack ? say.done(String(pack.sectionCount)) : say.title, lead: opt ? say.lead : say.bare });
  const prov = modelProvenance(
    pickLocaleText(
      { tr: 'CAELUS Kurul Sunumu Paketi', en: 'CAELUS Board Presentation Pack' },
      locale
    ),
    now,
    92
  );
  const preparingLabel = pickLocaleText(
    { tr: 'Hazırlanıyor…', en: 'Preparing…', el: 'Προετοιμασία…', fr: 'Préparation…' },
    locale
  );

  return (
    <ScreenRoot testId="screen-board-pack">
      <Section
        title={t('screens.boardPack.title')}
        subtitle={pickLocaleText(
          {
            tr: `${originCode} → ${destCode} · PDF, tek dosya HTML ve canlı formüllü Excel (.xlsx)`,
            en: `${originCode} → ${destCode} · PDF, standalone HTML, and live-formula Excel (.xlsx)`,
          },
          locale
        )}
        right={<Pill tone="ok">{t('screens.boardPack.logoBadge')}</Pill>}
      >
        <Kpis
          items={[
            {
              labelTr: pickLocaleText(
                { tr: 'Günlük net işletme marjı', en: 'Daily net operating margin' },
                locale
              ),
              value: opt ? fmtLocaleEur(opt.dailyNetOperatingMarginEur, locale) : '—',
            },
            {
              labelTr: pickLocaleText({ tr: 'Başa-baş doluluk', en: 'Break-even load' }, locale),
              value: opt ? fmtLocalePct(opt.breakevenLoadFactorPct, 1, locale) : '—',
            },
            {
              labelTr: pickLocaleText(
                { tr: 'Yıllık net toplam gelir', en: 'Annual total net revenue' },
                locale
              ),
              value: fmtLocaleEur(ctx.commercial.annualTotalNetRevenueEur, locale),
            },
            {
              labelTr: pickLocaleText(
                { tr: 'Yıllık klas ve bakım bütçesi', en: 'Annual class & maint. budget' },
                locale
              ),
              value: fmtLocaleEur(ctx.maintenance.totalAnnualMaintenanceEur, locale),
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: pickLocaleText(
              {
                tr: 'Kurul paketi içeriği ve canlı formüller',
                en: 'Board pack contents & live formulas',
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'Kapak + 6 Kanallı Satış + Klas Bakım + kayıtlı tüm modül bölümleri',
                en: 'Cover + 6-Channel Sales + Class Maintenance + all registered module sections',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Gemi', en: 'Vessel' }, locale),
                value: ctx.vessel
                  ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})`
                  : pickLocaleText({ tr: 'Gemi seçilmedi', en: 'No vessel selected' }, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Rota', en: 'Route' }, locale),
                value: ctx.route
                  ? `${ctx.route.origin.name} → ${ctx.route.destination.name}`
                  : pickLocaleText({ tr: 'Seçilmedi', en: 'Not selected' }, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Excel formülleri', en: 'Excel formulas' }, locale),
                value: pickLocaleText(
                  {
                    tr: 'SUM, ROUND, IF, çapraz sayfa Girdiler!',
                    en: 'SUM, ROUND, IF, cross-sheet Inputs!',
                  },
                  locale
                ),
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Çıktı formatları', en: 'Output formats' }, locale),
            resultValue: 'PDF + HTML + .xlsx',
          }}
        />
      </Section>

      <Section
        title={t('screens.boardPack.downloadTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Her format güncel parametrelerinizle anında üretilir',
            en: 'Each format is generated immediately from your active parameters',
          },
          locale
        )}
      >
        {/* PDF'in ilk sayfasının küçük önizlemesi: indirmeden önce ne alacağını gösterir */}
        <figure
          data-testid="board-pack-thumbnail"
          aria-label={pickLocaleText({ tr: 'PDF kapak önizlemesi', en: 'PDF cover preview' }, locale)}
          style={{
            margin: '0 0 14px 0',
            width: '150px',
            aspectRatio: '1 / 1.414',
            background: '#FFFFFF',
            color: '#0B1220',
            border: '1px solid #C9CED6',
            padding: '12px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '6px',
            fontSize: '12px',
            lineHeight: 1.25,
          }}
        >
          <div style={{ height: '4px', background: '#00205B' }} />
          <strong style={{ fontSize: '12px', letterSpacing: '0.08em' }}>{THUMB_BRAND}</strong>
          <span>{`${originCode} → ${destCode}`}</span>
          <span style={{ color: '#4A5260' }}>
            {opt ? fmtLocaleEur(opt.dailyNetOperatingMarginEur, locale) : '—'}
          </span>
          <div style={{ marginTop: 'auto', display: 'grid', gap: '3px' }}>
            <div style={{ height: '3px', background: '#DCDCDC' }} />
            <div style={{ height: '3px', background: '#DCDCDC', width: '80%' }} />
            <div style={{ height: '3px', background: '#DCDCDC', width: '60%' }} />
          </div>
        </figure>
        <div className="cx-row">
          <button
            type="button"
            className="cx-btn primary"
            data-testid="download-board-pdf"
            disabled={busy !== null}
            onClick={() => handleDownload('pdf')}
          >
            {busy === 'pdf'
              ? preparingLabel
              : pickLocaleText(
                  { tr: 'PDF İndir', en: 'Download PDF', el: 'Λήψη PDF', fr: 'Télécharger PDF' },
                  locale
                )}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-board-html"
            disabled={busy !== null}
            onClick={() => handleDownload('html')}
          >
            {busy === 'html'
              ? preparingLabel
              : pickLocaleText(
                  { tr: 'HTML İndir', en: 'Download HTML', el: 'Λήψη HTML', fr: 'Télécharger HTML' },
                  locale
                )}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-board-xlsx"
            disabled={busy !== null}
            onClick={() => handleDownload('xlsx')}
          >
            {busy === 'xlsx'
              ? preparingLabel
              : pickLocaleText(
                  {
                    tr: 'Formüllü .xlsx İndir',
                    en: 'Download Formula .xlsx',
                    el: 'Λήψη .xlsx με τύπους',
                    fr: 'Télécharger .xlsx (formules)',
                  },
                  locale
                )}
          </button>
        </div>

        <div aria-live="polite">
          {statusMsg ? <Note>{statusMsg}</Note> : null}
          {error ? (
            <p className="cx-note" style={{ color: 'var(--cx-risk)', margin: 0 }}>
              {error}
            </p>
          ) : null}
        </div>
      </Section>

      {pack ? (
        <Section
          title={pickLocaleText(
            {
              tr: `Paket içeriği (${pack.sectionCount} bölüm)`,
              en: `Pack contents (${pack.sectionCount} sections)`,
            },
            locale
          )}
        >
          <ul style={{ listStyle: 'none', padding: 0, margin: 0 }} className="cx-stack-sm">
            {pack.sections.map((s) => (
              <li
                key={s.id}
                style={{ borderTop: '1px solid var(--cx-line)', paddingTop: 6 }}
                className="cx-between"
              >
                <strong style={{ fontSize: 12 }}>{s.titleTr}</strong>
                <span className="cx-note">{s.badgeTr}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : (
        <Note>{t('screens.boardPack.footnote')}</Note>
      )}
    </ScreenRoot>
  );
};
