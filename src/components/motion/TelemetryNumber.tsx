import React, { useEffect, useRef, useState } from "react";
import { useI18n } from "../../i18n";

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
  locale,
  emptyLabel,
  commercialSecret = false,
}) => {
  const { bcp47Locale, tf } = useI18n();
  const resolvedLocale = locale ?? bcp47Locale;
  const resolvedEmptyLabel = emptyLabel ?? tf("status-no-data");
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
    return (
      <span
        className="caelus-telemetry-num caelus-mono-num"
        style={{ color: "var(--caelus-ink-muted)" }}
      >
        {resolvedEmptyLabel}
      </span>
    );
  }

  const formatted = new Intl.NumberFormat(resolvedLocale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    numberingSystem: "latn",
  }).format(value);

  return (
    <span
      data-commercial-secret={commercialSecret ? "true" : undefined}
      className={`caelus-telemetry-num caelus-mono-num ${
        commercialSecret ? "caelus-commercial-secret caelus-redacted-print" : ""
      }`}
      style={{
        display: "inline-block",
        padding: "1px 4px",
        borderRadius: "var(--caelus-radius-sm)",
        border: changed ? "1px solid var(--caelus-accent-navy)" : "1px solid transparent",
        transition: "border-color 180ms cubic-bezier(0.16, 1, 0.3, 1)",
      }}
    >
      {formatted}{unit ? ` ${unit}` : ""}
    </span>
  );
};
