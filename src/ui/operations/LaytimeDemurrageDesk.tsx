import React, { useEffect, useId, useMemo, useState } from 'react';
import { useFinding } from '../../screens/finding';
import { OPERATION_FINDINGS } from '../../screens/operations/findings';
import { liveDemurrage } from '../../engines/laytime/liveDemurrage';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { Provenance } from '../../platform/types';
import type { FontLoader } from '../../exports/pdfKit';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  NumberField,
  Note,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
  Segmented,
} from '../primitives';
import {
  EVENT_EFFECT_LABEL_TR,
  EVENT_KIND_LABEL_TR,
  LAYTIME_ASSUMPTION_TR,
  LAYTIME_DISCLAIMER_TR,
  calculateLaytime,
  combineReversible,
  computeLaytime,
  fmtDaysFromMin,
  fmtUsd,
  formatDuration,
  formatIsoTr,
  parseLocalIso,
  type AllowanceInput,
  type DayBasis,
  type DespatchMode,
  type EventEffect,
  type EventKind,
  type EventRow,
  type InvoiceLine,
  type InvoiceLineId,
  type LaytimeInput,
  type LaytimeStartMode,
  type LaytimeTerms,
  type SofEvent,
} from '../../engines/laytime/laytime';
import { LAYTIME_DEFAULT_SCENARIO } from '../../engines/laytime/scenario';
import {
  laytimeEventEvidence,
  laytimeLineEvidence,
  laytimeTimeBarEvidence,
} from '../../engines/laytime/evidence';
import { buildLaytimeInvoicePdf } from '../../engines/laytime/invoicePdf';
import { pickLocaleText, useI18n } from '../../i18n';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

const RELIABILITY = 60;

const EFFECT_TONE: Record<EventEffect, 'ok' | 'warn' | 'risk' | 'neutral'> = {
  counts: 'ok',
  excluded: 'warn',
  partial: 'warn',
  outside: 'neutral',
};

function localizeEventKind(kind: EventKind, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return EVENT_KIND_LABEL_TR[kind];
  switch (kind) {
    case 'working':
      return pickLocaleText({ tr: EVENT_KIND_LABEL_TR.working, en: 'Cargo working', el: 'Εργασίες φορτίου', fr: 'Opérations cargaison' }, locale);
    case 'bad_weather':
      return pickLocaleText({ tr: EVENT_KIND_LABEL_TR.bad_weather, en: 'Bad weather (WWD)', el: 'Κακοκαιρία (WWD)', fr: 'Mauvais temps (WWD)' }, locale);
    case 'excluded':
      return pickLocaleText({ tr: EVENT_KIND_LABEL_TR.excluded, en: 'Excluded interruption', el: 'Εξαιρούμενη διακοπή', fr: 'Interruption exclue' }, locale);
  }
}

function localizeEventEffect(effect: EventEffect, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return EVENT_EFFECT_LABEL_TR[effect];
  switch (effect) {
    case 'counts':
      return pickLocaleText({ tr: EVENT_EFFECT_LABEL_TR.counts, en: 'Counts', el: 'Μετρά', fr: 'Compte' }, locale);
    case 'excluded':
      return pickLocaleText({ tr: EVENT_EFFECT_LABEL_TR.excluded, en: 'Excluded', el: 'Εξαιρείται', fr: 'Exclu' }, locale);
    case 'partial':
      return pickLocaleText({ tr: EVENT_EFFECT_LABEL_TR.partial, en: 'Partial', el: 'Μερικώς', fr: 'Partiel' }, locale);
    case 'outside':
      return pickLocaleText({ tr: EVENT_EFFECT_LABEL_TR.outside, en: 'Outside', el: 'Εκτός', fr: 'Hors fenêtre' }, locale);
  }
}

function localizeInvoiceLineLabel(id: InvoiceLineId, fallbackTr: string, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return fallbackTr;
  const map: Record<InvoiceLineId, { en: string; el: string; fr: string }> = {
    allowed: { en: 'Allowed laytime', el: 'Επιτρεπόμενο laytime', fr: 'Staries allouées' },
    used: { en: 'Net laytime used', el: 'Καθαρό laytime σε χρήση', fr: 'Staries nettes utilisées' },
    excluded: { en: 'Excluded time', el: 'Εξαιρούμενος χρόνος', fr: 'Temps exclu' },
    demurrage: { en: 'Demurrage', el: 'Επισταλία (Demurrage)', fr: 'Surestaries' },
    despatch: { en: 'Despatch', el: 'Επίσπευση (Despatch)', fr: 'Prime de célérité' },
    net: { en: 'Net balance', el: 'Καθαρό υπόλοιπο', fr: 'Solde net' },
  };
  return locale === 'el' ? map[id].el : locale === 'fr' ? map[id].fr : map[id].en;
}

function formatDurationLocalized(min: number, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return formatDuration(min);
  const abs = Math.max(0, Math.round(Math.abs(min)));
  const d = Math.floor(abs / 1440);
  const h = Math.floor((abs % 1440) / 60);
  const m = abs % 60;
  const dU = locale === 'el' ? 'ημ' : locale === 'fr' ? 'j' : 'd';
  const hU = locale === 'el' ? 'ω' : 'h';
  const mU = locale === 'el' ? 'λ' : locale === 'fr' ? 'min' : 'm';
  const sign = min < 0 ? '−' : '';
  const parts: string[] = [];
  if (d > 0) parts.push(`${d}${dU}`);
  if (h > 0 || d > 0) parts.push(`${h}${hU}`);
  parts.push(`${m}${mU}`);
  return `${sign}${parts.join(' ')}`;
}

function formatIsoLocalized(iso: string, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return formatIsoTr(iso);
  return iso.replace('T', ' ').slice(0, 16);
}

const DateTimeField: React.FC<{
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
        type="datetime-local"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        style={{ maxWidth: '100%' }}
      />
    </div>
  );
};

const TextField: React.FC<{
  label: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  testId?: string;
}> = ({ label, value, onChange, placeholder, testId }) => {
  const id = useId();
  return (
    <div className="cx-field">
      <label className="cx-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        data-testid={testId}
        type="text"
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        style={{ maxWidth: '100%' }}
      />
    </div>
  );
};

const CheckField: React.FC<{
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  testId?: string;
}> = ({ label, checked, onChange, testId }) => {
  const id = useId();
  return (
    <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
      <input
        id={id}
        data-testid={testId}
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label htmlFor={id} style={{ overflowWrap: 'anywhere' }}>
        {label}
      </label>
    </div>
  );
};

export interface LaytimeDeskProps {
  /** For testing: custom PDF font loader. */
  fontLoader?: FontLoader;
}

