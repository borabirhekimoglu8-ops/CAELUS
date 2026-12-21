/**
 * Prompt 27 (Part B.1, idea 24.1): "the ship speaks for itself".
 *
 * Builds short first-person lines for one ship from facts the app already holds, each line with
 * the source it came from. A fact that is not known is left out; nothing is estimated.
 *
 * The wording is built here from fixed templates, not by a language model: a model could change a
 * date or a number while rephrasing, and every number in these lines must stay exactly as recorded.
 *
 * Facts used today:
 *   - certificates the company entered in this browser (expired or expiring within 30 days),
 *   - the ship's last AIS fix from the CAELUS AIS history (prompt 26.1).
 * Not used yet, because the app keeps no per-ship record of them: ETA, and the demurrage counter
 * (the laytime desk works on one SOF at a time and does not store it against a ship).
 */
import { certificateKind, daysBetween, isIsoDate, latestOfKind, type ShipCertificate } from '../portEntry/certificateTracker';
import type { AisTrackPoint } from '../../contracts/aisHistory';
import type { CaelusLocale } from '../../i18n';

export const VOICE_CERT_WINDOW_DAYS = 30;
/** A fix older than this is not "last seen" news any more. */
export const VOICE_MAX_FIX_AGE_HOURS = 24;

export interface ShipVoiceSource {
  readonly label: string;
  readonly href: string | null;
  readonly observedUtc: string | null;
}

export interface ShipVoiceLine {
  readonly id: string;
  readonly text: string;
  readonly sources: readonly ShipVoiceSource[];
}

export interface ShipVoiceFacts {
  readonly certificates: readonly ShipCertificate[];
  readonly lastFix: AisTrackPoint | null;
  readonly todayUtc: string;
  readonly nowMs: number;
}

const T = {
  tr: {
    certExpired: (title: string, date: string, days: number) => `${title} belgem ${date} tarihinde, ${days} gün önce bitti.`,
    certToday: (title: string) => `${title} belgem bugün bitiyor.`,
    certSoon: (title: string, date: string, days: number) => `${title} belgem ${days} gün sonra, ${date} tarihinde bitiyor.`,
    moving: (kn: string, hhmm: string) => `Saat ${hhmm} UTC'de ${kn} knot hızla seyrediyordum.`,
    stopped: (hhmm: string) => `Saat ${hhmm} UTC'de duruyordum.`,
    seen: (hhmm: string) => `En son saat ${hhmm} UTC'de görüldüm.`,
    certSource: 'Şirketin girdiği sertifika kaydı',
    aisSource: (src: string) => `CAELUS AIS geçmişi (${src})`,
  },
  en: {
    certExpired: (title: string, date: string, days: number) => `My ${title} expired on ${date}, ${days} days ago.`,
    certToday: (title: string) => `My ${title} expires today.`,
    certSoon: (title: string, date: string, days: number) => `My ${title} expires in ${days} days, on ${date}.`,
    moving: (kn: string, hhmm: string) => `At ${hhmm} UTC I was under way at ${kn} knots.`,
    stopped: (hhmm: string) => `At ${hhmm} UTC I was stopped.`,
    seen: (hhmm: string) => `I was last seen at ${hhmm} UTC.`,
    certSource: 'Certificate record entered by the company',
    aisSource: (src: string) => `CAELUS AIS history (${src})`,
  },
  el: {
    certExpired: (title: string, date: string, days: number) => `Το πιστοποιητικό ${title} έληξε στις ${date}, πριν από ${days} ημέρες.`,
    certToday: (title: string) => `Το πιστοποιητικό ${title} λήγει σήμερα.`,
    certSoon: (title: string, date: string, days: number) => `Το πιστοποιητικό ${title} λήγει σε ${days} ημέρες, στις ${date}.`,
    moving: (kn: string, hhmm: string) => `Στις ${hhmm} UTC έπλεα με ${kn} κόμβους.`,
    stopped: (hhmm: string) => `Στις ${hhmm} UTC ήμουν σταματημένο.`,
    seen: (hhmm: string) => `Εθεάθην τελευταία στις ${hhmm} UTC.`,
    certSource: 'Καταχώριση πιστοποιητικού από την εταιρεία',
    aisSource: (src: string) => `Ιστορικό AIS CAELUS (${src})`,
  },
  fr: {
    certExpired: (title: string, date: string, days: number) => `Mon certificat ${title} a expiré le ${date}, il y a ${days} jours.`,
    certToday: (title: string) => `Mon certificat ${title} expire aujourd'hui.`,
    certSoon: (title: string, date: string, days: number) => `Mon certificat ${title} expire dans ${days} jours, le ${date}.`,
    moving: (kn: string, hhmm: string) => `À ${hhmm} UTC, je faisais route à ${kn} nœuds.`,
    stopped: (hhmm: string) => `À ${hhmm} UTC, j'étais à l'arrêt.`,
    seen: (hhmm: string) => `J'ai été vu pour la dernière fois à ${hhmm} UTC.`,
    certSource: "Certificat saisi par la société",
    aisSource: (src: string) => `Historique AIS CAELUS (${src})`,
  },
} as const;

