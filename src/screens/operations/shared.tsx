import React, { useId, useState } from 'react';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';
import type { BaseContext, Provenance } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { REFERENCE_TARIFF_AS_OF_ISO } from '../../engines/operations/portCharges';
import { resolveOpsVessel, type OpsVessel } from '../../engines/operations/vessel';
import { localizeOpsVesselLabel, localizeReferenceTariffLabel } from '../screenLocale';

/** Provenance record for calculated operations outputs. */
export const calcProvenance = (sourceTr: string, now: Date, reliability = 82): Provenance =>
  modelProvenance(sourceTr, now, reliability);

/** Reference (non-official) tariff provenance with table date and lower reliability. */
export const referenceTariffProvenance = (locale?: ActiveLocaleCode): Provenance => ({
  kind: 'model',
  sourceTr: localizeReferenceTariffLabel(locale),
  asOfIso: REFERENCE_TARIFF_AS_OF_ISO,
  reliability: 45,
});

export function opsVesselOf(
  ctx: Pick<BaseContext, 'vessel'>,
  locale?: ActiveLocaleCode
): OpsVessel {
  const resolved = resolveOpsVessel(ctx.vessel);
  return {
    ...resolved,
    labelTr: localizeOpsVesselLabel(resolved, locale),
  };
}

/** Browser file download helper (Blob + a[download]). */
export function downloadBytes(name: string, bytes: Uint8Array, mime: string): void {
  const blob = new Blob([bytes as BlobPart], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Nullable numeric input: '' -> null (never fabricates a default value). */
export const OptionalNumberField: React.FC<{
  label: string;
  value: number | null;
  onChange: (v: number | null) => void;
  placeholder?: string;
  step?: number;
  testId?: string;
}> = ({ label, value, onChange, placeholder, step, testId }) => {
  const id = useId();
  const [text, setText] = useState(value === null ? '' : String(value));
  return (
    <div className="cx-field">
      <label className="cx-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        data-testid={testId}
        type="text"
        inputMode="decimal"
        value={text}
        placeholder={placeholder}
        step={step}
        onChange={(e) => {
          const t = e.target.value;
          setText(t);
          const n = Number(t.replace(',', '.'));
          onChange(t.trim() === '' || !Number.isFinite(n) ? null : n);
        }}
      />
    </div>
  );
};

/** Responsive non-overflowing form grid (drawer inner width ≈ 390 px). */
export const FormGrid: React.FC<{ children: React.ReactNode; cols?: number }> = ({
  children,
  cols = 2,
}) => (
  <div
    style={{
      display: 'grid',
      gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`,
      gap: 10,
      width: '100%',
    }}
  >
    {children}
  </div>
);

export const TimeField: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  testId?: string;
}> = ({ label, value, onChange, testId }) => {
  const id = useId();
  return (
    <div className="cx-field">
      <label className="cx-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        data-testid={testId}
        type="time"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
};

export const TextField: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  testId?: string;
  type?: 'text' | 'datetime-local' | 'date';
}> = ({ label, value, onChange, placeholder, testId, type = 'text' }) => {
  const id = useId();
  return (
    <div className="cx-field">
      <label className="cx-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        data-testid={testId}
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ minWidth: 0, maxWidth: '100%' }}
      />
    </div>
  );
};

export const CheckField: React.FC<{
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  testId?: string;
}> = ({ label, checked, onChange, testId }) => {
  const id = useId();
  return (
    <div className="cx-field" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
      <input
        id={id}
        data-testid={testId}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={id}>{label}</label>
    </div>
  );
};

/** Local UTC+3 timestamp formatter ('YYYY-MM-DDTHH:mm'). */
export function toLocalTsi(d: Date): string {
  const t = new Date(d.getTime() + 3 * 3600 * 1000);
  return t.toISOString().slice(0, 16);
}
