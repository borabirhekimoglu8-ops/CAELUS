import React, { useId, useState } from 'react';
import '../styles/ui.css';
import { useNow } from '../platform/CaelusContext';
import {
  DECAY_PER_MINUTE,
  ageMinutes,
  computeConfidence,
  formatFreshnessTr,
  freshnessEvidence,
} from '../platform/freshness';
import type { CalcEvidence, Provenance } from '../platform/types';
import { getActiveIntlLocale, getActiveLocale, pickLocaleText, useI18n } from '../i18n';

/* -------------------------------------------------------------------------- */
/*  Locale-aware numeric formatters                                           */
/* -------------------------------------------------------------------------- */

export const fmtInt = (n: number): string =>
  Number.isFinite(n) ? Math.round(n).toLocaleString(getActiveIntlLocale()) : '—';

export const fmtNum = (n: number, digits = 1): string =>
  Number.isFinite(n)
    ? n.toLocaleString(getActiveIntlLocale(), {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
      })
    : '—';

export const fmtEur = (n: number): string => (Number.isFinite(n) ? `${fmtInt(n)} €` : '—');

export const fmtPct = (n: number, digits = 1): string => {
  if (!Number.isFinite(n)) return '—';
  const formatted = fmtNum(n, digits);
  return getActiveLocale() === 'tr' ? `%${formatted}` : `${formatted}%`;
};

/** Parantezli negatif: (1.200 €) */
export const fmtSignedEur = (n: number): string =>
  !Number.isFinite(n) ? '—' : n < 0 ? `−${fmtInt(Math.abs(n))} €` : `${fmtInt(n)} €`;

/* -------------------------------------------------------------------------- */
/*  Yerleşim                                                                  */
/* -------------------------------------------------------------------------- */

export const ScreenRoot: React.FC<{ testId?: string; children: React.ReactNode }> = ({
  testId,
  children,
}) => (
  <div className="cx cx-stack" data-testid={testId}>
    {children}
  </div>
);

export const Section: React.FC<{
  title: string;
  subtitle?: string;
  right?: React.ReactNode;
  children?: React.ReactNode;
}> = ({ title, subtitle, right, children }) => (
  <section className="cx-section cx-stack-sm">
    <div className="cx-between">
      <div>
        <h3 className="cx-h">{title}</h3>
        {subtitle ? <p className="cx-sub">{subtitle}</p> : null}
      </div>
      {right}
    </div>
    {children}
  </section>
);

export const Note: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="cx-note" style={{ margin: 0 }}>
    {children}
  </p>
);

export const Pill: React.FC<{
  tone?: 'ok' | 'warn' | 'risk' | 'info' | 'neutral';
  children: React.ReactNode;
}> = ({ tone = 'neutral', children }) => (
  <span className={`cx-pill ${tone === 'neutral' ? '' : tone}`}>{children}</span>
);

export const Bar: React.FC<{ pct: number; tone?: 'ok' | 'warn' | 'risk' | 'neutral'; label?: string }> = ({
  pct,
  tone = 'neutral',
  label,
}) => {
  const { locale } = useI18n();
  const rounded = Math.round(pct);
  const fallbackLabel = locale === 'tr' ? `%${rounded}` : `${rounded}%`;
  return (
    <div
      className={`cx-bar ${tone === 'neutral' ? '' : tone}`}
      role="img"
      aria-label={label ?? fallbackLabel}
    >
      <span style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  );
};

export interface KpiItem {
  labelTr: string;
  value: string;
  sub?: string;
}

export const Kpis: React.FC<{ items: readonly KpiItem[]; testId?: string }> = ({ items, testId }) => (
  <div className="cx-kpis" data-testid={testId}>
    {items.map((k) => (
      <div className="cx-kpi" key={k.labelTr}>
        <div className="cx-kpi-l">{k.labelTr}</div>
        <div className="cx-kpi-v">{k.value}</div>
        {k.sub ? <div className="cx-kpi-s">{k.sub}</div> : null}
      </div>
    ))}
  </div>
);

/* -------------------------------------------------------------------------- */
/*  Tazelik rozeti + tıklanabilir hesaplama kanıtı                            */
/* -------------------------------------------------------------------------- */

