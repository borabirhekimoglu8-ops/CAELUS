import React from "react";
import { TelemetryNumber } from "../motion/TelemetryNumber";
import { useI18n } from "../../i18n";

export interface TornadoDriver {
  id: string;
  labelTr: string;
  downsideDeltaEur: number;
  upsideDeltaEur: number;
}

interface SensitivityTornadoChartProps {
  baseDailyMarginEur: number | null;
  drivers: TornadoDriver[];
}

/**
 * Pure SVG Sensitivity Tornado Chart — orders highest-impact variable on top.
 * Strictly Fail-Closed (`status-no-data`) when inputs are absent.
 */
export const SensitivityTornadoChart: React.FC<SensitivityTornadoChartProps> = ({
  baseDailyMarginEur,
  drivers,
}) => {
  const { tf } = useI18n();

  if (baseDailyMarginEur == null || !Number.isFinite(baseDailyMarginEur) || drivers.length === 0) {
    return (
      <div className="caelus-panel" style={{ padding: "14px" }} data-testid="sensitivity-tornado-empty">
        <div className="caelus-label-xs">{tf("chart-tornado-empty-title")}</div>
        <div style={{ marginTop: "8px", fontSize: "12px", color: "var(--caelus-ink-secondary)" }}>
          <TelemetryNumber value={null} /> — {tf("chart-tornado-empty-hint")}
        </div>
      </div>
    );
  }

  const sorted = [...drivers].sort(
    (a, b) =>
      Math.max(Math.abs(b.downsideDeltaEur), Math.abs(b.upsideDeltaEur)) -
      Math.max(Math.abs(a.downsideDeltaEur), Math.abs(a.upsideDeltaEur))
  );
  const maxAbs = Math.max(
    1,
    ...sorted.flatMap((d) => [Math.abs(d.downsideDeltaEur), Math.abs(d.upsideDeltaEur)])
  );
  const killer = sorted[0];

  return (
    <div
      className="caelus-panel"
      style={{ padding: "14px" }}
      data-testid="sensitivity-tornado-chart"
      data-commercial-secret="true"
    >
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", gap: "10px", marginBottom: "10px", flexWrap: "wrap" }}>
        <div>
          <div className="caelus-label-xs">{tf("chart-tornado-title")}</div>
          <div style={{ fontSize: "12px", color: "var(--caelus-ink-secondary)", marginTop: "2px" }}>
            {tf("chart-tornado-most-fragile")}:{" "}
            <strong style={{ color: "var(--caelus-ink-primary)" }}>{killer.labelTr}</strong>
          </div>
        </div>
        <div className="caelus-telemetry-num" style={{ fontSize: "12px", color: "var(--caelus-ink-primary)" }}>
          {tf("chart-tornado-base-margin")}:{" "}
          <TelemetryNumber value={baseDailyMarginEur} unit={tf("unit-eur-day")} commercialSecret />
        </div>
      </div>

      <svg
        viewBox={`0 0 560 ${sorted.length * 36 + 24}`}
        role="img"
        aria-label={tf("chart-tornado-title")}
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        <line x1="340" y1="8" x2="340" y2={sorted.length * 36 + 10} stroke="rgba(148, 179, 214, 0.30)" strokeWidth="1" />
        {sorted.map((d, idx) => {
          const y = 16 + idx * 36;
          const downW = Math.round((Math.abs(d.downsideDeltaEur) / maxAbs) * 155);
          const upW = Math.round((Math.abs(d.upsideDeltaEur) / maxAbs) * 155);
          const flipsNegative = baseDailyMarginEur + d.downsideDeltaEur < 0;

          return (
            <g key={d.id}>
              <text x="4" y={y + 13} fill="#F1F5F9" fontSize="11" fontWeight="600" fontFamily="Inter Variable, IBM Plex Sans, sans-serif">
                {d.labelTr}
              </text>
              <rect
                x={340 - downW}
                y={y}
                width={Math.max(2, downW)}
                height="18"
                fill={flipsNegative ? "#F87171" : "#64748B"}
                rx="2"
              />
              <rect
                x="341"
                y={y}
                width={Math.max(2, upW)}
                height="18"
                fill="#38BDF8"
                rx="2"
              />
              <text
                x={Math.max(150, 336 - downW)}
                y={y + 13}
                textAnchor="end"
                fill="#CBD5E1"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {Math.round(d.downsideDeltaEur)}€
              </text>
              <text
                x={Math.min(556, 346 + upW)}
                y={y + 13}
                textAnchor="start"
                fill="#F1F5F9"
                fontSize="10"
                fontWeight="600"
                fontFamily="JetBrains Mono, monospace"
              >
                +{Math.round(d.upsideDeltaEur)}€
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
};
