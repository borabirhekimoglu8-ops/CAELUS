import React, { useEffect, useRef, useState } from "react";

interface TelemetryNumberProps {
  value: number | null | undefined;
  unit?: string;
  decimals?: number;
  locale?: string;
  emptyLabel?: string;
  commercialSecret?: boolean;
}

export const TelemetryNumber: React.FC<TelemetryNumberProps> = ({
  value,
  unit = "",
  decimals = 0,
  locale = "tr-TR",
  emptyLabel = "VERİ YOK",
  commercialSecret = false,
}) => {
  const prevRef = useRef<number | null | undefined>(value);
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    if (prevRef.current !== value && value != null && Number.isFinite(value)) {
      setChanged(true);
      const t = setTimeout(() => setChanged(false), 1000);
      prevRef.current = value;
      return () => clearTimeout(t);
    }
    prevRef.current = value;
    return undefined;
  }, [value]);

  if (value == null || !Number.isFinite(value)) {
    return <span className="caelus-mono-num" style={{ color: "var(--text-muted)" }}>{emptyLabel}</span>;
  }

  const formatted = new Intl.NumberFormat(locale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);

  return (
    <span
      className={`caelus-mono-num ${commercialSecret ? "caelus-commercial-secret" : ""}`}
      style={{
        display: "inline-block",
        padding: "1px 4px",
        borderRadius: "2px",
        border: changed ? "1px solid #ffffff" : "1px solid transparent",
        transition: "border-color 180ms cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {formatted}{unit ? ` ${unit}` : ""}
    </span>
  );
};
