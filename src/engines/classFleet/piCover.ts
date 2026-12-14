import {
  certificateKind,
  certificateState,
  daysBetween,
  isIsoDate,
  latestOfKind,
  type CertificateKind,
  type CertificateState,
  type ShipCertificate,
} from '../../domain/portEntry/certificateTracker';
import { normalizeSearch } from './iacs';

/**
 * P&I teminat panosu (saf, deterministik).
 *
 * Yalnızca kullanıcının kasaya girdiği belgelerle çalışır: P&I kulübü giriş belgesi, kulübün
 * düzenlediği sorumluluk "mavi kart"ları (Bunker, Atina, CLC, Nairobi) ve klas belgeleri.
 * Girilmeyen belge için hiçbir şey varsayılmaz; satır "girilmedi" ya da "eksik" görünür.
 *
 * Kurallar:
 *  - Klas ↔ P&I bağı: çoğu P&I kulübünün kurallarında geminin klasını sürdürmesi teminat şartıdır.
 *    Bu yüzden süresi dolmuş klas belgesi P&I panosunda risk olarak gösterilir; kesin hüküm için
 *    kulübün kendi kuralı okunmalıdır (uyarı metninde yazılır).
 *  - Uluslararası P&I Kulüpleri Grubu (IG) üyelerinde poliçe yılı her yıl 20 Şubat'ta yenilenir;
 *    yenileme sayacı bu tarihe göre hesaplanır.
 */

export type PiLine = 'pi-coe' | 'bunkers' | 'athens' | 'clc' | 'wreck' | 'class-hull' | 'class-machinery';
export const PI_LINES: readonly PiLine[] = ['pi-coe', 'bunkers', 'athens', 'clc', 'wreck', 'class-hull', 'class-machinery'];

/** Bir belgenin bu gemi için gerekip gerekmediği: kullanıcı gemi bilgisini vermediyse `unknown`. */
export type Applies = 'yes' | 'no' | 'unknown';

export interface PiShipFacts {
  /** Yolcu gemisi mi (Atina Sözleşmesi belgesi). null = bilinmiyor. */
  passenger: boolean | null;
  /** Dökme petrol taşıyan tanker mi (CLC belgesi). null = bilinmiyor. */
  tanker: boolean | null;
}

export interface PiCoverRow {
  line: PiLine;
  kind: CertificateKind;
  applies: Applies;
  certificate: ShipCertificate | null;
  state: CertificateState;
  daysLeft: number | null;
}

export type PiAlertId =
  | 'class_lapsed'
  | 'class_not_entered'
  | 'coe_not_entered'
  | 'coe_expired'
  | 'coe_expires_soon'
  | 'renewal_season'
  | 'blue_card_outlives_entry'
  | 'blue_card_other_issuer'
  | 'blue_card_missing';

export interface PiAlert {
  id: PiAlertId;
  tone: 'risk' | 'warn' | 'info';
  text: { tr: string; en: string };
}

export interface PiCoverBoard {
  today: string;
  rows: PiCoverRow[];
  alerts: PiAlert[];
  renewal: { iso: string; daysTo: number };
  /** Gerekli ve geçerli belge sayısı / gerekli belge sayısı. */
  readiness: { ready: number; required: number };
}

const BLUE_CARDS: readonly PiLine[] = ['bunkers', 'athens', 'clc', 'wreck'];

/** IG kulüplerinde bir sonraki 20 Şubat yenilemesi (bugün 20 Şubat ise bugün). */
export function nextIgRenewalIso(today: string): string {
  const year = Number(today.slice(0, 4));
  const thisYear = `${year}-02-20`;
  return today <= thisYear ? thisYear : `${year + 1}-02-20`;
}

function appliesOf(line: PiLine, ship: PiShipFacts): Applies {
  if (line === 'athens') return ship.passenger === null ? 'unknown' : ship.passenger ? 'yes' : 'no';
  if (line === 'clc') return ship.tanker === null ? 'unknown' : ship.tanker ? 'yes' : 'no';
  // Nairobi belgesi 300 GT ve üzeri gemilerde, taraf devletlerin sularında aranır: koşullu.
  if (line === 'wreck') return 'unknown';
  return 'yes';
}

const sameIssuer = (a: string, b: string) => {
  const x = normalizeSearch(a).replace(/[^a-z0-9]/g, '');
  const y = normalizeSearch(b).replace(/[^a-z0-9]/g, '');
  return x.includes(y) || y.includes(x);
};

