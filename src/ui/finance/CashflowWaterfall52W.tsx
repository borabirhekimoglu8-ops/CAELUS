import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  NumberField,
  Pill,
  ScreenRoot,
  Section,
  SelectField,
  Segmented,
  SliderField,
  fmtEur,
  fmtInt,
  fmtSignedEur,
} from '../primitives';
import {
  compareOtaTerms,
  termsWithOta,
  type CashflowResult,
  type ChannelCollectionRow,
  type OtaComparison,
  type WeekRow,
} from '../../engines/financeCrewSeason/cashflow';
import { buildCashflowInputs } from '../../engines/financeCrewSeason/cashflowInputs';
import {
  bridgeEvidence,
  channelEvidence,
  comparisonEvidence,
  crunchCountEvidence,
  minCashEvidence,
  peakFundingEvidence,
  weekEvidence,
  collectionTotalEvidence,
} from '../../engines/financeCrewSeason/evidence';
import { fmtIsoTr } from '../../engines/financeCrewSeason/dateUtil';
import { getActiveLocale, pickLocaleText, useI18n } from '../../i18n';
import { useFinding, useOnPage } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { TidePicture } from '../../screens/horizon/Picture';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

function fmtIsoDate(iso: string, locale: ActiveLocaleCode, intlLocale: string): string {
  if (locale === 'tr') return fmtIsoTr(iso);
  const ts = Date.parse(`${iso}T00:00:00Z`);
  if (!Number.isFinite(ts)) return iso;
  return new Intl.DateTimeFormat(intlLocale, {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(ts));
}

function localizeChannelName(id: string, fallbackTr: string, locale: ActiveLocaleCode): string {
  if (locale === 'tr') return fallbackTr;
  const map: Record<string, { en: string; el: string; fr: string }> = {
    direct_web: { en: 'Direct Web & App', el: 'Άμεσο Web & App', fr: 'Web & App direct' },
    global_ota: { en: 'Global OTA', el: 'Διεθνείς OTA', fr: 'OTA internationaux' },
    local_agency: { en: 'Local Travel Agencies', el: 'Τοπικά Πρακτορεία', fr: 'Agences locales' },
    tour_operator: { en: 'Tour Operators & Groups', el: 'Τουρ Οπερέιτορ & Γκρουπ', fr: 'Voyagistes & groupes' },
    corporate_b2b: { en: 'Corporate B2B', el: 'Εταιρικό B2B', fr: 'B2B Entreprises' },
    port_desk: { en: 'Port Ticket Office', el: 'Εκδοτήριο Λιμένα', fr: 'Guichet portuaire' },
    port_box_office: { en: 'Port Box Office', el: 'Εκδοτήριο Λιμένα', fr: 'Billetterie portuaire' },
    vehicle_cargo: { en: 'Vehicle & Freight Deck', el: 'Οχήματα & Φορτίο', fr: 'Pont véhicules & fret' },
  };
  const entry = map[id];
  if (!entry) return fallbackTr;
  return locale === 'el' ? entry.el : locale === 'fr' ? entry.fr : entry.en;
}

/** SVG waterfall: floating bar from previous to current cumulative + cumulative line + buffer threshold. */
export function CashWaterfallChart({ r }: { r: CashflowResult }) {
  const { t, locale } = useI18n();
  const W = 520;
  const H = 220;
  const padL = 46;
  const padR = 8;
  const padT = 10;
  const padB = 26;
  const buf = r.inputs.bufferEur;
  const opening = r.inputs.openingCashEur;
  const vals: number[] = [0, buf, opening];
  let prev = opening;
  for (const w of r.weeks) {
    vals.push(w.cumulativeEur, prev);
    prev = w.cumulativeEur;
  }
  const lo = Math.min(...vals);
  const hi = Math.max(...vals);
  const span = Math.max(1, hi - lo);
  const y = (v: number): number => padT + ((hi - v) / span) * (H - padT - padB);
  const slot = (W - padL - padR) / r.weeks.length;
  const bw = Math.max(2, slot * 0.72);
  const xOf = (i: number): number => padL + slot * i + (slot - bw) / 2;
  let p = opening;
  const bars = r.weeks.map((w) => {
    const from = p;
    p = w.cumulativeEur;
    return { w, top: y(Math.max(from, w.cumulativeEur)), bottom: y(Math.min(from, w.cumulativeEur)) };
  });
  const line = r.weeks.map((w, i) => `${(xOf(i) + bw / 2).toFixed(1)},${y(w.cumulativeEur).toFixed(1)}`).join(' ');
  const ticks = [lo, (lo + hi) / 2, hi];
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      width="100%"
      role="img"
      data-testid="cash-chart"
      aria-label={pickLocaleText(
        {
          tr: `52 haftalık nakit şelalesi. En düşük nakit ${fmtSignedEur(r.minCashEur)} (hafta ${r.minCashWeekIndex + 1}); kapanış ${fmtSignedEur(r.closingCashEur)}; sıkışık hafta ${r.crunchWeeks.length}.`,
          en: `52-week cash waterfall. Minimum cash ${fmtSignedEur(r.minCashEur)} (week ${r.minCashWeekIndex + 1}); closing ${fmtSignedEur(r.closingCashEur)}; crunch weeks ${r.crunchWeeks.length}.`,
          el: `Καταρράκτης ρευστότητας 52 εβδομάδων. Ελάχιστα διαθέσιμα ${fmtSignedEur(r.minCashEur)} (εβδομάδα ${r.minCashWeekIndex + 1})· κλείσιμο ${fmtSignedEur(r.closingCashEur)}· κρίσιμες εβδομάδες ${r.crunchWeeks.length}.`,
          fr: `Cascade de trésorerie 52 semaines. Trésorerie min. ${fmtSignedEur(r.minCashEur)} (semaine ${r.minCashWeekIndex + 1}) ; clôture ${fmtSignedEur(r.closingCashEur)} ; semaines tendues ${r.crunchWeeks.length}.`,
        },
        locale
      )}
      style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
    >
      {ticks.map((tick) => (
        <g key={tick}>
          <line x1={padL} x2={W - padR} y1={y(tick)} y2={y(tick)} stroke="var(--cx-line)" />
          <text x={padL - 4} y={y(tick) + 3} textAnchor="end" fontSize="9" fill="var(--cx-text-3)">
            {fmtInt(tick / 1000)} {t('ui.unitThousandEur')}
          </text>
        </g>
      ))}
      <line x1={padL} x2={W - padR} y1={y(0)} y2={y(0)} stroke="var(--cx-line-strong)" />
      <line x1={padL} x2={W - padR} y1={y(buf)} y2={y(buf)} stroke="var(--cx-warn)" strokeDasharray="4 3" />
      <text x={W - padR} y={y(buf) - 3} textAnchor="end" fontSize="9" fill="var(--cx-warn)">
        {t('ui.bufferLabel')}
      </text>
      {bars.map(({ w, top, bottom }, i) => (
        <rect
          key={w.index}
          x={xOf(i)}
          y={top}
          width={bw}
          height={Math.max(1, bottom - top)}
          fill={w.netEur >= 0 ? 'var(--cx-ok)' : 'var(--cx-risk)'}
          opacity={0.75}
        />
      ))}
      <polyline points={line} fill="none" stroke="var(--cx-brass)" strokeWidth="1.6" />
      {r.weeks.map((w, i) =>
        w.belowBuffer ? (
          <rect key={`c${w.index}`} x={xOf(i)} y={H - padB + 3} width={bw} height={4} fill="var(--cx-risk)" />
        ) : null
      )}
      {[0, 12, 25, 38, 51].map((i) => (
        <text key={i} x={xOf(i) + bw / 2} y={H - 6} textAnchor="middle" fontSize="9" fill="var(--cx-text-2)">
          {t('ui.weekPrefixH')}{i + 1}
        </text>
      ))}
    </svg>
  );
}

