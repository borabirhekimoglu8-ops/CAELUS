import React, { useState } from 'react';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { Kpis, Note, Pill, Section } from '../../ui/primitives';
import {
  INSURANCE_MODEL_VERSION,
  scoreInsuranceRisk,
  type CasualtyKind,
  type CasualtySeverity,
  type InsuranceRiskInput,
  type InsuranceScoreResult,
  type VesselClass,
} from '../../domain/compliance/insurance-actuarial';

/**
 * P&I / Hull risk ön elemesi. Bütün girdiler kullanıcıdan gelir (yaş ve GT seçili gemiden önerilir);
 * eksik alan varken puan hesaplanmaz. Sonuç prim değildir; ağırlıklar hasar verisiyle kalibre
 * edilmemiş uzman varsayımıdır ve ekranda böyle yazılır.
 */

type YesNo = '' | 'yes' | 'no';

interface RiskForm {
  type: '' | VesselClass;
  yearBuilt: string;
  grossTonnage: string;
  classIacs: YesNo;
  flag: '' | 'white' | 'grey' | 'black' | 'unknown';
  pscInspections: string;
  pscDetentions: string;
  pscDeficiencies: string;
  tradingArea: '' | 'sheltered' | 'coastal' | 'regional' | 'ocean';
  warRisk: YesNo;
  stcwPct: string;
  ismNc: string;
}

interface CasualtyRow {
  kind: CasualtyKind;
  severity: CasualtySeverity;
}

const NUMERIC: ReadonlyArray<keyof RiskForm> = [
  'yearBuilt',
  'grossTonnage',
  'pscInspections',
  'pscDetentions',
  'pscDeficiencies',
  'stcwPct',
  'ismNc',
];

const isNonNegNumber = (s: string) => s.trim() !== '' && Number.isFinite(Number(s)) && Number(s) >= 0;

