import React, { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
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
  fmtEur,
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

const EMPTY_SANCTIONS_CSV_HEADER =
  'type,caption,imo,risk,countries,flag,mmsi,id,url,datasets,aliases\n';
const EMPTY_SANCTIONS_INDEX: SanctionsIndex = buildSanctionsIndex(EMPTY_SANCTIONS_CSV_HEADER);

export const LegalDeskScreen: React.FC = () => {
  const { t: tr } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [templateId, setTemplateId] = useState<LegalTemplateId>('passenger_refund_1177');
  const [lang, setLang] = useState<CorrespondenceLang>('tr');
  const [vesselName, setVesselName] = useState<string>(ctx.vessel?.name ?? '');
  const [vesselImo, setVesselImo] = useState<string>(ctx.vessel?.imo ?? '');
  const [portName, setPortName] = useState<string>(ctx.route?.destination?.name ?? ctx.destinationPort?.name ?? '');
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
    setVesselName(ctx.vessel?.name ?? '');
    setVesselImo(ctx.vessel?.imo ?? '');
    setPortName(ctx.route?.destination?.name ?? ctx.destinationPort?.name ?? '');
    setAmountEur(ctx.params.avgTicketFareEur);
  }, [ctx.vessel?.imo, ctx.vessel?.name, ctx.route?.origin.unlocode, ctx.route?.destination.unlocode, ctx.route?.destination?.name, ctx.destinationPort?.name, ctx.params.avgTicketFareEur]);

  const scheduledHours = Math.max(0.5, Number((((ctx.evalBundle?.optimization?.oneWayDurationMinutes ?? 45)) / 60).toFixed(2)));
  const templateMeta = LEGAL_TEMPLATES.find((t) => t.id === templateId) ?? LEGAL_TEMPLATES[0];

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
    [templateId, lang, vesselName, vesselImo, portName, now, referenceNo, counterpartyName, amountEur, delayMinutes, scheduledHours]
  );

  const prov = modelProvenance(`Resmi Yazışma Şablonu · ${templateMeta.basisTr}`, now, 86);

  const sanctionsIndex = useMemo<SanctionsIndex>(() => {
    if (!sanctionsCsvText.trim()) return EMPTY_SANCTIONS_INDEX;
    try {
      return buildSanctionsIndex(sanctionsCsvText);
    } catch {
      return EMPTY_SANCTIONS_INDEX;
    }
  }, [sanctionsCsvText]);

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
        reasonsTr: cleanImo ? [] : ['Tarama için gemi adı veya 7 haneli IMO numarası girin.'],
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
  }, [sanctionsIndex, vesselName, vesselImo, aisGapHours, flagChanges12m]);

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

  return (
    <ScreenRoot testId="screen-desk">
      <Section
        title={tr('screens.legalDesk.title')}
        subtitle="TR · EN · EL · FR — resmi şablonlar ve AB 1177/2010 yolcu iade/tazminat yanıtı"
        right={<Pill tone="warn">{tr('screens.legalDesk.legalApprovalBadge')}</Pill>}
      >
        <SelectField
          label="Yazışma şablonu"
          value={templateId}
          options={LEGAL_TEMPLATES.map((t) => ({ value: t.id, labelTr: t.labelTr }))}
          onChange={(v) => setTemplateId(v as LegalTemplateId)}
        />
        <Segmented<CorrespondenceLang>
          label="Belge dili"
          value={lang}
          options={LANG_OPTIONS}
          onChange={setLang}
        />

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-vessel">{tr('screens.legalDesk.vesselName')}</label>
            <input id="ld-vessel" type="text" value={vesselName} onChange={(e) => setVesselName(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-imo">{tr('screens.legalDesk.imoNumber')}</label>
            <input id="ld-imo" type="text" value={vesselImo} onChange={(e) => setVesselImo(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-port">{tr('screens.legalDesk.port')}</label>
            <input id="ld-port" type="text" value={portName} onChange={(e) => setPortName(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-ref">{tr('screens.legalDesk.refNo')}</label>
            <input id="ld-ref" type="text" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-party">{tr('screens.legalDesk.recipientLabel')}</label>
            <input id="ld-party" type="text" value={counterpartyName} onChange={(e) => setCounterpartyName(e.target.value)} />
          </div>
          <NumberField label="Tutar / Bilet (€)" value={amountEur} min={0} step={1} onChange={setAmountEur} />
        </div>

        {templateId === 'passenger_refund_1177' ? (
          <NumberField
            label="Gecikme süresi (dk — AB 1177/2010 hesabı)"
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
                  labelTr: 'Md. 18 İade / yeniden yönlendirme',
                  value: rendered.eu1177.refundEligible ? 'Uygun (>90 dk)' : 'Eşik altında',
                },
                {
                  labelTr: 'Md. 19 Tazminat',
                  value: `%${rendered.eu1177.compensationPct} · ${fmtEur(rendered.eu1177.compensationEur)}`,
                  sub: `Eşikler: ${rendered.eu1177.thresholdHours25}s / ${rendered.eu1177.thresholdHours50}s`,
                },
              ]}
            />
            <FreshnessBadge
              provenance={prov}
              evidence={{
                titleTr: 'AB 1177/2010 tazminat hesabı',
                formulaTr: 'Tazminat = Bilet × (%25 veya %50); ≤ 6 € muafiyet uygulanır',
                inputs: [
                  { labelTr: 'Planlı sefer süresi', value: `${scheduledHours} saat` },
                  { labelTr: 'Gecikme', value: `${delayMinutes} dk` },
                  { labelTr: 'Bilet tutarı', value: fmtEur(amountEur) },
                ],
                resultLabelTr: 'Hesaplanan tazminat',
                resultValue: `${rendered.eu1177.compensationEur.toFixed(2)} € (%${rendered.eu1177.compensationPct})`,
                basisTr: rendered.eu1177.basisTr,
              }}
            />
          </div>
        </Section>
      ) : (
        <FreshnessBadge
          provenance={prov}
          evidence={{
            titleTr: templateMeta.labelTr,
            formulaTr: 'Deterministik çok dilli şablon (boş alanlar yer tutucu ile korunur)',
            inputs: [
              { labelTr: 'Dil', value: lang.toUpperCase() },
              { labelTr: 'Mevzuat / dayanak', value: templateMeta.basisTr },
            ],
            resultLabelTr: 'Onay durumu',
            resultValue: 'Hukuk müşavirince onaylanmalıdır',
          }}
        />
      )}

      <Section
        title={tr('screens.legalDesk.generatedTextTitle')}
        right={
          <div className="cx-row">
            <button type="button" className="cx-btn" onClick={handleCopy}>
              {copied ? 'Kopyalandı' : 'Kopyala'}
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
        subtitle="SOLAS XI-1/3 IMO kontrol hanesi, Jaro-Winkler isim taraması ve gölge filo davranış skoru"
        right={
          <Pill
            tone={
              sanctionsScreening.verdict === 'LOCKED'
                ? 'risk'
                : sanctionsScreening.verdict === 'REVIEW'
                  ? 'warn'
                  : 'ok'
            }
          >
            {sanctionsScreening.verdict === 'LOCKED'
              ? 'Uyum Kilidi (LOCKED)'
              : sanctionsScreening.verdict === 'REVIEW'
                ? 'İnceleme (REVIEW)'
                : 'Temiz (CLEAR)'}
          </Pill>
        }
      >
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
          <NumberField
            label="Son 90 günde en uzun AIS kesintisi (saat)"
            value={aisGapHours}
            min={0}
            max={720}
            step={1}
            onChange={setAisGapHours}
          />
          <NumberField
            label="Son 12 ayda bayrak değişikliği sayısı"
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
              labelTr: 'IMO SOLAS XI-1/3 doğrulaması',
              value:
                vesselImo.trim() === ''
                  ? 'Girilmedi'
                  : isValidImo(vesselImo)
                    ? 'Geçerli'
                    : 'Geçersiz kontrol hanesi',
              sub: `Yüklü kayıt: ${sanctionsIndex.rowCount}`,
            },
            {
              labelTr: 'Gölge filo risk skoru',
              value: `${sanctionsScreening.darkFleetScore} / 100`,
              sub: `${sanctionsScreening.hits.length} liste eşleşmesi`,
            },
          ]}
        />
        {sanctionsScreening.reasonsTr.map((reason) => (
          <Note key={reason}>{reason}</Note>
        ))}
        <FreshnessBadge
          provenance={modelProvenance('Çevrimdışı Yaptırım ve Gölge Filo Motoru', now, 88)}
          evidence={{
            titleTr: 'Yaptırım ve gölge filo uyum kararı',
            formulaTr: 'IMO/MMSI birebir eşleşmesi (OFAC/AB/BM/UK) → LOCKED; isim benzerliği ≥ 0,93 veya gölge filo skoru ≥ 50 → REVIEW',
            inputs: [
              { labelTr: 'Gemi adı', value: vesselName.trim() || 'Belirtilmedi' },
              { labelTr: 'IMO', value: vesselImo.trim() || 'Belirtilmedi' },
              { labelTr: 'AIS kesintisi', value: `${aisGapHours} saat` },
              { labelTr: 'Bayrak değişimi (12 ay)', value: flagChanges12m },
            ],
            resultLabelTr: 'Tarama sonucu',
            resultValue: `${sanctionsScreening.verdict} · Gölge skor ${sanctionsScreening.darkFleetScore}/100`,
            basisTr: 'SOLAS XI-1/3 kontrol hanesi ve yerel OpenSanctions veri şeması; hukuki görüş yerine geçmez.',
          }}
        />
      </Section>

      <Section
        title={tr('screens.legalDeskExtra.contractTitle')}
        subtitle="SHINC/SHEX EIU, WIBON, off-hire, zaman aşımı ve eksik savaş/yaptırım maddelerinin tespiti"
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
              labelTr: 'Tespit edilen risk bulgusu',
              value: String(contractFindings.length),
              sub: contractFindings.length > 0 ? `Yüksek risk: ${contractFindings.filter((f) => f.severity === 'high').length}` : 'Metin girildiğinde taranır',
            },
            {
              labelTr: 'Revizyon risk farkı',
              value: contractDiff ? `${contractDiff.riskDelta >= 0 ? '+' : ''}${contractDiff.riskDelta}` : '—',
              sub: contractDiff ? `+${contractDiff.introducedRisks.length} yeni / −${contractDiff.removedRisks.length} kaldırılan` : 'Karşılaştırma için iki metni doldurun',
            },
          ]}
        />
        {contractDiff ? <Note>{contractDiff.summaryTr}</Note> : null}
        {contractFindings.slice(0, 6).map((f, idx) => (
          <Note key={`${f.ruleId}-${f.clauseNumber ?? 'doc'}-${idx}`}>
            <strong>{`[${f.severity.toUpperCase()}] ${f.clauseNumber ? `Md. ${f.clauseNumber}` : 'Belge Geneli'}:`}</strong>{' '}
            {f.explanationTr}
          </Note>
        ))}
        <FreshnessBadge
          provenance={modelProvenance('Kural Tabanlı Sözleşme Risk ve Madde Farkı Motoru', now, 84)}
          evidence={{
            titleTr: 'Sözleşme risk taraması ve kelime düzeyi LCS madde farkı',
            formulaTr: 'Ağırlıklı risk farkı = Σ w(eklenen risk) − Σ w(kaldırılan risk); yüksek=3, orta=2, bilgi=0',
            inputs: [
              { labelTr: 'Baz metin uzunluğu', value: `${baseContractText.trim().length} karakter` },
              { labelTr: 'Revize metin uzunluğu', value: `${revisedContractText.trim().length} karakter` },
            ],
            resultLabelTr: 'Aktif bulgu sayısı',
            resultValue: `${contractFindings.length} bulgu`,
            basisTr: 'BIMCO/FONASBA yerleşik çarter terim kalıpları; hukuki görüş yerine geçmez.',
          }}
        />
      </Section>
    </ScreenRoot>
  );
};