export const ProofPanel: React.FC<{ evidence: CalcEvidence; id?: string }> = ({ evidence, id }) => {
  const { t, intlLocale } = useI18n();
  return (
  <div className="cx-proof" id={id} role="region" aria-label={evidence.titleTr}>
    <strong style={{ color: 'var(--cx-brass)' }}>{evidence.titleTr}</strong>
    <div className="cx-proof-f" style={{ marginTop: 4 }}>
      {evidence.formulaTr}
    </div>
    <dl>
      {evidence.inputs.map((i) => (
        <React.Fragment key={i.labelTr}>
          <dt>{i.labelTr}</dt>
          <dd>
            {typeof i.value === 'number' ? i.value.toLocaleString(intlLocale) : i.value}
            {i.unit ? ` ${i.unit}` : ''}
          </dd>
        </React.Fragment>
      ))}
      {evidence.steps?.map((s) => (
        <React.Fragment key={s.labelTr}>
          <dt>
            {s.labelTr}
            <span className="cx-muted"> · {s.expression}</span>
          </dt>
          <dd>{s.value}</dd>
        </React.Fragment>
      ))}
      <dt style={{ color: 'var(--cx-text)', fontWeight: 650 }}>{evidence.resultLabelTr}</dt>
      <dd style={{ fontWeight: 650 }}>{evidence.resultValue}</dd>
    </dl>
    {evidence.basisTr ? (
      <div className="cx-note" style={{ marginTop: 6 }}>
        {t('ui.basisColonLabel')} {evidence.basisTr}
      </div>
    ) : null}
  </div>
);
};

/**
 * "Canlı · 3 dk önce · 94/100 Güven" + isteğe bağlı "Hesabı göster".
 * Kanıt verilmezse güven puanının kendi hesabı gösterilir.
 */
