import React, { useEffect, useMemo, useState } from 'react';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { CalcEvidence } from '../../platform/types';
import {
  DataTable,
  FreshnessBadge,
  Kpis,
  Note,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
  SliderField,
  fmtInt,
  fmtNum,
  fmtPct,
} from '../primitives';
import { computeSeasonHeatmap, type DayCell, type MonthSummary, type SeasonResult } from '../../engines/financeCrewSeason/heatmap';
import {
  MS_DAY,
  WEEKDAY_NAMES_TR,
  fmtDayTr,
  localDayNumber,
  parseIsoDay,
  toDayNumber,
} from '../../engines/financeCrewSeason/dateUtil';
import { dayEvidence, monthEvidence, totalExtraEvidence, SEASON_MULTIPLIER_SUMMARY_TR } from '../../engines/financeCrewSeason/evidence';
import { routeScope } from '../../engines/financeCrewSeason/routeScope';
import type { SeasonProfile } from '../../engines/financeCrewSeason/seasonCurve';
import { holidayCalendarState, type HolidayCalendarCheck } from '../../domain/holidayCalendarCheck';
import { loadHolidayCalendarCheck, loadHolidayIndex, loadHolidayPack, peekHolidayPack } from '../../services/holidayPacks';
import { RELIGIOUS_TABLE_YEARS, type HolidayEntry } from '../../engines/financeCrewSeason/holidays';
import { pickLocaleText, useI18n } from '../../i18n';
import { useFinding, useOnPage } from '../../screens/finding';
import { COMPANY_FINDINGS } from '../../screens/companyFindings';
import { YearPicture } from '../../screens/horizon/Picture';
import type { ActiveLocaleCode } from '../../i18n/activeLocale';

type StartMode = 'rolling' | 'thisYear' | 'nextYear';

const PITCH = 8;
const CELL = 7;
const LEFT = 24;
const TOP = 14;

const MONTH_SHORT_BY_LOCALE: Record<ActiveLocaleCode, readonly string[]> = {
  tr: ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'],
  en: ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'],
  el: ['Ιαν', 'Φεβ', 'Μαρ', 'Απρ', 'Μαΐ', 'Ιουν', 'Ιουλ', 'Αυγ', 'Σεπ', 'Οκτ', 'Νοε', 'Δεκ'],
  fr: ['Jan', 'Fév', 'Mar', 'Avr', 'Mai', 'Juin', 'Juil', 'Août', 'Sep', 'Oct', 'Nov', 'Déc'],
};

const WEEKDAY_SHORT_BY_LOCALE: Record<ActiveLocaleCode, readonly string[]> = {
  tr: ['Pzt', 'Sal', 'Çar', 'Per', 'Cum', 'Cmt', 'Paz'],
  en: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'],
  el: ['Δευ', 'Τρι', 'Τετ', 'Πεμ', 'Παρ', 'Σαβ', 'Κυρ'],
  fr: ['Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam', 'Dim'],
};

const WEEKDAY_FULL_BY_LOCALE: Record<ActiveLocaleCode, readonly string[]> = {
  tr: WEEKDAY_NAMES_TR,
  en: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  el: ['Δευτέρα', 'Τρίτη', 'Τετάρτη', 'Πέμπτη', 'Παρασκευή', 'Σάββατο', 'Κυριακή'],
  fr: ['Lundi', 'Mardi', 'Mercredi', 'Jeudi', 'Vendredi', 'Samedi', 'Dimanche'],
};

