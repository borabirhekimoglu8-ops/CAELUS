import React, { useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { OPERATION_FINDINGS } from './findings';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import {
  DataTable,
  FreshnessBadge,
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
  fmtLocalDateTime,
  type BuiltPortCallDossier,
  type DossierDoc,
  type PortCallDossierInput,
} from '../../exports/portCallDossier';
import type { FontLoader } from '../../exports/pdfKit';
import type { CalcEvidence } from '../../platform/types';
import {
  fmtLocaleEur,
  localizeChargeLine,
  localizeDossierDocTitle,
  localizeFillLater,
  localizeReferenceTariffLabel,
} from '../screenLocale';
import {
  calcProvenance,
  downloadBytes,
  FormGrid,
  opsVesselOf,
  referenceTariffProvenance,
  TextField,
  toLocalTsi,
} from './shared';
import { defaultPdaParams, n0, runPda } from './scenarios';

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
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const [now] = useState<Date>(() => ctx.now());
  const vessel = opsVesselOf(ctx, locale);
  const unselectedPortName = pickLocaleText(
    { tr: 'Seçilmemiş Liman', en: 'Unselected Port', el: 'Μη επιλεγμένος λιμένας', fr: 'Port non sélectionné' },
    locale
  );
  const origin = ctx.originPort ?? ctx.route?.origin ?? {
    unlocode: '—',
    name: unselectedPortName,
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
  const optOneWay = ctx.evalBundle?.optimization?.oneWayDurationMinutes ?? 0;
  const oneWayMin =
    optOneWay > 0
      ? optOneWay
      : ctx.route
        ? ((ctx.route.totalDistanceNm || 0) / Math.max(1, ctx.params.speedKnots)) * 60
        : 0;

  const steps = [
    { id: 'voyage', labelTr: pickLocaleText({ tr: 'Sefer', en: 'Voyage' }, locale) },
    { id: 'people', labelTr: pickLocaleText({ tr: 'Kişi sayıları', en: 'Headcount' }, locale) },
    { id: 'agent', labelTr: pickLocaleText({ tr: 'Acente', en: 'Agent' }, locale) },
    { id: 'pda', labelTr: 'PDA' },
    { id: 'export', labelTr: pickLocaleText({ tr: 'Dosya', en: 'Export' }, locale) },
  ] as const;

  const [step, setStep] = useState(0);
  const [direction, setDirection] = useState<'arrival' | 'departure'>('arrival');
  const [etaLocal, setEtaLocal] = useState(() =>
    toLocalTsi(new Date(now.getTime() + oneWayMin * 60000))
  );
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
  const refTariffLabel = localizeReferenceTariffLabel(locale);

  const input: PortCallDossierInput = useMemo(
    () => ({
      now,
      vessel: vessel.vessel,
      vesselIsDefault: vessel.isDefault,
      direction,
      departurePort: { name: origin.name, unlocode: origin.unlocode, country: origin.country },
      arrivalPort: {
        name: destination.name,
        unlocode: destination.unlocode,
        country: destination.country,
      },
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
        ? {
            name: agent.agencyName,
            address: agent.quayAddress,
            phone: agent.phone,
            licenseCode: agent.licenseCode,
          }
        : null,
      expectedLoadFactorPct: ctx.params.expectedLoadFactorPct,
      pda: {
        lines: pda.proforma.lines.map((l) => {
          const loc = localizeChargeLine(l, locale);
          return { labelTr: loc.label, formulaTr: loc.formula, amountEur: l.amountEur };
        }),
        totalEur: pda.proforma.totalEur,
      },
      pdaTariffLabelTr: refTariffLabel,
    }),
    [
      now,
      vessel,
      direction,
      origin,
      destination,
      etaLocal,
      voyageNo,
      masterName,
      callSign,
      netTonnage,
      crewCount,
      passengerCount,
      cargo,
      remarks,
      agent,
      ctx.params.expectedLoadFactorPct,
      pda,
      locale,
      refTariffLabel,
    ]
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

  const provenance = calcProvenance(
    pickLocaleText(
      {
        tr: 'CAELUS liman dosyası (kayıtlı gemi verisi + girdiğiniz alanlar)',
        en: 'CAELUS port dossier (registered vessel particulars + user entries)',
      },
      locale
    ),
    now,
    70
  );
  const say = OPERATION_FINDINGS[locale].dossier;
  useFinding({ title: totals.unknown === 0 ? say.ready : say.open(totals.unknown), lead: say.docs(docs.length, portOfCall.name) });
  const docEvidence = (d: DossierDoc): CalcEvidence => {
    const c = docUnknownCount(d);
    const title = localizeDossierDocTitle(d.id, d.titleTr, locale);
    return {
      titleTr: pickLocaleText({ tr: `${title} — alan durumu`, en: `${title} — field status` }, locale),
      formulaTr: pickLocaleText(
        {
          tr: 'Bilinen alan = kayıtlı gemi verisi ya da sizin girdiğiniz değer · Bilinmeyen alan = boş çizgi (tahmin edilmez)',
          en: 'Known field = registered vessel data or user entry · Unknown field = blank line (never fabricated)',
        },
        locale
      ),
      inputs: [
        { labelTr: pickLocaleText({ tr: 'Bilinen alan', en: 'Populated fields' }, locale), value: c.known },
        { labelTr: pickLocaleText({ tr: 'Boş bırakılan alan', en: 'Blank fields' }, locale), value: c.unknown },
      ],
      resultLabelTr: pickLocaleText({ tr: 'Dosya adı', en: 'File name' }, locale),
      resultValue: d.fileName,
      basisTr: pickLocaleText(
        {
          tr: 'Alan başlıkları IMO FAL Sözleşmesi Standart Formlarından uyarlanmıştır; yetkili makamın güncel resmî formu esastır.',
          en: 'Field structure aligns with IMO FAL Convention Standard Forms; the local port authority official form governs.',
        },
        locale
      ),
    };
  };

  const prepare = async () => {
    setBusy(true);
    setError(null);
    try {
      const data = await buildPortCallDossier(input, fontLoader ? { fontLoader } : {});
      setBuilt({ key: inputKey, data });
    } catch (e) {
      setError(
        e instanceof Error
          ? e.message
          : pickLocaleText({ tr: 'Dosya hazırlanamadı.', en: 'Could not prepare dossier.' }, locale)
      );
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
          {steps.map((s, i) => (
            <li key={s.id} style={{ minWidth: 0 }}>
              <button
                type="button"
                className={`cx-btn${i === step ? ' primary' : ''}`}
                aria-current={i === step ? 'step' : undefined}
                data-testid={`step-${s.id}`}
                onClick={() => setStep(i)}
              >
                {`${i + 1}. ${s.labelTr}`}
              </button>
            </li>
          ))}
        </ol>
        {vessel.isDefault ? (
          <Note>
            {pickLocaleText(
              {
                tr: 'Gemi seçilmedi — gemi alanları bir gemi seçilene kadar belgede boş çizgi olarak kalır.',
                en: 'No vessel selected — vessel fields remain blank lines on generated documents until a ship is chosen.',
                el: 'Δεν επιλέχθηκε πλοίο — τα πεδία πλοίου μένουν κενά στα έγγραφα έως ότου επιλεγεί πλοίο.',
                fr: 'Aucun navire sélectionné — les champs du navire restent vierges sur les documents tant qu’un navire n’est pas choisi.',
              },
              locale
            )}
          </Note>
        ) : null}
        <FreshnessBadge
          provenance={calcProvenance(
            pickLocaleText(
              { tr: 'IMO FAL 1–7 Dosya Hazırlığı', en: 'IMO FAL 1–7 Dossier Preparation' },
              locale
            ),
            now,
            88
          )}
        />
      </Section>

      {step === 0 ? (
        <Section
          title={t('screens.dossier.step1Title')}
          subtitle={pickLocaleText(
            {
              tr: 'Gemi bilgileri kayıtlı IMO verisinden gelir.',
              en: 'Vessel particulars are populated from the registered IMO record.',
            },
            locale
          )}
        >
          <Segmented<'arrival' | 'departure'>
            label={pickLocaleText({ tr: 'Yön', en: 'Direction' }, locale)}
            value={direction}
            options={[
              { value: 'arrival', labelTr: pickLocaleText({ tr: 'Varış', en: 'Arrival' }, locale) },
              {
                value: 'departure',
                labelTr: pickLocaleText({ tr: 'Kalkış', en: 'Departure' }, locale),
              },
            ]}
            onChange={setDirection}
          />
          <FormGrid>
            <TextField
              label={pickLocaleText({ tr: 'ETA / ETD (TSİ)', en: 'ETA / ETD (Local UTC+3)' }, locale)}
              type="datetime-local"
              value={etaLocal}
              onChange={(val) => {
                setEtaTouched(true);
                setEtaLocal(val);
              }}
              testId="dossier-eta"
            />
            <TextField
              label={pickLocaleText({ tr: 'Sefer numarası', en: 'Voyage number' }, locale)}
              value={voyageNo}
              onChange={setVoyageNo}
              placeholder={t('screens.dossier.blankDashPlaceholder')}
              testId="dossier-voyage"
            />
            <TextField
              label={pickLocaleText({ tr: 'Kaptanın adı', en: 'Master’s name' }, locale)}
              value={masterName}
              onChange={setMasterName}
              placeholder={t('screens.dossier.blankDashPlaceholder')}
            />
            <TextField
              label={pickLocaleText({ tr: 'Çağrı işareti', en: 'Call sign' }, locale)}
              value={callSign}
              onChange={setCallSign}
              placeholder={t('screens.dossier.blankDashPlaceholder')}
            />
            <TextField
              label={pickLocaleText({ tr: 'Net tonaj (NT)', en: 'Net tonnage (NT)' }, locale)}
              value={netTonnage}
              onChange={setNetTonnage}
              placeholder={t('screens.dossier.blankDashPlaceholder')}
            />
          </FormGrid>
          <Note>{t('screens.dossier.blankFieldsNote', { dash: localizeFillLater(locale) })}</Note>
        </Section>
      ) : null}

      {step === 1 ? (
        <Section
          title={t('screens.dossier.step2Title')}
          subtitle={pickLocaleText(
            {
              tr: 'Sayıları siz girin; boş bırakılırsa belgede boş çizgi olur.',
              en: 'Enter actual counts; blank inputs remain blank lines on the forms.',
            },
            locale
          )}
        >
          <FormGrid>
            <TextField
              label={pickLocaleText({ tr: 'Mürettebat sayısı', en: 'Crew count' }, locale)}
              value={crewCount}
              onChange={setCrewCount}
              testId="dossier-crew"
            />
            <TextField
              label={pickLocaleText({ tr: 'Yolcu sayısı', en: 'Passenger count' }, locale)}
              value={passengerCount}
              onChange={setPassengerCount}
              testId="dossier-pax"
            />
          </FormGrid>
          <TextField
            label={pickLocaleText({ tr: 'Yükün kısa tanımı', en: 'Brief cargo description' }, locale)}
            value={cargo}
            onChange={setCargo}
            placeholder={t('screens.dossier.blankDashPlaceholder')}
          />
          <TextField
            label={pickLocaleText({ tr: 'Notlar', en: 'Remarks' }, locale)}
            value={remarks}
            onChange={setRemarks}
            placeholder={t('screens.dossier.blankDashPlaceholder')}
          />
          <Note>
            {t('screens.dossier.registeredCapacityNote', {
              paxCap: n0(vessel.vessel.paxCapacity, locale),
              carCap: n0(vessel.vessel.carCapacity, locale),
              occ: n0(ctx.params.expectedLoadFactorPct, locale),
              estPax: n0((vessel.vessel.paxCapacity * ctx.params.expectedLoadFactorPct) / 100, locale),
            })}
          </Note>
        </Section>
      ) : null}

      {step === 2 ? (
        <Section
          title={t('screens.dossier.step3Title')}
          subtitle={pickLocaleText(
            {
              tr: `${portOfCall.name} (${portOfCall.unlocode}) uğrağı için`,
              en: `For port call at ${portOfCall.name} (${portOfCall.unlocode})`,
            },
            locale
          )}
        >
          {agents.length > 0 ? (
            <SelectField
              label={pickLocaleText({ tr: 'Kayıtlı acente', en: 'Registered agent' }, locale)}
              value={agentId}
              options={[
                {
                  value: '',
                  labelTr: pickLocaleText(
                    {
                      tr: 'Acente seçilmedi (mektupta boş çizgi)',
                      en: 'No agent selected (blank line in letter)',
                    },
                    locale
                  ),
                },
                ...agents.map((a) => ({ value: a.id, labelTr: a.agencyName })),
              ]}
              onChange={setAgentId}
            />
          ) : (
            <Note>{t('screens.dossier.noAgencyNote')}</Note>
          )}
          {agent ? (
            <div className="cx-note" data-testid="agent-card" style={{ overflowWrap: 'anywhere' }}>
              {`${agent.agencyName} · ${agent.quayAddress} · ${agent.phone} · ${t('screens.dossier.registryPrefix')} ${agent.licenseCode}`}
            </div>
          ) : null}
          <Note>{t('screens.dossier.bilingualLetterNote')}</Note>
        </Section>
      ) : null}

      {step === 3 ? (
        <Section
          title={t('screens.dossier.step4Title')}
          subtitle={pickLocaleText(
            {
              tr: 'Tahmini liman masrafı (belgeye eklenir).',
              en: 'Proforma port disbursement account included in dossier.',
            },
            locale
          )}
        >
          <Pill tone="warn">{refTariffLabel}</Pill>
          <Kpis
            items={[
              {
                labelTr: pickLocaleText({ tr: 'PDA toplamı', en: 'PDA total' }, locale),
                value: fmtLocaleEur(pda.proforma.totalEur, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Gros tonaj', en: 'Gross tonnage' }, locale),
                value: `${n0(pda.proforma.grossTonnage, locale)} GT`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Kalem', en: 'Items' }, locale),
                value: String(pda.proforma.lines.length),
              },
            ]}
          />
          <FreshnessBadge
            provenance={referenceTariffProvenance(locale)}
            evidence={{
              titleTr: pickLocaleText({ tr: 'PDA teklifi', en: 'PDA proforma' }, locale),
              formulaTr: pickLocaleText(
                {
                  tr: 'PDA = Σ (Sabit + GT × çarpan × €/GT + birim × €/birim)',
                  en: 'PDA = Σ (Fixed + GT × factor × €/GT + units × €/unit)',
                },
                locale
              ),
              inputs: [
                {
                  labelTr: pickLocaleText({ tr: 'Gros tonaj', en: 'Gross tonnage' }, locale),
                  value: pda.proforma.grossTonnage,
                },
                {
                  labelTr: pickLocaleText(
                    { tr: 'Yolcu (doluluk varsayımı)', en: 'Passengers (load assumption)' },
                    locale
                  ),
                  value: pda.paxOnBoard,
                },
              ],
              resultLabelTr: pickLocaleText({ tr: 'PDA toplamı', en: 'PDA total' }, locale),
              resultValue: `${n0(pda.proforma.totalEur, locale)} €`,
              basisTr: refTariffLabel,
            }}
          />
          <Note>{t('screens.dossier.pdaReferenceNote')}</Note>
        </Section>
      ) : null}

      {step === 4 ? (
        <>
          <Section
            title={t('screens.dossier.step5Title')}
            subtitle={pickLocaleText(
              {
                tr: 'FAL 1–7, özet, acente mektubu ve PDA teklifi tek PDF ve ZIP olarak indirilir.',
                en: 'FAL 1–7, summary, agency letter, and PDA proforma download as combined PDF and ZIP.',
              },
              locale
            )}
          >
            <Kpis
              items={[
                { labelTr: pickLocaleText({ tr: 'Belge', en: 'Documents' }, locale), value: String(docs.length) },
                { labelTr: pickLocaleText({ tr: 'Dolu alan', en: 'Populated' }, locale), value: String(totals.known) },
                {
                  labelTr: pickLocaleText({ tr: 'Boş çizgi', en: 'Blank lines' }, locale),
                  value: String(totals.unknown),
                  sub: pickLocaleText({ tr: 'elle doldurulacak', en: 'to complete manually' }, locale),
                },
              ]}
            />
            <div className="cx-row">
              <button
                type="button"
                className="cx-btn primary"
                disabled={busy}
                data-testid="dossier-prepare"
                onClick={prepare}
              >
                {busy
                  ? pickLocaleText({ tr: 'Hazırlanıyor…', en: 'Preparing…' }, locale)
                  : current
                    ? pickLocaleText({ tr: 'Yeniden hazırla', en: 'Rebuild dossier' }, locale)
                    : pickLocaleText({ tr: 'Dosyayı hazırla', en: 'Prepare dossier' }, locale)}
              </button>
              <button
                type="button"
                className="cx-btn"
                disabled={!current}
                data-testid="dossier-download-pdf"
                onClick={() =>
                  current &&
                  downloadBytes(
                    `${current.zipFolder}_${pickLocaleText(
                      { tr: 'Tam_Dosya', en: 'Full_Dossier' },
                      locale
                    )}.pdf`,
                    current.combinedPdf,
                    'application/pdf'
                  )
                }
              >
                {t('screens.dossier.downloadPdf')}
              </button>
              <button
                type="button"
                className="cx-btn"
                disabled={!current}
                data-testid="dossier-download-zip"
                onClick={() =>
                  current && downloadBytes(`${current.zipFolder}.zip`, current.zip, 'application/zip')
                }
              >
                {t('screens.dossier.downloadZip')}
              </button>
            </div>
            <div aria-live="polite" data-testid="dossier-status">
              {error ? (
                <span role="alert">
                  <Pill tone="risk">{t('screens.dossier.errorPrefix')}</Pill>{' '}
                  <span className="cx-note">{error}</span>
                </span>
              ) : current ? (
                <span className="cx-note">
                  {t('screens.dossier.readySummary', {
                    count: current.files.length,
                    pdfKb: n0(current.combinedPdf.byteLength / 1024, locale),
                    zipKb: n0(current.zip.byteLength / 1024, locale),
                  })}
                </span>
              ) : (
                <span className="cx-note">{t('screens.dossier.rebuildHint')}</span>
              )}
            </div>
            <Note>{t('screens.dossier.falFootnote')}</Note>
          </Section>
          <Section title={t('screens.dossier.docListTitle')}>
            <DataTable<DossierDoc>
              testId="dossier-docs"
              caption={pickLocaleText({ tr: 'Dosyadaki belgeler', en: 'Dossier documents' }, locale)}
              rows={docs}
              rowKey={(d) => d.id}
              rowProvenance={() => provenance}
              rowEvidence={docEvidence}
              columns={[
                {
                  key: 't',
                  headerTr: pickLocaleText({ tr: 'Belge', en: 'Document' }, locale),
                  widthPct: 54,
                  render: (d) => (
                    <div style={{ overflowWrap: 'anywhere' }}>
                      <strong>{localizeDossierDocTitle(d.id, d.titleTr, locale)}</strong>
                      <div className="cx-note">{d.fileName}</div>
                    </div>
                  ),
                },
                {
                  key: 'k',
                  headerTr: pickLocaleText({ tr: 'Dolu', en: 'Filled' }, locale),
                  numeric: true,
                  widthPct: 20,
                  render: (d) => <span className="cx-num">{docUnknownCount(d).known}</span>,
                },
                {
                  key: 'u',
                  headerTr: pickLocaleText({ tr: 'Boş çizgi', en: 'Blank' }, locale),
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
        <button
          type="button"
          className="cx-btn"
          disabled={step === 0}
          data-testid="dossier-back"
          onClick={() => setStep((s) => Math.max(0, s - 1))}
        >
          {t('screens.dossier.backButton')}
        </button>
        <span className="cx-note" aria-live="polite">
          {t('screens.dossier.stepCounter', { step: step + 1, total: steps.length })}
          {etaLocal ? ` · ${fmtLocalDateTime(etaLocal)}` : ''}
        </span>
        <button
          type="button"
          className="cx-btn primary"
          disabled={step === steps.length - 1}
          data-testid="dossier-next"
          onClick={() => setStep((s) => Math.min(steps.length - 1, s + 1))}
        >
          {t('screens.dossier.nextButton')}
        </button>
      </div>
    </ScreenRoot>
  );
};