interface BridgeRow {
  id: string;
  labelTr: string;
  amount: number;
  note: string;
}

export function bridgeRows(r: CashflowResult, locale?: ActiveLocaleCode): BridgeRow[] {
  const loc = locale ?? getActiveLocale();
  const tot = r.totals;
  return [
    {
      id: 'open',
      labelTr: pickLocaleText({ tr: 'Açılış nakdi', en: 'Opening cash', el: 'Αρχικό ταμείο', fr: 'Trésorerie initiale' }, loc),
      amount: r.inputs.openingCashEur,
      note: pickLocaleText(
        { tr: 'Kullanıcı kasa açılış parametresi', en: 'User opening cash parameter', el: 'Παράμετρος αρχικού ταμείου', fr: 'Paramètre de trésorerie initiale' },
        loc
      ),
    },
    {
      id: 'coll',
      labelTr: pickLocaleText({ tr: 'Tahsilat', en: 'Collections', el: 'Εισπράξεις', fr: 'Encaissements' }, loc),
      amount: tot.collectionEur,
      note: pickLocaleText(
        { tr: 'Kanal tahakkuku + vade (pencere içi)', en: 'Channel accruals + settlement term (in window)', el: 'Έσοδα καναλιών + προθεσμία είσπραξης', fr: 'Ventes par canal + délai encaissement (dans la fenêtre)' },
        loc
      ),
    },
    {
      id: 'rel',
      labelTr: pickLocaleText({ tr: 'Teminat iadesi', en: 'Guarantee release', el: 'Αποδέσμευση εγγύησης', fr: 'Libération caution' }, loc),
      amount: tot.guaranteeReleaseEur,
      note: pickLocaleText(
        { tr: 'Teminat süresi dolunca serbest kalan tutar', en: 'Amount released at guarantee expiry', el: 'Ποσό που αποδεσμεύεται στη λήξη εγγύησης', fr: 'Montant libéré à l’échéance de caution' },
        loc
      ),
    },
    {
      id: 'fuel',
      labelTr: pickLocaleText({ tr: 'Yakıt (peşin)', en: 'Fuel (upfront)', el: 'Καύσιμα (μετρητοίς)', fr: 'Carburant (comptant)' }, loc),
      amount: -tot.fuelEur,
      note: pickLocaleText(
        { tr: 'Günlük yakıt × işletme günü; peşin ödenir', en: 'Daily fuel × operating days; paid upfront', el: 'Ημερήσια καύσιμα × ημέρες λειτουργίας· προπληρωμή', fr: 'Carburant quotidien × jours d’exploitation ; payé comptant' },
        loc
      ),
    },
    {
      id: 'port',
      labelTr: pickLocaleText({ tr: 'Liman masrafları', en: 'Port disbursements', el: 'Λιμενικά τέλη', fr: 'Frais portuaires' }, loc),
      amount: -tot.portEur,
      note: pickLocaleText(
        { tr: 'Günlük liman masrafı × işletme günü', en: 'Daily port cost × operating days', el: 'Ημερήσιο λιμενικό κόστος × ημέρες λειτουργίας', fr: 'Coût portuaire quotidien × jours d’exploitation' },
        loc
      ),
    },
    {
      id: 'carbon',
      labelTr: pickLocaleText({ tr: 'Karbon', en: 'Carbon (ETS)', el: 'Άνθρακας (ETS)', fr: 'Carbone (ETS)' }, loc),
      amount: -tot.carbonEur,
      note: pickLocaleText(
        { tr: 'Günlük karbon bedeli × işletme günü', en: 'Daily carbon allowance cost × operating days', el: 'Ημερήσιο κόστος άνθρακα × ημέρες λειτουργίας', fr: 'Coût carbone quotidien × jours d’exploitation' },
        loc
      ),
    },
    {
      id: 'pay',
      labelTr: pickLocaleText({ tr: 'Personel', en: 'Crew & payroll', el: 'Πλήρωμα & μισθοδοσία', fr: 'Équipage & paie' }, loc),
      amount: -tot.payrollEur,
      note: pickLocaleText(
        { tr: 'Aylık bordro × 12 ÷ 52 hafta', en: 'Monthly payroll × 12 ÷ 52 weeks', el: 'Μηνιαία μισθοδοσία × 12 ÷ 52 εβδομάδες', fr: 'Masse salariale mensuelle × 12 ÷ 52 semaines' },
        loc
      ),
    },
    {
      id: 'cls',
      labelTr: pickLocaleText({ tr: 'Klas / havuz', en: 'Class / drydock', el: 'Κλάση / δεξαμενισμός', fr: 'Classe / cale sèche' }, loc),
      amount: -tot.classEur,
      note: pickLocaleText(
        { tr: 'Havuz haftasında toplu + kalanı eşit dağılım', en: 'Lump sum in drydock week + even spread of balance', el: 'Εφάπαξ στην εβδομάδα δεξαμενισμού + ισόποση κατανομή', fr: 'Forfait en semaine de cale sèche + lissage du solde' },
        loc
      ),
    },
    {
      id: 'blk',
      labelTr: pickLocaleText({ tr: 'Teminat blokesi', en: 'Guarantee lock', el: 'Δέσμευση εγγύησης', fr: 'Blocage caution' }, loc),
      amount: -tot.guaranteeBlockEur,
      note: pickLocaleText(
        { tr: 'Bloke edilen nakit', en: 'Blocked collateral cash', el: 'Δεσμευμένα μετρητά εγγύησης', fr: 'Trésorerie bloquée en caution' },
        loc
      ),
    },
    {
      id: 'close',
      labelTr: pickLocaleText({ tr: 'Kapanış nakdi', en: 'Closing cash', el: 'Τελικό ταμείο', fr: 'Trésorerie finale' }, loc),
      amount: r.closingCashEur,
      note: pickLocaleText(
        { tr: 'Açılış + Σ haftalık net', en: 'Opening + Σ weekly net cash', el: 'Αρχικό + Σ εβδομαδιαίου καθαρού', fr: 'Initial + Σ flux nets hebdomadaires' },
        loc
      ),
    },
  ];
}

