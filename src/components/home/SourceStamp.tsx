import React from 'react';
import type { VoyageEvidence } from '../../voyage/voyageStore';

/**
 * Kaynak damgası: bir kararın yanında, o an ekranda olan değerleri, kaynağını ve alındığı zamanı gösterir.
 * Damga yalnız kayıtta gerçekten saklanan değerlerden kurulur; eksik değer gösterilmez.
 */
interface SourceStampCopy {
  conditions: string;
  live: string;
  cached: string;
  wind: (v: string) => string;
  wave: (v: string) => string;
  visibility: (v: string) => string;
  from: (source: string, when: string) => string;
}

const TR: SourceStampCopy = {
  conditions: 'O andaki koşullar',
  live: 'Canlı',
  cached: 'Son kayıt',
  wind: (v) => `rüzgâr ${v} kn`,
  wave: (v) => `dalga ${v} m`,
  visibility: (v) => `görüş ${v} NM`,
  from: (s, w) => `${s}, ${w}`,
};

const EN: SourceStampCopy = {
  conditions: 'Conditions at the time',
  live: 'Live',
  cached: 'Last record',
  wind: (v) => `wind ${v} kn`,
  wave: (v) => `wave ${v} m`,
  visibility: (v) => `visibility ${v} NM`,
  from: (s, w) => `${s}, ${w}`,
};

export function sourceStampCopy(locale: string): SourceStampCopy {
  return locale === 'tr' ? TR : EN;
}

export function formatStampTime(iso: string, locale: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? iso
    : d.toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
}

/** Damganın değer kısmı: yalnız saklanan değerler, sabit sırayla. */
export function stampValues(e: VoyageEvidence, locale: string): string[] {
  const copy = sourceStampCopy(locale);
  const out: string[] = [];
  if (e.windKnots !== undefined) out.push(copy.wind(e.windKnots.toFixed(1)));
  if (e.waveMeters !== undefined) out.push(copy.wave(e.waveMeters.toFixed(1)));
  if (e.visibilityNm !== undefined) out.push(copy.visibility(e.visibilityNm.toFixed(1)));
  return out;
}

export const SourceStamp: React.FC<{ locale: string; evidence: VoyageEvidence }> = ({ locale, evidence }) => {
  const copy = sourceStampCopy(locale);
  const fresh = evidence.state === 'live';
  return (
    <div
      data-testid="source-stamp"
      data-state={evidence.state}
      style={{ marginTop: '4px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 10px', fontSize: '12px', color: '#8A94A3' }}
    >
      <span
        data-testid="source-stamp-state"
        style={{ padding: '1px 6px', border: `1px solid ${fresh ? '#7FD1A8' : '#E5CE9F'}`, color: fresh ? '#7FD1A8' : '#E5CE9F', fontWeight: 700 }}
      >
        {fresh ? copy.live : copy.cached}
      </span>
      <span data-testid="source-stamp-values">{`${copy.conditions}: ${stampValues(evidence, locale).join(' · ')}`}</span>
      <span data-testid="source-stamp-source">{copy.from(evidence.source, formatStampTime(evidence.asOf, locale))}</span>
    </div>
  );
};
