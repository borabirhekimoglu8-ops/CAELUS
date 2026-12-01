import React, { useId, useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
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
  type LaytimeInput,
  type LaytimeStartMode,
  type SofEvent,
} from '../../engines/laytime/laytime';
import { LAYTIME_DEFAULT_SCENARIO } from '../../engines/laytime/scenario';
import {
  laytimeEventEvidence,
  laytimeLineEvidence,
  laytimeTimeBarEvidence,
} from '../../engines/laytime/evidence';
import { buildLaytimeInvoicePdf } from '../../engines/laytime/invoicePdf';

const SOURCE_TR = `Laytime hesabı — ${LAYTIME_ASSUMPTION_TR}`;
const RELIABILITY = 60;

const EFFECT_TONE: Record<EventEffect, 'ok' | 'warn' | 'risk' | 'neutral'> = {
  counts: 'ok',
  excluded: 'warn',
  partial: 'warn',
  outside: 'neutral',
};

const KIND_OPTIONS: readonly { value: EventKind; labelTr: string }[] = [
  { value: 'working', labelTr: EVENT_KIND_LABEL_TR.working },
  { value: 'bad_weather', labelTr: EVENT_KIND_LABEL_TR.bad_weather },
  { value: 'excluded', labelTr: EVENT_KIND_LABEL_TR.excluded },
];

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
  /** Test için: PDF yazı tipi yükleyici. */
  fontLoader?: FontLoader;
}