export const CashflowWaterfall52W: React.FC = () => {
  const { t, locale, intlLocale } = useI18n();
  const ctx = useCaelus();
  const now = ctx.now();
  const [otaDays, setOtaDays] = useState<15 | 30>(30);
  const [basis, setBasis] = useState<'net' | 'gross'>('net');
  const [buffer, setBuffer] = useState<number>(100_000);
  const [opening, setOpening] = useState<number>(120_000);
  const [guarantee, setGuarantee] = useState<number>(75_000);
  const [guaranteeWeeks, setGuaranteeWeeks] = useState<number>(26);
  const [dockWeek, setDockWeek] = useState<number>(0);

  const guaranteeLabel = pickLocaleText(
    { tr: 'Liman teminat mektubu', en: 'Port guarantee bond', el: 'Εγγυητική επιστολή λιμένα', fr: 'Caution bancaire portuaire' },
    locale
  );

  const inp = useMemo(
    () =>
      buildCashflowInputs(ctx, {
        revenueBasis: basis,
        termsDays: termsWithOta(otaDays),
        bufferEur: buffer,
        openingCashEur: opening,
        dockWeek,
        guarantees: [
          {
            id: 'g1',
            labelTr: guaranteeLabel,
            amountEur: Math.max(0, guarantee),
            startWeek: 1,
            durationWeeks: guaranteeWeeks,
            blockedPct: 100,
          },
        ],
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [ctx.commercial, ctx.maintenance, ctx.evalBundle, basis, otaDays, buffer, opening, dockWeek, guarantee, guaranteeWeeks, guaranteeLabel]
  );
  const cmp = useMemo(() => (inp ? compareOtaTerms(inp) : null), [inp]);
  const say = COMPANY_FINDINGS[locale].cash;
  const onPage = useOnPage();
  const [chosenWeek, setChosenWeek] = useState<number | null>(null);
  const year = cmp && (otaDays === 15 ? cmp.t15 : cmp.t30);
  const dayOf = (week: number) => new Date(`${year?.weeks[week].startIso}T00:00:00Z`).toLocaleDateString(intlLocale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  // What to start with so that the deepest week still has something in hand, rounded up to ten thousand.
  const needed = year ? Math.ceil((Math.max(0, opening) - year.minCashEur) / 10_000) * 10_000 : 0;
  useFinding(
    !year
      ? { title: '', lead: '' }
      : year.minCashEur < 0
        ? { title: say.under(dayOf(year.minCashWeekIndex)), lead: say.deepest(fmtSignedEur(year.minCashEur), fmtEur(needed)) }
        : { title: say.above, lead: say.narrow(dayOf(year.minCashWeekIndex), fmtEur(year.minCashEur)) }
  );
  if (!inp || !cmp) {
    return (
      <ScreenRoot testId="screen-cashflow">
        <Section title={t('ui.cashflow52wTitle')}>
          <Note>{t('ui.cashflowNoRouteHint')}</Note>
        </Section>
      </ScreenRoot>
    );
  }
  const r = otaDays === 15 ? cmp.t15 : cmp.t30;
  const prov = modelProvenance(
    pickLocaleText(
      {
        tr: 'CAELUS 52 haftalık nakit modeli',
        en: 'CAELUS 52-week cash flow model',
        el: 'Μοντέλο ταμειακών ροών 52 εβδομάδων CAELUS',
        fr: 'Modèle de trésorerie 52 semaines CAELUS',
      },
      locale
    ),
    now,
    70
  );
  const crunchShown = r.crunchWeeks.slice(0, 8);
  const weekWord = pickLocaleText({ tr: 'Hafta', en: 'Week', el: 'Εβδομάδα', fr: 'Semaine' }, locale);
  const dockLabel = `${weekWord} ${r.dockWeekIndex + 1} (${fmtIsoDate(r.weeks[r.dockWeekIndex].startIso, locale, intlLocale)})`;
  const peakWeek = r.weeks[r.minCashWeekIndex];
  const cashBasisNote = pickLocaleText(
    {
      tr: 'CAELUS gelir/bakım hesabı + günlük sezon endeksi; vadeler ve varsayımlar ekranda düzenlenebilir',
      en: 'CAELUS revenue/maintenance model + daily seasonal index; settlement terms and cash parameters are editable above',
      el: 'Μοντέλο εσόδων/συντήρησης CAELUS + ημερήσιος δείκτης εποχικότητας· οι όροι είσπραξης είναι επεξεργάσιμοι',
      fr: 'Modèle revenus/maintenance CAELUS + indice saisonnier quotidien ; délais et paramètres ajustables ci-dessus',
    },
    locale
  );

  const locPeakFundingEvidence = (res: CashflowResult): CalcEvidence =>
    locale === 'tr'
      ? peakFundingEvidence(res)
      : {
          titleTr: pickLocaleText({ tr: 'Zirve fonlama ihtiyacı', en: 'Peak funding requirement', el: 'Μέγιστη ανάγκη χρηματοδότησης', fr: 'Besoin de financement maximal' }, locale),
          formulaTr: pickLocaleText({ tr: 'Zirve fonlama = max(0, Güvenlik tamponu − En düşük nakit)', en: 'Peak funding = max(0, Safety buffer − Minimum cash)', el: 'Χρηματοδότηση = max(0, Απόθεμα ασφαλείας − Ελάχιστο ταμείο)', fr: 'Financement max = max(0, Tampon sécurité − Trésorerie min.)' }, locale),
          inputs: [
            { labelTr: pickLocaleText({ tr: 'Güvenlik tamponu', en: 'Safety buffer', el: 'Απόθεμα ασφαλείας', fr: 'Tampon de sécurité' }, locale), value: fmtEur(res.inputs.bufferEur) },
            { labelTr: pickLocaleText({ tr: 'En düşük nakit', en: 'Minimum cash', el: 'Ελάχιστο ταμείο', fr: 'Trésorerie minimale' }, locale), value: fmtSignedEur(res.minCashEur) },
          ],
          resultLabelTr: pickLocaleText({ tr: 'Zirve fonlama ihtiyacı', en: 'Peak funding need', el: 'Μέγιστη ανάγκη χρηματοδότησης', fr: 'Besoin de financement max' }, locale),
          resultValue: fmtEur(res.peakFundingNeedEur),
          basisTr: cashBasisNote,
        };

  const locMinCashEvidence = (res: CashflowResult): CalcEvidence =>
    locale === 'tr'
      ? minCashEvidence(res)
      : {
          titleTr: pickLocaleText({ tr: 'En düşük nakit haftası', en: 'Minimum cash week', el: 'Εβδομάδα ελάχιστης ρευστότητας', fr: 'Semaine de trésorerie minimale' }, locale),
          formulaTr: pickLocaleText({ tr: 'En düşük nakit = min(haftalık kümülatif nakit)', en: 'Minimum cash = min(weekly cumulative cash); cumulative = previous + net', el: 'Ελάχιστο ταμείο = min(σωρευτικών εβδομαδιαίων διαθεσίμων)', fr: 'Trésorerie min. = min(trésorerie cumulée hebdomadaire)' }, locale),
          inputs: [
            { labelTr: pickLocaleText({ tr: 'Açılış nakdi', en: 'Opening cash', el: 'Αρχικό ταμείο', fr: 'Trésorerie initiale' }, locale), value: fmtEur(res.inputs.openingCashEur) },
            { labelTr: pickLocaleText({ tr: 'OTA tahsilat vadesi', en: 'OTA collection term', el: 'Προθεσμία είσπραξης OTA', fr: 'Délai encaissement OTA' }, locale), value: `T+${res.inputs.termsDays.global_ota ?? 30}` },
          ],
          resultLabelTr: pickLocaleText({ tr: 'En düşük nakit', en: 'Minimum cash', el: 'Ελάχιστο ταμείο', fr: 'Trésorerie minimale' }, locale),
          resultValue: fmtSignedEur(res.minCashEur),
          basisTr: cashBasisNote,
        };

  const locWeekEvidence = (res: CashflowResult, w: WeekRow): CalcEvidence =>
    locale === 'tr'
      ? weekEvidence(res, w)
      : {
          titleTr: `${weekWord} ${w.index + 1} (${fmtIsoDate(w.startIso, locale, intlLocale)}) — ${pickLocaleText({ tr: 'nakit hesabı', en: 'cash flow', el: 'ταμειακή ροή', fr: 'flux de trésorerie' }, locale)}`,
          formulaTr: pickLocaleText({ tr: 'Net akış = Giriş − Çıkış', en: 'Net flow = (Collections + Guarantee release) − (Fuel + Port + Carbon + Payroll + Class + Lock)', el: 'Καθαρή ροή = Εισροές − Εκροές', fr: 'Flux net = Encaissements − Décaissements' }, locale),
          inputs: [
            { labelTr: pickLocaleText({ tr: 'Tahsilat', en: 'Collections', el: 'Εισπράξεις', fr: 'Encaissements' }, locale), value: fmtEur(w.collectionEur) },
            { labelTr: pickLocaleText({ tr: 'Yakıt (peşin)', en: 'Fuel (upfront)', el: 'Καύσιμα', fr: 'Carburant' }, locale), value: fmtEur(w.fuelEur) },
            { labelTr: pickLocaleText({ tr: 'Liman masrafları', en: 'Port costs', el: 'Λιμενικά τέλη', fr: 'Frais portuaires' }, locale), value: fmtEur(w.portEur) },
            { labelTr: pickLocaleText({ tr: 'Personel', en: 'Payroll', el: 'Μισθοδοσία', fr: 'Paie' }, locale), value: fmtEur(w.payrollEur) },
          ],
          resultLabelTr: pickLocaleText({ tr: 'Kümülatif nakit', en: 'Cumulative cash', el: 'Σωρευτικό ταμείο', fr: 'Trésorerie cumulée' }, locale),
          resultValue: fmtSignedEur(w.cumulativeEur),
          basisTr: cashBasisNote,
        };

  const locComparisonEvidence = (c: OtaComparison): CalcEvidence =>
    locale === 'tr'
      ? comparisonEvidence(c)
      : {
          titleTr: pickLocaleText({ tr: 'OTA T+15 vs T+30 farkı', en: 'OTA T+15 vs T+30 comparison', el: 'Σύγκριση OTA T+15 έναντι T+30', fr: 'Comparaison OTA T+15 vs T+30' }, locale),
          formulaTr: pickLocaleText({ tr: 'Δ = (T+30) − (T+15)', en: 'Delta = T+30 metric − T+15 metric', el: 'Διαφορά = (T+30) − (T+15)', fr: 'Écart = (T+30) − (T+15)' }, locale),
          inputs: [
            { labelTr: 'T+15', value: fmtEur(c.t15.peakFundingNeedEur) },
            { labelTr: 'T+30', value: fmtEur(c.t30.peakFundingNeedEur) },
          ],
          resultLabelTr: pickLocaleText({ tr: 'Ek fonlama farkı', en: 'Extra funding delta', el: 'Διαφορά χρηματοδότησης', fr: 'Écart financement' }, locale),
          resultValue: fmtSignedEur(c.deltaPeakFundingEur),
          basisTr: cashBasisNote,
        };

  const locCrunchEvidence = (res: CashflowResult): CalcEvidence =>
    locale === 'tr'
      ? crunchCountEvidence(res)
      : {
          titleTr: pickLocaleText({ tr: 'Sıkışık hafta sayısı', en: 'Cash-crunch week count', el: 'Κρίσιμες εβδομάδες ρευστότητας', fr: 'Semaines sous tampon' }, locale),
          formulaTr: pickLocaleText({ tr: 'Kümülatif nakit < Güvenlik tamponu', en: 'Count of weeks where Cumulative cash < Safety buffer', el: 'Πλήθος εβδομάδων με Ταμείο < Απόθεμα ασφαλείας', fr: 'Nombre de semaines avec Trésorerie cumulée < Tampon' }, locale),
          inputs: [
            { labelTr: pickLocaleText({ tr: 'Güvenlik tamponu', en: 'Safety buffer', el: 'Απόθεμα ασφαλείας', fr: 'Tampon de sécurité' }, locale), value: fmtEur(res.inputs.bufferEur) },
          ],
          resultLabelTr: pickLocaleText({ tr: 'Sıkışık hafta', en: 'Crunch weeks', el: 'Κρίσιμες εβδομάδες', fr: 'Semaines tendues' }, locale),
          resultValue: `${res.crunchWeeks.length} / 52`,
          basisTr: cashBasisNote,
        };

  const locBridgeEvidence = (b: BridgeRow): CalcEvidence =>
    locale === 'tr'
      ? bridgeEvidence(r, b.labelTr, b.amount, b.note)
      : {
          titleTr: b.labelTr,
          formulaTr: b.note,
          inputs: [{ labelTr: pickLocaleText({ tr: 'Dönem', en: 'Horizon', el: 'Ορίζοντας', fr: 'Horizon' }, locale), value: '52w' }],
          resultLabelTr: b.labelTr,
          resultValue: fmtSignedEur(b.amount),
          basisTr: cashBasisNote,
        };

  const locChannelEvidence = (ch: ChannelCollectionRow): CalcEvidence =>
    locale === 'tr'
      ? channelEvidence(ch, basis)
      : {
          titleTr: localizeChannelName(ch.id, ch.nameTr, locale),
          formulaTr: pickLocaleText({ tr: 'Pencere içi tahsilat + pencere dışına kayan alacak', en: 'Collected within 52w window + rolled past week 52', el: 'Εισπραχθέν εντός 52 εβδ. + μεταφερόμενο εκτός παραθύρου', fr: 'Encaissé sur 52 sem. + reporté hors fenêtre' }, locale),
          inputs: [
            { labelTr: pickLocaleText({ tr: 'Vade', en: 'Term', el: 'Προθεσμία', fr: 'Délai' }, locale), value: `T+${ch.termDays}` },
            { labelTr: pickLocaleText({ tr: 'Pencere içi', en: 'In window', el: 'Εντός παραθύρου', fr: 'Dans la fenêtre' }, locale), value: fmtEur(ch.collectedInWindowEur) },
            { labelTr: pickLocaleText({ tr: 'Dışına kayan', en: 'Beyond window', el: 'Εκτός παραθύρου', fr: 'Hors fenêtre' }, locale), value: fmtEur(ch.beyondWindowEur) },
          ],
          resultLabelTr: pickLocaleText({ tr: 'Pencere içi tahsilat', en: 'Collected in window', el: 'Εισπράξεις παραθύρου', fr: 'Encaissé fenêtre' }, locale),
          resultValue: fmtEur(ch.collectedInWindowEur),
          basisTr: cashBasisNote,
        };

  const locCollectionTotalEvidence = (res: CashflowResult): CalcEvidence =>
    locale === 'tr'
      ? collectionTotalEvidence(res)
      : {
          titleTr: pickLocaleText({ tr: 'Toplam 52 hafta tahsilatı', en: 'Total 52-week collections', el: 'Συνολικές εισπράξεις 52 εβδομάδων', fr: 'Total encaissements 52 semaines' }, locale),
          formulaTr: pickLocaleText({ tr: 'Σ tüm kanalların pencere içi tahsilatı', en: 'Σ in-window collections across all 6 sales channels', el: 'Σ εισπράξεων από τα 6 κανάλια πωλήσεων', fr: 'Σ des encaissements des 6 canaux de vente' }, locale),
          inputs: res.channels.map((ch) => ({
            labelTr: localizeChannelName(ch.id, ch.nameTr, locale),
            value: fmtEur(ch.collectedInWindowEur),
          })),
          resultLabelTr: pickLocaleText({ tr: 'Toplam tahsilat', en: 'Total collected', el: 'Σύνολο εισπράξεων', fr: 'Total encaissé' }, locale),
          resultValue: fmtEur(res.totals.collectionEur),
          basisTr: cashBasisNote,
        };

  const cmpRows = [
    {
      id: 'min',
      labelTr: pickLocaleText({ tr: 'En düşük nakit', en: 'Minimum cash', el: 'Ελάχιστο ταμείο', fr: 'Trésorerie min.' }, locale),
      a: cmp.t15.minCashEur,
      b: cmp.t30.minCashEur,
      d: cmp.deltaMinCashEur,
      money: true,
    },
    {
      id: 'peak',
      labelTr: pickLocaleText({ tr: 'Zirve fonlama', en: 'Peak funding', el: 'Μέγιστη χρηματοδότηση', fr: 'Financement max' }, locale),
      a: cmp.t15.peakFundingNeedEur,
      b: cmp.t30.peakFundingNeedEur,
      d: cmp.deltaPeakFundingEur,
      money: true,
    },
    {
      id: 'crunch',
      labelTr: pickLocaleText({ tr: 'Sıkışık hafta', en: 'Crunch weeks', el: 'Κρίσιμες εβδομάδες', fr: 'Semaines tendues' }, locale),
      a: cmp.t15.crunchWeeks.length,
      b: cmp.t30.crunchWeeks.length,
      d: cmp.t30.crunchWeeks.length - cmp.t15.crunchWeeks.length,
      money: false,
    },
  ];

  return (
    <ScreenRoot testId="screen-cashflow">
      <Section
        title={t('ui.cashflow52wTitle')}
        subtitle={pickLocaleText(
          {
            tr: `${fmtIsoDate(r.weeks[0].startIso, locale, intlLocale)} başlangıçlı 52 hafta · gelir ${basis === 'net' ? 'net (komisyon düşülmüş)' : 'brüt'} · açılış alacağı yok`,
            en: `52 weeks starting ${fmtIsoDate(r.weeks[0].startIso, locale, intlLocale)} · ${basis === 'net' ? 'net revenue (post-commission)' : 'gross revenue'} · zero opening receivables`,
            el: `52 εβδομάδες από ${fmtIsoDate(r.weeks[0].startIso, locale, intlLocale)} · έσοδα ${basis === 'net' ? 'καθαρά (μετά προμηθειών)' : 'μικτά'} · μηδενικές αρχικές απαιτήσεις`,
            fr: `52 semaines dès ${fmtIsoDate(r.weeks[0].startIso, locale, intlLocale)} · revenu ${basis === 'net' ? 'net (après commissions)' : 'brut'} · zéro créance initiale`,
          },
          locale
        )}
      >
        <Segmented<'15' | '30'>
          label={pickLocaleText(
            { tr: 'Global OTA tahsilat vadesi', en: 'Global OTA settlement term', el: 'Προθεσμία είσπραξης Global OTA', fr: 'Délai encaissement OTA' },
            locale
          )}
          value={String(otaDays) as '15' | '30'}
          options={[
            { value: '15', labelTr: 'OTA T+15' },
            { value: '30', labelTr: 'OTA T+30' },
          ]}
          onChange={(v) => setOtaDays(v === '15' ? 15 : 30)}
        />
        <Segmented<'net' | 'gross'>
          label={pickLocaleText({ tr: 'Gelir bazı', en: 'Revenue basis', el: 'Βάση εσόδων', fr: 'Base de revenus' }, locale)}
          value={basis}
          options={[
            { value: 'net', labelTr: pickLocaleText({ tr: 'Net gelir', en: 'Net revenue', el: 'Καθαρά έσοδα', fr: 'Revenu net' }, locale) },
            { value: 'gross', labelTr: pickLocaleText({ tr: 'Brüt gelir', en: 'Gross revenue', el: 'Μικτά έσοδα', fr: 'Revenu brut' }, locale) },
          ]}
          onChange={setBasis}
        />
        <SliderField
          label={pickLocaleText({ tr: 'Güvenlik tamponu', en: 'Safety cash buffer', el: 'Απόθεμα ασφαλείας', fr: 'Tampon de sécurité' }, locale)}
          value={buffer}
          min={0}
          max={400_000}
          step={10_000}
          format={fmtEur}
          onChange={setBuffer}
        />
        <NumberField
          label={pickLocaleText(
            { tr: 'Açılış nakdi (€) — kasa parametresi', en: 'Opening cash (€) — treasury parameter', el: 'Αρχικό ταμείο (€) — παράμετρος ταμείου', fr: 'Trésorerie initiale (€) — paramètre' },
            locale
          )}
          value={opening}
          min={0}
          step={10_000}
          onChange={(v) => setOpening(Number.isFinite(v) ? v : 0)}
        />
        <NumberField
          label={pickLocaleText(
            { tr: 'Liman teminatı (€) — kasa parametresi', en: 'Port guarantee (€) — treasury parameter', el: 'Εγγύηση λιμένα (€) — παράμετρος ταμείου', fr: 'Caution portuaire (€) — paramètre' },
            locale
          )}
          value={guarantee}
          min={0}
          step={5_000}
          onChange={(v) => setGuarantee(Number.isFinite(v) ? v : 0)}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Teminat bloke süresi', en: 'Guarantee lock duration', el: 'Διάρκεια δέσμευσης εγγύησης', fr: 'Durée de blocage caution' },
            locale
          )}
          value={guaranteeWeeks}
          min={4}
          max={52}
          unit={pickLocaleText({ tr: 'hafta', en: 'weeks', el: 'εβδομάδες', fr: 'semaines' }, locale)}
          onChange={setGuaranteeWeeks}
        />
        <SelectField
          label={pickLocaleText({ tr: 'Havuz haftası', en: 'Drydock week', el: 'Εβδομάδα δεξαμενισμού', fr: 'Semaine de cale sèche' }, locale)}
          value={String(dockWeek)}
          options={[
            {
              value: '0',
              labelTr: pickLocaleText(
                { tr: 'Otomatik (en düşük sezon haftası)', en: 'Auto (lowest season week)', el: 'Αυτόματα (χαμηλότερη εποχική εβδομάδα)', fr: 'Auto (semaine basse saison)' },
                locale
              ),
            },
            ...Array.from({ length: 52 }, (_, i) => ({ value: String(i + 1), labelTr: `${weekWord} ${i + 1}` })),
          ]}
          onChange={(v) => setDockWeek(Number(v))}
        />
        <Note>{t('ui.drydockWeekLabel')} {dockLabel}{t('ui.drydockCashNote')}</Note>
      </Section>

      <Section
        title={t('ui.summaryTitle')}
        subtitle={pickLocaleText(
          { tr: `OTA T+${otaDays} senaryosu`, en: `OTA T+${otaDays} scenario`, el: `Σενάριο OTA T+${otaDays}`, fr: `Scénario OTA T+${otaDays}` },
          locale
        )}
      >
        <div aria-live="polite" data-testid="cash-result">
          <Kpis
            testId="cash-kpis"
            items={[
              {
                labelTr: pickLocaleText({ tr: 'En düşük nakit', en: 'Minimum cash', el: 'Ελάχιστο ταμείο', fr: 'Trésorerie min.' }, locale),
                value: fmtSignedEur(r.minCashEur),
                sub: `${weekWord} ${peakWeek.index + 1}`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Zirve fonlama', en: 'Peak funding', el: 'Μέγιστη χρηματοδότηση', fr: 'Financement max' }, locale),
                value: fmtEur(r.peakFundingNeedEur),
                sub: pickLocaleText(
                  { tr: `Tampon ${fmtEur(buffer)} için`, en: `For ${fmtEur(buffer)} buffer`, el: `Για απόθεμα ${fmtEur(buffer)}`, fr: `Pour tampon ${fmtEur(buffer)}` },
                  locale
                ),
              },
              {
                labelTr: pickLocaleText({ tr: 'Sıkışık hafta', en: 'Crunch weeks', el: 'Κρίσιμες εβδομάδες', fr: 'Semaines tendues' }, locale),
                value: `${r.crunchWeeks.length} / 52`,
                sub: pickLocaleText({ tr: 'Nakit < tampon', en: 'Cash < buffer', el: 'Ταμείο < απόθεμα', fr: 'Trésorerie < tampon' }, locale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Kapanış nakdi', en: 'Closing cash', el: 'Τελικό ταμείο', fr: 'Trésorerie finale' }, locale),
                value: fmtSignedEur(r.closingCashEur),
              },
            ]}
          />
        </div>
        {r.crunchWeeks.length > 0 ? (
          <div>
            <Pill tone="risk">{t('ui.belowBufferPrefix')} {r.crunchWeeks.length} {t('ui.weeksExistSuffix')}</Pill>
          </div>
        ) : (
          <div>
            <Pill tone="ok">{t('ui.allWeeksAboveBuffer')}</Pill>
          </div>
        )}
        <FreshnessBadge provenance={prov} evidence={locPeakFundingEvidence(r)} />
      </Section>

      <Section
        title={t('ui.waterfallCumCashTitle')}
        subtitle={onPage ? say.how : pickLocaleText(
          {
            tr: 'Yeşil: net giriş haftası · Kırmızı: net çıkış haftası · Altın çizgi: kümülatif nakit · Alttaki kırmızı çizgi: sıkışık hafta',
            en: 'Green: net inflow week · Red: net outflow week · Gold line: cumulative cash · Bottom red bar: crunch week',
            el: 'Πράσινο: καθαρή εισροή · Κόκκινο: καθαρή εκροή · Χρυσή γραμμή: σωρευτικό ταμείο · Κάτω κόκκινη μπάρα: κρίσιμη εβδομάδα',
            fr: 'Vert : flux net positif · Rouge : flux net négatif · Ligne or : cumul · Barre rouge : semaine sous tampon',
          },
          locale
        )}
      >
        {onPage ? (
          <TidePicture
            label={t('ui.cashflow52wTitle')}
            weeks={r.weeks.map((w) => w.cumulativeEur)}
            chosen={chosenWeek ?? r.minCashWeekIndex}
            floor={r.inputs.bufferEur}
            floorName={t('ui.bufferLabel')}
            months={[0, 13, 26, 39].map((at) => ({ at, name: new Date(`${r.weeks[at].startIso}T00:00:00Z`).toLocaleDateString(intlLocale, { month: 'long', timeZone: 'UTC' }) }))}
            say={say.week(dayOf(chosenWeek ?? r.minCashWeekIndex), fmtSignedEur(r.weeks[chosenWeek ?? r.minCashWeekIndex].cumulativeEur))}
            onChoose={setChosenWeek}
          />
        ) : (
          <CashWaterfallChart r={r} />
        )}
        <FreshnessBadge provenance={prov} evidence={locMinCashEvidence(r)} />
      </Section>

      <Section
        title={t('ui.otaTermsTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Diğer tüm girdiler aynı; yalnızca global OTA tahsilat günü değişir',
            en: 'All other inputs held constant; only global OTA settlement days vary',
            el: 'Όλες οι υπόλοιπες είσοδοι σταθερές· μεταβάλλεται μόνο η προθεσμία OTA',
            fr: 'Toutes les autres entrées restent identiques ; seul le délai d’encaissement OTA varie',
          },
          locale
        )}
      >
        <DataTable<(typeof cmpRows)[number]>
          testId="cash-ota-compare"
          caption={pickLocaleText({ tr: 'OTA vade karşılaştırması', en: 'OTA term comparison', el: 'Σύγκριση προθεσμίας OTA', fr: 'Comparaison délais OTA' }, locale)}
          rows={cmpRows}
          rowKey={(x) => x.id}
          rowProvenance={() => prov}
          rowEvidence={(x) =>
            x.id === 'crunch'
              ? locCrunchEvidence(otaDays === 15 ? cmp.t15 : cmp.t30)
              : x.id === 'peak'
                ? locComparisonEvidence(cmp)
                : locMinCashEvidence(cmp.t30)
          }
          columns={[
            { key: 'l', headerTr: pickLocaleText({ tr: 'Gösterge', en: 'Metric', el: 'Δείκτης', fr: 'Indicateur' }, locale), widthPct: 31, render: (x) => x.labelTr },
            { key: 'a', headerTr: 'T+15', numeric: true, widthPct: 23, render: (x) => (x.money ? fmtSignedEur(x.a) : fmtInt(x.a)) },
            { key: 'b', headerTr: 'T+30', numeric: true, widthPct: 23, render: (x) => (x.money ? fmtSignedEur(x.b) : fmtInt(x.b)) },
            { key: 'd', headerTr: pickLocaleText({ tr: 'Fark', en: 'Delta', el: 'Διαφορά', fr: 'Écart' }, locale), numeric: true, widthPct: 23, render: (x) => (x.money ? fmtSignedEur(x.d) : (x.d > 0 ? '+' : '') + fmtInt(x.d)) },
          ]}
        />
        <Note>{t('ui.otaDiffNote')}</Note>
      </Section>

      <Section
        title={t('ui.cashBridgeTitle')}
        subtitle={pickLocaleText(
          { tr: 'Açılıştan kapanışa 52 haftalık toplamlar', en: '52-week totals from opening to closing cash', el: 'Σύνολα 52 εβδομάδων από αρχικό σε τελικό ταμείο', fr: 'Totaux 52 semaines de l’ouverture à la clôture' },
          locale
        )}
      >
        <DataTable<BridgeRow>
          testId="cash-bridge"
          caption={pickLocaleText({ tr: 'Nakit köprüsü', en: 'Cash bridge', el: 'Γέφυρα ρευστότητας', fr: 'Pont de trésorerie' }, locale)}
          rows={bridgeRows(r, locale)}
          rowKey={(b) => b.id}
          rowProvenance={() => prov}
          rowEvidence={locBridgeEvidence}
          columns={[
            { key: 'l', headerTr: pickLocaleText({ tr: 'Kalem', en: 'Line item', el: 'Κατηγορία', fr: 'Poste' }, locale), widthPct: 56, render: (b) => b.labelTr },
            { key: 'a', headerTr: pickLocaleText({ tr: '52 hafta', en: '52 weeks', el: '52 εβδομάδες', fr: '52 semaines' }, locale), numeric: true, widthPct: 44, render: (b) => fmtSignedEur(b.amount) },
          ]}
        />
      </Section>

      <Section
        title={t('ui.crunchWeeksTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Kümülatif nakdin güvenlik tamponunun altına indiği haftalar',
            en: 'Weeks where cumulative cash drops below the safety buffer',
            el: 'Εβδομάδες όπου το σωρευτικό ταμείο πέφτει κάτω από το απόθεμα ασφαλείας',
            fr: 'Semaines où la trésorerie cumulée passe sous le tampon de sécurité',
          },
          locale
        )}
      >
        {crunchShown.length === 0 ? (
          <Note>{t('ui.noCrunchWeeksNote')}</Note>
        ) : (
          <DataTable<WeekRow>
            testId="cash-crunch"
            caption={pickLocaleText({ tr: 'Sıkışık haftalar', en: 'Cash-crunch weeks', el: 'Κρίσιμες εβδομάδες', fr: 'Semaines tendues' }, locale)}
            rows={crunchShown}
            rowKey={(w) => String(w.index)}
            rowProvenance={() => prov}
            rowEvidence={(w) => locWeekEvidence(r, w)}
            columns={[
              { key: 'w', headerTr: weekWord, widthPct: 34, render: (w) => `${weekWord} ${w.index + 1}` },
              { key: 'n', headerTr: pickLocaleText({ tr: 'Net', en: 'Net', el: 'Καθαρό', fr: 'Net' }, locale), numeric: true, widthPct: 32, render: (w) => fmtSignedEur(w.netEur) },
              { key: 'c', headerTr: pickLocaleText({ tr: 'Kümülatif', en: 'Cumulative', el: 'Σωρευτικό', fr: 'Cumulé' }, locale), numeric: true, widthPct: 34, render: (w) => fmtSignedEur(w.cumulativeEur) },
            ]}
          />
        )}
        {r.crunchWeeks.length > crunchShown.length ? (
          <Note>{t('ui.ellipsisAndPrefix')} {r.crunchWeeks.length - crunchShown.length} {t('ui.moreWeeksSuffix')}</Note>
        ) : null}
      </Section>

      <Section
        title={t('ui.channelCollectionTerms')}
        subtitle={pickLocaleText(
          {
            tr: 'OTA anahtarı yalnızca global OTA satırını değiştirir',
            en: 'The OTA toggle adjusts only the global OTA channel row',
            el: 'Ο διακόπτης OTA επηρεάζει μόνο τη γραμμή Global OTA',
            fr: 'Le sélecteur OTA modifie uniquement la ligne OTA internationaux',
          },
          locale
        )}
      >
        <DataTable
          testId="cash-channels"
          caption={pickLocaleText({ tr: 'Kanal tahsilatları', en: 'Channel collections', el: 'Εισπράξεις καναλιών', fr: 'Encaissements canaux' }, locale)}
          rows={r.channels}
          rowKey={(c) => c.id}
          rowProvenance={() => prov}
          rowEvidence={(c) => locChannelEvidence(c)}
          columns={[
            { key: 'n', headerTr: pickLocaleText({ tr: 'Kanal', en: 'Channel', el: 'Κανάλι', fr: 'Canal' }, locale), widthPct: 38, render: (c) => localizeChannelName(c.id, c.nameTr, locale) },
            { key: 't', headerTr: pickLocaleText({ tr: 'Vade', en: 'Term', el: 'Προθ.', fr: 'Délai' }, locale), numeric: true, widthPct: 14, render: (c) => `T+${c.termDays}` },
            { key: 'i', headerTr: pickLocaleText({ tr: 'Pencere içi', en: 'In window', el: 'Εντός', fr: 'Fenêtre' }, locale), numeric: true, widthPct: 24, render: (c) => fmtEur(c.collectedInWindowEur) },
            { key: 'b', headerTr: pickLocaleText({ tr: 'Dışına kayan', en: 'Rolled out', el: 'Εκτός', fr: 'Reporté' }, locale), numeric: true, widthPct: 24, render: (c) => fmtEur(c.beyondWindowEur) },
          ]}
        />
        <FreshnessBadge provenance={prov} evidence={locCollectionTotalEvidence(r)} />
      </Section>
    </ScreenRoot>
  );
};
