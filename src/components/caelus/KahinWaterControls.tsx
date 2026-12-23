import React, { useMemo } from 'react';
import { useI18n } from '../../i18n';
import { KAHIN_PROGRAM_SHA256 } from '../../rattle/kahin';
import {
  formatCompactDelay,
  formatCompactMetres,
  parseKahinFieldInput,
  presetsForKahinField,
} from '../../sea/kahinSea';
import { spokenDuration } from '../../views/PortEntry/kahin/words';
import type { KahinSeaController } from './useKahinOnSea';

interface KahinWaterControlsProps {
  readonly kahin: KahinSeaController;
  readonly vesselName: string | null;
  readonly vesselDraftM: number | null;
  readonly onReturnToRoute?: (() => void) | null;
}

const isTimeField = (field: string) => field === 'opens' || field === 'closes';

export const KahinWaterControls: React.FC<KahinWaterControlsProps> = ({
  kahin,
  vesselName,
  vesselDraftM,
  onReturnToRoute = null,
}) => {
  const { tf } = useI18n();
  const { copy, locale, lang, next, answer, arrival, arrivalSea, breakingWaveM, showingBreakingSea } = kahin;

  const presets = useMemo(() => {
    if (!next) return [];
    return presetsForKahinField(next, {
      etaMs: arrival.etaMs,
      locale,
      hoursUnit: copy.hours,
      labels: {
        beforeHours: (hours) => tf('caelus-kahin-preset-before', { hours: String(hours) }),
        onArrival: tf('caelus-kahin-preset-arrival'),
        afterHours: (hours) => tf('caelus-kahin-preset-after', { hours: String(hours) }),
      },
      vesselDraftM,
      vesselName,
      portMaxDepthM: arrival.arrivalPlace?.maxDepthMeters ?? null,
      portCode: arrival.arrivalPlace?.unlocode ?? null,
    });
  }, [
    next,
    arrival.etaMs,
    arrival.arrivalPlace?.maxDepthMeters,
    arrival.arrivalPlace?.unlocode,
    locale,
    copy.hours,
    tf,
    vesselDraftM,
    vesselName,
  ]);

  const delayFigure = useMemo(() => formatCompactDelay(answer?.leastDelayMin ?? null, lang), [answer?.leastDelayMin, lang]);
  const waterFigure = useMemo(() => formatCompactMetres(answer?.waterLossCm ?? null, lang), [answer?.waterLossCm, lang]);
  const waveFigure = useMemo(() => formatCompactMetres(answer?.waveRiseCm ?? null, lang), [answer?.waveRiseCm, lang]);
  const certFigure = useMemo(
    () => formatCompactDelay(answer?.certificateDelayMin ?? null, lang),
    [answer?.certificateDelayMin, lang],
  );

  const fmtHeight = (m: number) => m.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 1 });

  if (next !== null) {
    const timeMode = isTimeField(next);
    const validDraft = parseKahinFieldInput(next, kahin.draftInput) !== null;
    const validEta = parseKahinFieldInput('opens', kahin.etaInput) !== null;

    return (
      <div className="caelus-kahin-water" data-testid="caelus-kahin-asking">
        {arrival.etaMs === null && next === 'opens' ? (
          <form
            className="caelus-kahin-eta-form"
            onSubmit={(e) => {
              e.preventDefault();
              kahin.applyManualEta(kahin.etaInput);
            }}
          >
            <input
              type="datetime-local"
              data-testid="caelus-kahin-eta-input"
              aria-label={tf('caelus-kahin-eta-input')}
              value={kahin.etaInput}
              onChange={(e) => kahin.setEtaInput(e.target.value)}
            />
            <button type="submit" className="caelus-sea-plain" disabled={!validEta}>
              {tf('caelus-kahin-eta-apply')}
            </button>
          </form>
        ) : null}

        {presets.length > 0 ? (
          <div className="caelus-kahin-presets" data-testid="caelus-kahin-presets" role="group" aria-label={copy[next]}>
            {presets.map((preset) => (
              <button
                key={preset.rawValue}
                type="button"
                data-testid="caelus-kahin-preset"
                onClick={() => kahin.answerField(preset.rawValue, preset.echoLabel)}
              >
                {preset.label}
              </button>
            ))}
          </div>
        ) : null}

        <form
          className="caelus-kahin-form"
          onSubmit={(e) => {
            e.preventDefault();
            const raw = kahin.draftInput;
            const parsed = parseKahinFieldInput(next, raw);
            if (parsed === null) return;
            const echoLabel = timeMode
              ? `${new Date(parsed).toLocaleString(locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' })} UTC`
              : next === 'stay'
                ? `${parsed.toLocaleString(locale, { maximumFractionDigits: 1 })} ${copy.hours}`
                : `${parsed.toLocaleString(locale, { minimumFractionDigits: 1, maximumFractionDigits: 2 })} m`;
            kahin.answerField(raw, echoLabel);
          }}
        >
          <input
            key={next}
            data-testid="caelus-kahin-input"
            aria-label={copy[next]}
            type={timeMode ? 'datetime-local' : 'text'}
            inputMode={timeMode ? undefined : 'decimal'}
            placeholder={timeMode ? undefined : copy[next]}
            autoComplete="off"
            value={kahin.draftInput}
            onChange={(e) => {
              const val = e.target.value;
              kahin.setDraftInput(timeMode ? val : val.replace(/[^\d.,-]/g, ''));
            }}
          />
          <button type="submit" data-testid="caelus-kahin-tell" className="caelus-sea-act" disabled={!validDraft}>
            {copy.tell}
          </button>
        </form>

        <div className="caelus-kahin-links">
          <button type="button" className="caelus-sea-plain" data-testid="caelus-kahin-skip" onClick={kahin.skipField}>
            {copy.skip}
          </button>
          <button type="button" className="caelus-sea-plain" data-testid="caelus-kahin-cancel" onClick={kahin.exitKahin}>
            {tf('caelus-kahin-cancel')}
          </button>
          {onReturnToRoute ? (
            <button type="button" className="caelus-sea-plain" data-testid="caelus-kahin-back-route" onClick={onReturnToRoute}>
              {tf('caelus-kahin-back-route')}
            </button>
          ) : null}
        </div>
      </div>
    );
  }

  // Yalnız çizim, kural değil (drawing only, not a rule):
  // Bar ceilings (`max`) and square-root fill height (`fillPct`) are visual drawing only (zero extra <canvas>).
  // Every printed number/status (`text`, `state`) comes strictly from `askKahin` (`null` -> unknown, `0` -> broken),
  // and no decision is ever derived from a bar's height.
  const bars: ReadonlyArray<{
    readonly id: string;
    readonly label: string;
    readonly raw: number | null;
    readonly max: number;
    readonly text: string;
    readonly state: 'ok' | 'broken' | 'unknown';
  }> = [
    {
      id: 'window',
      label: tf('caelus-kahin-delay-margin'),
      raw: answer?.windowDelayMin ?? null,
      max: 1440,
      text:
        answer?.windowDelayMin == null
          ? copy.unknown
          : answer.windowDelayMin === 0
            ? copy.already
            : spokenDuration(answer.windowDelayMin, lang),
      state: answer?.windowDelayMin == null ? 'unknown' : answer.windowDelayMin === 0 ? 'broken' : 'ok',
    },
    {
      id: 'certificate',
      label: tf('caelus-kahin-cert-margin'),
      raw: answer?.certificateDelayMin ?? null,
      max: 14400,
      text: certFigure.text,
      state: certFigure.state,
    },
    {
      id: 'water',
      label: tf('caelus-kahin-water-margin'),
      raw: answer?.waterLossCm ?? null,
      max: 400,
      text: waterFigure.text,
      state: waterFigure.state,
    },
    {
      id: 'wave',
      label: tf('caelus-kahin-wave-margin'),
      raw: answer?.waveRiseCm ?? null,
      max: 250,
      text: waveFigure.text,
      state: waveFigure.state,
    },
  ];

  return (
    <div className="caelus-kahin-water" data-testid="caelus-kahin-verdict">
      <dl className="caelus-kahin-margins" data-testid="caelus-kahin-margins">
        <div data-testid="caelus-kahin-margin-delay">
          <dt>{tf('caelus-kahin-delay-margin')}</dt>
          <dd className={`is-${delayFigure.state}`}>{delayFigure.text}</dd>
        </div>
        <div data-testid="caelus-kahin-margin-water">
          <dt>{tf('caelus-kahin-water-margin')}</dt>
          <dd className={`is-${waterFigure.state}`}>{waterFigure.text}</dd>
        </div>
        <div data-testid="caelus-kahin-margin-wave">
          <dt>{tf('caelus-kahin-wave-margin')}</dt>
          <dd className={`is-${waveFigure.state}`}>{waveFigure.text}</dd>
        </div>
      </dl>

      {breakingWaveM !== null && arrivalSea.waveM !== null ? (
        <button
          type="button"
          className="caelus-sea-plain caelus-kahin-wave-toggle"
          data-testid="caelus-kahin-wave-toggle"
          aria-pressed={showingBreakingSea}
          onClick={kahin.toggleBreakingSea}
        >
          {showingBreakingSea
            ? tf('caelus-kahin-return-arrival', { height: fmtHeight(arrivalSea.waveM) })
            : tf('caelus-kahin-show-breaking', { height: fmtHeight(breakingWaveM) })}
        </button>
      ) : null}

      <div className="caelus-kahin-links">
        <button type="button" className="caelus-sea-plain" data-testid="caelus-kahin-restart" onClick={kahin.restartKahin}>
          {copy.again}
        </button>
        <button type="button" className="caelus-sea-plain" data-testid="caelus-kahin-exit" onClick={kahin.exitKahin}>
          {tf('caelus-kahin-ask-other')}
        </button>
        {onReturnToRoute ? (
          <button type="button" className="caelus-sea-plain" data-testid="caelus-kahin-back-route" onClick={onReturnToRoute}>
            {tf('caelus-kahin-back-route')}
          </button>
        ) : null}
      </div>

      <details className="caelus-sea-why caelus-kahin-why" data-testid="caelus-kahin-details">
        <summary>{copy.why}</summary>
        <div className="caelus-kahin-bars" role="list">
          {bars.map((bar) => {
            const fillPct =
              bar.raw !== null && bar.raw > 0 ? Math.min(100, Math.max(8, Math.round(Math.sqrt(bar.raw / bar.max) * 100))) : 0;
            return (
              <div key={bar.id} className="caelus-kahin-bar" role="listitem" data-testid={`caelus-kahin-bar-${bar.id}`}>
                <span className={`caelus-kahin-bar-val is-${bar.state}`}>{bar.text}</span>
                <span className="caelus-kahin-bar-well" aria-hidden="true">
                  <span
                    className={`caelus-kahin-bar-fill is-${bar.state}`}
                    style={{ height: `${fillPct}%` }}
                  />
                </span>
                <span className="caelus-kahin-bar-label">{bar.label}</span>
              </div>
            );
          })}
        </div>
        {kahin.etaFormatted ? (
          <p>
            {arrival.etaIsEstimate
              ? tf('caelus-kahin-eta-estimate', { eta: kahin.etaFormatted })
              : `${copy.eta}: ${kahin.etaFormatted}`}
          </p>
        ) : (
          <p>{`${copy.eta}: ${copy.unknown}`}</p>
        )}
        <p>
          {`${copy.certs}: ${
            kahin.certs.length === 0
              ? copy.noCerts
              : kahin.undatedCerts.length > 0
                ? copy.noDate
                : kahin.firstCert && kahin.firstCertTitle
                  ? `${kahin.firstCertTitle} (${kahin.firstCert.expiresOn})`
                  : copy.unknown
          }`}
        </p>
        <p>{copy.how}</p>
        <p>{copy.limits}</p>
        <p>{`${copy.program}: ${KAHIN_PROGRAM_SHA256}`}</p>
      </details>
    </div>
  );
};
