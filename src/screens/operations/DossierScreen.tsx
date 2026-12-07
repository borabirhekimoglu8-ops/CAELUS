import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import { useCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
  fmtEur,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SelectField,
} from '../../ui/primitives';
import { VERIFIED_PORT_AGENTS } from '../../commercial/portAgentsAndCompetitors';
import {
  buildDossierDocuments,
  buildPortCallDossier,
  FILL_LATER_TR,
  fmtLocalDateTime,
  type BuiltPortCallDossier,
  type DossierDoc,
  type PortCallDossierInput,
} from '../../exports/portCallDossier';
import { REFERENCE_TARIFF_LABEL_TR } from '../../engines/operations/portCharges';
import type { FontLoader } from '../../exports/pdfKit';
import type { CalcEvidence } from '../../platform/types';
import {
  calcProvenance,
  downloadBytes,
  FormGrid,
  referenceTariffProvenance,
  TextField,
  toLocalTsi,
} from './shared';
import { defaultPdaParams, n0, runPda } from './scenarios';
import { opsVesselOf } from './shared';

const STEPS = [
  { id: 'voyage', labelTr: 'Sefer' },
  { id: 'people', labelTr: 'Kişi sayıları' },
  { id: 'agent', labelTr: 'Acente' },
  { id: 'pda', labelTr: 'PDA' },
  { id: 'export', labelTr: 'Dosya' },
] as const;

function docUnknownCount(d: DossierDoc): { known: number; unknown: number } {
  let known = 0;
  let unknown = 0;
  for (const b of d.blocks) {
    if (b.kind === 'fields') {
      for (const f of b.items) {
        if (f.known) known++;
        else unknown++;
      }
    }
  }
  return { known, unknown };
}