function localizeHolidayName(h: HolidayEntry, locale: ActiveLocaleCode, countryName: (iso2: string) => string): string {
  if (h.names) return `${h.names[locale] ?? h.names.en ?? h.names.own} (${countryName(h.scope)})`;
  if (locale === 'tr') return h.nameTr;
  const fixedMap: Record<string, { en: string; el: string; fr: string }> = {
    'tr-yilbasi': { en: 'New Year’s Day (TR)', el: 'Πρωτοχρονιά (TR)', fr: 'Jour de l’An (TR)' },
    'tr-23nisan': { en: 'National Sovereignty & Children’s Day (TR)', el: 'Ημέρα Εθνικής Κυριαρχίας (TR)', fr: 'Fête de la Souveraineté (TR)' },
    'tr-1mayis': { en: 'Labour & Solidarity Day (TR)', el: 'Εργατική Πρωτομαγιά (TR)', fr: 'Fête du Travail (TR)' },
    'tr-19mayis': { en: 'Youth & Sports Day (TR)', el: 'Ημέρα Νεολαίας & Αθλητισμού (TR)', fr: 'Fête de la Jeunesse et des Sports (TR)' },
    'tr-15temmuz': { en: 'Democracy & National Unity Day (TR)', el: 'Ημέρα Δημοκρατίας (TR)', fr: 'Journée de la Démocratie (TR)' },
    'tr-30agustos': { en: 'Victory Day (TR)', el: 'Ημέρα Νίκης (TR)', fr: 'Fête de la Victoire (TR)' },
    'tr-29ekim': { en: 'Republic Day (TR)', el: 'Ημέρα Δημοκρατίας (TR)', fr: 'Fête de la République (TR)' },
    'tr-ramazan-arefe': { en: 'Eid al-Fitr Eve (half day, TR)', el: 'Παραμονή Ραμαζανιού (TR)', fr: 'Veille de l’Aïd el-Fitr (TR)' },
    'tr-ramazan-1': { en: 'Eid al-Fitr Day 1 (TR)', el: 'Ραμαζάνι 1η ημέρα (TR)', fr: 'Aïd el-Fitr jour 1 (TR)' },
    'tr-ramazan-2': { en: 'Eid al-Fitr Day 2 (TR)', el: 'Ραμαζάνι 2η ημέρα (TR)', fr: 'Aïd el-Fitr jour 2 (TR)' },
    'tr-ramazan-3': { en: 'Eid al-Fitr Day 3 (TR)', el: 'Ραμαζάνι 3η ημέρα (TR)', fr: 'Aïd el-Fitr jour 3 (TR)' },
    'tr-kurban-arefe': { en: 'Eid al-Adha Eve (half day, TR)', el: 'Παραμονή Κουρμπάν (TR)', fr: 'Veille de l’Aïd el-Adha (TR)' },
    'tr-kurban-1': { en: 'Eid al-Adha Day 1 (TR)', el: 'Κουρμπάν 1η ημέρα (TR)', fr: 'Aïd el-Adha jour 1 (TR)' },
    'tr-kurban-2': { en: 'Eid al-Adha Day 2 (TR)', el: 'Κουρμπάν 2η ημέρα (TR)', fr: 'Aïd el-Adha jour 2 (TR)' },
    'tr-kurban-3': { en: 'Eid al-Adha Day 3 (TR)', el: 'Κουρμπάν 3η ημέρα (TR)', fr: 'Aïd el-Adha jour 3 (TR)' },
    'tr-kurban-4': { en: 'Eid al-Adha Day 4 (TR)', el: 'Κουρμπάν 4η ημέρα (TR)', fr: 'Aïd el-Adha jour 4 (TR)' },
    'gr-yilbasi': { en: 'New Year’s Day (Greece)', el: 'Πρωτοχρονιά (Ελλάδα)', fr: 'Jour de l’An (Grèce)' },
    'gr-epifani': { en: 'Epiphany / Theophania (Greece)', el: 'Θεοφάνια (Ελλάδα)', fr: 'Épiphanie (Grèce)' },
    'gr-25mart': { en: 'Independence Day, 25 March (Greece)', el: '25η Μαρτίου (Ελλάδα)', fr: 'Fête nationale du 25 mars (Grèce)' },
    'gr-1mayis': { en: 'Labour Day (Greece)', el: 'Πρωτομαγιά (Ελλάδα)', fr: 'Fête du Travail (Grèce)' },
    'gr-15agustos': { en: 'Assumption of Mary (Greece)', el: 'Κοίμηση της Θεοτόκου (Ελλάδα)', fr: 'Assomption (Grèce)' },
    'gr-28ekim': { en: 'Ochi Day, 28 October (Greece)', el: '28η Οκτωβρίου (Ελλάδα)', fr: 'Jour du Non, 28 octobre (Grèce)' },
    'gr-noel': { en: 'Christmas Day (Greece)', el: 'Χριστούγεννα (Ελλάδα)', fr: 'Noël (Grèce)' },
    'gr-noel2': { en: 'Synaxis of the Mother of God (Greece)', el: 'Σύναξη της Θεοτόκου (Ελλάδα)', fr: 'Lendemain de Noël (Grèce)' },
    'gr-temiz-pazartesi': { en: 'Clean Monday (Greece)', el: 'Καθαρά Δευτέρα (Ελλάδα)', fr: 'Lundi Pur (Grèce)' },
    'gr-buyuk-cuma': { en: 'Orthodox Good Friday (Greece)', el: 'Μεγάλη Παρασκευή (Ελλάδα)', fr: 'Vendredi Saint orthodoxe (Grèce)' },
    'gr-paskalya': { en: 'Orthodox Easter Sunday (Greece)', el: 'Ορθόδοξο Πάσχα (Ελλάδα)', fr: 'Pâques orthodoxe (Grèce)' },
    'gr-paskalya-pazartesi': { en: 'Orthodox Easter Monday (Greece)', el: 'Δευτέρα του Πάσχα (Ελλάδα)', fr: 'Lundi de Pâques orthodoxe (Grèce)' },
    'gr-kutsal-ruh': { en: 'Whit Monday / Holy Spirit (Greece)', el: 'Αγίου Πνεύματος (Ελλάδα)', fr: 'Lundi de Pentecôte (Grèce)' },
    'eu-avrupa-gunu': { en: 'Europe Day (EU)', el: 'Ημέρα της Ευρώπης (ΕΕ)', fr: 'Journée de l’Europe (UE)' },
    'de-birlik': { en: 'German Unity Day (DE)', el: 'Ημέρα Γερμανικής Ενότητας (DE)', fr: 'Unité allemande (DE)' },
    'fr-14temmuz': { en: 'Bastille Day, 14 July (FR)', el: 'Εθνική Εορτή Γαλλίας (FR)', fr: 'Fête nationale, 14 juillet (FR)' },
    'fr-15agustos': { en: 'Assumption Day, 15 August (FR)', el: 'Δεκαπενταύγουστος Γαλλίας (FR)', fr: 'Assomption, 15 août (FR)' },
    'it-2haziran': { en: 'Italian Republic Day (IT)', el: 'Ημέρα Δημοκρατίας Ιταλίας (IT)', fr: 'Fête de la République italienne (IT)' },
  };
  const found = fixedMap[h.id];
  if (found) {
    return locale === 'el' ? found.el : locale === 'fr' ? found.fr : found.en;
  }
  return `${h.scope} Public Holiday`;
}

function fmtDayLocalized(dayNumber: number, locale: ActiveLocaleCode, intlLocale: string): string {
  if (locale === 'tr') return fmtDayTr(dayNumber);
  return new Intl.DateTimeFormat(intlLocale, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(dayNumber * MS_DAY));
}

