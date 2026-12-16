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
  const [displayValue, setDisplayValue] = useState<number | null | undefined>(value);
  const [changed, setChanged] = useState(false);

  useEffect(() => {
    const prev = prevRef.current;
    prevRef.current = value;
    if (prev === value) {
      setDisplayValue(value);
      return undefined;
    }
    if (value == null || !Number.isFinite(value)) {
      setDisplayValue(value);
      return undefined;
    }

    setChanged(true);
    const flashTimer = setTimeout(() => setChanged(false), 1000);

    const isJsdom = typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent);
    const reduced =
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    if (prev == null || !Number.isFinite(prev) || isJsdom || reduced || typeof window === "undefined") {
      setDisplayValue(value);
      return () => clearTimeout(flashTimer);
    }

    let rafId = 0;
    const startMs = performance.now();
    const durMs = 220;
    const step = (nowMs: number) => {
      const k = Math.min(1, (nowMs - startMs) / durMs);
      const eased = 1 - Math.pow(1 - k, 3);
      setDisplayValue(prev + (value - prev) * eased);
      if (k < 1) {
        rafId = window.requestAnimationFrame(step);
      } else {
        setDisplayValue(value);
      }
    };
    rafId = window.requestAnimationFrame(step);

    return () => {
      clearTimeout(flashTimer);
      window.cancelAnimationFrame(rafId);
    };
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

  const numericShown =
    displayValue != null && Number.isFinite(displayValue) ? displayValue : value;
  const formatted = new Intl.NumberFormat(resolvedLocale, {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    numberingSystem: "latn",
  }).format(numericShown);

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