export const LaytimeDeskView: React.FC<LaytimeDeskProps> = ({ fontLoader }) => {
  const ctx = useCaelus();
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

  const patch = (p: Partial<LaytimeInput>) => setInput((prev) => ({ ...prev, ...p }));

  const effective: LaytimeInput = useMemo(
    () => ({
      ...input,
      commencementIso: input.startMode === 'commencement' ? commencement : undefined,
    }),
    [input, commencement]
  );
  const result = useMemo(() => computeLaytime(effective), [effective]);

  const prov: Provenance = modelProvenance(SOURCE_TR, now, RELIABILITY);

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
        a.download = 'laytime-demurrage-hesabi.pdf';
        document.body.appendChild(a);
        a.click();
        a.remove();
      } else {
        window.open(url, '_blank', 'noopener');
      }
      setTimeout(() => URL.revokeObjectURL(url), 15000);
      setPdfMsg(mode === 'download' ? 'PDF hazırlandı ve indirildi.' : 'PDF yeni sekmede açıldı; oradan yazdırabilirsiniz.');
    } catch (e) {
      setPdfMsg(`PDF oluşturulamadı: ${e instanceof Error ? e.message : 'bilinmeyen hata'}`);
    }
  };

  const claim = input.claim ?? { deadlineDays: 90, warnDays: 14, evaluationIso: nowIso };
  const setClaim = (p: Partial<typeof claim>) => patch({ claim: { ...claim, ...p } });

  const timeBar = result.timeBar;
  const timeBarEvidence = laytimeTimeBarEvidence(result);

  return (
    <ScreenRoot testId="screen-laytime">
      <Section
        title="Laytime ve Demurrage Masası"
        subtitle="Voyage charter: NOR → laytime → demurrage / despatch. Girdileri değiştirin, hesap anında yenilenir."
      >
        <Note>
          <Pill tone="warn">{LAYTIME_ASSUMPTION_TR}</Pill> Miktar, yükleme oranı, günlük demurrage, tatiller ve olay
          saatleri örnek girdidir; gerçek bir seferden alınmamıştır.
        </Note>
        <Note>{LAYTIME_DISCLAIMER_TR}</Note>
      </Section>

      <Section title="Zamanlar" subtitle="Saatler zaman dilimsiz yerel saattir.">
        <DateTimeField
          label="NOR verildiği an"
          value={input.norIso}
          onChange={(v) => patch({ norIso: v })}
          testId="laytime-nor"
        />
        <NumberField
          label="Kabul / bildirim süresi (saat)"
          value={input.noticeHours}
          min={0}
          step={0.5}
          onChange={(v) => patch({ noticeHours: v })}
        />
        <Segmented<LaytimeStartMode>
          label="Laytime başlangıcı"
          value={input.startMode}
          options={[
            { value: 'nor_plus_notice', labelTr: 'NOR + süre' },
            { value: 'commencement', labelTr: 'İşlem başlangıcı' },
          ]}
          onChange={(v) => patch({ startMode: v })}
        />
        {input.startMode === 'commencement' ? (
          <DateTimeField
            label="Yükleme/boşaltma başlangıcı"
            value={commencement}
            onChange={setCommencement}
          />
        ) : null}
        <DateTimeField
          label="İşlem bitişi"
          value={input.completionIso}
          onChange={(v) => patch({ completionIso: v })}
          testId="laytime-completion"
        />
      </Section>

      <Section title="İzin verilen laytime">
        <Segmented<'rate' | 'fixed_hours'>
          label="Hesap yöntemi"
          value={allowance.mode}
          options={[
            { value: 'rate', labelTr: 'Miktar ÷ oran' },
            { value: 'fixed_hours', labelTr: 'Sabit saat' },
          ]}
          onChange={setAllowanceMode}
        />
        {allowance.mode === 'rate' ? (
          <>
            <NumberField
              label="Miktar (MT)"
              value={allowance.quantityMt}
              min={0}
              step={500}
              onChange={(v) => patch({ allowance: { ...allowance, quantityMt: v } })}
            />
            <NumberField
              label="Günlük yükleme/boşaltma oranı (MT/gün)"
              value={allowance.ratePerDayMt}
              min={0}
              step={100}
              onChange={(v) => patch({ allowance: { ...allowance, ratePerDayMt: v } })}
            />
          </>
        ) : (
          <NumberField
            label="Sabit laytime (saat)"
            value={allowance.hours}
            min={0}
            step={1}
            onChange={(v) => patch({ allowance: { mode: 'fixed_hours', hours: v } })}
          />
        )}
      </Section>

      <Section title="Gün esası ve oranlar">
        <Segmented<DayBasis>
          label="Gün esası"
          value={input.basis}
          options={[
            { value: 'SHINC', labelTr: 'SHINC' },
            { value: 'SHEX', labelTr: 'SHEX' },
          ]}
          onChange={(v) => patch({ basis: v })}
        />
        <Note>SHINC: Pazar ve tatil dahil sayılır. SHEX: Pazar ve aşağıda girilen tatiller sayılmaz.</Note>
        <TextField
          label="Tatil günleri (YYYY-AA-GG, virgülle)"
          value={holidayText}
          placeholder="2026-11-26"
          onChange={onHolidays}
          testId="laytime-holidays"
        />
        <CheckField
          label="WWD: kötü hava olayları sayılmaz"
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
          label="Demurrage günlük oranı ($/gün)"
          value={input.demurrageRateUsdPerDay}
          min={0}
          step={500}
          onChange={(v) => patch({ demurrageRateUsdPerDay: v })}
        />
        <Segmented<DespatchMode>
          label="Despatch"
          value={input.despatchMode}
          options={[
            { value: 'none', labelTr: 'Yok' },
            { value: 'half', labelTr: 'Yarı oran' },
            { value: 'custom', labelTr: 'Özel oran' },
          ]}
          onChange={(v) => patch({ despatchMode: v })}
        />
        {input.despatchMode === 'custom' ? (
          <NumberField
            label="Despatch günlük oranı ($/gün)"
            value={input.despatchRateUsdPerDay ?? 0}
            min={0}
            step={500}
            onChange={(v) => patch({ despatchRateUsdPerDay: v })}
          />
        ) : null}
      </Section>

      <Section title="Statement of Facts olayları" subtitle="Düşülen süre, seçili esasa göre hesaplanır.">
        <DataTable<EventRow>
          testId="laytime-events"
          caption="Statement of Facts olayları"
          rows={result.eventRows}
          rowKey={(e) => e.id}
          rowProvenance={() => prov}
          rowEvidence={(e) => laytimeEventEvidence(result, e.id)}
          columns={[
            {
              key: 'event',
              headerTr: 'Olay',
              widthPct: 44,
              render: (e) => (
                <div style={{ overflowWrap: 'anywhere' }}>
                  <strong>{e.labelTr}</strong>
                  <div className="cx-note">
                    {formatIsoTr(e.startIso)} – {formatIsoTr(e.endIso)} · {EVENT_KIND_LABEL_TR[e.kind]}
                  </div>
                </div>
              ),
            },
            {
              key: 'ex',
              headerTr: 'Düşülen',
              numeric: true,
              widthPct: 22,
              render: (e) => (
                <span className="cx-num" data-testid={`laytime-event-excluded-${e.id}`}>
                  {formatDuration(e.excludedMin)}
                </span>
              ),
            },
            {
              key: 'effect',
              headerTr: 'Durum',
              widthPct: 20,
              render: (e) => <Pill tone={EFFECT_TONE[e.effect]}>{EVENT_EFFECT_LABEL_TR[e.effect]}</Pill>,
            },
            {
              key: 'rm',
              headerTr: '',
              widthPct: 14,
              render: (e) => (
                <button
                  type="button"
                  className="cx-linkbtn"
                  aria-label={`${e.labelTr} olayını sil`}
                  onClick={() => removeEvent(e.id)}
                >
                  Sil
                </button>
              ),
            },
          ]}
        />
        <TextField label="Yeni olay adı" value={newLabel} onChange={setNewLabel} testId="laytime-new-label" />
        <SelectField
          label="Olay türü"
          value={newKind}
          options={KIND_OPTIONS}
          onChange={(v) => setNewKind(v as EventKind)}
        />
        <DateTimeField label="Olay başlangıcı" value={newStart} onChange={setNewStart} testId="laytime-new-start" />
        <DateTimeField label="Olay bitişi" value={newEnd} onChange={setNewEnd} testId="laytime-new-end" />
        <div>
          <button type="button" className="cx-btn" disabled={!canAddEvent} onClick={addEvent} data-testid="laytime-add-event">
            Olay ekle
          </button>
        </div>
      </Section>

      <Section title="Talep süresi (zaman aşımı)">
        <Note>
          <Pill tone="warn">{LAYTIME_ASSUMPTION_TR}</Pill> Talep süresi charter-party hükmüne göre değişir; son işlemden
          sonraki gün sayısı olarak girin.
        </Note>
        <NumberField
          label="Talep süresi (son işlemden sonra gün)"
          value={claim.deadlineDays}
          min={0}
          step={1}
          onChange={(v) => setClaim({ deadlineDays: v })}
        />
        <NumberField
          label="Uyarı eşiği (gün)"
          value={claim.warnDays}
          min={0}
          step={1}
          onChange={(v) => setClaim({ warnDays: v })}
        />
        <DateTimeField
          label="Değerlendirme anı"
          value={claim.evaluationIso}
          onChange={(v) => setClaim({ evaluationIso: v })}
        />
        {timeBar ? (
          <div className="cx-stack-sm" data-testid="laytime-timebar" aria-live="polite">
            <Pill tone={timeBar.state === 'ok' ? 'ok' : timeBar.state === 'warning' ? 'warn' : 'risk'}>
              {timeBar.state === 'ok' ? 'Süre var' : timeBar.state === 'warning' ? 'Süre daralıyor' : 'Süre doldu'}
            </Pill>
            <span style={{ overflowWrap: 'anywhere' }}>{timeBar.messageTr}</span>
            <FreshnessBadge provenance={prov} evidence={timeBarEvidence} />
          </div>
        ) : null}
      </Section>

      <Section title="Sonuç ve fatura özeti">
        {!result.valid ? (
          <div role="alert" className="cx-note" data-testid="laytime-errors">
            {result.errors.map((e) => (
              <div key={e}>{e}</div>
            ))}
          </div>
        ) : (
          <>
            <div aria-live="polite" data-testid="laytime-result">
              <Kpis
                items={[
                  { labelTr: 'Demurrage', value: fmtUsd(result.demurrageAmountUsd), sub: formatDuration(result.demurrageMin) },
                  { labelTr: 'Despatch', value: fmtUsd(result.despatchAmountUsd), sub: formatDuration(result.savedMin) },
                  { labelTr: 'Net tutar', value: fmtUsd(result.netUsd), sub: result.netUsd >= 0 ? 'Çarterer → armatör' : 'Armatör → çarterer' },
                ]}
              />
              <FreshnessBadge provenance={prov} evidence={laytimeLineEvidence(result, 'net')} />
            </div>
            <DataTable<InvoiceLine>
              testId="laytime-invoice"
              caption="Fatura özeti"
              rows={result.lines}
              rowKey={(l) => l.id}
              rowProvenance={() => prov}
              rowEvidence={(l) => laytimeLineEvidence(result, l.id)}
              columns={[
                {
                  key: 'item',
                  headerTr: 'Kalem',
                  widthPct: 28,
                  render: (l) => <strong data-testid={`laytime-line-${l.id}`}>{l.labelTr}</strong>,
                },
                {
                  key: 'dur',
                  headerTr: 'Süre',
                  numeric: true,
                  widthPct: 34,
                  render: (l) =>
                    l.durationMin === null ? (
                      '—'
                    ) : (
                      <span className="cx-num" data-testid={`laytime-dur-${l.id}`}>
                        {formatDuration(l.durationMin)}
                        <div className="cx-note">{fmtDaysFromMin(l.durationMin)} gün</div>
                      </span>
                    ),
                },
                {
                  key: 'rate',
                  headerTr: 'Oran',
                  numeric: true,
                  widthPct: 18,
                  render: (l) => (l.rateUsdPerDay === null ? '—' : <span className="cx-num">{fmtUsd(l.rateUsdPerDay)}/gün</span>),
                },
                {
                  key: 'amount',
                  headerTr: 'Tutar',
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
              <Note>Laytime bitişi (demurrage başlangıcı): {formatIsoTr(result.expiryIso)}</Note>
            ) : (
              <Note>Laytime bitmedi; kullanılmayan süre despatch temelidir.</Note>
            )}
            {result.warnings.map((w) => (
              <Note key={w}>{w}</Note>
            ))}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
              <button type="button" className="cx-btn" onClick={() => void savePdf('download')} data-testid="laytime-pdf-download">
                PDF indir
              </button>
              <button type="button" className="cx-btn" onClick={() => void savePdf('open')} data-testid="laytime-pdf-print">
                Yazdır
              </button>
            </div>
            {pdfMsg ? (
              <div role="status" className="cx-note" data-testid="laytime-pdf-msg">
                {pdfMsg}
              </div>
            ) : null}
          </>
        )}
        <Note>{LAYTIME_DISCLAIMER_TR}</Note>
      </Section>
    </ScreenRoot>
  );
};

export const LaytimeDemurrageDesk: React.FC = () => <LaytimeDeskView />;
