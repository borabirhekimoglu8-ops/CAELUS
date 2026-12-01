import React from "react";
import type { VerifiedImoVessel } from "../../data/imoVesselsRegistry";
import { TelemetryNumber } from "../motion/TelemetryNumber";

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

  return (
    <div className="caelus-panel" style={{ padding: "14px" }} data-testid="ab-split-compare-panel">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "10px", marginBottom: "10px" }}>
        <span className="caelus-label-xs">A/B SPLIT KIYAS (İKİ GEMİ ANLIK Δ FARKI)</span>
        <select
          aria-label="Kıyaslanacak B Gemisi"
          value={vesselB?.imo ?? ""}
          onChange={(e) => {
            const found = allVessels.find((v) => v.imo === e.target.value) ?? null;
            onSelectVesselB(found);
          }}
          style={{
            background: "#000000",
            color: "#FFFFFF",
            border: "1px solid var(--border-strong)",
            borderRadius: "var(--radius-sharp)",
            padding: "4px 8px",
            fontSize: "11px",
            fontFamily: "var(--font-mono)",
          }}
        >
          <option value="">B Gemisi Seçin (IMO)...</option>
          {allVessels.map((v) => (
            <option key={v.imo} value={v.imo}>
              {v.imo} — {v.name} ({v.loaMeters}m)
            </option>
          ))}
        </select>
      </div>

      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: "12px" }}>
        <thead>
          <tr style={{ borderBottom: "1px solid var(--border-strong)" }}>
            <th style={{ textAlign: "left", padding: "6px 4px" }}>METRİK</th>
            <th style={{ textAlign: "right", padding: "6px 4px" }}>A: {vesselA?.imo ?? "VERİ YOK"}</th>
            <th style={{ textAlign: "right", padding: "6px 4px" }}>B: {vesselB?.imo ?? "VERİ YOK"}</th>
            <th style={{ textAlign: "right", padding: "6px 4px" }}>Δ (B − A)</th>
          </tr>
        </thead>
        <tbody>
          <tr style={{ borderBottom: "1px solid var(--border-subtle)" }}>
            <td style={{ padding: "6px 4px" }}>Su Çekimi (Draft)</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselA?.draftMeters} unit="m" decimals={2} /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselB?.draftMeters} unit="m" decimals={2} /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={vesselA && vesselB ? vesselB.draftMeters - vesselA.draftMeters : null} unit="m" decimals={2} />
            </td>
          </tr>
          <tr style={{ borderBottom: "1px solid var(--border-subtle)" }}>
            <td style={{ padding: "6px 4px" }}>Yolcu Kapasitesi</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselA?.paxCapacity} unit="PAX" /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={vesselB?.paxCapacity} unit="PAX" /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={vesselA && vesselB ? vesselB.paxCapacity - vesselA.paxCapacity : null} unit="PAX" />
            </td>
          </tr>
          <tr style={{ borderBottom: "1px solid var(--border-subtle)" }}>
            <td style={{ padding: "6px 4px" }}>Tek Yön Süre</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={minA} unit="dk" /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={minB} unit="dk" /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={minA != null && minB != null ? minB - minA : null} unit="dk" />
            </td>
          </tr>
          <tr>
            <td style={{ padding: "6px 4px" }}>Tek Yön Yakıt Maliyeti</td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={fuelA} unit="€" commercialSecret /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}><TelemetryNumber value={fuelB} unit="€" commercialSecret /></td>
            <td style={{ textAlign: "right", padding: "6px 4px" }}>
              <TelemetryNumber value={fuelA != null && fuelB != null ? fuelB - fuelA : null} unit="€" commercialSecret />
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );
};
