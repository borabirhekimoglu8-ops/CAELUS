import React, { useEffect, useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { SUPPLIER_FINDINGS } from './findings';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import {
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SelectField,
} from '../../ui/primitives';
import {
  LANG_OPTIONS,
  LEGAL_TEMPLATES,
  renderLegalCorrespondence,
  type CorrespondenceLang,
  type LegalTemplateId,
} from '../../engines/suppliersLegal/legalDesk';
import { downloadBytes } from '../../exports/download';
import {
  diffContracts,
  scanContractRisks,
  type RiskFinding,
} from '../../domain/compliance/contract-clause-diff';
import {
  buildSanctionsIndex,
  isValidImo,
  scoreDarkFleet,
  screenVessel,
  type SanctionsIndex,
} from '../../domain/compliance/sanctions-darkfleet';
import {
  fmtLocaleEur,
  fmtLocalePct,
  localizeContractDiffSummary,
  localizeContractFinding,
  localizeCorrespondenceLang,
  localizeEu1177Basis,
  localizeLegalTemplate,
  localizeSanctionsReasons,
} from '../screenLocale';

const EMPTY_SANCTIONS_CSV_HEADER =
  'type,caption,imo,risk,countries,flag,mmsi,id,url,datasets,aliases\n';
const EMPTY_SANCTIONS_INDEX: SanctionsIndex = buildSanctionsIndex(EMPTY_SANCTIONS_CSV_HEADER);

export const LegalDeskScreen: React.FC = () => {
  const { t: tr, locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const [templateId, setTemplateId] = useState<LegalTemplateId>('passenger_refund_1177');
  const [lang, setLang] = useState<CorrespondenceLang>(() => locale);
  const [langTouched, setLangTouched] = useState(false);
  const [vesselName, setVesselName] = useState<string>(ctx.vessel?.name ?? '');
  const [vesselImo, setVesselImo] = useState<string>(ctx.vessel?.imo ?? '');
  const [portName, setPortName] = useState<string>(
    ctx.route?.destination?.name ?? ctx.destinationPort?.name ?? ''
  );
  const [referenceNo, setReferenceNo] = useState<string>(`CLS-${now.toISOString().slice(0, 10)}`);
  const [counterpartyName, setCounterpartyName] = useState<string>('');
  const [amountEur, setAmountEur] = useState<number>(ctx.params.avgTicketFareEur);
  const [delayMinutes, setDelayMinutes] = useState<number>(110);
  const [copied, setCopied] = useState(false);
  const [sanctionsCsvText, setSanctionsCsvText] = useState<string>('');
  const [aisGapHours, setAisGapHours] = useState<number>(0);
  const [flagChanges12m, setFlagChanges12m] = useState<number>(0);
  const [baseContractText, setBaseContractText] = useState<string>('');
  const [revisedContractText, setRevisedContractText] = useState<string>('');

  useEffect(() => {
    if (!langTouched) setLang(locale);
  }, [locale, langTouched]);

  useEffect(() => {
    setVesselName(ctx.vessel?.name ?? '');
    setVesselImo(ctx.vessel?.imo ?? '');
    setPortName(ctx.route?.destination?.name ?? ctx.destinationPort?.name ?? '');
    setAmountEur(ctx.params.avgTicketFareEur);
  }, [
    ctx.vessel?.imo,
    ctx.vessel?.name,
    ctx.route?.origin.unlocode,
    ctx.route?.destination.unlocode,
    ctx.route?.destination?.name,
    ctx.destinationPort?.name,
    ctx.params.avgTicketFareEur,
  ]);

  const rawOneWayMin = ctx.evalBundle?.optimization?.oneWayDurationMinutes ?? 0;
  const scheduledHours = Math.max(
    0.5,
    Number((((rawOneWayMin > 0 ? rawOneWayMin : 45)) / 60).toFixed(2))
  );
  const templateMeta = LEGAL_TEMPLATES.find((t) => t.id === templateId) ?? LEGAL_TEMPLATES[0];
  const templateLoc = localizeLegalTemplate(templateMeta.id, locale);

  const rendered = useMemo(
    () =>
      renderLegalCorrespondence(templateId, lang, {
        vesselName,
        vesselImo,
        portName,
        dateIso: now.toISOString().slice(0, 10),
        referenceNo,
        counterpartyName,
        amountEur,
        delayMinutes,
        voyageDurationHours: scheduledHours,
      }),
    [
      templateId,
      lang,
      vesselName,
      vesselImo,
      portName,
      now,
      referenceNo,
      counterpartyName,
      amountEur,
      delayMinutes,
      scheduledHours,
    ]
  );

  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: `Resmi Yazışma Şablonu · ${templateLoc.basis}`,
        en: `Official Correspondence Template · ${templateLoc.basis}`,
      },
      locale
    ),
    now,
    86
  );

  const sanctionsIndex = useMemo<SanctionsIndex>(() => {
    if (!sanctionsCsvText.trim()) return EMPTY_SANCTIONS_INDEX;
    try {
      return buildSanctionsIndex(sanctionsCsvText);
    } catch {
      return EMPTY_SANCTIONS_INDEX;
    }
  }, [sanctionsCsvText]);

  const hasSanctionsId = Boolean(vesselName.trim() || vesselImo.trim());
  const sanctionsScreening = useMemo(() => {
    const cleanName = vesselName.trim();
    const cleanImo = vesselImo.trim();
    if (!cleanName && !cleanImo) {
      const darkOnly = scoreDarkFleet({
        longestAisGapHoursLast90d: aisGapHours,
        flagChangesLast12m: flagChanges12m,
      });
      return {
        verdict: darkOnly.score >= 50 ? ('REVIEW' as const) : ('CLEAR' as const),
        locked: false,
        imoValid: null as boolean | null,
        hits: [],
        programsMatched: [],
        shadowFleetListed: false,
        darkFleetScore: darkOnly.score,
        darkFleetFactors: darkOnly.factors,
        reasonsTr: cleanImo
          ? []
          : [
              pickLocaleText(
                {
                  tr: 'Tarama için gemi adı veya 7 haneli IMO numarası girin.',
                  en: 'Enter a vessel name or 7-digit IMO number to run offline sanctions screening.',
                },
                locale
              ),
            ],
      };
    }
    return screenVessel(sanctionsIndex, {
      name: cleanName || 'UNSPECIFIED',
      imo: cleanImo || undefined,
      indicators: {
        longestAisGapHoursLast90d: aisGapHours,
        flagChangesLast12m: flagChanges12m,
      },
    });
  }, [sanctionsIndex, vesselName, vesselImo, aisGapHours, flagChanges12m, locale]);

  const say = SUPPLIER_FINDINGS[locale];
  useFinding({ title: templateLoc.label, lead: say.desk.lead(templateLoc.basis) });
  // Against an empty list every ship looks clear, so without one there is no verdict to give.
  const listLoaded = sanctionsIndex.rowCount > 0;
  const listMissingReason = listLoaded ? null : sanctionsCsvText.trim() ? say.unreadable : say.notScreened;
  const unscreened = sanctionsScreening.verdict === 'CLEAR' ? listMissingReason : null;

  const localizedSanctionsReasons = useMemo(
    () => localizeSanctionsReasons(sanctionsScreening, hasSanctionsId, locale, listLoaded),
    [sanctionsScreening, hasSanctionsId, locale, listLoaded]
  );

  const contractFindings = useMemo<RiskFinding[]>(() => {
    const active = revisedContractText.trim() || baseContractText.trim();
    return active ? scanContractRisks(active) : [];
  }, [baseContractText, revisedContractText]);

  const contractDiff = useMemo(() => {
    if (!baseContractText.trim() || !revisedContractText.trim()) return null;
    return diffContracts(baseContractText, revisedContractText);
  }, [baseContractText, revisedContractText]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard?.writeText(rendered.fullText);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  const handleDownload = () => {
    const safeName = `CAELUS_${templateId}_${lang.toUpperCase()}_${now.toISOString().slice(0, 10)}.txt`;
    downloadBytes(rendered.fullText, safeName, 'text/plain;charset=utf-8');
  };

  const localizedLangOptions = LANG_OPTIONS.map((o) => ({
    value: o.value,
    labelTr: localizeCorrespondenceLang(o.value, locale),
  }));

  const hrShort = pickLocaleText({ tr: 's', en: 'h', el: 'ω', fr: 'h' }, locale);
  const hrWord = pickLocaleText({ tr: 'saat', en: 'hours', el: 'ώρες', fr: 'heures' }, locale);
  const minWord = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' }, locale);
  const charUnit = pickLocaleText({ tr: 'karakter', en: 'chars' }, locale);

  return (
    <ScreenRoot testId="screen-desk">
      <Section
        title={tr('screens.legalDesk.title')}
        subtitle={pickLocaleText(
          {
            tr: 'TR · EN · EL · FR — resmi şablonlar ve AB 1177/2010 yolcu iade/tazminat yanıtı',
            en: 'TR · EN · EL · FR — official templates and EU 1177/2010 passenger refund/compensation response',
          },
          locale
        )}
        right={<Pill tone="warn">{tr('screens.legalDesk.legalApprovalBadge')}</Pill>}
      >
        <SelectField
          label={pickLocaleText({ tr: 'Yazışma şablonu', en: 'Correspondence template' }, locale)}
          value={templateId}
          options={LEGAL_TEMPLATES.map((t) => ({
            value: t.id,
            labelTr: localizeLegalTemplate(t.id, locale).label,
          }))}
          onChange={(v) => setTemplateId(v as LegalTemplateId)}
        />
        <Segmented<CorrespondenceLang>
          label={pickLocaleText({ tr: 'Belge dili', en: 'Document language' }, locale)}
          value={lang}
          options={localizedLangOptions}
          onChange={(next) => {
            setLangTouched(true);
            setLang(next);
          }}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-vessel">
              {tr('screens.legalDesk.vesselName')}
            </label>
            <input
              id="ld-vessel"
              type="text"
              value={vesselName}
              onChange={(e) => setVesselName(e.target.value)}
            />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-imo">
              {tr('screens.legalDesk.imoNumber')}
            </label>
            <input
              id="ld-imo"
              type="text"
              value={vesselImo}
              onChange={(e) => setVesselImo(e.target.value)}
            />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-port">
              {tr('screens.legalDesk.port')}
            </label>
            <input
              id="ld-port"
              type="text"
              value={portName}
              onChange={(e) => setPortName(e.target.value)}
            />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-ref">
              {tr('screens.legalDesk.refNo')}
            </label>
            <input
              id="ld-ref"
              type="text"
              value={referenceNo}
              onChange={(e) => setReferenceNo(e.target.value)}
            />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-party">
              {tr('screens.legalDesk.recipientLabel')}
            </label>
            <input
              id="ld-party"
              type="text"
              value={counterpartyName}
              onChange={(e) => setCounterpartyName(e.target.value)}
            />
          </div>
          <NumberField
            label={pickLocaleText({ tr: 'Tutar / Bilet (€)', en: 'Amount / Fare (€)' }, locale)}
            value={amountEur}
            min={0}
            step={1}
            onChange={setAmountEur}
          />
        </div>

        {templateId === 'passenger_refund_1177' ? (
          <NumberField
            label={pickLocaleText(
              {
                tr: 'Gecikme süresi (dk — AB 1177/2010 hesabı)',
                en: 'Delay duration (min — EU 1177/2010 calc)',
              },
              locale
            )}
            value={delayMinutes}
            min={0}
            max={1440}
            step={5}
            onChange={setDelayMinutes}
          />
        ) : null}
      </Section>

      {rendered.eu1177 ? (
        <Section title={tr('screens.legalDesk.euThresholdTitle')}>
          <div aria-live="polite" className="cx-stack-sm">
            <Kpis
              items={[
                {
                  labelTr: pickLocaleText(
                    { tr: 'Md. 18 İade / yeniden yönlendirme', en: 'Art. 18 Refund / re-routing' },
                    locale
                  ),
                  value: rendered.eu1177.refundEligible
                    ? pickLocaleText({ tr: 'Uygun (>90 dk)', en: 'Eligible (>90 min)' }, locale)
                    : pickLocaleText({ tr: 'Eşik altında', en: 'Below threshold' }, locale),
                },
                {
                  labelTr: pickLocaleText({ tr: 'Md. 19 Tazminat', en: 'Art. 19 Compensation' }, locale),
                  value: `${fmtLocalePct(rendered.eu1177.compensationPct, 0, locale)} · ${fmtLocaleEur(
                    rendered.eu1177.compensationEur,
                    locale
                  )}`,
                  sub: pickLocaleText(
                    {
                      tr: `Eşikler: ${rendered.eu1177.thresholdHours25}${hrShort} / ${rendered.eu1177.thresholdHours50}${hrShort}`,
                      en: `Thresholds: ${rendered.eu1177.thresholdHours25}${hrShort} / ${rendered.eu1177.thresholdHours50}${hrShort}`,
                    },
                    locale
                  ),
                },
              ]}
            />
            <FreshnessBadge
              provenance={prov}
              evidence={{
                titleTr: pickLocaleText(
                  { tr: 'AB 1177/2010 tazminat hesabı', en: 'EU 1177/2010 compensation calculation' },
                  locale
                ),
                formulaTr: pickLocaleText(
                  {
                    tr: 'Tazminat = Bilet × (%25 veya %50); ≤ 6 € muafiyet uygulanır',
                    en: 'Compensation = Fare × (25% or 50%); ≤ 6 € minimum threshold exemption applies',
                  },
                  locale
                ),
                inputs: [
                  {
                    labelTr: pickLocaleText(
                      { tr: 'Planlı sefer süresi', en: 'Scheduled sailing time' },
                      locale
                    ),
                    value: `${scheduledHours} ${hrWord}`,
                  },
                  {
                    labelTr: pickLocaleText({ tr: 'Gecikme', en: 'Delay' }, locale),
                    value: `${delayMinutes} ${minWord}`,
                  },
                  {
                    labelTr: pickLocaleText({ tr: 'Bilet tutarı', en: 'Ticket fare' }, locale),
                    value: fmtLocaleEur(amountEur, locale),
                  },
                ],
                resultLabelTr: pickLocaleText(
                  { tr: 'Hesaplanan tazminat', en: 'Calculated compensation' },
                  locale
                ),
                resultValue: `${rendered.eu1177.compensationEur.toFixed(2)} € (${fmtLocalePct(
                  rendered.eu1177.compensationPct,
                  0,
                  locale
                )})`,
                basisTr: localizeEu1177Basis(rendered.eu1177, locale),
              }}
            />
          </div>
        </Section>
      ) : (
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: templateLoc.label,
            formulaTr: pickLocaleText(
              {
                tr: 'Deterministik çok dilli şablon (boş alanlar yer tutucu ile korunur)',
                en: 'Deterministic multilingual template (blank inputs preserved as explicit placeholders)',
              },
              locale
            ),
            inputs: [
              { labelTr: pickLocaleText({ tr: 'Dil', en: 'Language' }, locale), value: lang.toUpperCase() },
              {
                labelTr: pickLocaleText({ tr: 'Mevzuat / dayanak', en: 'Legal basis' }, locale),
                value: templateLoc.basis,
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Onay durumu', en: 'Approval status' }, locale),
            resultValue: pickLocaleText(
              {
                tr: 'Hukuk müşavirince onaylanmalıdır',
                en: 'Must be approved by legal counsel',
              },
              locale
            ),
          }}
        />
      )}

      <Section
        title={tr('screens.legalDesk.generatedTextTitle')}
        right={
          <div className="cx-row">
            <button type="button" className="cx-btn" onClick={handleCopy}>
              {copied
                ? pickLocaleText({ tr: 'Kopyalandı', en: 'Copied' }, locale)
                : pickLocaleText({ tr: 'Kopyala', en: 'Copy' }, locale)}
            </button>
            <button type="button" className="cx-btn primary" onClick={handleDownload}>
              {tr('screens.legalDesk.downloadTxt')}
            </button>
          </div>
        }
      >
        <textarea
          readOnly
          aria-label={tr('screens.legalDesk.generatedTextAria')}
          data-testid="legal-output-textarea"
          value={rendered.fullText}
          rows={11}
        />
        <Note>{rendered.disclaimer}</Note>
      </Section>

      <Section
        title={tr('screens.legalDeskExtra.sanctionsTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'SOLAS XI-1/3 IMO kontrol hanesi, Jaro-Winkler isim taraması ve gölge filo davranış skoru',
            en: 'SOLAS XI-1/3 IMO check-digit, Jaro-Winkler name match, and shadow-fleet behavioural score',
          },
          locale
        )}
        right={
          <Pill
            tone={
              sanctionsScreening.verdict === 'LOCKED'
                ? 'risk'
                : unscreened || sanctionsScreening.verdict === 'REVIEW'
                  ? 'warn'
                  : 'ok'
            }
          >
            {sanctionsScreening.verdict === 'LOCKED'
              ? pickLocaleText({ tr: 'Uyum Kilidi (LOCKED)', en: 'Compliance Lock (LOCKED)' }, locale)
              : sanctionsScreening.verdict === 'REVIEW'
                ? pickLocaleText({ tr: 'İnceleme (REVIEW)', en: 'Review Required (REVIEW)' }, locale)
                : unscreened ?? pickLocaleText({ tr: 'Temiz (CLEAR)', en: 'Clear (CLEAR)' }, locale)}
          </Pill>
        }
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label={pickLocaleText(
              {
                tr: 'Son 90 günde en uzun AIS kesintisi (saat)',
                en: 'Longest AIS gap in last 90 days (h)',
              },
              locale
            )}
            value={aisGapHours}
            min={0}
            max={720}
            step={1}
            onChange={setAisGapHours}
          />
          <NumberField
            label={pickLocaleText(
              {
                tr: 'Son 12 ayda bayrak değişikliği sayısı',
                en: 'Flag changes in last 12 months',
              },
              locale
            )}
            value={flagChanges12m}
            min={0}
            max={12}
            step={1}
            onChange={setFlagChanges12m}
          />
        </div>
        <div className="cx-field">
          <label className="cx-label" htmlFor="ld-sanctions-csv">
            {tr('screens.legalDeskExtra.sanctionsCsvLabel')}
          </label>
          <textarea
            id="ld-sanctions-csv"
            data-testid="legal-sanctions-csv"
            rows={3}
            value={sanctionsCsvText}
            onChange={(e) => setSanctionsCsvText(e.target.value)}
            placeholder={tr('screens.legalDeskExtra.sanctionsCsvPlaceholder')}
          />
        </div>
        <Kpis
          items={[
            {
              labelTr: pickLocaleText(
                { tr: 'IMO SOLAS XI-1/3 doğrulaması', en: 'IMO SOLAS XI-1/3 check' },
                locale
              ),
              value:
                vesselImo.trim() === ''
                  ? pickLocaleText({ tr: 'Girilmedi', en: 'Not entered' }, locale)
                  : isValidImo(vesselImo)
                    ? pickLocaleText({ tr: 'Geçerli', en: 'Valid' }, locale)
                    : pickLocaleText({ tr: 'Geçersiz kontrol hanesi', en: 'Invalid check digit' }, locale),
              sub: pickLocaleText(
                {
                  tr: `Yüklü kayıt: ${sanctionsIndex.rowCount}`,
                  en: `Loaded rows: ${sanctionsIndex.rowCount}`,
                },
                locale
              ),
            },
            {
              labelTr: pickLocaleText(
                { tr: 'Gölge filo risk skoru', en: 'Shadow-fleet risk score' },
                locale
              ),
              value: `${sanctionsScreening.darkFleetScore} / 100`,
              sub: listLoaded
                ? pickLocaleText(
                    {
                      tr: `${sanctionsScreening.hits.length} liste eşleşmesi`,
                      en: `${sanctionsScreening.hits.length} list match(es)`,
                      el: `Αντιστοιχίες λίστας: ${sanctionsScreening.hits.length}`,
                      fr: `${sanctionsScreening.hits.length} correspondance(s) liste`,
                    },
                    locale
                  )
                : pickLocaleText(
                    {
                      tr: 'liste kaydı yok',
                      en: 'no list records',
                      el: 'χωρίς εγγραφές λίστας',
                      fr: 'aucun enregistrement de liste',
                    },
                    locale
                  ),
            },
          ]}
        />
        {localizedSanctionsReasons.map((reason) => (
          <Note key={reason}>{reason}</Note>
        ))}
        <FreshnessBadge
          provenance={modelProvenance(
            pickLocaleText(
              {
                tr: 'Çevrimdışı Yaptırım ve Gölge Filo Motoru',
                en: 'Offline Sanctions & Shadow-Fleet Screener',
              },
              locale
            ),
            now,
            88
          )}
          evidence={{
            titleTr: pickLocaleText(
              {
                tr: 'Yaptırım ve gölge filo uyum kararı',
                en: 'Sanctions & shadow-fleet compliance verdict',
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'IMO/MMSI birebir eşleşmesi (OFAC/AB/BM/UK) → LOCKED; isim benzerliği ≥ 0,93 veya gölge filo skoru ≥ 50 → REVIEW',
                en: 'Exact IMO/MMSI match (OFAC/EU/UN/UK) → LOCKED; name similarity ≥ 0.93 or shadow-fleet score ≥ 50 → REVIEW',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Gemi adı', en: 'Vessel name' }, locale),
                value:
                  vesselName.trim() ||
                  pickLocaleText({ tr: 'Belirtilmedi', en: 'Not specified' }, locale),
              },
              {
                labelTr: 'IMO',
                value:
                  vesselImo.trim() ||
                  pickLocaleText({ tr: 'Belirtilmedi', en: 'Not specified' }, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'AIS kesintisi', en: 'AIS gap' }, locale),
                value: `${aisGapHours} ${hrWord}`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Bayrak değişimi (12 ay)', en: 'Flag changes (12m)' },
                  locale
                ),
                value: flagChanges12m,
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Tarama sonucu', en: 'Screening result' }, locale),
            resultValue: pickLocaleText(
              {
                tr: `${unscreened ?? sanctionsScreening.verdict} · Gölge skor ${sanctionsScreening.darkFleetScore}/100`,
                en: `${unscreened ?? sanctionsScreening.verdict} · Shadow score ${sanctionsScreening.darkFleetScore}/100`,
              },
              locale
            ),
            basisTr: pickLocaleText(
              {
                tr: 'SOLAS XI-1/3 kontrol hanesi ve yerel OpenSanctions veri şeması; hukuki görüş yerine geçmez.',
                en: 'SOLAS XI-1/3 check-digit validation and local OpenSanctions schema; does not constitute legal advice.',
              },
              locale
            ),
          }}
        />
      </Section>

      <Section
        title={tr('screens.legalDeskExtra.contractTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'SHINC/SHEX EIU, WIBON, off-hire, zaman aşımı ve eksik savaş/yaptırım maddelerinin tespiti',
            en: 'Detection of SHINC/SHEX EIU, WIBON, off-hire, short time-bars, and missing war/sanctions clauses',
          },
          locale
        )}
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-contract-base">
              {tr('screens.legalDeskExtra.contractBaseLabel')}
            </label>
            <textarea
              id="ld-contract-base"
              data-testid="legal-contract-base"
              rows={5}
              value={baseContractText}
              onChange={(e) => setBaseContractText(e.target.value)}
              placeholder={tr('screens.legalDeskExtra.contractBasePlaceholder')}
            />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-contract-rev">
              {tr('screens.legalDeskExtra.contractRevLabel')}
            </label>
            <textarea
              id="ld-contract-rev"
              data-testid="legal-contract-revised"
              rows={5}
              value={revisedContractText}
              onChange={(e) => setRevisedContractText(e.target.value)}
              placeholder={tr('screens.legalDeskExtra.contractRevPlaceholder')}
            />
          </div>
        </div>
        <Kpis
          items={[
            {
              labelTr: pickLocaleText(
                { tr: 'Tespit edilen risk bulgusu', en: 'Risk findings detected' },
                locale
              ),
              value: String(contractFindings.length),
              sub:
                contractFindings.length > 0
                  ? pickLocaleText(
                      {
                        tr: `Yüksek risk: ${contractFindings.filter((f) => f.severity === 'high').length}`,
                        en: `High severity: ${contractFindings.filter((f) => f.severity === 'high').length}`,
                      },
                      locale
                    )
                  : pickLocaleText(
                      { tr: 'Metin girildiğinde taranır', en: 'Scans when text is entered' },
                      locale
                    ),
            },
            {
              labelTr: pickLocaleText({ tr: 'Revizyon risk farkı', en: 'Revision risk delta' }, locale),
              value: contractDiff
                ? `${contractDiff.riskDelta >= 0 ? '+' : ''}${contractDiff.riskDelta}`
                : '—',
              sub: contractDiff
                ? pickLocaleText(
                    {
                      tr: `+${contractDiff.introducedRisks.length} yeni / −${contractDiff.removedRisks.length} kaldırılan`,
                      en: `+${contractDiff.introducedRisks.length} added / −${contractDiff.removedRisks.length} removed`,
                    },
                    locale
                  )
                : pickLocaleText(
                    {
                      tr: 'Karşılaştırma için iki metni doldurun',
                      en: 'Enter both texts to compare revisions',
                    },
                    locale
                  ),
            },
          ]}
        />
        {contractDiff ? <Note>{localizeContractDiffSummary(contractDiff, locale)}</Note> : null}
        {contractFindings.slice(0, 6).map((f, idx) => (
          <Note key={`${f.ruleId}-${f.clauseNumber ?? 'doc'}-${idx}`}>
            <strong>
              {`[${f.severity.toUpperCase()}] ${
                f.clauseNumber
                  ? pickLocaleText(
                      { tr: `Md. ${f.clauseNumber}`, en: `Cl. ${f.clauseNumber}` },
                      locale
                    )
                  : pickLocaleText({ tr: 'Belge Geneli', en: 'Document-wide' }, locale)
              }:`}
            </strong>{' '}
            {localizeContractFinding(f, locale)}
          </Note>
        ))}
        <FreshnessBadge
          provenance={modelProvenance(
            pickLocaleText(
              {
                tr: 'Kural Tabanlı Sözleşme Risk ve Madde Farkı Motoru',
                en: 'Rule-Based Contract Risk & Clause Diff Engine',
              },
              locale
            ),
            now,
            84
          )}
          evidence={{
            titleTr: pickLocaleText(
              {
                tr: 'Sözleşme risk taraması ve kelime düzeyi LCS madde farkı',
                en: 'Contract risk scan & word-level LCS clause diff',
              },
              locale
            ),
            formulaTr: pickLocaleText(
              {
                tr: 'Ağırlıklı risk farkı = Σ w(eklenen risk) − Σ w(kaldırılan risk); yüksek=3, orta=2, bilgi=0',
                en: 'Weighted risk delta = Σ w(added) − Σ w(removed); high=3, medium=2, info=0',
              },
              locale
            ),
            inputs: [
              {
                labelTr: pickLocaleText({ tr: 'Baz metin uzunluğu', en: 'Base text length' }, locale),
                value: `${baseContractText.trim().length} ${charUnit}`,
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Revize metin uzunluğu', en: 'Revised text length' },
                  locale
                ),
                value: `${revisedContractText.trim().length} ${charUnit}`,
              },
            ],
            resultLabelTr: pickLocaleText({ tr: 'Aktif bulgu sayısı', en: 'Active findings' }, locale),
            resultValue: pickLocaleText(
              {
                tr: `${contractFindings.length} bulgu`,
                en: `${contractFindings.length} finding(s)`,
              },
              locale
            ),
            basisTr: pickLocaleText(
              {
                tr: 'BIMCO/FONASBA yerleşik çarter terim kalıpları; hukuki görüş yerine geçmez.',
                en: 'Established BIMCO/FONASBA chartering patterns; does not constitute legal advice.',
              },
              locale
            ),
          }}
        />
      </Section>
    </ScreenRoot>
  );
};
