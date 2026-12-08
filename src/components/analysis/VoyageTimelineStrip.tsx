import React from "react";
import { TelemetryNumber } from "../motion/TelemetryNumber";
import { useI18n } from '../../i18n';

interface VoyageTimelineStripProps {
  totalDistanceNm: number | null;
  speedKnots: number | null;
  progress: number; // 0..1
  minUkcMeters: number | null;
  fuelPerLegKg: number | null;
  onChangeProgress: (next: number) => void;
}

/**
 * SpaceX `T+` Sefer Zaman Çizelgesi — dakikalık kaydırıcıyla mesafe, kalan yakıt, UKC ve seyir fazı senkronu.
 */
export const VoyageTimelineStrip: React.FC<VoyageTimelineStripProps> = ({
  totalDistanceNm,
  speedKnots,
  progress,
  minUkcMeters,
  fuelPerLegKg,
  onChangeProgress,
}) => {
  const { t } = useI18n();
  const totalMinutes =
    totalDistanceNm && speedKnots && speedKnots > 0
      ? Math.max(1, Math.round((totalDistanceNm / speedKnots) * 60))
      : null;

  const elapsedMin = totalMinutes != null ? Math.round(totalMinutes * progress) : null;
  const hh = elapsedMin != null ? String(Math.floor(elapsedMin / 60)).padStart(2, "0") : "--";
  const mm = elapsedMin != null ? String(elapsedMin % 60).padStart(2, "0") : "--";
  const coveredNm = totalDistanceNm != null ? Number((totalDistanceNm * progress).toFixed(1)) : null;
  const remainingFuelKg = fuelPerLegKg != null ? Math.round(fuelPerLegKg * (1 - progress)) : null;

  return (
    <div className="caelus-panel" style={{ padding: "12px 14px" }} data-testid="spacex-tplus-timeline">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "12px", marginBottom: "8px" }}>
        <span className="caelus-mono-num" style={{ fontSize: "13px", fontWeight: 700, letterSpacing: "0.08em" }}>
          {t('ui.prefixTPlus')}{hh}:{mm}
        </span>
        <div style={{ display: "flex", gap: "14px", fontSize: "11px" }}>
          <span>
            <span className="caelus-label-xs">{t('ui.coveredLabel')} </span>
            <TelemetryNumber value={coveredNm} unit="NM" decimals={1} />
          </span>
          <span>
            <span className="caelus-label-xs">{t('ui.remainingFuelLabel')} </span>
            <TelemetryNumber value={remainingFuelKg} unit="kg" />
          </span>
          <span>
            <span className="caelus-label-xs">{t('ui.minUkcLabel')} </span>
            <TelemetryNumber value={minUkcMeters} unit="m" decimals={2} />
          </span>
        </div>
      </div>

      <input
        type="range"
        aria-label={t('ui.voyageTimelineScrubber')}
        min={0}
        max={100}
        value={Math.round(progress * 100)}
        onChange={(e) => onChangeProgress(Number(e.target.value) / 100)}
        style={{ width: "100%", accentColor: "var(--caelus-accent-navy)" }}
      />
    </div>
  );
};