export const FreshnessBadge: React.FC<{
  provenance: Provenance;
  evidence?: CalcEvidence;
  /** Kanıt panelini rozetin altında açmak yerine dışarıya devret. */
  inline?: boolean;
}> = ({ provenance, evidence }) => {
  const { locale } = useI18n();
  const now = useNow()();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const age = ageMinutes(provenance.asOfIso, now);
  const conf = computeConfidence(provenance, now);

  const kindLabel =
    provenance.kind === 'live'
      ? pickLocaleText({ tr: 'Canlı', en: 'Live', el: 'Ζωντανά', fr: 'En direct' }, locale)
      : provenance.kind === 'cache'
        ? pickLocaleText({ tr: 'Önbellek', en: 'Cache', el: 'Προσωρινή μνήμη', fr: 'Cache' }, locale)
        : pickLocaleText({ tr: 'Hesap', en: 'Model', el: 'Μοντέλο', fr: 'Modèle' }, locale);

  const ageLabel = !Number.isFinite(age)
    ? pickLocaleText({ tr: 'zaman damgası yok', en: 'no timestamp', el: 'χωρίς χρονοσφραγίδα', fr: 'sans horodatage' }, locale)
    : age < 1
      ? pickLocaleText({ tr: 'az önce', en: 'just now', el: 'μόλις τώρα', fr: 'à l’instant' }, locale)
      : age < 60
        ? pickLocaleText({ tr: `${age} dk önce`, en: `${age}m ago`, el: `πριν ${age} λεπτά`, fr: `il y a ${age} min` }, locale)
        : Math.floor(age / 60) < 48
          ? pickLocaleText(
              {
                tr: `${Math.floor(age / 60)} sa önce`,
                en: `${Math.floor(age / 60)}h ago`,
                el: `πριν ${Math.floor(age / 60)} ώρες`,
                fr: `il y a ${Math.floor(age / 60)} h`,
              },
              locale
            )
          : pickLocaleText(
              {
                tr: `${Math.floor(age / 1440)} gün önce`,
                en: `${Math.floor(age / 1440)}d ago`,
                el: `πριν ${Math.floor(age / 1440)} ημέρες`,
                fr: `il y a ${Math.floor(age / 1440)} j`,
              },
              locale
            );

  const confidenceWord = pickLocaleText(
    { tr: 'Güven', en: 'Confidence', el: 'Εμπιστοσύνη', fr: 'Confiance' },
    locale
  );
  const freshnessText =
    locale === 'tr'
      ? formatFreshnessTr(provenance, now)
      : `${kindLabel} · ${ageLabel} · ${conf}/100 ${confidenceWord}`;

  const defaultEvidence: CalcEvidence =
    locale === 'tr'
      ? freshnessEvidence(provenance, now)
      : {
          titleTr: pickLocaleText(
            {
              tr: 'Güven puanı nasıl hesaplandı?',
              en: 'How was the confidence score computed?',
              el: 'Πώς υπολογίστηκε η βαθμολογία εμπιστοσύνης;',
              fr: 'Comment le score de confiance a-t-il été calculé ?',
            },
            locale
          ),
          formulaTr: pickLocaleText(
            {
              tr: 'Güven = Kaynak güvenilirliği − (Yaş [dk] × Dakika başı kayıp)',
              en: 'Confidence = Source reliability − (Age [min] × Decay per minute)',
              el: 'Εμπιστοσύνη = Αξιοπιστία πηγής − (Ηλικία [λεπτά] × Απώλεια ανά λεπτό)',
              fr: 'Confiance = Fiabilité source − (Âge [min] × Décroissance par minute)',
            },
            locale
          ),
          inputs: [
            {
              labelTr: pickLocaleText({ tr: 'Kaynak', en: 'Source', el: 'Πηγή', fr: 'Source' }, locale),
              value: provenance.sourceTr,
            },
            {
              labelTr: pickLocaleText({ tr: 'Kayıt türü', en: 'Record type', el: 'Τύπος εγγραφής', fr: 'Type d’enregistrement' }, locale),
              value: kindLabel,
            },
            {
              labelTr: pickLocaleText({ tr: 'Kaynak güvenilirliği', en: 'Source reliability', el: 'Αξιοπιστία πηγής', fr: 'Fiabilité source' }, locale),
              value: provenance.reliability,
              unit: '/100',
            },
            {
              labelTr: pickLocaleText({ tr: 'Yaş', en: 'Age', el: 'Ηλικία', fr: 'Âge' }, locale),
              value: Number.isFinite(age)
                ? age
                : pickLocaleText({ tr: 'bilinmiyor', en: 'unknown', el: 'άγνωστο', fr: 'inconnu' }, locale),
              unit: pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale),
            },
            {
              labelTr: pickLocaleText({ tr: 'Dakika başı kayıp', en: 'Decay per minute', el: 'Απώλεια ανά λεπτό', fr: 'Décroissance / min' }, locale),
              value: DECAY_PER_MINUTE[provenance.kind],
              unit: pickLocaleText({ tr: 'puan', en: 'pts', el: 'μονάδες', fr: 'pts' }, locale),
            },
          ],
          resultLabelTr: confidenceWord,
          resultValue: `${conf}/100`,
          basisTr: `${pickLocaleText({ tr: 'Zaman damgası', en: 'Timestamp', el: 'Χρονοσφραγίδα', fr: 'Horodatage' }, locale)}: ${provenance.asOfIso}`,
        };

  const proof = evidence ?? defaultEvidence;
  const toggleLabel = open
    ? pickLocaleText(
        { tr: 'Hesabı gizle', en: 'Hide calculation', el: 'Απόκρυψη υπολογισμού', fr: 'Masquer le calcul' },
        locale
      )
    : pickLocaleText(
        { tr: 'Hesabı göster', en: 'Show calculation', el: 'Εμφάνιση υπολογισμού', fr: 'Afficher le calcul' },
        locale
      );

  return (
    <div style={{ minWidth: 0, maxWidth: '100%' }}>
      <span className="cx-fresh" data-testid="freshness-badge">
        <span className={`cx-dot ${provenance.kind}`} aria-hidden="true" />
        <span>{freshnessText}</span>
        <button
          type="button"
          className="cx-linkbtn"
          aria-expanded={open}
          aria-controls={panelId}
          onClick={() => setOpen((v) => !v)}
        >
          {toggleLabel}
        </button>
      </span>
      {open ? <ProofPanel evidence={proof} id={panelId} /> : null}
    </div>
  );
};

/* -------------------------------------------------------------------------- */
/*  Veri tablosu                                                              */
/* -------------------------------------------------------------------------- */

export interface Column<T> {
  key: string;
  headerTr: string;
  numeric?: boolean;
  /** Yüzde genişlik (toplamı ≈100). Verilmezse eşit bölünür. */
  widthPct?: number;
  render: (row: T) => React.ReactNode;
}

