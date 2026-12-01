import React from "react";
import { TelemetryNumber } from "../motion/TelemetryNumber";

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
 * Saf SVG Hassasiyet Tornado Grafiği — hattı ilk zarara geçiren değişkeni en üstte gösterir.
 * Girdi yoksa fail-closed `VERİ YOK` durumunda kalır.
 */
export const SensitivityTornadoChart: React.FC<SensitivityTornadoChartProps> = ({
  baseDailyMarginEur,
  drivers,
}) => {
  if (baseDailyMarginEur == null || !Number.isFinite(baseDailyMarginEur) || drivers.length === 0) {
    return (
      <div className="caelus-panel" style={{ padding: "14px" }} data-testid="sensitivity-tornado-empty">
        <div className="caelus-label-xs">HASSASİYET TORNADO GRAFİĞİ (SAF SVG)</div>
        <div style={{ marginTop: "8px", fontSize: "12px", color: "var(--text-secondary)" }}>
          <TelemetryNumber value={null} emptyLabel="VERİ YOK" /> — Hassasiyet analizi için kalkış/varış limanı ve gemi seçin.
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
    <div className="caelus-panel" style={{ padding: "14px" }} data-testid="sensitivity-tornado-chart">
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: "10px" }}>
        <div>
          <div className="caelus-label-xs">HASSASİYET TORNADO GRAFİĞİ (±%15 ŞOK)</div>
          <div style={{ fontSize: "12px", color: "var(--text-secondary)", marginTop: "2px" }}>
            En kırılgan değişken:{" "}
            <strong style={{ color: "#FFFFFF" }}>{killer.labelTr}</strong>
          </div>
        </div>
        <div className="caelus-mono-num" style={{ fontSize: "12px" }}>
          BAZ MARJ:{" "}
          <TelemetryNumber value={baseDailyMarginEur} unit="€/gün" commercialSecret />
        </div>
      </div>

      <svg
        viewBox={`0 0 560 ${sorted.length * 36 + 24}`}
        role="img"
        aria-label="Hassasiyet Tornado Grafiği"
        style={{ width: "100%", height: "auto", display: "block" }}
      >
        <line x1="340" y1="8" x2="340" y2={sorted.length * 36 + 10} stroke="rgba(255,255,255,0.45)" strokeWidth="1" />
        {sorted.map((d, idx) => {
          const y = 16 + idx * 36;
          const downW = Math.round((Math.abs(d.downsideDeltaEur) / maxAbs) * 165);
          const upW = Math.round((Math.abs(d.upsideDeltaEur) / maxAbs) * 165);
          const flipsNegative = baseDailyMarginEur + d.downsideDeltaEur < 0;

          return (
            <g key={d.id}>
              <text x="4" y={y + 13} fill="#FFFFFF" fontSize="11" fontFamily="Inter, sans-serif">
                {d.labelTr}
              </text>
              <rect
                x={340 - downW}
                y={y}
                width={Math.max(2, downW)}
                height="18"
                fill={flipsNegative ? "#DC2626" : "#A8B0BC"}
                rx="1"
              />
              <rect
                x="341"
                y={y}
                width={Math.max(2, upW)}
                height="18"
                fill="#FFFFFF"
                rx="1"
              />
              <text
                x={Math.max(150, 336 - downW)}
                y={y + 13}
                textAnchor="end"
                fill="#A8B0BC"
                fontSize="10"
                fontFamily="JetBrains Mono, monospace"
              >
                {Math.round(d.downsideDeltaEur)}€
              </text>
              <text
                x={Math.min(556, 346 + upW)}
                y={y + 13}
                textAnchor="start"
                fill="#FFFFFF"
                fontSize="10"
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