export const DossierScreen: React.FC<{ fontLoader?: FontLoader }> = ({ fontLoader }) => {
  const { t } = useI18n();
  const ctx = useCaelus();
  const [now] = useState<Date>(() => ctx.now());
  const vessel = opsVesselOf(ctx);
  const origin = ctx.originPort ?? ctx.route?.origin ?? {
    unlocode: '—',
    name: 'Seçilmemiş Liman',
    country: '—',
    continentLabel: '—',
    regionLabel: '—',
    lat: 0,
    lon: 0,
    maxDepthMeters: 0,
    maxLoaMeters: 0,
    schengenGate: false,
    customs24h: false,
    ecaZone: false,
    breakwaterExit: [0, 0] as [number, number],
  };
  const destination = ctx.destinationPort ?? ctx.route?.destination ?? origin;
  const oneWayMin = ctx.evalBundle?.optimization?.oneWayDurationMinutes ?? 0;

  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<'arrival' | 'departure'>('arrival');
  const [etaLocal, setEtaLocal] = useState(() => toLocalTsi(new Date(now.getTime() + oneWayMin * 60000)));
  const [etaTouched, setEtaTouched] = useState(false);

  React.useEffect(() => {
    if (!etaTouched) {
      setEtaLocal(toLocalTsi(new Date(now.getTime() + oneWayMin * 60000)));
    }
  }, [origin.unlocode, destination.unlocode, oneWayMin, now, etaTouched]);
  const [voyageNo, setVoyageNo] = useState('');
  const [masterName, setMasterName] = useState('');
  const [callSign, setCallSign] = useState('');
  const [netTonnage, setNetTonnage] = useState('');
  const [crewCount, setCrewCount] = useState('');
  const [passengerCount, setPassengerCount] = useState('');
  const [cargo, setCargo] = useState('');
  const [remarks, setRemarks] = useState('');
  const [agentId, setAgentId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [built, setBuilt] = useState<{ key: string; data: BuiltPortCallDossier } | null>(null);

  const portOfCall = direction === 'arrival' ? destination : origin;
  const agents = useMemo(
    () => VERIFIED_PORT_AGENTS.filter((a) => a.unlocode === portOfCall.unlocode),
    [portOfCall.unlocode]
  );
  const agent = agents.find((a) => a.id === agentId) ?? null;

  const pda = useMemo(() => runPda(ctx, defaultPdaParams(ctx)), [ctx]);

  const input: PortCallDossierInput = useMemo(
    () => ({
      now,
      vessel: vessel.vessel,
      vesselIsDefault: vessel.isDefault,
      direction,
      departurePort: { name: origin.name, unlocode: origin.unlocode, country: origin.country },
      arrivalPort: { name: destination.name, unlocode: destination.unlocode, country: destination.country },
      etaLocal,
      voyageNo,
      masterName,
      callSign,
      netTonnage,
      crewCount,
      passengerCount,
      cargoDescription: cargo,
      remarks,
      agent: agent
        ? { name: agent.agencyName, address: agent.quayAddress, phone: agent.phone, licenseCode: agent.licenseCode }
        : null,
      expectedLoadFactorPct: ctx.params.expectedLoadFactorPct,
      pda: {
        lines: pda.proforma.lines.map((l) => ({ labelTr: l.labelTr, formulaTr: l.formulaTr, amountEur: l.amountEur })),
        totalEur: pda.proforma.totalEur,
      },
      pdaTariffLabelTr: REFERENCE_TARIFF_LABEL_TR,
    }),
    [now, vessel, direction, origin, destination, etaLocal, voyageNo, masterName, callSign, netTonnage, crewCount, passengerCount, cargo, remarks, agent, ctx.params.expectedLoadFactorPct, pda]
  );
  const inputKey = useMemo(() => JSON.stringify({ ...input, now: input.now.toISOString() }), [input]);
  const docs = useMemo(() => buildDossierDocuments(input), [input]);
  const totals = useMemo(
    () =>
      docs.reduce(
        (a, d) => {
          const c = docUnknownCount(d);
          return { known: a.known + c.known, unknown: a.unknown + c.unknown };
        },
        { known: 0, unknown: 0 }
      ),
    [docs]
  );
  const current = built && built.key === inputKey ? built.data : null;

  const provenance = calcProvenance('CAELUS liman dosyası (kayıtlı gemi verisi + girdiğiniz alanlar)', now, 70);
  const docEvidence = (d: DossierDoc): CalcEvidence => {
    const c = docUnknownCount(d);
    return {
      titleTr: `${d.titleTr} — alan durumu`,
      formulaTr: 'Bilinen alan = kayıtlı gemi verisi ya da sizin girdiğiniz değer · Bilinmeyen alan = boş çizgi (tahmin edilmez)',
      inputs: [
        { labelTr: 'Bilinen alan', value: c.known },
        { labelTr: 'Boş bırakılan alan', value: c.unknown },
      ],
      resultLabelTr: 'Dosya adı',
      resultValue: d.fileName,
      basisTr: 'Alan başlıkları IMO FAL Sözleşmesi Standart Formlarından uyarlanmıştır; yetkili makamın güncel resmî formu esastır.',
    };
  };

  const prepare = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await buildPortCallDossier(input, fontLoader ? { fontLoader } : {});
      setBuilt({ key: inputKey, data });
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Dosya hazırlanamadı.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenRoot testId="screen-dossier">
      <Section
        title={t('screens.dossier.title')}
        subtitle={`${vessel.labelTr} · ${origin.name} → ${destination.name}`}
      >
        <ol
          aria-label={t('screens.dossier.stepsAria')}
          data-testid="dossier-stepper"
          style={{ display: 'flex', gap: 4, listStyle: 'none', padding: 0, margin: 0, flexWrap: 'wrap' }}
        >
          {STEPS.map((s, i) => (
            <li key={s.id} style={{ minWidth: 0 }}>
              <button
                type="button"
                className={`cx-btn${i === step ? ' primary' : ''}`}
                aria-current={i === step ? 'step' : undefined}
                data-testid={`step-${s.id}`}
                onClick={() => setStep(i)}
              >
                {i + 1}. {s.labelTr}
              </button>
            </li>
          ))}
        </ol>
        {vessel.isDefault ? (
          <Note>{t('screens.dossier.defaultVesselBanner')}</Note>
        ) : null}
        <FreshnessBadge provenance={calcProvenance('IMO FAL 1–7 Dosya Hazırlığı', now, 88)} />
      </Section>

      {step === 0 ? (
        <Section title={t('screens.dossier.step1Title')} subtitle="Gemi bilgileri kayıtlı IMO verisinden gelir.">
          <Segmented<'arrival' | 'departure'>
            label="Yön"
            value={direction}
            options={[
              { value: 'arrival', labelTr: 'Varış' },
              { value: 'departure', labelTr: 'Kalkış' },
            ]}
            onChange={setDirection}
          />
          <FormGrid>
            <TextField
              label="ETA / ETD (TSİ)"
              type="datetime-local"
              value={etaLocal}
              onChange={(val) => {
                setEtaTouched(true);
                setEtaLocal(val);
              }}
              testId="dossier-eta"
            />
            <TextField label="Sefer numarası" value={voyageNo} onChange={setVoyageNo} placeholder={t('screens.dossier.blankDashPlaceholder')} testId="dossier-voyage" />
            <TextField label="Kaptanın adı" value={masterName} onChange={setMasterName} placeholder={t('screens.dossier.blankDashPlaceholder')} />
            <TextField label="Çağrı işareti" value={callSign} onChange={setCallSign} placeholder={t('screens.dossier.blankDashPlaceholder')} />
            <TextField label="Net tonaj (NT)" value={netTonnage} onChange={setNetTonnage} placeholder={t('screens.dossier.blankDashPlaceholder')} />
          </FormGrid>
          <Note>
            {t('screens.dossier.blankFieldsNote', { dash: FILL_LATER_TR })}
          </Note>
        </Section>
      ) : null}

      {step === 1 ? (
        <Section title={t('screens.dossier.step2Title')} subtitle="Sayıları siz girin; boş bırakılırsa belgede boş çizgi olur.">
          <FormGrid>
            <TextField label="Mürettebat sayısı" value={crewCount} onChange={setCrewCount} testId="dossier-crew" />
            <TextField label="Yolcu sayısı" value={passengerCount} onChange={setPassengerCount} testId="dossier-pax" />
          </FormGrid>
          <TextField label="Yükün kısa tanımı" value={cargo} onChange={setCargo} placeholder={t('screens.dossier.blankDashPlaceholder')} />
          <TextField label="Notlar" value={remarks} onChange={setRemarks} placeholder={t('screens.dossier.blankDashPlaceholder')} />
          <Note>
            {t('screens.dossier.registeredCapacityNote', {
              paxCap: n0(vessel.vessel.paxCapacity),
              carCap: n0(vessel.vessel.carCapacity),
              occ: n0(ctx.params.expectedLoadFactorPct),
              estPax: n0((vessel.vessel.paxCapacity * ctx.params.expectedLoadFactorPct) / 100),
            })}
          </Note>
        </Section>
      ) : null}

      {step === 2 ? (
        <Section title={t('screens.dossier.step3Title')} subtitle={`${portOfCall.name} (${portOfCall.unlocode}) uğrağı için`}>
          {agents.length > 0 ? (
            <SelectField
              label="Kayıtlı acente"
              value={agentId}
              options={[
                { value: '', labelTr: 'Acente seçilmedi (mektupta boş çizgi)' },
                ...agents.map((a) => ({ value: a.id, labelTr: a.agencyName })),
              ]}
              onChange={setAgentId}
            />
          ) : (
            <Note>
              {t('screens.dossier.noAgencyNote')}
            </Note>
          )}
          {agent ? (
            <div className="cx-note" data-testid="agent-card" style={{ overflowWrap: 'anywhere' }}>
              {agent.agencyName} · {agent.quayAddress} · {agent.phone} · {t('screens.dossier.registryPrefix')} {agent.licenseCode}
            </div>
          ) : null}
          <Note>{t('screens.dossier.bilingualLetterNote')}</Note>
        </Section>
      ) : null}

      {step === 3 ? (
        <Section title={t('screens.dossier.step4Title')} subtitle="Tahmini liman masrafı (belgeye eklenir).">
          <Pill tone="warn">{REFERENCE_TARIFF_LABEL_TR}</Pill>
          <Kpis
            items={[
              { labelTr: 'PDA toplamı', value: fmtEur(pda.proforma.totalEur) },
              { labelTr: 'Gros tonaj', value: `${n0(pda.proforma.grossTonnage)} GT` },
              { labelTr: 'Kalem', value: String(pda.proforma.lines.length) },
            ]}
          />
          <FreshnessBadge
            provenance={referenceTariffProvenance()}
            evidence={{
              titleTr: 'PDA teklifi',
              formulaTr: 'PDA = Σ (Sabit + GT × çarpan × €/GT + birim × €/birim)',
              inputs: [
                { labelTr: 'Gros tonaj', value: pda.proforma.grossTonnage },
                { labelTr: 'Yolcu (doluluk varsayımı)', value: pda.paxOnBoard },
              ],
              resultLabelTr: 'PDA toplamı',
              resultValue: `${n0(pda.proforma.totalEur)} €`,
              basisTr: REFERENCE_TARIFF_LABEL_TR,
            }}
          />
          <Note>{t('screens.dossier.pdaReferenceNote')}</Note>
        </Section>
      ) : null}

      {step === 4 ? (
        <>
          <Section title={t('screens.dossier.step5Title')} subtitle="FAL 1–7, özet, acente mektubu ve PDA teklifi tek PDF ve ZIP olarak indirilir.">
            <Kpis
              items={[
                { labelTr: 'Belge', value: String(docs.length) },
                { labelTr: 'Dolu alan', value: String(totals.known) },
                { labelTr: 'Boş çizgi', value: String(totals.unknown), sub: 'elle doldurulacak' },
              ]}
            />
            <div className="cx-row">
              <button type="button" className="cx-btn primary" disabled={busy} data-testid="dossier-prepare" onClick={prepare}>
                {busy ? 'Hazırlanıyor…' : current ? 'Yeniden hazırla' : 'Dosyayı hazırla'}
              </button>
              <button
                type="button"
                className="cx-btn"
                disabled={!current}
                data-testid="dossier-download-pdf"
                onClick={() => current && downloadBytes(`${current.zipFolder}_Tam_Dosya.pdf`, current.combinedPdf, 'application/pdf')}
              >
                {t('screens.dossier.downloadPdf')}
              </button>
              <button
                type="button"
                className="cx-btn"
                disabled={!current}
                data-testid="dossier-download-zip"
                onClick={() => current && downloadBytes(`${current.zipFolder}.zip`, current.zip, 'application/zip')}
              >
                {t('screens.dossier.downloadZip')}
              </button>
            </div>
            <div aria-live="polite" data-testid="dossier-status">
              {error ? (
                <span role="alert">
                  <Pill tone="risk">{t('screens.dossier.errorPrefix')}</Pill> <span className="cx-note">{error}</span>
                </span>
              ) : current ? (
                <span className="cx-note">
                  {t('screens.dossier.readySummary', {
                    count: current.files.length,
                    pdfKb: n0(current.combinedPdf.byteLength / 1024),
                    zipKb: n0(current.zip.byteLength / 1024),
                  })}
                </span>
              ) : (
                <span className="cx-note">{t('screens.dossier.rebuildHint')}</span>
              )}
            </div>
            <Note>
              {t('screens.dossier.falFootnote')}
            </Note>
          </Section>
          <Section title={t('screens.dossier.docListTitle')}>
            <DataTable<DossierDoc>
              testId="dossier-docs"
              caption="Dosyadaki belgeler"
              rows={docs}
              rowKey={(d) => d.id}
              rowProvenance={() => provenance}
              rowEvidence={docEvidence}
              columns={[
                {
                  key: 't',
                  headerTr: 'Belge',
                  widthPct: 54,
                  render: (d) => (
                    <div style={{ overflowWrap: 'anywhere' }}>
                      <strong>{d.titleTr}</strong>
                      <div className="cx-note">{d.fileName}</div>
                    </div>
                  ),
                },
                {
                  key: 'k',
                  headerTr: 'Dolu',
                  numeric: true,
                  widthPct: 20,
                  render: (d) => <span className="cx-num">{docUnknownCount(d).known}</span>,
                },
                {
                  key: 'u',
                  headerTr: 'Boş çizgi',
                  numeric: true,
                  widthPct: 26,
                  render: (d) => <span className="cx-num">{docUnknownCount(d).unknown}</span>,
                },
              ]}
            />
          </Section>
        </>
      ) : null}

      <div className="cx-row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="cx-btn" disabled={step === 0} data-testid="dossier-back" onClick={() => setStep((s) => Math.max(0, s - 1))}>
          {t('screens.dossier.backButton')}
        </button>
        <span className="cx-note" aria-live="polite">
          {t('screens.dossier.stepCounter', { step: step + 1, total: STEPS.length })}
          {etaLocal ? ` · ${fmtLocalDateTime(etaLocal)}` : ''}
        </span>
        <button
          type="button"
          className="cx-btn primary"
          disabled={step === STEPS.length - 1}
          data-testid="dossier-next"
          onClick={() => setStep((s) => Math.min(STEPS.length - 1, s + 1))}
        >
          {t('screens.dossier.nextButton')}
        </button>
      </div>
    </ScreenRoot>
  );
};