export function buildPiCoverBoard(input: {
  certificates: readonly ShipCertificate[];
  today: string;
  ship: PiShipFacts;
}): PiCoverBoard {
  const { today, ship } = input;
  if (!isIsoDate(today)) throw new Error('today must be YYYY-MM-DD');
  const certs = [...input.certificates];
  const rows: PiCoverRow[] = [];
  for (const line of PI_LINES) {
    const kind = certificateKind(line);
    if (!kind) continue;
    const applies = appliesOf(line, ship);
    if (applies === 'no') continue;
    const certificate = latestOfKind(certs, line);
    if (!certificate) {
      rows.push({ line, kind, applies, certificate: null, state: applies === 'yes' ? 'missing' : 'not_entered', daysLeft: null });
      continue;
    }
    const s = certificateState(certificate, kind, today, null);
    rows.push({ line, kind, applies, certificate, state: s.state, daysLeft: s.daysLeft });
  }

  const row = (l: PiLine) => rows.find((r) => r.line === l) ?? null;
  const alerts: PiAlert[] = [];
  const classRows = rows.filter((r) => r.line === 'class-hull' || r.line === 'class-machinery');
  const coe = row('pi-coe');

  if (classRows.some((r) => r.state === 'expired')) {
    alerts.push({
      id: 'class_lapsed',
      tone: 'risk',
      text: {
        tr: 'Klas belgesinin süresi dolmuş görünüyor. Çoğu P&I kulübünün kurallarında klasın sürmesi teminat şartıdır; kulübünün kuralını ve klas kuruluşunu hemen kontrol et.',
        en: 'A class certificate appears to have expired. Most P&I club rules make maintained class a condition of cover; check your club rules and the class society now.',
      },
    });
  } else if (classRows.every((r) => !r.certificate)) {
    alerts.push({
      id: 'class_not_entered',
      tone: 'info',
      text: {
        tr: 'Klas belgesi girilmedi. Klas düşerse P&I teminatı da tehlikeye girer; tarihini ekle ki birlikte izlensin.',
        en: 'No class certificate entered. If class lapses, P&I cover is at risk too; add its date so both are tracked together.',
      },
    });
  }

  if (!coe?.certificate) {
    alerts.push({
      id: 'coe_not_entered',
      tone: 'warn',
      text: {
        tr: 'P&I giriş belgesi girilmedi. Kulüp, poliçe dönemi ve bitiş tarihi bu belgeden okunur.',
        en: 'No P&I certificate of entry entered. Club, policy period and expiry are read from it.',
      },
    });
  } else if (coe.state === 'expired') {
    alerts.push({
      id: 'coe_expired',
      tone: 'risk',
      text: {
        tr: 'P&I giriş belgesinin süresi dolmuş görünüyor. Yenilenen belge geldiyse kasaya ekle; gelmediyse kulübe ya da brokere sor.',
        en: 'The P&I certificate of entry appears to have expired. Add the renewed one if it has arrived; otherwise ask the club or broker.',
      },
    });
  } else if (coe.state === 'expires_soon') {
    alerts.push({
      id: 'coe_expires_soon',
      tone: 'warn',
      text: {
        tr: `P&I giriş belgesi ${coe.daysLeft} gün içinde bitiyor. Yenileme koşullarını kulüp ya da brokerle şimdiden konuş.`,
        en: `The P&I certificate of entry expires in ${coe.daysLeft} days. Discuss renewal terms with the club or broker now.`,
      },
    });
  }

  const renewalIso = nextIgRenewalIso(today);
  const daysTo = daysBetween(today, renewalIso);
  if (daysTo <= 60) {
    alerts.push({
      id: 'renewal_season',
      tone: 'info',
      text: {
        tr: `IG kulüplerinde yenileme 20 Şubat'ta (${daysTo} gün). Yeni giriş belgesi ve mavi kartlar gelince kasaya ekle; liman belgeleri bunlara dayanır.`,
        en: `IG club renewal is on 20 February (${daysTo} days). Add the new certificate of entry and blue cards when they arrive; port certificates rely on them.`,
      },
    });
  }

  for (const line of BLUE_CARDS) {
    const r = row(line);
    if (!r) continue;
    if (!r.certificate && r.applies === 'yes') {
      alerts.push({
        id: 'blue_card_missing',
        tone: 'warn',
        text: {
          tr: `${r.kind.title.tr} girilmedi. Bu gemi için kulübün mavi kartı ve bayrak devletinin belgesi gerekir.`,
          en: `${r.kind.title.en} not entered. This ship needs the club blue card and the flag state certificate.`,
        },
      });
      continue;
    }
    const c = r.certificate;
    const e = coe?.certificate;
    if (!c || !e) continue;
    if (c.expiresOn && e.expiresOn && c.expiresOn > e.expiresOn) {
      alerts.push({
        id: 'blue_card_outlives_entry',
        tone: 'warn',
        text: {
          tr: `${r.kind.title.tr} giriş belgesinden sonra bitiyor görünüyor. Mavi kart, kulüp girişi sürdükçe geçerlidir; tarihleri asıl belgelerle karşılaştır.`,
          en: `${r.kind.title.en} appears to run past the certificate of entry. A blue card relies on club entry; compare the dates with the originals.`,
        },
      });
    }
    if (c.issuedBy && e.issuedBy && !sameIssuer(c.issuedBy, e.issuedBy)) {
      alerts.push({
        id: 'blue_card_other_issuer',
        tone: 'warn',
        text: {
          tr: `${r.kind.title.tr} başka bir kuruluş adına görünüyor (${c.issuedBy} / ${e.issuedBy}). Hangi kulübün teminat verdiğini doğrula.`,
          en: `${r.kind.title.en} names a different issuer (${c.issuedBy} / ${e.issuedBy}). Confirm which club provides cover.`,
        },
      });
    }
  }

  const required = rows.filter((r) => r.applies === 'yes');
  const ready = required.filter((r) => r.state === 'valid' || r.state === 'expires_soon').length;

  const order: Record<PiAlert['tone'], number> = { risk: 0, warn: 1, info: 2 };
  alerts.sort((a, b) => order[a.tone] - order[b.tone]);

  return { today, rows, alerts, renewal: { iso: renewalIso, daysTo }, readiness: { ready, required: required.length } };
}
