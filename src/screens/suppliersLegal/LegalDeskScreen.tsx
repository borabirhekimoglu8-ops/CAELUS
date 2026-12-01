import React, { useMemo, useState } from 'react';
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

export const LegalDeskScreen: React.FC = () => {
  const ctx = useCaelus();
  const now = ctx.now();
  const [templateId, setTemplateId] = useState<LegalTemplateId>('passenger_refund_1177');
  const [lang, setLang] = useState<CorrespondenceLang>('tr');
  const [vesselName, setVesselName] = useState<string>(ctx.vessel?.name ?? '');
  const [vesselImo, setVesselImo] = useState<string>(ctx.vessel?.imo ?? '');
  const [portName, setPortName] = useState<string>(ctx.route.destination.name);
  const [referenceNo, setReferenceNo] = useState<string>(`CLS-${now.toISOString().slice(0, 10)}`);
  const [counterpartyName, setCounterpartyName] = useState<string>('');
  const [amountEur, setAmountEur] = useState<number>(ctx.params.avgTicketFareEur);
  const [delayMinutes, setDelayMinutes] = useState<number>(110);
  const [copied, setCopied] = useState(false);

  const scheduledHours = Math.max(0.5, Number((ctx.evalBundle.optimization.oneWayDurationMinutes / 60).toFixed(2)));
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
        title="4 dilli resmi yazışma ve hukuk masası"
        subtitle="TR · EN · EL · FR — resmi şablonlar ve AB 1177/2010 yolcu iade/tazminat yanıtı"
        right={<Pill tone="warn">Hukuk onayı gerekir</Pill>}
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
            <label className="cx-label" htmlFor="ld-vessel">Gemi adı</label>
            <input id="ld-vessel" type="text" value={vesselName} onChange={(e) => setVesselName(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-imo">IMO numarası</label>
            <input id="ld-imo" type="text" value={vesselImo} onChange={(e) => setVesselImo(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-port">Liman</label>
            <input id="ld-port" type="text" value={portName} onChange={(e) => setPortName(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-ref">Referans no</label>
            <input id="ld-ref" type="text" value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="ld-party">Muhatap (boş = yer tutucu)</label>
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
        <Section title="AB 1177/2010 otomatik eşik hesabı">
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
        title="Üretilen resmi yazışma metni"
        right={
          <div className="cx-row">
            <button type="button" className="cx-btn" onClick={handleCopy}>
              {copied ? 'Kopyalandı' : 'Kopyala'}
            </button>
            <button type="button" className="cx-btn primary" onClick={handleDownload}>
              İndir (.txt)
            </button>
          </div>
        }
      >
        <textarea
          readOnly
          aria-label="Üretilen resmi yazışma"
          data-testid="legal-output-textarea"
          value={rendered.fullText}
          rows={11}
        />
        <Note>{rendered.disclaimer}</Note>
      </Section>
    </ScreenRoot>
  );
};