export const LaytimeDeskView: React.FC<LaytimeDeskProps> = ({ fontLoader }) => {
  const { t, locale, intlLocale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const nowIso = now.toISOString().slice(0, 16);

  const [input, setInput] = useState<LaytimeInput>(() => ({
    ...LAYTIME_DEFAULT_SCENARIO,
    claim: {
      deadlineDays: LAYTIME_DEFAULT_SCENARIO.claim?.deadlineDays ?? 90,
      warnDays: LAYTIME_DEFAULT_SCENARIO.claim?.warnDays ?? 14,
      evaluationIso: nowIso,
    },
  }));
  const [holidayText, setHolidayText] = useState('');
  const [commencement, setCommencement] = useState('2026-11-16T08:00');
  const [nextEventNo, setNextEventNo] = useState(1);
  const [newLabel, setNewLabel] = useState('');
  const [newStart, setNewStart] = useState('');
  const [newEnd, setNewEnd] = useState('');
  const [newKind, setNewKind] = useState<EventKind>('working');
  const [pdfMsg, setPdfMsg] = useState<string | null>(null);
  const [genconTerms, setGenconTerms] = useState<LaytimeTerms>('SHEX_UU');
  const [dischargeUsedHours, setDischargeUsedHours] = useState<number>(48);
  const [dischargeAllowedHours, setDischargeAllowedHours] = useState<number>(60);
  // Prompt 23.4: while the vessel is still working or waiting, count up to the current minute.
  const [ongoing, setOngoing] = useState(false);
  const [liveNow, setLiveNow] = useState<Date>(() => ctx.now());
  useEffect(() => {
    if (!ongoing) return undefined;
    setLiveNow(ctx.now());
    const timer = window.setInterval(() => setLiveNow(ctx.now()), 30_000);
    return () => window.clearInterval(timer);
  }, [ongoing, ctx]);

  const assumptionLabel = pickLocaleText(
    {
      tr: LAYTIME_ASSUMPTION_TR,
      en: 'Assumption — replace with your own data',
      el: 'Παραδοχή — αντικαταστήστε με δικά σας στοιχεία',
      fr: 'Hypothèse — remplacez par vos données',
    },
    locale
  );

  const disclaimerText = pickLocaleText(
    {
      tr: LAYTIME_DISCLAIMER_TR,
      en: 'Reference calculation — verify against actual charter-party terms. Not legal or commercial advice.',
      el: 'Υπολογισμός αναφοράς — επαληθεύστε με τους όρους του ναυλοσυμφώνου. Δεν αποτελεί νομική συμβουλή.',
      fr: 'Calcul de référence — à vérifier selon les clauses de la charte-partie. Ne constitue pas un avis juridique.',
    },
    locale
  );

  const kindOptions = useMemo<{ value: EventKind; labelTr: string }[]>(
    () => [
      { value: 'working', labelTr: localizeEventKind('working', locale) },
      { value: 'bad_weather', labelTr: localizeEventKind('bad_weather', locale) },
      { value: 'excluded', labelTr: localizeEventKind('excluded', locale) },
    ],
    [locale]
  );

  const patch = (p: Partial<LaytimeInput>) => setInput((prev) => ({ ...prev, ...p }));

  const baseInput: LaytimeInput = useMemo(
    () => ({
      ...input,
      commencementIso: input.startMode === 'commencement' ? commencement : undefined,
    }),
    [input, commencement]
  );
  const live = useMemo(() => (ongoing ? liveDemurrage(baseInput, liveNow) : null), [ongoing, baseInput, liveNow]);
  const effective: LaytimeInput = useMemo(
    () => (live ? { ...baseInput, completionIso: live.asOfIso } : baseInput),
    [baseInput, live]
  );
  const result = useMemo(() => live?.result ?? computeLaytime(effective), [live, effective]);

  const genconAnalysis = useMemo(() => {
    try {
      const cargoQty =
        effective.allowance.mode === 'rate' && effective.allowance.quantityMt > 0
          ? effective.allowance.quantityMt
          : 10_000;
      const allowance =
        effective.allowance.mode === 'rate'
          ? { kind: 'rate' as const, tonsPerDay: Math.max(1, effective.allowance.ratePerDayMt) }
          : { kind: 'fixed' as const, hours: Math.max(1, effective.allowance.hours) };
      const weatherInterruptions = effective.weatherWorking
        ? effective.events
            .filter((e) => e.kind === 'bad_weather')
            .map((e) => ({ from: e.startIso, to: e.endIso }))
        : [];
      const workedDuringExcepted = effective.events
        .filter((e) => e.kind === 'working')
        .map((e) => ({ from: e.startIso, to: e.endIso }));
      const exceptions = effective.events
        .filter((e) => e.kind === 'excluded')
        .map((e) => ({
          from: e.startIso,
          to: e.endIso,
          kind: 'other' as const,
          reason: e.labelTr,
        }));

      const loadRes = calculateLaytime({
        vesselName:
          ctx.vessel?.name ??
          pickLocaleText(
            { tr: 'Seçili Gemi Yok', en: 'No Vessel Selected', el: 'Χωρίς Επιλεγμένο Πλοίο', fr: 'Aucun navire sélectionné' },
            locale
          ),
        portName:
          ctx.route?.origin?.name ??
          pickLocaleText(
            { tr: 'Yükleme Limanı', en: 'Loading Port', el: 'Λιμένας Φόρτωσης', fr: 'Port de chargement' },
            locale
          ),
        operation: 'loading',
        cargoQuantityMt: cargoQty,
        allowance,
        norTendered: effective.norIso,
        commencement: { kind: 'gencon94' },
        completed: effective.completionIso,
        terms: genconTerms,
        holidays: [...effective.holidaysIso],
        workedDuringExcepted,
        weatherInterruptions,
        exceptions,
        demurrageRatePerDay: Math.max(0, effective.demurrageRateUsdPerDay),
        currency: 'USD',
        onceOnDemurrageAlwaysOnDemurrage: effective.onceOnDemurrage,
      });

      const syntheticDischargeSummary = {
        ...loadRes,
        laytimeAllowedMinutes: Math.max(0, Math.round(dischargeAllowedHours * 60)),
        laytimeUsedMinutes: Math.min(
          Math.max(0, Math.round(dischargeAllowedHours * 60)),
          Math.max(0, Math.round(dischargeUsedHours * 60))
        ),
        demurrageMinutes: Math.max(
          0,
          Math.round((dischargeUsedHours - dischargeAllowedHours) * 60)
        ),
      };
      const reversible = combineReversible(
        [loadRes, syntheticDischargeSummary],
        Math.max(0, effective.demurrageRateUsdPerDay)
      );
      return { ok: true as const, loadRes, reversible };
    } catch (err) {
      return {
        ok: false as const,
        errorTr:
          err instanceof Error
            ? err.message
            : pickLocaleText(
                {
                  tr: 'GENCON 94 hesabı yapılamadı',
                  en: 'Unable to compute GENCON 94 laytime',
                  el: 'Αδυναμία υπολογισμού GENCON 94',
                  fr: 'Impossible de calculer le laytime GENCON 94',
                },
                locale
              ),
      };
    }
  }, [
    ctx.vessel?.name,
    ctx.route?.origin?.name,
    effective,
    genconTerms,
    dischargeAllowedHours,
    dischargeUsedHours,
    locale,
  ]);

  const prov: Provenance = modelProvenance(
    `${pickLocaleText({ tr: 'Laytime hesabı', en: 'Laytime calculation', el: 'Υπολογισμός laytime', fr: 'Calcul des staries' }, locale)} — ${assumptionLabel}`,
    now,
    RELIABILITY
  );

  const setAllowanceMode = (mode: 'rate' | 'fixed_hours') => {
    patch({
      allowance:
        mode === 'rate'
          ? { mode: 'rate', quantityMt: 30000, ratePerDayMt: 3000 }
          : { mode: 'fixed_hours', hours: 240 },
    });
  };
  const allowance: AllowanceInput = input.allowance;

  const onHolidays = (text: string) => {
    setHolidayText(text);
    patch({
      holidaysIso: text
        .split(/[\s,;]+/)
        .map((s) => s.trim())
        .filter(Boolean),
    });
  };

  const canAddEvent =
    newLabel.trim().length > 0 &&
    Number.isFinite(parseLocalIso(newStart)) &&
    Number.isFinite(parseLocalIso(newEnd)) &&
    parseLocalIso(newEnd) > parseLocalIso(newStart);

  const addEvent = () => {
    if (!canAddEvent) return;
    const ev: SofEvent = {
      id: `ev-user-${nextEventNo}`,
      labelTr: newLabel.trim(),
      startIso: newStart,
      endIso: newEnd,
      kind: newKind,
    };
    setNextEventNo((n) => n + 1);
    patch({ events: [...input.events, ev] });
    setNewLabel('');
    setNewStart('');
    setNewEnd('');
  };
  const removeEvent = (id: string) => patch({ events: input.events.filter((e) => e.id !== id) });

  const savePdf = async (mode: 'download' | 'open') => {
    setPdfMsg(null);
    try {
      const bytes = await buildLaytimeInvoicePdf(result, { now, fontLoader });
      const blob = new Blob([bytes as unknown as BlobPart], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      if (mode === 'download') {
        const a = document.createElement('a');
        a.href = url;
        a.download = locale === 'tr' ? 'laytime-demurrage-hesabi.pdf' : 'laytime-demurrage-statement.pdf';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        window.open(url, '_blank', 'noopener');
      }
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      setPdfMsg(
        mode === 'download'
          ? pickLocaleText(
              {
                tr: 'PDF hazırlandı ve indirildi.',
                en: 'PDF prepared and downloaded.',
                el: 'Το PDF δημιουργήθηκε και λήφθηκε.',
                fr: 'PDF généré et téléchargé.',
              },
              locale
            )
          : pickLocaleText(
              {
                tr: 'PDF yeni sekmede açıldı; oradan yazdırabilirsiniz.',
                en: 'PDF opened in a new tab; you can print from there.',
                el: 'Το PDF άνοιξε σε νέα καρτέλα για εκτύπωση.',
                fr: 'PDF ouvert dans un nouvel onglet pour impression.',
              },
              locale
            )
      );
    } catch (e) {
      const unknownErr = pickLocaleText(
        { tr: 'bilinmeyen hata', en: 'unknown error', el: 'άγνωστο σφάλμα', fr: 'erreur inconnue' },
        locale
      );
      setPdfMsg(
        `${pickLocaleText(
          { tr: 'PDF oluşturulamadı', en: 'PDF generation failed', el: 'Αποτυχία δημιουργίας PDF', fr: 'Échec de génération du PDF' },
          locale
        )}: ${e instanceof Error ? e.message : unknownErr}`
      );
    }
  };

  const claim = input.claim ?? { deadlineDays: 90, warnDays: 14, evaluationIso: nowIso };
  const setClaim = (p: Partial<typeof claim>) => patch({ claim: { ...claim, ...p } });

  const timeBar = result.timeBar;
  const timeBarEvidence = laytimeTimeBarEvidence(result);
  const say = OPERATION_FINDINGS[locale].laytime;
  const untouched = input.norIso === LAYTIME_DEFAULT_SCENARIO.norIso && input.completionIso === LAYTIME_DEFAULT_SCENARIO.completionIso && input.allowance === LAYTIME_DEFAULT_SCENARIO.allowance;
  const dollars = `${Math.round(Math.abs(result.netUsd)).toLocaleString(intlLocale)} USD`;
  useFinding({
    title: !result.valid ? say.fix : result.netUsd > 0 ? say.owes(dollars) : result.netUsd < 0 ? say.earns(dollars) : say.even,
    lead: untouched && !ongoing ? say.example : (result.errors[0] ?? say.days(formatDurationLocalized(result.allowedMin, locale), formatDurationLocalized(result.countedMin, locale))),
  });
  const hrShort = pickLocaleText({ tr: 's', en: 'h', el: 'ω', fr: 'h' }, locale);

  return (
    <ScreenRoot testId="screen-laytime">
      <Section
        title={t('ui.laytimeDeskTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Voyage charter: NOR → laytime → demurrage / despatch. Girdileri değiştirin, hesap anında yenilenir.',
            en: 'Voyage charter: NOR → laytime → demurrage / despatch. Update any input to recalculate instantly.',
            el: 'Ναύλωση ταξιδίου: NOR → laytime → demurrage / despatch. Κάθε αλλαγή ενημερώνει άμεσα τον υπολογισμό.',
            fr: 'Affrètement au voyage : NOR → staries → surestaries / despatch. Calcul instantané à chaque modification.',
          },
          locale
        )}
      >
        <Note>
          <Pill tone="warn">{assumptionLabel}</Pill> {t('ui.laytimeSampleNotice')}
        </Note>
        <Note>{disclaimerText}</Note>
      </Section>

      <Section
        title={t('ui.timesSectionTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Saatler zaman dilimsiz yerel saattir.',
            en: 'Timestamps are timezone-naive local port times.',
            el: 'Οι ώρες είναι τοπικές ώρες λιμένα χωρίς ζώνη ώρας.',
            fr: 'Les horaires sont exprimés en heure locale portuaire sans fuseau.',
          },
          locale
        )}
      >
        <DateTimeField
          label={pickLocaleText({ tr: 'NOR verildiği an', en: 'NOR tendered timestamp', el: 'Ώρα επίδοσης NOR', fr: 'Date/heure dépôt NOR' }, locale)}
          value={input.norIso}
          onChange={(v) => patch({ norIso: v })}
          testId="laytime-nor"
        />
        <NumberField
          label={pickLocaleText({ tr: 'Kabul / bildirim süresi (saat)', en: 'Turn time / notice period (hours)', el: 'Χρόνος ειδοποίησης (ώρες)', fr: 'Délai de préavis (heures)' }, locale)}
          value={input.noticeHours}
          min={0}
          step={0.5}
          onChange={(v) => patch({ noticeHours: v })}
        />
        <Segmented<LaytimeStartMode>
          label={pickLocaleText({ tr: 'Laytime başlangıcı', en: 'Laytime commencement', el: 'Έναρξη laytime', fr: 'Début des staries' }, locale)}
          value={input.startMode}
          options={[
            { value: 'nor_plus_notice', labelTr: pickLocaleText({ tr: 'NOR + süre', en: 'NOR + turn time', el: 'NOR + χρόνος', fr: 'NOR + préavis' }, locale) },
            { value: 'commencement', labelTr: pickLocaleText({ tr: 'İşlem başlangıcı', en: 'Ops commenced', el: 'Έναρξη εργασιών', fr: 'Début opérations' }, locale) },
          ]}
          onChange={(v) => patch({ startMode: v })}
        />
        {input.startMode === 'commencement' ? (
          <DateTimeField
            label={pickLocaleText({ tr: 'Yükleme/boşaltma başlangıcı', en: 'Loading/discharging commenced', el: 'Έναρξη φόρτωσης/εκφόρτωσης', fr: 'Début chargement/déchargement' }, locale)}
            value={commencement}
            onChange={setCommencement}
          />
        ) : null}
        <CheckField
          label={pickLocaleText(
            {
              tr: 'Gemi hâlâ işlemde ya da bekliyor (şu ana kadar say)',
              en: 'Vessel still working or waiting (count up to now)',
              el: 'Το πλοίο ακόμη σε εργασίες ή αναμονή (μέτρηση έως τώρα)',
              fr: 'Navire toujours en opérations ou en attente (compter jusqu’à maintenant)',
            },
            locale
          )}
          checked={ongoing}
          onChange={setOngoing}
          testId="laytime-ongoing"
        />
        {ongoing ? null : (
          <DateTimeField
            label={pickLocaleText({ tr: 'İşlem bitişi', en: 'Operations completed', el: 'Ολοκλήρωση εργασιών', fr: 'Fin des opérations' }, locale)}
            value={input.completionIso}
            onChange={(v) => patch({ completionIso: v })}
            testId="laytime-completion"
          />
        )}
      </Section>

      <Section title={t('ui.allowedLaytimeTitle')}>
        <Segmented<'rate' | 'fixed_hours'>
          label={pickLocaleText({ tr: 'Hesap yöntemi', en: 'Allowance basis', el: 'Μέθοδος υπολογισμού', fr: 'Mode de calcul' }, locale)}
          value={allowance.mode}
          options={[
            { value: 'rate', labelTr: pickLocaleText({ tr: 'Miktar ÷ oran', en: 'Quantity ÷ rate', el: 'Ποσότητα ÷ ρυθμός', fr: 'Quantité ÷ cadence' }, locale) },
            { value: 'fixed_hours', labelTr: pickLocaleText({ tr: 'Sabit saat', en: 'Fixed hours', el: 'Σταθερές ώρες', fr: 'Heures fixes' }, locale) },
          ]}
          onChange={setAllowanceMode}
        />
        {allowance.mode === 'rate' ? (
          <>
            <NumberField
              label={pickLocaleText({ tr: 'Miktar (MT)', en: 'Cargo quantity (MT)', el: 'Ποσότητα φορτίου (MT)', fr: 'Quantité cargaison (MT)' }, locale)}
              value={allowance.quantityMt}
              min={0}
              step={500}
              onChange={(v) => patch({ allowance: { ...allowance, quantityMt: v } })}
            />
            <NumberField
              label={pickLocaleText({ tr: 'Günlük yükleme/boşaltma oranı (MT/gün)', en: 'Daily load/discharge rate (MT/day)', el: 'Ημερήσιος ρυθμός (MT/ημ.)', fr: 'Cadence journalière (MT/jour)' }, locale)}
              value={allowance.ratePerDayMt}
              min={0}
              step={100}
              onChange={(v) => patch({ allowance: { ...allowance, ratePerDayMt: v } })}
            />
          </>
        ) : (
          <NumberField
            label={pickLocaleText({ tr: 'Sabit laytime (saat)', en: 'Fixed laytime (hours)', el: 'Σταθερό laytime (ώρες)', fr: 'Staries fixes (heures)' }, locale)}
            value={allowance.hours}
            min={0}
            step={1}
            onChange={(v) => patch({ allowance: { mode: 'fixed_hours', hours: v } })}
          />
        )}
      </Section>

      <Section title={t('ui.dayBasisRatesTitle')}>
        <Segmented<DayBasis>
          label={pickLocaleText({ tr: 'Gün esası', en: 'Day basis', el: 'Βάση ημέρας', fr: 'Base journalière' }, locale)}
          value={input.basis}
          options={[
            { value: 'SHINC', labelTr: 'SHINC' },
            { value: 'SHEX', labelTr: 'SHEX' },
          ]}
          onChange={(v) => patch({ basis: v })}
        />
        <Note>{t('ui.shincShexNote')}</Note>
        <TextField
          label={pickLocaleText({ tr: 'Tatil günleri (YYYY-AA-GG, virgülle)', en: 'Public holidays (YYYY-MM-DD, comma-separated)', el: 'Αργίες (YYYY-MM-DD, με κόμμα)', fr: 'Jours fériés (AAAA-MM-JJ, séparés par virgule)' }, locale)}
          value={holidayText}
          placeholder="2026-11-26"
          onChange={onHolidays}
          testId="laytime-holidays"
        />
        <CheckField
          label={pickLocaleText({ tr: 'WWD: kötü hava olayları sayılmaz', en: 'WWD: bad weather events excluded', el: 'WWD: εξαίρεση περιστατικών κακοκαιρίας', fr: 'WWD : intempéries exclues' }, locale)}
          checked={input.weatherWorking}
          onChange={(v) => patch({ weatherWorking: v })}
          testId="laytime-wwd"
        />
        <CheckField
          label="Once on demurrage, always on demurrage"
          checked={input.onceOnDemurrage}
          onChange={(v) => patch({ onceOnDemurrage: v })}
          testId="laytime-once"
        />
        <NumberField
          label={pickLocaleText({ tr: 'Demurrage günlük oranı ($/gün)', en: 'Demurrage daily rate ($/day)', el: 'Ημερήσιο demurrage ($/ημ.)', fr: 'Taux surestaries ($/jour)' }, locale)}
          value={input.demurrageRateUsdPerDay}
          min={0}
          step={500}
          onChange={(v) => patch({ demurrageRateUsdPerDay: v })}
        />
        <Segmented<DespatchMode>
          label="Despatch"
          value={input.despatchMode}
          options={[
            { value: 'none', labelTr: pickLocaleText({ tr: 'Yok', en: 'None', el: 'Καμία', fr: 'Aucun' }, locale) },
            { value: 'half', labelTr: pickLocaleText({ tr: 'Yarı oran', en: 'Half rate', el: 'Μισός ρυθμός', fr: 'Demi-taux' }, locale) },
            { value: 'custom', labelTr: pickLocaleText({ tr: 'Özel oran', en: 'Custom rate', el: 'Ειδικός ρυθμός', fr: 'Taux libre' }, locale) },
          ]}
          onChange={(v) => patch({ despatchMode: v })}
        />
        {input.despatchMode === 'custom' ? (
          <NumberField
            label={pickLocaleText({ tr: 'Despatch günlük oranı ($/gün)', en: 'Despatch daily rate ($/day)', el: 'Ημερήσιο despatch ($/ημ.)', fr: 'Taux despatch ($/jour)' }, locale)}
            value={input.despatchRateUsdPerDay ?? 0}
            min={0}
            step={500}
            onChange={(v) => patch({ despatchRateUsdPerDay: v })}
          />
        ) : null}
      </Section>

      <Section
        title={t('ui.sofEventsTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Düşülen süre, seçili esasa göre hesaplanır.',
            en: 'Excluded duration is computed according to the active charter basis.',
            el: 'Ο εξαιρούμενος χρόνος υπολογίζεται βάσει του επιλεγμένου καθεστώτος.',
            fr: 'La durée exclue est calculée selon le régime de charte sélectionné.',
          },
          locale
        )}
      >
        <DataTable<EventRow>
          testId="laytime-events"
          caption={pickLocaleText({ tr: 'Statement of Facts olayları', en: 'Statement of Facts events', el: 'Γεγονότα Statement of Facts', fr: 'Événements Statement of Facts' }, locale)}
          rows={result.eventRows}
          rowKey={(e) => e.id}
          rowProvenance={() => prov}
          rowEvidence={(e) => laytimeEventEvidence(result, e.id)}
          columns={[
            {
              key: 'event',
              headerTr: pickLocaleText({ tr: 'Olay', en: 'Event', el: 'Γεγονός', fr: 'Événement' }, locale),
              widthPct: 44,
              render: (e) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <strong>{e.labelTr}</strong>
                  <div className="cx-note">
                    {formatIsoLocalized(e.startIso, locale)} – {formatIsoLocalized(e.endIso, locale)} · {localizeEventKind(e.kind, locale)}
                  </div>
                </div>
              ),
            },
            {
              key: 'ex',
              headerTr: pickLocaleText({ tr: 'Düşülen', en: 'Excluded', el: 'Εξαιρέθηκε', fr: 'Exclu' }, locale),
              numeric: true,
              widthPct: 22,
              render: (e) => (
                <span className="cx-num" data-testid={`laytime-event-excluded-${e.id}`}>
                  {formatDurationLocalized(e.excludedMin, locale)}
                </span>
              ),
            },
            {
              key: 'effect',
              headerTr: pickLocaleText({ tr: 'Durum', en: 'Effect', el: 'Κατάσταση', fr: 'Effet' }, locale),
              widthPct: 20,
              render: (e) => <Pill tone={EFFECT_TONE[e.effect]}>{localizeEventEffect(e.effect, locale)}</Pill>,
            },
            {
              key: 'rm',
              headerTr: '',
              widthPct: 14,
              render: (e) => (
                <button
                  type="button"
                  className="cx-linkbtn"
                  aria-label={pickLocaleText(
                    {
                      tr: `${e.labelTr} olayını sil`,
                      en: `Delete event ${e.labelTr}`,
                      el: `Διαγραφή γεγονότος ${e.labelTr}`,
                      fr: `Supprimer l’événement ${e.labelTr}`,
                    },
                    locale
                  )}
                  onClick={() => removeEvent(e.id)}
                >
                  {t('ui.deleteBtn')}
                </button>
              ),
            },
          ]}
        />
        <TextField
          label={pickLocaleText({ tr: 'Yeni olay adı', en: 'New event label', el: 'Όνομα νέου γεγονότος', fr: 'Nom du nouvel événement' }, locale)}
          value={newLabel}
          onChange={setNewLabel}
          testId="laytime-new-label"
        />
        <SelectField
          label={pickLocaleText({ tr: 'Olay türü', en: 'Event type', el: 'Τύπος γεγονότος', fr: 'Type d’événement' }, locale)}
          value={newKind}
          options={kindOptions}
          onChange={(v) => setNewKind(v as EventKind)}
        />
        <DateTimeField
          label={pickLocaleText({ tr: 'Olay başlangıcı', en: 'Event start', el: 'Έναρξη γεγονότος', fr: 'Début événement' }, locale)}
          value={newStart}
          onChange={setNewStart}
          testId="laytime-new-start"
        />
        <DateTimeField
          label={pickLocaleText({ tr: 'Olay bitişi', en: 'Event end', el: 'Λήξη γεγονότος', fr: 'Fin événement' }, locale)}
          value={newEnd}
          onChange={setNewEnd}
          testId="laytime-new-end"
        />
        <div>
          <button type="button" className="cx-btn" disabled={!canAddEvent} onClick={addEvent} data-testid="laytime-add-event">
            {t('ui.addEventBtn')}
          </button>
        </div>
      </Section>

      <Section title={t('ui.timeBarTitle')}>
        <Note>
          <Pill tone="warn">{assumptionLabel}</Pill> {t('ui.timeBarNote')}
        </Note>
        <NumberField
          label={pickLocaleText({ tr: 'Talep süresi (son işlemden sonra gün)', en: 'Claim deadline (days post-completion)', el: 'Προθεσμία απαίτησης (ημέρες)', fr: 'Délai de réclamation (jours)' }, locale)}
          value={claim.deadlineDays}
          min={0}
          step={1}
          onChange={(v) => setClaim({ deadlineDays: v })}
        />
        <NumberField
          label={pickLocaleText({ tr: 'Uyarı eşiği (gün)', en: 'Warning threshold (days)', el: 'Όριο προειδοποίησης (ημέρες)', fr: 'Seuil d’alerte (jours)' }, locale)}
          value={claim.warnDays}
          min={0}
          step={1}
          onChange={(v) => setClaim({ warnDays: v })}
        />
        <DateTimeField
          label={pickLocaleText({ tr: 'Değerlendirme anı', en: 'Evaluation timestamp', el: 'Ώρα αξιολόγησης', fr: 'Date d’évaluation' }, locale)}
          value={claim.evaluationIso}
          onChange={(v) => setClaim({ evaluationIso: v })}
        />
        {timeBar ? (
          <div className="cx-stack-sm" data-testid="laytime-timebar" aria-live="polite">
            <Pill tone={timeBar.state === 'ok' ? 'ok' : timeBar.state === 'warning' ? 'warn' : 'risk'}>
              {timeBar.state === 'ok'
                ? pickLocaleText({ tr: 'Süre var', en: 'Within deadline', el: 'Εντός προθεσμίας', fr: 'Dans les délais' }, locale)
                : timeBar.state === 'warning'
                  ? pickLocaleText({ tr: 'Süre daralıyor', en: 'Deadline approaching', el: 'Λήγει σύντομα', fr: 'Échéance proche' }, locale)
                  : pickLocaleText({ tr: 'Süre doldu', en: 'Time-barred', el: 'Παραγεγραμμένο', fr: 'Forclos' }, locale)}
            </Pill>
            <span style={{ overflowWrap: 'anywhere' }}>
              {locale === 'tr'
                ? timeBar.messageTr
                : timeBar.state === 'expired'
                  ? pickLocaleText(
                      {
                        tr: timeBar.messageTr,
                        en: `Claim deadline expired on ${formatIsoLocalized(timeBar.deadlineIso, locale)} (${formatDurationLocalized(Math.abs(timeBar.remainingMin), locale)} overdue).`,
                        el: `Η προθεσμία έληξε στις ${formatIsoLocalized(timeBar.deadlineIso, locale)}.`,
                        fr: `Délai expiré le ${formatIsoLocalized(timeBar.deadlineIso, locale)}.`,
                      },
                      locale
                    )
                  : pickLocaleText(
                      {
                        tr: timeBar.messageTr,
                        en: `Claim deadline: ${formatIsoLocalized(timeBar.deadlineIso, locale)} (${formatDurationLocalized(timeBar.remainingMin, locale)} remaining).`,
                        el: `Προθεσμία απαίτησης: ${formatIsoLocalized(timeBar.deadlineIso, locale)} (απομένουν ${formatDurationLocalized(timeBar.remainingMin, locale)}).`,
                        fr: `Échéance réclamation : ${formatIsoLocalized(timeBar.deadlineIso, locale)} (${formatDurationLocalized(timeBar.remainingMin, locale)} restants).`,
                      },
                      locale
                    )}
            </span>
            <FreshnessBadge provenance={prov} evidence={timeBarEvidence} />
          </div>
        ) : null}
      </Section>

      <Section title={t('ui.resultInvoiceSummary')}>
        {!result.valid ? (
          <div role="alert" className="cx-note" data-testid="laytime-errors">
            {result.errors.map((e) => (
              <div key={e}>{e}</div>
            ))}
          </div>
        ) : (
          <>
            {live && live.result.valid ? (
              <div className="cx-note" data-testid="laytime-live-counter">
                {live.onDemurrage
                  ? pickLocaleText(
                      {
                        tr: `Şu ana kadar demuraj ${fmtUsd(live.result.demurrageAmountUsd)} (${formatDurationLocalized(live.result.demurrageMin, locale)}). Gemi beklerken her saat ${fmtUsd(live.usdPerHour)} ekleniyor.`,
                        en: `Demurrage so far ${fmtUsd(live.result.demurrageAmountUsd)} (${formatDurationLocalized(live.result.demurrageMin, locale)}). Each hour the vessel waits adds ${fmtUsd(live.usdPerHour)}.`,
                        el: `Επισταλία μέχρι τώρα ${fmtUsd(live.result.demurrageAmountUsd)} (${formatDurationLocalized(live.result.demurrageMin, locale)}). Κάθε ώρα αναμονής προσθέτει ${fmtUsd(live.usdPerHour)}.`,
                        fr: `Surestaries à ce jour ${fmtUsd(live.result.demurrageAmountUsd)} (${formatDurationLocalized(live.result.demurrageMin, locale)}). Chaque heure d’attente ajoute ${fmtUsd(live.usdPerHour)}.`,
                      },
                      locale
                    )
                  : pickLocaleText(
                      {
                        tr: `Laytime'ın bitmesine ${formatDurationLocalized(live.laytimeLeftMin, locale)} var. Sonra her saat ${fmtUsd(live.usdPerHour)} demuraj işler.`,
                        en: `${formatDurationLocalized(live.laytimeLeftMin, locale)} of laytime left. After that, demurrage runs at ${fmtUsd(live.usdPerHour)} an hour.`,
                        el: `Απομένει ${formatDurationLocalized(live.laytimeLeftMin, locale)} σταλίας. Μετά, η επισταλία τρέχει με ${fmtUsd(live.usdPerHour)} την ώρα.`,
                        fr: `Il reste ${formatDurationLocalized(live.laytimeLeftMin, locale)} de starie. Ensuite, les surestaries courent à ${fmtUsd(live.usdPerHour)} de l’heure.`,
                      },
                      locale
                    )}
              </div>
            ) : null}
            <div aria-live="polite" data-testid="laytime-result">
              <Kpis
                items={[
                  { labelTr: 'Demurrage', value: fmtUsd(result.demurrageAmountUsd), sub: formatDurationLocalized(result.demurrageMin, locale) },
                  { labelTr: 'Despatch', value: fmtUsd(result.despatchAmountUsd), sub: formatDurationLocalized(result.savedMin, locale) },
                  {
                    labelTr: pickLocaleText({ tr: 'Net tutar', en: 'Net amount', el: 'Καθαρό ποσό', fr: 'Montant net' }, locale),
                    value: fmtUsd(result.netUsd),
                    sub:
                      result.netUsd >= 0
                        ? pickLocaleText({ tr: 'Çarterer → armatör', en: 'Charterer → Owner', el: 'Ναυλωτής → Πλοιοκτήτης', fr: 'Affréteur → Armateur' }, locale)
                        : pickLocaleText({ tr: 'Armatör → çarterer', en: 'Owner → Charterer', el: 'Πλοιοκτήτης → Ναυλωτής', fr: 'Armateur → Affréteur' }, locale),
                  },
                ]}
              />
              <FreshnessBadge provenance={prov} evidence={laytimeLineEvidence(result, 'net')} />
            </div>
            <DataTable<InvoiceLine>
              testId="laytime-invoice"
              caption={pickLocaleText({ tr: 'Fatura özeti', en: 'Statement summary', el: 'Σύνοψη λογαριασμού', fr: 'Résumé du décompte' }, locale)}
              rows={result.lines}
              rowKey={(l) => l.id}
              rowProvenance={() => prov}
              rowEvidence={(l) => laytimeLineEvidence(result, l.id)}
              columns={[
                {
                  key: 'item',
                  headerTr: pickLocaleText({ tr: 'Kalem', en: 'Item', el: 'Κατηγορία', fr: 'Poste' }, locale),
                  widthPct: 28,
                  render: (l) => <strong data-testid={`laytime-line-${l.id}`}>{localizeInvoiceLineLabel(l.id, l.labelTr, locale)}</strong>,
                },
                {
                  key: 'dur',
                  headerTr: pickLocaleText({ tr: 'Süre', en: 'Duration', el: 'Διάρκεια', fr: 'Durée' }, locale),
                  numeric: true,
                  widthPct: 34,
                  render: (l) =>
                    l.durationMin === null ? (
                      '—'
                    ) : (
                      <span className="cx-num" data-testid={`laytime-dur-${l.id}`}>
                        {formatDurationLocalized(l.durationMin, locale)}
                        <div className="cx-note">{fmtDaysFromMin(l.durationMin)} {t('ui.daysLowerUnit')}</div>
                      </span>
                    ),
                },
                {
                  key: 'rate',
                  headerTr: pickLocaleText({ tr: 'Oran', en: 'Rate', el: 'Ρυθμός', fr: 'Taux' }, locale),
                  numeric: true,
                  widthPct: 18,
                  render: (l) => (l.rateUsdPerDay === null ? '—' : <span className="cx-num">{fmtUsd(l.rateUsdPerDay)}{t('ui.perDaySlash')}</span>),
                },
                {
                  key: 'amount',
                  headerTr: pickLocaleText({ tr: 'Tutar', en: 'Amount', el: 'Ποσό', fr: 'Montant' }, locale),
                  numeric: true,
                  widthPct: 20,
                  render: (l) =>
                    l.amountUsd === null ? (
                      '—'
                    ) : (
                      <span className="cx-num" data-testid={`laytime-amount-${l.id}`}>
                        {fmtUsd(l.amountUsd)}
                      </span>
                    ),
                },
              ]}
            />
            {result.expiryIso ? (
              <Note>{t('ui.laytimeExpiredLabel')} {formatIsoLocalized(result.expiryIso, locale)}</Note>
            ) : (
              <Note>{t('ui.laytimeDespatchNote')}</Note>
            )}
            {result.warnings.map((w) => (
              <Note key={w}>{w}</Note>
            ))}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="cx-btn" onClick={() => void savePdf('download')} data-testid="laytime-pdf-download">
                {t('ui.downloadPdfLower')}
              </button>
              <button type="button" className="cx-btn" onClick={() => void savePdf('open')} data-testid="laytime-pdf-print">
                {t('ui.printBtn')}
              </button>
            </div>
            {pdfMsg ? (
              <div role="status" className="cx-note" data-testid="laytime-pdf-msg">
                {pdfMsg}
              </div>
            ) : null}
          </>
        )}
        <Note>{disclaimerText}</Note>
      </Section>

      <Section
        title={t('ui.genconReversibleTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'NOR ≤ 12:00 → 13:00 / NOR > 12:00 → ertesi iş günü 06:00 kuralı ve yükleme + tahliye ortak havuzu',
            en: 'NOR ≤ 12:00 → 13:00 / NOR > 12:00 → next working day 06:00 rule & combined load + discharge pool',
            el: 'Κανόνας NOR ≤ 12:00 → 13:00 / NOR > 12:00 → επόμενη εργάσιμη 06:00 και κοινό ταμείο φόρτωσης + εκφόρτωσης',
            fr: 'Règle NOR ≤ 12:00 → 13:00 / NOR > 12:00 → lendemain ouvré 06:00 et cumul chargement + déchargement',
          },
          locale
        )}
      >
        <SelectField
          label={pickLocaleText(
            {
              tr: 'İstisna rejimi (UU: çalışılırsa sayılır · EIU: çalışılsa da sayılmaz)',
              en: 'Exception terms (UU: unless used · EIU: even if used)',
              el: 'Καθεστώς εξαιρέσεων (UU: εάν χρησιμοποιηθεί · EIU: ακόμη και αν χρησιμοποιηθεί)',
              fr: 'Régime d’exceptions (UU : sauf si utilisé · EIU : même si utilisé)',
            },
            locale
          )}
          value={genconTerms}
          options={[
            {
              value: 'SHINC',
              labelTr: pickLocaleText(
                { tr: 'SHINC — Pazar ve tatil dahil', en: 'SHINC — Sundays & holidays included', el: 'SHINC — Κυριακές & αργίες εντός', fr: 'SHINC — Dimanches et jours fériés inclus' },
                locale
              ),
            },
            {
              value: 'SHEX_UU',
              labelTr: pickLocaleText(
                { tr: 'SHEX UU — Hafta sonu hariç, çalışılırsa sayılır', en: 'SHEX UU — Sundays/holidays excluded unless used', el: 'SHEX UU — Εκτός Κυριακών/αργιών εκτός αν εργαστούν', fr: 'SHEX UU — Hors dimanches/fériés sauf si utilisés' },
                locale
              ),
            },
            {
              value: 'SHEX_EIU',
              labelTr: pickLocaleText(
                { tr: 'SHEX EIU — Hafta sonu hariç, çalışılsa bile sayılmaz', en: 'SHEX EIU — Sundays/holidays excluded even if used', el: 'SHEX EIU — Εκτός Κυριακών/αργιών ακόμη και αν εργαστούν', fr: 'SHEX EIU — Hors dimanches/fériés même si utilisés' },
                locale
              ),
            },
            {
              value: 'FHEX_UU',
              labelTr: pickLocaleText(
                { tr: 'FHEX UU — Cuma hariç, çalışılırsa sayılır', en: 'FHEX UU — Fridays/holidays excluded unless used', el: 'FHEX UU — Εκτός Παρασκευών/αργιών εκτός αν εργαστούν', fr: 'FHEX UU — Hors vendredis/fériés sauf si utilisés' },
                locale
              ),
            },
            {
              value: 'FHEX_EIU',
              labelTr: pickLocaleText(
                { tr: 'FHEX EIU — Cuma hariç, çalışılsa bile sayılmaz', en: 'FHEX EIU — Fridays/holidays excluded even if used', el: 'FHEX EIU — Εκτός Παρασκευών/αργιών ακόμη και αν εργαστούν', fr: 'FHEX EIU — Hors vendredis/fériés même si utilisés' },
                locale
              ),
            },
          ]}
          onChange={(v) => setGenconTerms(v as LaytimeTerms)}
        />
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText(
              { tr: 'Tahliye limanı izinli süre (saat — tersinir havuz)', en: 'Discharge port allowed hours (reversible pool)', el: 'Επιτρεπόμενες ώρες εκφόρτωσης (reversible)', fr: 'Heures allouées déchargement (réversible)' },
              locale
            )}
            value={dischargeAllowedHours}
            min={1}
            max={2400}
            step={1}
            onChange={setDischargeAllowedHours}
          />
          <NumberField
            label={pickLocaleText(
              { tr: 'Tahliye limanı kullanılan süre (saat — tersinir havuz)', en: 'Discharge port used hours (reversible pool)', el: 'Ώρες χρήσης εκφόρτωσης (reversible)', fr: 'Heures utilisées déchargement (réversible)' },
              locale
            )}
            value={dischargeUsedHours}
            min={0}
            max={2400}
            step={1}
            onChange={setDischargeUsedHours}
          />
        </div>
        {genconAnalysis.ok ? (
          <>
            <Kpis
              items={[
                {
                  labelTr: pickLocaleText({ tr: 'GENCON 94 laytime başlangıcı', en: 'GENCON 94 laytime commenced', el: 'Έναρξη laytime GENCON 94', fr: 'Début staries GENCON 94' }, locale),
                  value: formatIsoLocalized(genconAnalysis.loadRes.laytimeCommenced, locale),
                  sub: `${pickLocaleText({ tr: 'Kullanılan', en: 'Used', el: 'Σε χρήση', fr: 'Utilisé' }, locale)}: ${genconAnalysis.loadRes.formatted.used}`,
                },
                {
                  labelTr: pickLocaleText({ tr: 'GENCON 94 net tutar', en: 'GENCON 94 net amount', el: 'Καθαρό ποσό GENCON 94', fr: 'Montant net GENCON 94' }, locale),
                  value: fmtUsd(genconAnalysis.loadRes.netAmountDueToOwner),
                  sub: genconAnalysis.loadRes.onDemurrage
                    ? pickLocaleText({ tr: 'Sürastarya oluştu', en: 'On demurrage', el: 'Εντός επισταλίας', fr: 'En surestaries' }, locale)
                    : pickLocaleText({ tr: 'Despatch / süre içinde', en: 'Despatch / within laytime', el: 'Εντός laytime / despatch', fr: 'Despatch / dans les staries' }, locale),
                },
                {
                  labelTr: pickLocaleText({ tr: 'Tersinir (Reversible) net bakiye', en: 'Reversible pool net balance', el: 'Καθαρό υπόλοιπο Reversible', fr: 'Solde net réversible' }, locale),
                  value: fmtUsd(
                    genconAnalysis.reversible.demurrageAmount - genconAnalysis.reversible.despatchAmount
                  ),
                  sub: `${pickLocaleText({ tr: 'Havuz sürastarya', en: 'Pool demurrage', el: 'Επισταλία δεξαμενής', fr: 'Surestaries cumulées' }, locale)}: ${formatDurationLocalized(genconAnalysis.reversible.demurrageMinutes, locale)}`,
                },
              ]}
            />
            <FreshnessBadge
              provenance={prov}
              evidence={{
                titleTr: pickLocaleText(
                  {
                    tr: 'GENCON 1994 Kl. 6(c) ve tersinir (reversible) laytime hesabı',
                    en: 'GENCON 1994 Cl. 6(c) & reversible laytime calculation',
                    el: 'GENCON 1994 Ρήτρα 6(c) & υπολογισμός reversible laytime',
                    fr: 'GENCON 1994 Cl. 6(c) et calcul staries réversibles',
                  },
                  locale
                ),
                formulaTr: pickLocaleText(
                  {
                    tr: 'Tersinir sürastarya = max(0, Σ kullanılan − Σ izin verilen) × (Günlük oran / 1440)',
                    en: 'Reversible demurrage = max(0, Σ used − Σ allowed) × (Daily rate / 1440)',
                    el: 'Reversible demurrage = max(0, Σ σε χρήση − Σ επιτρεπόμενο) × (Ημερήσιο / 1440)',
                    fr: 'Surestaries réversibles = max(0, Σ utilisé − Σ alloué) × (Taux jour / 1440)',
                  },
                  locale
                ),
                inputs: [
                  {
                    labelTr: pickLocaleText({ tr: 'İstisna kuralı', en: 'Exception terms', el: 'Κανόνας εξαίρεσης', fr: 'Clause d’exception' }, locale),
                    value: genconTerms,
                  },
                  {
                    labelTr: pickLocaleText({ tr: 'GENCON başlangıç', en: 'GENCON commenced', el: 'Έναρξη GENCON', fr: 'Début GENCON' }, locale),
                    value: genconAnalysis.loadRes.laytimeCommenced,
                  },
                  {
                    labelTr: pickLocaleText({ tr: 'Tahliye izinli / kullanılan', en: 'Discharge allowed / used', el: 'Εκφόρτωση επιτρεπ. / χρήση', fr: 'Déchargement alloué / utilisé' }, locale),
                    value: `${dischargeAllowedHours}${hrShort} / ${dischargeUsedHours}${hrShort}`,
                  },
                ],
                resultLabelTr: pickLocaleText({ tr: 'Tersinir net tutar', en: 'Reversible net balance', el: 'Καθαρό ποσό reversible', fr: 'Solde net réversible' }, locale),
                resultValue: fmtUsd(
                  genconAnalysis.reversible.demurrageAmount - genconAnalysis.reversible.despatchAmount
                ),
                basisTr: disclaimerText,
              }}
            />
          </>
        ) : (
          <Note>{genconAnalysis.errorTr}</Note>
        )}
      </Section>
    </ScreenRoot>
  );
};

export const LaytimeDemurrageDesk: React.FC = () => <LaytimeDeskView />;