/**
 * Her kayıt: veri satırı + altında tazelik rozeti ve hesaplama kanıtı.
 * `provenance` verilmezse tablo-seviyesi `tableProvenance` her satıra uygulanır.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  rowProvenance,
  rowEvidence,
  footer,
  caption,
  testId,
}: {
  columns: readonly Column<T>[];
  rows: readonly T[];
  rowKey: (row: T) => string;
  rowProvenance: (row: T) => Provenance;
  rowEvidence?: (row: T) => CalcEvidence | undefined;
  footer?: React.ReactNode;
  caption?: string;
  testId?: string;
}) {
  return (
    <div className="cx-table-wrap" data-testid={testId}>
      <table>
        {caption ? <caption style={{ display: 'none' }}>{caption}</caption> : null}
        <colgroup>
          {columns.map((c) => (
            <col key={c.key} style={c.widthPct ? { width: `${c.widthPct}%` } : undefined} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.key} className={c.numeric ? 'num' : undefined} scope="col">
                {c.headerTr}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => {
            const k = rowKey(row);
            return (
              <React.Fragment key={k}>
                <tr className="has-meta">
                  {columns.map((c) => (
                    <td key={c.key} className={c.numeric ? 'num' : undefined} data-label={c.headerTr}>
                      {c.render(row)}
                    </td>
                  ))}
                </tr>
                <tr className="cx-meta">
                  <td colSpan={columns.length} className="cx-meta-cell">
                    <FreshnessBadge provenance={rowProvenance(row)} evidence={rowEvidence?.(row)} />
                  </td>
                </tr>
              </React.Fragment>
            );
          })}
        </tbody>
        {footer ? <tfoot>{footer}</tfoot> : null}
      </table>
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*  Form kontrolleri                                                          */
/* -------------------------------------------------------------------------- */

export const SliderField: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  unit?: string;
  format?: (v: number) => string;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step = 1, unit, format, onChange }) => {
  const { intlLocale } = useI18n();
  const id = useId();
  return (
    <div className="cx-field">
      <div className="cx-slider-head">
        <label htmlFor={id}>{label}</label>
        <output htmlFor={id}>
          {format ? format(value) : value.toLocaleString(intlLocale)}
          {unit ? ` ${unit}` : ''}
        </output>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
};

export const NumberField: React.FC<{
  label: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onChange: (v: number) => void;
}> = ({ label, value, min, max, step, onChange }) => {
  const id = useId();
  return (
    <div className="cx-field">
      <label className="cx-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="number"
        value={Number.isFinite(value) ? value : ''}
        min={min}
        max={max}
        step={step}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </div>
  );
};

export const SelectField: React.FC<{
  label: string;
  value: string;
  options: readonly { value: string; labelTr: string }[];
  onChange: (v: string) => void;
}> = ({ label, value, options, onChange }) => {
  const id = useId();
  return (
    <div className="cx-field">
      <label className="cx-label" htmlFor={id}>
        {label}
      </label>
      <select id={id} value={value} onChange={(e) => onChange(e.target.value)}>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.labelTr}
          </option>
        ))}
      </select>
    </div>
  );
};

export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: readonly { value: T; labelTr: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="cx-seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
        >
          {o.labelTr}
        </button>
      ))}
    </div>
  );
}

/**
 * Bir değerin yanında tıklanabilir hesaplama kanıtı (Dalga 1 `ProofTooltip` sözleşmesi).
 * Kayan katman yerine satır içi açılır: çekmece içinde taşma yapmaz.
 */
export const ProofTooltip: React.FC<{
  evidence: CalcEvidence;
  children: React.ReactNode;
}> = ({ evidence, children }) => {
  const { locale } = useI18n();
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const toggleLabel = open
    ? pickLocaleText(
        { tr: 'Hesabı gizle', en: 'Hide calculation', el: 'Απόκρυψη υπολογισμού', fr: 'Masquer le calcul' },
        locale
      )
    : pickLocaleText(
        { tr: 'Hesabı göster', en: 'Show calculation', el: 'Εμφάνιση υπολογισμού', fr: 'Afficher le calcul' },
        locale
      );
  return (
    <span style={{ minWidth: 0 }}>
      <span className="cx-num">{children}</span>{' '}
      <button
        type="button"
        className="cx-linkbtn"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((v) => !v)}
      >
        {toggleLabel}
      </button>
      {open ? <ProofPanel evidence={evidence} id={panelId} /> : null}
    </span>
  );
};