export const PiRiskSection: React.FC = () => {
  const { locale } = useI18n();
  const ctx = useBaseCaelus();
  const year = ctx.now().getUTCFullYear();
  const t2 = (tr: string, en: string) => pickLocaleText({ tr, en }, locale);

  const v = ctx.vessel;
  const [form, setForm] = useState<RiskForm>({
    type: '',
    yearBuilt: v && v.hasVerifiedParticulars && v.yearBuilt > 0 ? String(v.yearBuilt) : '',
    grossTonnage: v && v.hasVerifiedParticulars && v.grossTonnage > 0 ? String(v.grossTonnage) : '',
    classIacs: '',
    flag: '',
    pscInspections: '',
    pscDetentions: '',
    pscDeficiencies: '',
    tradingArea: '',
    warRisk: '',
    stcwPct: '',
    ismNc: '',
  });
  const [casualties, setCasualties] = useState<CasualtyRow[]>([]);
  const [result, setResult] = useState<InsuranceScoreResult | null>(null);

  const missing = (Object.keys(form) as (keyof RiskForm)[]).filter((k) =>
    NUMERIC.includes(k) ? !isNonNegNumber(form[k]) : form[k] === ''
  );
  const set = <K extends keyof RiskForm>(k: K, value: RiskForm[K]) => {
    setForm((f) => ({ ...f, [k]: value }));
    setResult(null);
  };

  const compute = () => {
    if (missing.length > 0 || form.type === '' || form.flag === '' || form.tradingArea === '') return;
    const input: InsuranceRiskInput = {
      asOfYear: year,
      vessel: {
        name: v?.name ?? '—',
        imo: v?.imo,
        type: form.type,
        yearBuilt: Number(form.yearBuilt),
        grossTonnage: Number(form.grossTonnage),
        classSocietyIacsMember: form.classIacs === 'yes',
        flagPerformance: form.flag,
      },
      history: {
        pscInspections36m: Number(form.pscInspections),
        pscDetentions36m: Number(form.pscDetentions),
        pscDeficiencies36m: Number(form.pscDeficiencies),
        casualties5y: casualties,
      },
      operations: {
        tradingArea: form.tradingArea,
        warRiskAreaExposure: form.warRisk === 'yes',
        crewStcwCompliancePct: Number(form.stcwPct),
        ismMajorNonConformities12m: Number(form.ismNc),
      },
    };
    setResult(scoreInsuranceRisk(input));
  };

  const select = <K extends keyof RiskForm>(k: K, label: string, options: ReadonlyArray<{ value: string; label: string }>) => (
    <div className="cx-field" key={k}>
      <label className="cx-label" htmlFor={`pi-risk-${k}`}>
        {label}
      </label>
      <select id={`pi-risk-${k}`} data-testid={`pi-risk-${k}`} value={form[k]} onChange={(e) => set(k, e.target.value as RiskForm[K])}>
        <option value="">{t2('Seç', 'Choose')}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  const num = <K extends keyof RiskForm>(k: K, label: string) => (
    <div className="cx-field" key={k}>
      <label className="cx-label" htmlFor={`pi-risk-${k}`}>
        {label}
      </label>
      <input
        id={`pi-risk-${k}`}
        data-testid={`pi-risk-${k}`}
        type="number"
        min={0}
        value={form[k]}
        onChange={(e) => set(k, e.target.value as RiskForm[K])}
      />
    </div>
  );

  const yesNo = [
    { value: 'yes', label: t2('Evet', 'Yes') },
    { value: 'no', label: t2('Hayır', 'No') },
  ];
  const kindOptions: ReadonlyArray<{ value: CasualtyKind; label: string }> = [
    { value: 'collision', label: t2('Çatışma', 'Collision') },
    { value: 'grounding', label: t2('Karaya oturma', 'Grounding') },
    { value: 'fire', label: t2('Yangın', 'Fire') },
    { value: 'machinery', label: t2('Makine arızası', 'Machinery') },
    { value: 'pollution', label: t2('Kirlilik', 'Pollution') },
    { value: 'personal_injury', label: t2('Yaralanma', 'Personal injury') },
    { value: 'cargo', label: t2('Yük hasarı', 'Cargo') },
  ];
  const sevOptions: ReadonlyArray<{ value: CasualtySeverity; label: string }> = [
    { value: 'minor', label: t2('Hafif', 'Minor') },
    { value: 'serious', label: t2('Ciddi', 'Serious') },
    { value: 'very_serious', label: t2('Çok ciddi', 'Very serious') },
  ];

  return (
    <Section
      title={t2('P&I risk ön elemesi', 'P&I risk pre-screen')}
      subtitle={t2(
        'Prim değildir: brokere gitmeden önce dosyanın hangi faktörlerden zayıf göründüğünü gösterir.',
        'Not a premium: shows which factors make the file look weak before you go to the broker.'
      )}
    >
      <div className="cx-row" style={{ gap: 12, flexWrap: 'wrap' }} data-testid="pi-risk-form">
        {select('type', t2('Gemi tipi', 'Ship type'), [
          { value: 'passenger', label: t2('Yolcu', 'Passenger') },
          { value: 'ro_pax', label: 'Ro-Pax' },
          { value: 'hsc', label: t2('Yüksek süratli tekne', 'High-speed craft') },
          { value: 'tanker', label: t2('Tanker', 'Tanker') },
          { value: 'bulk', label: t2('Dökme yük', 'Bulk') },
          { value: 'container', label: t2('Konteyner', 'Container') },
          { value: 'general', label: t2('Genel yük', 'General cargo') },
          { value: 'other', label: t2('Diğer', 'Other') },
        ])}
        {num('yearBuilt', t2('İnşa yılı', 'Year built'))}
        {num('grossTonnage', t2('Gros ton', 'Gross tonnage'))}
        {select('classIacs', t2('Klas IACS üyesinde mi?', 'Class with an IACS member?'), yesNo)}
        {select('flag', t2('Bayrak (Paris MoU listesi)', 'Flag (Paris MoU list)'), [
          { value: 'white', label: t2('Beyaz', 'White') },
          { value: 'grey', label: t2('Gri', 'Grey') },
          { value: 'black', label: t2('Siyah', 'Black') },
          { value: 'unknown', label: t2('Bilinmiyor', 'Unknown') },
        ])}
        {num('pscInspections', t2('Son 36 ay PSC denetimi', 'PSC inspections, 36 months'))}
        {num('pscDetentions', t2('Son 36 ay tutulma', 'Detentions, 36 months'))}
        {num('pscDeficiencies', t2('Son 36 ay eksiklik', 'Deficiencies, 36 months'))}
        {select('tradingArea', t2('Sefer bölgesi', 'Trading area'), [
          { value: 'sheltered', label: t2('Korunaklı su', 'Sheltered water') },
          { value: 'coastal', label: t2('Kıyı', 'Coastal') },
          { value: 'regional', label: t2('Bölgesel', 'Regional') },
          { value: 'ocean', label: t2('Okyanus', 'Ocean') },
        ])}
        {select('warRisk', t2('Savaş riski bölgesine giriyor mu?', 'Enters a war-risk area?'), yesNo)}
        {num('stcwPct', t2('STCW uyumlu mürettebat (%)', 'STCW-compliant crew (%)'))}
        {num('ismNc', t2('Son 12 ay ISM majör uygunsuzluk', 'ISM major non-conformities, 12 months'))}
      </div>

      <div className="cx-stack-sm" data-testid="pi-risk-casualties">
        <span className="cx-label">{t2('Son 5 yıldaki olaylar', 'Incidents in the last 5 years')}</span>
        {casualties.length === 0 ? <Note>{t2('Olay eklenmedi: olay yoksa boş bırak.', 'No incidents added: leave empty if there were none.')}</Note> : null}
        {casualties.map((c, i) => (
          <div className="cx-row" key={i} style={{ gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <select
              aria-label={t2(`Olay ${i + 1} türü`, `Incident ${i + 1} type`)}
              value={c.kind}
              onChange={(e) => {
                setCasualties((list) => list.map((x, j) => (j === i ? { ...x, kind: e.target.value as CasualtyKind } : x)));
                setResult(null);
              }}
            >
              {kindOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <select
              aria-label={t2(`Olay ${i + 1} ağırlığı`, `Incident ${i + 1} severity`)}
              value={c.severity}
              onChange={(e) => {
                setCasualties((list) => list.map((x, j) => (j === i ? { ...x, severity: e.target.value as CasualtySeverity } : x)));
                setResult(null);
              }}
            >
              {sevOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="cx-btn"
              onClick={() => {
                setCasualties((list) => list.filter((_, j) => j !== i));
                setResult(null);
              }}
            >
              {t2('Kaldır', 'Remove')}
            </button>
          </div>
        ))}
        <div>
          <button
            type="button"
            className="cx-btn"
            data-testid="pi-risk-add-casualty"
            onClick={() => {
              setCasualties((list) => [...list, { kind: 'collision', severity: 'minor' }]);
              setResult(null);
            }}
          >
            {t2('Olay ekle', 'Add incident')}
          </button>
        </div>
      </div>

      <div className="cx-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="cx-btn primary" data-testid="pi-risk-compute" disabled={missing.length > 0} onClick={compute}>
          {t2('Ön elemeyi hesapla', 'Run the pre-screen')}
        </button>
        {missing.length > 0 ? (
          <span className="cx-note" data-testid="pi-risk-missing">
            {t2(`${missing.length} alan boş`, `${missing.length} field(s) empty`)}
          </span>
        ) : null}
      </div>

      {result ? (
        <div className="cx-stack-sm" data-testid="pi-risk-result">
          <Kpis
            items={[
              { labelTr: t2('Bileşik puan (0–1000)', 'Composite score (0–1000)'), value: String(result.compositeScore), sub: result.tier },
              { labelTr: 'P&I', value: String(result.pandi.score), sub: t2('yüksek puan = yüksek risk', 'higher = riskier') },
              { labelTr: t2('Tekne (Hull)', 'Hull'), value: String(result.hull.score), sub: t2('yüksek puan = yüksek risk', 'higher = riskier') },
            ]}
          />
          {result.declined ? <Pill tone="risk">{t2('Yaptırım kilidi: sigortalanamaz', 'Sanctions lock: uninsurable')}</Pill> : null}
          <div>
            <span className="cx-label">{t2('Puanı en çok artıran faktörler', 'Factors adding the most points')}</span>
            <ul style={{ margin: '4px 0 0', paddingLeft: 18 }} data-testid="pi-risk-drivers">
              {result.topDriversTr.map((d) => (
                <li key={d} className="cx-note">
                  {d}
                </li>
              ))}
            </ul>
          </div>
          <Note>
            {`${result.disclaimerTr} ${t2('Model', 'Model')}: ${INSURANCE_MODEL_VERSION} · ${t2('girdi izi', 'input fingerprint')} ${result.inputFingerprint}`}
          </Note>
        </div>
      ) : null}
    </Section>
  );
};
