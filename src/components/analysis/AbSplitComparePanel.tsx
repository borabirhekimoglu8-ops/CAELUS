import React from "react";
import type { VerifiedImoVessel } from "../../data/imoVesselsRegistry";
import { TelemetryNumber } from "../motion/TelemetryNumber";
import { useI18n } from "../../i18n";

interface AbSplitComparePanelProps {
  vesselA: VerifiedImoVessel | null;
  vesselB: VerifiedImoVessel | null;
  distanceNm: number | null;
  fuelPriceEurPerTon: number;
  allVessels: readonly VerifiedImoVessel[];
  onSelectVesselB: (vessel: VerifiedImoVessel | null) => void;
}

export const AbSplitComparePanel: React.FC<AbSplitComparePanelProps> = ({
  vesselA,
  vesselB,
  distanceNm,
  fuelPriceEurPerTon,
  allVessels,
  onSelectVesselB,
}) => {
  const { tf , t } = useI18n();

  const calcLegMinutes = (v: VerifiedImoVessel | null) =>
    v && distanceNm ? Math.round((distanceNm / Math.max(8, v.serviceSpeedKnots)) * 60) : null;

  const calcFuelCostEur = (v: VerifiedImoVessel | null) => {
    if (!v || !distanceNm) return null;
    const hours = distanceNm / Math.max(8, v.serviceSpeedKnots);
    const burnKgPerHour = v.fuelBurnKgPerHourAtService ?? Math.round(v.loaMeters * 14);
    const tons = (hours * burnKgPerHour) / 1000;
    return Math.round(tons * fuelPriceEurPerTon);
  };

  const minA = calcLegMinutes(vesselA);
  const minB = calcLegMinutes(vesselB);
  const fuelA = calcFuelCostEur(vesselA);
  const fuelB = calcFuelCostEur(vesselB);
  const noData = tf("status-no-data");

  return (
    <div className="caelus-panel" style={{ padding: "14px" }} data-testid="ab-split-compare-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginBottom: "10px", flexWrap: "wrap" }}>
        <span className="caelus-label-xs">{tf("chart-ab-title")}</span>
        <select
          aria-label={tf("chart-ab-select-aria")}
          value={vesselB?.imo ?? ""}
          onChange={(e) => {
            const found = allVessels.find((v) => v.imo === e.target.value) ?? null;
            onSelectVesselB(found);
          }}
          className="caelus-input caelus-telemetry-num"
          style={{
            padding: "4px 8px",
            fontSize: "11px",
          }}
        >
          <option value="">{tf("chart-ab-select-placeholder")}</option>
          {allVessels.map((v) => (
            <option key={v.imo} value={v.imo}>
              {v.imo} — {v.name} ({v.loaMeters}{t('ui.unitMeterParen')}
            </option>
          ))}
        </select>
      </div>

      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
        <thead>
          <tr style={{ borderBottom: "1px solid var(--caelus-border-strong)" }}>
            <th style={{ textAlign: "left", padding: "6px 4px" }}>{tf("chart-ab-col-metric")}</th>
            <th style={{ textAlign: "right", padding: "6px 4px" }}>{t('ui.labelA')} {vesselA?.imo ?? noData}</th>
            <th style={{ textAlign: "right", padding: "6px 4px" }}>{t('ui.labelB')} {vesselB?.imo ?? noData}</th>
            <th style={{ textAlign: "right", padding: "6px 4px" }}>{tf("chart-ab-col-delta")}</th>
          </tr>
        </thead>
        <tbody>
          <tr style={{ borderBottom: "1px solid var(--caelus-border-subtle)" }}>
            <td style={{ padding: "6px 4px" }}>{tf("chart-ab-row-draft")}</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselA?.draftMeters} unit="m" decimals={2} /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselB?.draftMeters} unit="m" decimals={2} /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={vesselA && vesselB ? vesselB.draftMeters - vesselA.draftMeters : null} unit="m" decimals={2} />
            </td>
          </tr>
          <tr style={{ borderBottom: "1px solid var(--caelus-border-subtle)" }}>
            <td style={{ padding: "6px 4px" }}>{tf("chart-ab-row-pax")}</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselA?.paxCapacity} unit="PAX" /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselB?.paxCapacity} unit="PAX" /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={vesselA && vesselB ? vesselB.paxCapacity - vesselA.paxCapacity : null} unit="PAX" />
            </td>
          </tr>
          <tr style={{ borderBottom: "1px solid var(--caelus-border-subtle)" }}>
            <td style={{ padding: "6px 4px" }}>{tf("chart-ab-row-duration")}</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={minA} unit={tf("unit-min")} /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={minB} unit={tf("unit-min")} /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={minA != null && minB != null ? minB - minA : null} unit={tf("unit-min")} />
            </td>
          </tr>
          <tr>
            <td style={{ padding: "6px 4px" }}>{tf("chart-ab-row-fuel")}</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={fuelA} unit={tf("unit-eur")} commercialSecret /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={fuelB} unit={tf("unit-eur")} commercialSecret /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={fuelA != null && fuelB != null ? fuelB - fuelA : null} unit={tf("unit-eur")} commercialSecret />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
