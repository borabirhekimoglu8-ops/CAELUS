import React, { useState } from 'react';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import {
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  fmtEur,
  fmtPct,
} from '../../ui/primitives';
import {
  boardPackFileName,
  buildBoardPack,
  type BoardPackResult,
} from '../../exports/boardPack';
import type { FontLoader } from '../../exports/pdfKit';
import { MIME, downloadBytes } from '../../exports/download';

export const BoardPackScreen: React.FC<{ fontLoader?: FontLoader }> = ({ fontLoader }) => {
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const [busy, setBusy] = useState<'pdf' | 'html' | 'xlsx' | null>(null);
  const [pack, setPack] = useState<BoardPackResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string>('');

  const originCode = ctx.route?.origin.unlocode ?? ctx.originPort?.unlocode ?? 'ROTA';
  const destCode = ctx.route?.destination.unlocode ?? ctx.destinationPort?.unlocode ?? 'GENEL';

  const ensurePack = async (): Promise<BoardPackResult> => {
    const built = await buildBoardPack(ctx, { fontLoader, now: ctx.now() });
    setPack(built);
    return built;
  };

  const handleDownload = async (kind: 'pdf' | 'html' | 'xlsx') => {
    setBusy(kind);
    setError(null);
    setStatusMsg(`${kind.toUpperCase()} dosyası hazırlanıyor…`);
    try {
      const built = await ensurePack();
      const fileName = boardPackFileName(ctx, ctx.now(), kind);
      if (kind === 'pdf') downloadBytes(built.pdf, fileName, MIME.pdf);
      else if (kind === 'html') downloadBytes(built.html, fileName, MIME.html);
      else downloadBytes(built.xlsx, fileName, MIME.xlsx);
      setStatusMsg(`${fileName} indirildi (${built.sectionCount} bölüm).`);
    } catch {
      setError('Kurul paketi oluşturulamadı. Lütfen tekrar deneyin.');
      setStatusMsg('');
    } finally {
      setBusy(null);
    }
  };

  const opt = ctx.evalBundle?.optimization;
  const prov = modelProvenance('CAELUS Kurul Sunumu Paketi', now, 92);

  return (
    <ScreenRoot testId="screen-board-pack">
      <Section
        title="CAELUS logolu kurul sunumu paketi"
        subtitle={`${originCode} → ${destCode} · PDF, tek dosya HTML ve canlı formüllü Excel (.xlsx)`}
        right={<Pill tone="ok">CAELUS Logolu</Pill>}
      >
        <Kpis
          items={[
            {
              labelTr: 'Günlük net işletme marjı',
              value: opt ? fmtEur(opt.dailyNetOperatingMarginEur) : '—',
            },
            {
              labelTr: 'Başa-baş doluluk',
              value: opt ? fmtPct(opt.breakevenLoadFactorPct, 1) : '—',
            },
            {
              labelTr: 'Yıllık net toplam gelir',
              value: fmtEur(ctx.commercial.annualTotalNetRevenueEur),
            },
            {
              labelTr: 'Yıllık klas ve bakım bütçesi',
              value: fmtEur(ctx.maintenance.totalAnnualMaintenanceEur),
            },
          ]}
        />
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: 'Kurul paketi içeriği ve canlı formüller',
            formulaTr: 'Kapak + 6 Kanallı Satış + Klas Bakım + kayıtlı tüm modül bölümleri',
            inputs: [
              { labelTr: 'Gemi', value: ctx.vessel ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})` : 'Gemi seçilmedi' },
              { labelTr: 'Rota', value: ctx.route ? `${ctx.route.origin.name} → ${ctx.route.destination.name}` : 'Seçilmedi' },
              { labelTr: 'Excel formülleri', value: 'SUM, ROUND, IF, çapraz sayfa Girdiler!' },
            ],
            resultLabelTr: 'Çıktı formatları',
            resultValue: 'PDF + HTML + .xlsx',
          }}
        />
      </Section>

      <Section title="Tek tıkla indir" subtitle="Her format güncel parametrelerinizle anında üretilir">
        <div className="cx-row">
          <button
            type="button"
            className="cx-btn primary"
            data-testid="download-board-pdf"
            disabled={busy !== null}
            onClick={() => handleDownload('pdf')}
          >
            {busy === 'pdf' ? 'Hazırlanıyor…' : 'PDF İndir'}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-board-html"
            disabled={busy !== null}
            onClick={() => handleDownload('html')}
          >
            {busy === 'html' ? 'Hazırlanıyor…' : 'HTML İndir'}
          </button>
          <button
            type="button"
            className="cx-btn"
            data-testid="download-board-xlsx"
            disabled={busy !== null}
            onClick={() => handleDownload('xlsx')}
          >
            {busy === 'xlsx' ? 'Hazırlanıyor…' : 'Formüllü .xlsx İndir'}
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
        <Section title={`Paket içeriği (${pack.sectionCount} bölüm)`}>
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
        <Note>
          Herhangi bir indirme butonuna bastığınızda tüm aktif ekran gruplarının kurul bölümleri toplanır,
          CAELUS logosu her sayfaya eklenir ve Excel sayfasındaki formüller canlı olarak yazılır.
        </Note>
      )}
    </ScreenRoot>
  );
};