function fmtMonthKeyLocalized(monthKey: string, fallbackTr: string, locale: ActiveLocaleCode, intlLocale: string): string {
  if (locale === 'tr') return fallbackTr;
  const parts = monthKey.split('-');
  if (parts.length !== 2) return fallbackTr;
  const y = Number(parts[0]);
  const m = Number(parts[1]);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return fallbackTr;
  return new Intl.DateTimeFormat(intlLocale, {
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(new Date(Date.UTC(y, m - 1, 1)));
}

function cellFill(c: DayCell): { fill: string; opacity: number } {
  if (c.extraTrips === 2) return { fill: 'var(--cx-risk)', opacity: 0.95 };
  if (c.extraTrips === 1) return { fill: 'var(--cx-warn)', opacity: 0.95 };
  return { fill: 'var(--cx-info)', opacity: 0.1 + 0.6 * Math.min(1, c.occupancyPct / 100) };
}

export const SeasonalityHeatmap365: React.FC = () => {
  const { t, locale, intlLocale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const [mode, setMode] = useState<StartMode>('rolling');
  const [base, setBase] = useState<number>(Math.round(ctx.params.expectedLoadFactorPct));
  const [threshold, setThreshold] = useState<number>(85);
  const [selIdx, setSelIdx] = useState<number | null>(null);

  const scope = routeScope(ctx);
  const [chosenCountries, setChosenCountries] = useState<string[] | null>(null);
  const [chosenSeason, setChosenSeason] = useState<SeasonProfile | null>(null);
  const [countryOptions, setCountryOptions] = useState<string[]>([]);
  const [calendarSource, setCalendarSource] = useState<string | null>(null);
  const [calendarCheck, setCalendarCheck] = useState<HolidayCalendarCheck | null>(null);
  const [packVersion, setPackVersion] = useState(0);
  const countries = chosenCountries ?? scope.countries;
  const countryKey = countries.join(',');
  const seasonProfile = chosenSeason ?? scope.seasonProfile;

  const countryName = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'region' });
    return (iso2: string) => names.of(iso2) ?? iso2;
  }, [locale]);

  useEffect(() => {
    let open = true;
    void loadHolidayIndex().then((index) => {
      if (!open || !index) return;
      setCountryOptions(index.countries);
      setCalendarSource(index.source);
    });
    void loadHolidayCalendarCheck().then((check) => {
      if (open) setCalendarCheck(check);
    });
    return () => {
      open = false;
    };
  }, []);

  useEffect(() => {
    let open = true;
    void Promise.all(countryKey.split(',').filter(Boolean).map(loadHolidayPack)).then(() => {
      if (open) setPackVersion((v) => v + 1);
    });
    return () => {
      open = false;
    };
  }, [countryKey]);

  const thisYear = now.getFullYear();
  const startDayNumber =
    mode === 'rolling' ? localDayNumber(now) : toDayNumber(mode === 'thisYear' ? thisYear : thisYear + 1, 1, 1);
  const res = useMemo(
    () => {
      const list = countryKey.split(',').filter(Boolean);
      return computeSeasonHeatmap({
        startDayNumber,
        baseLoadFactorPct: base,
        thresholdPct: threshold,
        countries: list,
        holidayPacks: list.map(peekHolidayPack).filter((p) => p !== null),
        seasonProfile,
      });
    },
    // packVersion: a calendar that has just been read must be counted.
    [startDayNumber, base, threshold, countryKey, seasonProfile, packVersion]
  );

  const sourceLabel = pickLocaleText(
    {
      tr: 'CAELUS sezon eğrisi + resmî tatil takvimi (date-holidays, CC BY-SA)',
      en: 'CAELUS seasonal curve + public holiday calendar (date-holidays, CC BY-SA)',
      el: 'Καμπύλη εποχικότητας CAELUS + ημερολόγιο αργιών (date-holidays, CC BY-SA)',
      fr: 'Courbe saisonnière CAELUS + calendrier des jours fériés (date-holidays, CC BY-SA)',
    },
    locale
  );
  const prov = modelProvenance(sourceLabel, now, 65);
  const sel = res.cells[Math.min(selIdx ?? res.peak.index, res.cells.length - 1)];
  const say = COMPANY_FINDINGS[locale].season;
  const onPage = useOnPage();
  const long = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(intlLocale, { day: 'numeric', month: 'long', timeZone: 'UTC' });
  useFinding({
    title: res.totalExtraTrips > 0 ? say.extra(res.totalExtraTrips.toLocaleString(intlLocale)) : say.none,
    lead: say.peak(long(res.peak.iso), fmtPct(res.peak.demandPct, 0), res.daysAboveThreshold.toLocaleString(intlLocale)),
  });
  const top = useMemo(
    () => [...res.cells].filter((c) => c.extraTrips > 0).sort((a, b) => b.demandPct - a.demandPct).slice(0, 5),
    [res]
  );
  const W = LEFT + res.gridColumns * PITCH + 4;
  const H = TOP + 7 * PITCH + 2;
  const monthStarts = res.cells.filter((c) => c.iso.endsWith('-01') || c.index === 0);
  const lastIso = res.cells[res.cells.length - 1].iso;
  const moveSel = (d: number): void =>
    setSelIdx(Math.max(0, Math.min(res.cells.length - 1, sel.index + d)));

  const yearLabel = (y: number): string =>
    pickLocaleText({ tr: `${y} yılı`, en: `Year ${y}`, el: `Έτος ${y}`, fr: `Année ${y}` }, locale);
  const calendar = calendarSource ? holidayCalendarState(calendarSource, calendarCheck, now.getTime()) : null;
  const isoDay = (iso: string): string => {
    const n = parseIsoDay(iso.slice(0, 10));
    return n === null ? iso : fmtDayLocalized(n, locale, intlLocale);
  };
  const calendarNote = (): string => {
    if (!calendar) {
      return pickLocaleText(
        {
          tr: 'Tatil takvimi okunamadı.',
          en: 'The holiday calendar could not be read.',
          el: 'Το ημερολόγιο αργιών δεν διαβάστηκε.',
          fr: 'Le calendrier des jours fériés n’a pas pu être lu.',
        },
        locale
      );
    }
    const dated = calendar.released ? `${calendarSource} (${isoDay(calendar.released)})` : calendarSource;
    const checked = calendar.checkedUtc ? isoDay(calendar.checkedUtc) : '';
    if (calendar.state === 'current') {
      return pickLocaleText(
        {
          tr: `Tatil takvimi: ${dated}. Son denetim ${checked}: güncel.`,
          en: `Holiday calendar: ${dated}. Last checked ${checked}: up to date.`,
          el: `Ημερολόγιο αργιών: ${dated}. Τελευταίος έλεγχος ${checked}: ενημερωμένο.`,
          fr: `Calendrier : ${dated}. Dernière vérification ${checked} : à jour.`,
        },
        locale
      );
    }
    if (calendar.state === 'newer_available') {
      return pickLocaleText(
        {
          tr: `Tatil takvimi: ${dated}. Daha yeni sürüm var (${calendar.latest}); yeni ilan edilen tatiller eksik olabilir.`,
          en: `Holiday calendar: ${dated}. A newer version exists (${calendar.latest}); newly declared holidays may be missing.`,
          el: `Ημερολόγιο αργιών: ${dated}. Υπάρχει νεότερη έκδοση (${calendar.latest})· ίσως λείπουν νέες αργίες.`,
          fr: `Calendrier : ${dated}. Une version plus récente existe (${calendar.latest}) ; des jours fériés récents peuvent manquer.`,
        },
        locale
      );
    }
    return pickLocaleText(
      {
        tr: `Tatil takvimi: ${dated}. Güncel olup olmadığı bilinmiyor.`,
        en: `Holiday calendar: ${dated}. Whether it is up to date is unknown.`,
        el: `Ημερολόγιο αργιών: ${dated}. Άγνωστο αν είναι ενημερωμένο.`,
        fr: `Calendrier : ${dated}. On ne sait pas s’il est à jour.`,
      },
      locale
    );
  };
  const addableCountries = countryOptions
    .filter((iso2) => !countries.includes(iso2))
    .map((iso2) => ({ iso2, name: countryName(iso2) }))
    .sort((a, b) => a.name.localeCompare(b.name, locale));

  const monthShort = MONTH_SHORT_BY_LOCALE[locale];
  const weekdayShort = WEEKDAY_SHORT_BY_LOCALE[locale];
  const weekdayFull = WEEKDAY_FULL_BY_LOCALE[locale];

  const seasonBasis = pickLocaleText(
    {
      tr: 'Sezon eğrisi (CAELUS model varsayımı) × tatil çarpanı × hafta sonu çarpanı; seçili ülkelerin resmî tatilleri',
      en: 'Seasonal curve (CAELUS model assumption) × holiday multiplier × weekend multiplier; public holidays of the chosen countries',
      el: 'Καμπύλη εποχικότητας (παραδοχή CAELUS) × συντελεστής αργιών × συντελεστής Σαββατοκύριακου',
      fr: 'Courbe saisonnière (hypothèse CAELUS) × multiplicateur férié × week-end ; jours fériés des pays choisis',
    },
    locale
  );

  const buildTotalExtraEvidence = (r: SeasonResult): CalcEvidence => {
    if (locale === 'tr') return totalExtraEvidence(r);
    return {
      titleTr: pickLocaleText(
        { tr: 'Toplam önerilen ek sefer', en: 'Total recommended extra sailings', el: 'Σύνολο προτεινόμενων επιπλέον δρομολογίων', fr: 'Total des traversées supplémentaires recommandées' },
        locale
      ),
      formulaTr: pickLocaleText(
        {
          tr: 'Σ günlük öneri; +1 → ham talep ≥ eşik, +2 → ham talep ≥ eşik + 15 puan',
          en: 'Σ daily recommendation; +1 if demand ≥ threshold, +2 if demand ≥ threshold + 15 pts',
          el: 'Σ ημερήσιας πρότασης· +1 εάν ζήτηση ≥ όριο, +2 εάν ζήτηση ≥ όριο + 15 μονάδες',
          fr: 'Σ recommandation quotidienne ; +1 si demande ≥ seuil, +2 si demande ≥ seuil + 15 pts',
        },
        locale
      ),
      inputs: [
        { labelTr: pickLocaleText({ tr: 'Eşik', en: 'Threshold', el: 'Όριο', fr: 'Seuil' }, locale), value: fmtPct(r.inputs.thresholdPct, 0) },
        { labelTr: pickLocaleText({ tr: 'Eşiği aşan gün', en: 'Days above threshold', el: 'Ημέρες άνω του ορίου', fr: 'Jours au-dessus du seuil' }, locale), value: r.daysAboveThreshold },
        { labelTr: pickLocaleText({ tr: 'Gün sayısı', en: 'Total days', el: 'Σύνολο ημερών', fr: 'Nombre de jours' }, locale), value: r.cells.length },
      ],
      resultLabelTr: pickLocaleText({ tr: 'Toplam ek sefer', en: 'Total extra sailings', el: 'Σύνολο επιπλέον δρομολογίων', fr: 'Total traversées supp.' }, locale),
      resultValue: fmtInt(r.totalExtraTrips),
      basisTr: seasonBasis,
    };
  };

  const buildDayEvidence = (c: DayCell, r: SeasonResult): CalcEvidence => {
    if (locale === 'tr') return dayEvidence(c, r);
    const hol = c.holidays.map((h) => localizeHolidayName(h, locale, countryName)).join('; ');
    return {
      titleTr: `${fmtDayLocalized(c.dayNumber, locale, intlLocale)} ${weekdayFull[c.weekdayMon0]} — ${pickLocaleText(
        { tr: 'talep hesabı', en: 'demand calculation', el: 'υπολογισμός ζήτησης', fr: 'calcul de demande' },
        locale
      )}`,
      formulaTr: pickLocaleText(
        {
          tr: 'Talep skoru = Sezon endeksi × Tatil çarpanı × Hafta sonu çarpanı',
          en: 'Demand score = Seasonal index × Holiday mult × Weekend mult; Occupancy = min(100%, Base load × Score)',
          el: 'Δείκτης ζήτησης = Εποχικότητα × Αργία × Σαββατοκύριακο· Πληρότητα = min(100%, Βάση × Δείκτης)',
          fr: 'Score demande = Indice saisonnier × Multiplicateur férié × Week-end ; Remplissage = min(100%, Base × Score)',
        },
        locale
      ),
      inputs: [
        { labelTr: pickLocaleText({ tr: 'Beklenen ortalama doluluk', en: 'Expected average load', el: 'Αναμενόμενη μέση πληρότητα', fr: 'Remplissage moyen attendu' }, locale), value: fmtPct(r.inputs.baseLoadFactorPct, 1) },
        { labelTr: pickLocaleText({ tr: 'Sezon endeksi', en: 'Seasonal index', el: 'Δείκτης εποχικότητας', fr: 'Indice saisonnier' }, locale), value: fmtNum(c.seasonIndex, 2) },
        { labelTr: pickLocaleText({ tr: 'Tatil çarpanı', en: 'Holiday multiplier', el: 'Συντελεστής αργιών', fr: 'Multiplicateur férié' }, locale), value: fmtNum(c.holidayMultiplier, 2) },
        { labelTr: pickLocaleText({ tr: 'Hafta sonu çarpanı', en: 'Weekend multiplier', el: 'Συντελεστής Σαββατοκύριακου', fr: 'Multiplicateur week-end' }, locale), value: fmtNum(c.weekendMultiplier, 2) },
        { labelTr: pickLocaleText({ tr: 'Tatiller', en: 'Holidays', el: 'Αργίες', fr: 'Jours fériés' }, locale), value: hol || pickLocaleText({ tr: 'Yok', en: 'None', el: 'Καμία', fr: 'Aucun' }, locale) },
        { labelTr: pickLocaleText({ tr: 'Ek sefer eşiği', en: 'Extra sailing threshold', el: 'Όριο επιπλέον δρομολογίου', fr: 'Seuil traversée supp.' }, locale), value: fmtPct(r.inputs.thresholdPct, 0) },
      ],
      resultLabelTr: pickLocaleText({ tr: 'Öneri', en: 'Recommendation', el: 'Πρόταση', fr: 'Recommandation' }, locale),
      resultValue:
        c.extraTrips === 0
          ? pickLocaleText({ tr: 'Ek sefer gerekmez', en: 'No extra sailing needed', el: 'Δεν απαιτείται επιπλέον δρομολόγιο', fr: 'Aucune traversée supp.' }, locale)
          : pickLocaleText(
              {
                tr: `+${c.extraTrips} ek sefer (tahmini doluluk ${fmtPct(c.occupancyPct, 1)})`,
                en: `+${c.extraTrips} extra sailing(s) (est. occupancy ${fmtPct(c.occupancyPct, 1)})`,
                el: `+${c.extraTrips} επιπλέον δρομολόγιο (εκτ. πληρότητα ${fmtPct(c.occupancyPct, 1)})`,
                fr: `+${c.extraTrips} traversée(s) supp. (remplissage est. ${fmtPct(c.occupancyPct, 1)})`,
              },
              locale
            ),
      basisTr: seasonBasis,
    };
  };

  const buildMonthEvidence = (m: MonthSummary): CalcEvidence => {
    if (locale === 'tr') return monthEvidence(m);
    const mLabel = fmtMonthKeyLocalized(m.key, m.labelTr, locale, intlLocale);
    return {
      titleTr: `${mLabel} — ${pickLocaleText({ tr: 'ay özeti', en: 'monthly summary', el: 'μηνιαία σύνοψη', fr: 'résumé mensuel' }, locale)}`,
      formulaTr: pickLocaleText(
        {
          tr: 'Ort. doluluk = Σ günlük tahmini doluluk ÷ gün sayısı; Ek sefer = Σ günlük öneri',
          en: 'Avg. occupancy = Σ daily est. occupancy ÷ days; Extra sailings = Σ daily recommendations',
          el: 'Μέση πληρότητα = Σ ημερήσιας πληρότητας ÷ ημέρες· Επιπλέον δρομολόγια = Σ ημερήσιων προτάσεων',
          fr: 'Remplissage moy. = Σ remplissage quotidien ÷ jours ; Traversées supp. = Σ recommandations',
        },
        locale
      ),
      inputs: [
        { labelTr: pickLocaleText({ tr: 'Gün sayısı', en: 'Days in month', el: 'Ημέρες μήνα', fr: 'Nombre de jours' }, locale), value: m.days },
        { labelTr: pickLocaleText({ tr: 'Σ doluluk', en: 'Σ occupancy', el: 'Σ πληρότητας', fr: 'Σ remplissage' }, locale), value: fmtNum(m.sumOccupancyPct, 1), unit: pickLocaleText({ tr: 'puan', en: 'pts', el: 'μον.', fr: 'pts' }, locale) },
        { labelTr: pickLocaleText({ tr: 'Tatil içeren gün', en: 'Holiday days', el: 'Ημέρες αργιών', fr: 'Jours fériés' }, locale), value: m.holidayDays },
      ],
      resultLabelTr: pickLocaleText({ tr: 'Ort. doluluk', en: 'Avg. occupancy', el: 'Μέση πληρότητα', fr: 'Remplissage moy.' }, locale),
      resultValue: fmtPct(m.avgOccupancyPct, 1),
      basisTr: seasonBasis,
    };
  };

  const multiplierLabels = pickLocaleText(
    {
      tr: SEASON_MULTIPLIER_SUMMARY_TR.map((x) => x.labelTr),
      en: [
        'Religious holiday (TR)',
        'Holiday eve (TR)',
        'National holiday (TR / GR)',
        'Orthodox Easter week (GR)',
        'Public holiday (other countries)',
        'Saturday',
        'Sunday',
      ],
      el: [
        'Θρησκευτική αργία (TR)',
        'Παραμονή αργίας (TR)',
        'Εθνική αργία (TR / GR)',
        'Εβδομάδα Πάσχα (GR)',
        'Επίσημη αργία (άλλες χώρες)',
        'Σάββατο',
        'Κυριακή',
      ],
      fr: [
        'Fête religieuse (TR)',
        'Veille de fête (TR)',
        'Jour férié national (TR / GR)',
        'Semaine de Pâques (GR)',
        'Jour férié (autres pays)',
        'Samedi',
        'Dimanche',
      ],
    },
    locale
  );

  return (
    <ScreenRoot testId="screen-heatmap">
      <Section
        title={t('ui.seasonality365Title')}
        subtitle={`${fmtDayLocalized(startDayNumber, locale, intlLocale)} – ${fmtDayLocalized(startDayNumber + 364, locale, intlLocale)} · ${pickLocaleText(
          {
            tr: 'Seçili ülkelerin tatilleri + hafta sonları',
            en: 'Public holidays of the chosen countries + weekends',
            el: 'Αργίες των επιλεγμένων χωρών + Σαββατοκύριακα',
            fr: 'Jours fériés des pays choisis + week-ends',
          },
          locale
        )}`}
      >
        <Segmented<StartMode>
          label={pickLocaleText({ tr: 'Dönem', en: 'Horizon', el: 'Περίοδος', fr: 'Période' }, locale)}
          value={mode}
          options={[
            {
              value: 'rolling',
              labelTr: pickLocaleText(
                { tr: 'Bugünden 365 gün', en: 'Rolling 365 days', el: '365 ημέρες από σήμερα', fr: '365 jours glissants' },
                locale
              ),
            },
            {
              value: 'thisYear',
              labelTr: yearLabel(thisYear),
            },
            {
              value: 'nextYear',
              labelTr: yearLabel(thisYear + 1),
            },
          ]}
          onChange={(v) => {
            setMode(v);
            setSelIdx(null);
          }}
        />
        <div className="cx-field">
          <label className="cx-label" htmlFor="heat-add-country">
            {pickLocaleText({ tr: 'Ülke ekle', en: 'Add a country', el: 'Προσθήκη χώρας', fr: 'Ajouter un pays' }, locale)}
          </label>
          <select
            id="heat-add-country"
            value=""
            onChange={(e) => {
              if (e.target.value) setChosenCountries([...countries, e.target.value]);
            }}
          >
            <option value="">
              {pickLocaleText({ tr: 'Ülke seçin', en: 'Choose a country', el: 'Επιλέξτε χώρα', fr: 'Choisir un pays' }, locale)}
            </option>
            {addableCountries.map((o) => (
              <option key={o.iso2} value={o.iso2}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="cx-row" data-testid="heat-countries">
          {countries.length === 0 ? (
            <Note>
              {pickLocaleText(
                {
                  tr: 'Ülke seçilmedi, tatiller hesaba katılmıyor.',
                  en: 'No country chosen, so holidays are not counted.',
                  el: 'Δεν επιλέχθηκε χώρα· οι αργίες δεν υπολογίζονται.',
                  fr: 'Aucun pays choisi : les jours fériés ne sont pas comptés.',
                },
                locale
              )}
            </Note>
          ) : (
            countries.map((iso2) => (
              <button
                key={iso2}
                type="button"
                className="cx-btn"
                aria-label={pickLocaleText(
                  {
                    tr: `${countryName(iso2)} ülkesini çıkar`,
                    en: `Remove ${countryName(iso2)}`,
                    el: `Αφαίρεση: ${countryName(iso2)}`,
                    fr: `Retirer ${countryName(iso2)}`,
                  },
                  locale
                )}
                onClick={() => setChosenCountries(countries.filter((c) => c !== iso2))}
              >
                {countryName(iso2)} ×
              </button>
            ))
          )}
        </div>
        <div data-testid="heat-calendar">
          <Note>{calendarNote()}</Note>
        </div>
        {res.missingCountries.length > 0 && (
          <div data-testid="heat-missing">
            <Note>
              {pickLocaleText(
                {
                  tr: 'Bu dönem için tatil takvimi yok, hesaba katılmadı:',
                  en: 'No holiday calendar for this period, not counted:',
                  el: 'Δεν υπάρχει ημερολόγιο αργιών για την περίοδο, δεν υπολογίστηκε:',
                  fr: 'Pas de calendrier pour cette période, non compté :',
                },
                locale
              )}{' '}
              {res.missingCountries.map(countryName).join(', ')}
            </Note>
          </div>
        )}
        <Segmented<SeasonProfile>
          label={pickLocaleText({ tr: 'Yaz sezonu', en: 'Summer season', el: 'Θερινή περίοδος', fr: 'Saison d’été' }, locale)}
          value={seasonProfile}
          options={[
            {
              value: 'north',
              labelTr: pickLocaleText({ tr: 'Kuzey yarımküre', en: 'Northern', el: 'Βόρειο', fr: 'Nord' }, locale),
            },
            {
              value: 'south',
              labelTr: pickLocaleText({ tr: 'Güney yarımküre', en: 'Southern', el: 'Νότιο', fr: 'Sud' }, locale),
            },
            {
              value: 'flat',
              labelTr: pickLocaleText({ tr: 'Sezon yok', en: 'No season', el: 'Χωρίς εποχή', fr: 'Sans saison' }, locale),
            },
          ]}
          onChange={setChosenSeason}
        />
        <SliderField
          label={pickLocaleText(
            { tr: 'Beklenen ortalama doluluk', en: 'Expected average load factor', el: 'Αναμενόμενη μέση πληρότητα', fr: 'Remplissage moyen attendu' },
            locale
          )}
          value={base}
          min={30}
          max={100}
          unit="%"
          onChange={setBase}
        />
        <SliderField
          label={pickLocaleText(
            {
              tr: 'Ek sefer eşiği (talep ≥ eşik → +1 sefer)',
              en: 'Extra sailing threshold (demand ≥ threshold → +1 trip)',
              el: 'Όριο επιπλέον δρομολογίου (ζήτηση ≥ όριο → +1 δρομολόγιο)',
              fr: 'Seuil traversée supp. (demande ≥ seuil → +1 rotation)',
            },
            locale
          )}
          value={threshold}
          min={60}
          max={120}
          unit="%"
          onChange={setThreshold}
        />
        <div aria-live="polite" data-testid="heat-result">
          <Kpis
            testId="heat-kpis"
            items={[
              {
                labelTr: pickLocaleText(
                  { tr: 'Önerilen ek sefer', en: 'Recommended extra sailings', el: 'Προτεινόμενα επιπλέον δρομολόγια', fr: 'Traversées supp. recommandées' },
                  locale
                ),
                value: fmtInt(res.totalExtraTrips),
                sub: pickLocaleText({ tr: 'yıl toplamı', en: 'annual total', el: 'ετήσιο σύνολο', fr: 'total annuel' }, locale),
              },
              {
                labelTr: pickLocaleText(
                  { tr: 'Eşiği aşan gün', en: 'Days above threshold', el: 'Ημέρες άνω ορίου', fr: 'Jours > seuil' },
                  locale
                ),
                value: `${fmtInt(res.daysAboveThreshold)} / ${res.cells.length}`,
              },
              {
                labelTr: pickLocaleText({ tr: 'Zirve talep', en: 'Peak demand', el: 'Αιχμή ζήτησης', fr: 'Pic de demande' }, locale),
                value: fmtPct(res.peak.demandPct, 0),
                sub: fmtDayLocalized(res.peak.dayNumber, locale, intlLocale),
              },
              {
                labelTr: pickLocaleText({ tr: 'Ort. doluluk', en: 'Avg. occupancy', el: 'Μέση πληρότητα', fr: 'Remplissage moy.' }, locale),
                value: fmtPct(res.cells.reduce((a, c) => a + c.occupancyPct, 0) / res.cells.length, 1),
              },
            ]}
          />
        </div>
        <FreshnessBadge provenance={prov} evidence={buildTotalExtraEvidence(res)} />
      </Section>

      <Section
        title={t('ui.heatmapTitle')}
        subtitle={onPage ? say.how : pickLocaleText(
          {
            tr: 'Sütun = hafta, satır = gün. Koyu mavi: yüksek doluluk · Sarı: +1 sefer · Kırmızı: +2 sefer · Altın çerçeve: tatil içeren gün',
            en: 'Column = week, row = weekday. Deep blue: high load · Amber: +1 trip · Red: +2 trips · Gold border: public holiday',
            el: 'Στήλη = εβδομάδα, γραμμή = ημέρα. Σκούρο μπλε: υψηλή πληρότητα · Κίτρινο: +1 δρομολόγιο · Κόκκινο: +2 · Χρυσό πλαίσιο: αργία',
            fr: 'Colonne = semaine, ligne = jour. Bleu foncé : forte demande · Ambre : +1 rotation · Rouge : +2 · Bordure or : jour férié',
          },
          locale
        )}
      >
        {onPage ? (
          <>
            <YearPicture
              label={t('ui.heatmapTitle')}
              days={res.cells.map((c) => ({ demand: c.demandPct, holiday: c.holidays.length > 0, month: c.iso.endsWith('-01') ? monthShort[Number(c.iso.slice(5, 7)) - 1] : null }))}
              limit={threshold}
              limitName={say.limit}
              chosen={sel.index}
              onChoose={(day) => setSelIdx(Math.max(0, Math.min(res.cells.length - 1, day)))}
            />
            <Note>{say.day(long(sel.iso), fmtPct(sel.demandPct, 0))}{sel.holidays.length > 0 ? `, ${localizeHolidayName(sel.holidays[0], locale, countryName)}` : ''}</Note>
          </>
        ) : (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            width="100%"
            role="img"
            data-testid="heat-grid"
            aria-label={pickLocaleText(
              {
                tr: `365 günlük doluluk ızgarası, ${res.gridColumns} hafta × 7 gün. Toplam ${res.totalExtraTrips} ek sefer önerisi; zirve ${res.peak.iso}.`,
                en: `365-day occupancy grid, ${res.gridColumns} weeks × 7 days. Total ${res.totalExtraTrips} extra sailings recommended; peak ${res.peak.iso}.`,
                el: `Πλέγμα πληρότητας 365 ημερών, ${res.gridColumns} εβδομάδες × 7 ημέρες. Σύνολο ${res.totalExtraTrips} επιπλέον δρομολόγια· αιχμή ${res.peak.iso}.`,
                fr: `Grille d’occupation 365 jours, ${res.gridColumns} semaines × 7 jours. ${res.totalExtraTrips} rotations supp. recommandées ; pic ${res.peak.iso}.`,
              },
              locale
            )}
            style={{ display: 'block', maxWidth: '100%', height: 'auto' }}
          >
            {[0, 2, 4, 6].map((r) => (
              <text key={r} x={0} y={TOP + r * PITCH + 6} fontSize="6.5" fill="var(--cx-text-3)">
                {weekdayShort[r]}
              </text>
            ))}
            {monthStarts.map((c) => {
              const m = Number(c.iso.slice(5, 7)) - 1;
              return (
                <text key={c.iso} x={LEFT + c.col * PITCH} y={9} fontSize="7" fill="var(--cx-text-2)">
                  {monthShort[m]}
                </text>
              );
            })}
            {res.cells.map((c) => {
              const f = cellFill(c);
              const isSel = c.index === sel.index;
              return (
                <rect
                  key={c.index}
                  data-day={c.iso}
                  x={LEFT + c.col * PITCH}
                  y={TOP + c.row * PITCH}
                  width={CELL}
                  height={CELL}
                  rx={1}
                  fill={f.fill}
                  opacity={f.opacity}
                  stroke={isSel ? 'var(--cx-text)' : c.holidays.length > 0 ? 'var(--cx-brass)' : 'none'}
                  strokeWidth={isSel ? 1.2 : 0.8}
                  style={{ cursor: 'pointer' }}
                  onClick={() => setSelIdx(c.index)}
                >
                  <title>
                    {`${c.iso} · ${pickLocaleText({ tr: 'talep', en: 'demand', el: 'ζήτηση', fr: 'demande' }, locale)} ${fmtPct(c.demandPct, 0)}`}
                  </title>
                </rect>
              );
            })}
          </svg>
        )}
        <Note>{t('ui.tapHeatmapDayHint')}</Note>
      </Section>

      <Section
        title={t('ui.dayDetailTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Seçili günün talep hesabı ve ek sefer önerisi',
            en: 'Demand breakdown and extra sailing recommendation for the selected day',
            el: 'Υπολογισμός ζήτησης και πρόταση επιπλέον δρομολογίου για την επιλεγμένη ημέρα',
            fr: 'Calcul de demande et recommandation de traversée supplémentaire pour le jour sélectionné',
          },
          locale
        )}
      >
        <div className="cx-row">
          <button type="button" className="cx-btn" aria-label={t('ui.prevDayAria')} onClick={() => moveSel(-1)}>
            ‹
          </button>
          <input
            type="date"
            aria-label={t('ui.selectDayAria')}
            value={sel.iso}
            min={res.cells[0].iso}
            max={lastIso}
            onChange={(e) => {
              const n = parseIsoDay(e.target.value);
              if (n !== null && n >= startDayNumber && n < startDayNumber + 365) setSelIdx(n - startDayNumber);
            }}
            style={{ maxWidth: 160 }}
          />
          <button type="button" className="cx-btn" aria-label={t('ui.nextDayAria')} onClick={() => moveSel(1)}>
            ›
          </button>
          <button type="button" className="cx-btn" onClick={() => setSelIdx(res.peak.index)}>
            {t('ui.peakDayTag')}
          </button>
        </div>
        <div aria-live="polite" data-testid="heat-day" className="cx-stack-sm">
          <strong>
            {fmtDayLocalized(sel.dayNumber, locale, intlLocale)} {weekdayFull[sel.weekdayMon0]}
          </strong>
          <div className="cx-num">
            {t('ui.demandLabel')} {fmtPct(sel.demandPct, 0)} {t('ui.estOccupancyDot')} {fmtPct(sel.occupancyPct, 0)}
          </div>
          <div>
            {sel.extraTrips === 0 ? (
              <Pill tone="ok">{t('ui.noExtraSailingNeeded')}</Pill>
            ) : (
              <Pill tone={sel.extraTrips === 2 ? 'risk' : 'warn'}>+{sel.extraTrips} {t('ui.extraSailingSuggested')}</Pill>
            )}
          </div>
          {sel.holidays.length > 0 ? (
            <ul style={{ margin: 0, paddingLeft: 16 }}>
              {sel.holidays.map((h) => (
                <li key={h.id} className="cx-note">
                  {localizeHolidayName(h, locale, countryName)}
                  {h.estimated
                    ? pickLocaleText(
                        { tr: ' (tahmini tarih)', en: ' (estimated date)', el: ' (εκτιμώμενη ημερομηνία)', fr: ' (date estimée)' },
                        locale
                      )
                    : ''}
                </li>
              ))}
            </ul>
          ) : (
            <Note>
              {t('ui.noPublicHoliday')}
              {sel.weekendMultiplier > 1
                ? pickLocaleText({ tr: ' · hafta sonu', en: ' · weekend', el: ' · Σαββατοκύριακο', fr: ' · week-end' }, locale)
                : ''}
              .
            </Note>
          )}
        </div>
        <FreshnessBadge provenance={prov} evidence={buildDayEvidence(sel, res)} />
      </Section>

      <Section
        title={t('ui.busiestDaysTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Ek sefer önerilen ilk 5 gün',
            en: 'Top 5 days recommended for extra sailings',
            el: 'Οι 5 πιο απαιτητικές ημέρες για επιπλέον δρομολόγια',
            fr: 'Top 5 des jours recommandés pour des traversées supplémentaires',
          },
          locale
        )}
      >
        {top.length === 0 ? (
          <Note>{t('ui.noDaysAboveThreshold')}</Note>
        ) : (
          <DataTable<DayCell>
            testId="heat-top"
            caption={pickLocaleText({ tr: 'En yoğun günler', en: 'Peak demand days', el: 'Ημέρες αιχμής', fr: 'Jours de pointe' }, locale)}
            rows={top}
            rowKey={(c) => c.iso}
            rowProvenance={() => prov}
            rowEvidence={(c) => buildDayEvidence(c, res)}
            columns={[
              {
                key: 'd',
                headerTr: pickLocaleText({ tr: 'Gün', en: 'Day', el: 'Ημέρα', fr: 'Jour' }, locale),
                widthPct: 34,
                render: (c) => `${fmtDayLocalized(c.dayNumber, locale, intlLocale)} ${weekdayShort[c.weekdayMon0]}`,
              },
              {
                key: 't',
                headerTr: pickLocaleText({ tr: 'Talep', en: 'Demand', el: 'Ζήτηση', fr: 'Demande' }, locale),
                numeric: true,
                widthPct: 22,
                render: (c) => fmtPct(c.demandPct, 0),
              },
              {
                key: 'e',
                headerTr: pickLocaleText({ tr: 'Ek sefer', en: 'Extra trips', el: 'Επιπλ. δρομ.', fr: 'Rot. supp.' }, locale),
                numeric: true,
                widthPct: 22,
                render: (c) => `+${c.extraTrips}`,
              },
              {
                key: 's',
                headerTr: pickLocaleText({ tr: 'Seç', en: 'Select', el: 'Επιλογή', fr: 'Voir' }, locale),
                widthPct: 22,
                render: (c) => (
                  <button type="button" className="cx-linkbtn" onClick={() => setSelIdx(c.index)}>
                    {t('ui.showActionBtn')}
                  </button>
                ),
              },
            ]}
          />
        )}
      </Section>

      <Section
        title={t('ui.monthlySummaryTitle')}
        subtitle={pickLocaleText(
          {
            tr: 'Ortalama doluluk, önerilen ek sefer ve tatil içeren gün sayısı',
            en: 'Average occupancy, recommended extra sailings, and holiday days per month',
            el: 'Μέση πληρότητα, προτεινόμενα επιπλέον δρομολόγια και ημέρες αργιών ανά μήνα',
            fr: 'Remplissage moyen, traversées supplémentaires recommandées et jours fériés par mois',
          },
          locale
        )}
      >
        <DataTable<MonthSummary>
          testId="heat-months"
          caption={pickLocaleText({ tr: 'Aylık özet', en: 'Monthly summary', el: 'Μηνιαία σύνοψη', fr: 'Résumé mensuel' }, locale)}
          rows={res.months}
          rowKey={(m) => m.key}
          rowProvenance={() => prov}
          rowEvidence={(m) => buildMonthEvidence(m)}
          columns={[
            {
              key: 'm',
              headerTr: pickLocaleText({ tr: 'Ay', en: 'Month', el: 'Μήνας', fr: 'Mois' }, locale),
              widthPct: 34,
              render: (m) => fmtMonthKeyLocalized(m.key, m.labelTr, locale, intlLocale),
            },
            {
              key: 'o',
              headerTr: pickLocaleText({ tr: 'Ort. doluluk', en: 'Avg. load', el: 'Μέση πληρ.', fr: 'Rempl. moy.' }, locale),
              numeric: true,
              widthPct: 26,
              render: (m) => fmtPct(m.avgOccupancyPct, 1),
            },
            {
              key: 'e',
              headerTr: pickLocaleText({ tr: 'Ek sefer', en: 'Extra trips', el: 'Επιπλ. δρομ.', fr: 'Rot. supp.' }, locale),
              numeric: true,
              widthPct: 20,
              render: (m) => fmtInt(m.extraTrips),
            },
            {
              key: 'h',
              headerTr: pickLocaleText({ tr: 'Tatil günü', en: 'Holidays', el: 'Αργίες', fr: 'Fériés' }, locale),
              numeric: true,
              widthPct: 20,
              render: (m) => fmtInt(m.holidayDays),
            },
          ]}
        />
      </Section>

      <Section title={t('ui.multipliersScopeTitle')}>
        <ul style={{ margin: 0, paddingLeft: 16 }}>
          {SEASON_MULTIPLIER_SUMMARY_TR.map((x, idx) => (
            <li key={x.labelTr} className="cx-note cx-num">
              {multiplierLabels[idx] ?? x.labelTr}: ×{x.value}
            </li>
          ))}
        </ul>
        <Note>
          {t('ui.multipliersFootnoteOpen')}{' '}
          {RELIGIOUS_TABLE_YEARS.join(', ')}{t('ui.multipliersFootnoteClose')}
        </Note>
      </Section>
    </ScreenRoot>
  );
};