/** AIS navigational status codes that mean the ship is not under way (at anchor, moored, aground). */
const STOPPED_STATUS = new Set([1, 5, 6]);

export function buildShipVoice(facts: ShipVoiceFacts, locale: CaelusLocale): ShipVoiceLine[] {
  const t = T[locale] ?? T.en;
  const lang = locale === 'tr' ? 'tr' : 'en';
  const lines: ShipVoiceLine[] = [];

  const kinds = Array.from(new Set(facts.certificates.map((c) => c.kind)));
  const urgent: Array<{ cert: ShipCertificate; days: number; title: string }> = [];
  for (const k of kinds) {
    const cert = latestOfKind([...facts.certificates], k);
    if (!cert || !isIsoDate(cert.expiresOn)) continue;
    const days = daysBetween(facts.todayUtc, cert.expiresOn);
    if (days > VOICE_CERT_WINDOW_DAYS) continue;
    const kind = certificateKind(k);
    const title = (kind ? kind.title[lang] : null) ?? cert.customTitle ?? k;
    urgent.push({ cert, days, title });
  }
  urgent.sort((a, b) => a.days - b.days);
  for (const u of urgent.slice(0, 3)) {
    const date = u.cert.expiresOn as string;
    const text = u.days < 0 ? t.certExpired(u.title, date, -u.days) : u.days === 0 ? t.certToday(u.title) : t.certSoon(u.title, date, u.days);
    lines.push({ id: `cert-${u.cert.id}`, text, sources: [{ label: t.certSource, href: null, observedUtc: u.cert.createdAtUtc }] });
  }

  const fix = facts.lastFix;
  if (fix) {
    const ageH = (facts.nowMs - Date.parse(fix.observedUtc)) / 3_600_000;
    if (Number.isFinite(ageH) && ageH >= 0 && ageH <= VOICE_MAX_FIX_AGE_HOURS) {
      const hhmm = fix.observedUtc.slice(11, 16);
      let text: string;
      if (fix.navStatus !== null && STOPPED_STATUS.has(fix.navStatus)) text = t.stopped(hhmm);
      else if (fix.sogKn !== null && fix.sogKn >= 0.5) text = t.moving(fix.sogKn.toFixed(1), hhmm);
      else if (fix.sogKn !== null) text = t.stopped(hhmm);
      else text = t.seen(hhmm);
      lines.push({ id: 'ais-last-fix', text, sources: [{ label: t.aisSource(fix.source), href: null, observedUtc: fix.observedUtc }] });
    }
  }
  return lines;
}

export interface ShipVoiceCopy {
  readonly heading: string;
  readonly empty: string;
  readonly sourcePrefix: string;
  readonly templateNote: string;
}

export const SHIP_VOICE_COPY: Record<CaelusLocale, ShipVoiceCopy> = {
  tr: {
    heading: 'Gemi diyor ki',
    empty: 'Söylenecek bir şey yok: 30 gün içinde biten sertifika ve son 24 saatte AIS kaydı yok.',
    sourcePrefix: 'Kaynak',
    templateNote: 'Cümleler kayıtlardan sabit kalıplarla kurulur; tarih ve sayılar değiştirilmez.',
  },
  en: {
    heading: 'The ship says',
    empty: 'Nothing to say: no certificate ends within 30 days and there is no AIS fix in the last 24 hours.',
    sourcePrefix: 'Source',
    templateNote: 'Lines are built from the records with fixed wording; dates and numbers are never changed.',
  },
  el: {
    heading: 'Το πλοίο λέει',
    empty: 'Τίποτα να αναφερθεί: κανένα πιστοποιητικό δεν λήγει εντός 30 ημερών και δεν υπάρχει στίγμα AIS τις τελευταίες 24 ώρες.',
    sourcePrefix: 'Πηγή',
    templateNote: 'Οι προτάσεις φτιάχνονται από τις καταγραφές με σταθερή διατύπωση· ημερομηνίες και αριθμοί δεν αλλάζουν.',
  },
  fr: {
    heading: 'Le navire dit',
    empty: "Rien à signaler : aucun certificat n'expire dans les 30 jours et aucune position AIS depuis 24 heures.",
    sourcePrefix: 'Source',
    templateNote: 'Les phrases sont construites à partir des données avec une formulation fixe ; dates et chiffres ne sont jamais modifiés.',
  },
};
