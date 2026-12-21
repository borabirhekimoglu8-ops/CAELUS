/**
 * Prompt 27 (Part B.4, idea 24.6): captain voice mode for the bridge night screen.
 *
 * A spoken word is matched to one of a few fixed questions, and the answer is read from the same
 * bridge telemetry the screen shows. When a value is unknown, the answer says it is unknown; nothing
 * is filled in. Speech recognition and speech output are the browser's own (Web Speech API).
 */
import type { BridgeNightTelemetrySnapshot } from '../../components/bridge/BridgeNightModeView';
import type { CaelusLocale } from '../../i18n';

export type CaptainVoiceCommand = 'status' | 'wind' | 'wave' | 'visibility' | 'alerts' | 'next_port' | 'time' | 'ukc' | 'stop';

const KEYWORDS: Record<CaptainVoiceCommand, readonly string[]> = {
  stop: ['dur', 'sus', 'kapat', 'stop', 'quiet', 'σταμάτα', 'arrête', 'stop écoute'],
  status: ['durum', 'özet', 'status', 'summary', 'κατάσταση', 'état', 'résumé'],
  wind: ['rüzgar', 'rüzgâr', 'wind', 'άνεμος', 'vent'],
  wave: ['dalga', 'wave', 'waves', 'κύμα', 'vague', 'houle'],
  visibility: ['görüş', 'visibility', 'ορατότητα', 'visibilité'],
  alerts: ['uyarı', 'alarm', 'alert', 'alerts', 'warning', 'ειδοποίηση', 'alerte'],
  next_port: ['liman', 'port', 'next port', 'λιμάνι', 'prochain port'],
  time: ['saat', 'time', 'clock', 'ώρα', 'heure'],
  ukc: ['omurga', 'ukc', 'under keel', 'keel', 'τρόπιδα', 'pied de pilote'],
};

const ORDER: readonly CaptainVoiceCommand[] = ['stop', 'ukc', 'next_port', 'visibility', 'alerts', 'wind', 'wave', 'time', 'status'];

/**
 * Matches what was heard to one command, or null. A keyword of five letters or more also matches
 * with a suffix ("rüzgârı", "limana"); a shorter one must be the whole word, so "dur" is not "durum".
 */
export function matchCaptainCommand(heard: string): CaptainVoiceCommand | null {
  const text = heard.toLocaleLowerCase('tr').replace(/[.,!?;:]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!text) return null;
  const tokens = text.split(' ');
  for (const cmd of ORDER) {
    for (const raw of KEYWORDS[cmd]) {
      const k = raw.toLocaleLowerCase('tr');
      if (k.includes(' ')) {
        if (` ${text} `.includes(` ${k} `)) return cmd;
        continue;
      }
      if (tokens.some((tok) => tok === k || (k.length >= 5 && tok.startsWith(k)))) return cmd;
    }
  }
  return null;
}

interface AnswerCopy {
  readonly unknown: (what: string) => string;
  readonly wind: string;
  readonly wave: string;
  readonly visibility: string;
  readonly nextPort: string;
  readonly ukc: string;
  readonly time: (clock: string, zone: string) => string;
  readonly noAlerts: string;
  readonly alerts: (n: number, top: string | null) => string;
  readonly ship: (name: string) => string;
  readonly noShip: string;
  readonly observed: (when: string, src: string | null) => string;
  readonly notUnderstood: string;
  readonly stopped: string;
}

export const CAPTAIN_ANSWER_COPY: Record<CaelusLocale, AnswerCopy> = {
  tr: {
    unknown: (w) => `${w} bilinmiyor.`,
    wind: 'Rüzgâr',
    wave: 'Dalga',
    visibility: 'Görüş',
    nextPort: 'Sıradaki liman',
    ukc: 'Omurga altı payı',
    time: (c, z) => `Saat ${c}, ${z}.`,
    noAlerts: 'Etkin uyarı yok.',
    alerts: (n, top) => `${n} etkin uyarı var.${top ? ` İlki: ${top}.` : ''}`,
    ship: (n) => `Gemi ${n}.`,
    noShip: 'Gemi seçilmedi.',
    observed: (w, s) => `Hava ölçümü ${w}${s ? `, kaynak ${s}` : ''}.`,
    notUnderstood: 'Anlamadım. Durum, rüzgâr, dalga, görüş, uyarı, liman, saat ya da omurga diyebilirsiniz.',
    stopped: 'Dinleme kapandı.',
  },
  en: {
    unknown: (w) => `${w} is unknown.`,
    wind: 'Wind',
    wave: 'Wave',
    visibility: 'Visibility',
    nextPort: 'Next port',
    ukc: 'Under-keel clearance',
    time: (c, z) => `The time is ${c}, ${z}.`,
    noAlerts: 'No active alerts.',
    alerts: (n, top) => `${n} active alerts.${top ? ` First: ${top}.` : ''}`,
    ship: (n) => `Ship ${n}.`,
    noShip: 'No ship selected.',
    observed: (w, s) => `Weather observed ${w}${s ? `, source ${s}` : ''}.`,
    notUnderstood: 'I did not catch that. You can say status, wind, wave, visibility, alerts, port, time or keel.',
    stopped: 'Listening stopped.',
  },
  el: {
    unknown: (w) => `${w}: άγνωστο.`,
    wind: 'Άνεμος',
    wave: 'Κύμα',
    visibility: 'Ορατότητα',
    nextPort: 'Επόμενο λιμάνι',
    ukc: 'Καθαρή απόσταση τρόπιδας',
    time: (c, z) => `Η ώρα είναι ${c}, ${z}.`,
    noAlerts: 'Καμία ενεργή ειδοποίηση.',
    alerts: (n, top) => `${n} ενεργές ειδοποιήσεις.${top ? ` Πρώτη: ${top}.` : ''}`,
    ship: (n) => `Πλοίο ${n}.`,
    noShip: 'Δεν επιλέχθηκε πλοίο.',
    observed: (w, s) => `Μέτρηση καιρού ${w}${s ? `, πηγή ${s}` : ''}.`,
    notUnderstood: 'Δεν κατάλαβα. Πείτε κατάσταση, άνεμος, κύμα, ορατότητα, ειδοποίηση, λιμάνι, ώρα ή τρόπιδα.',
    stopped: 'Η ακρόαση σταμάτησε.',
  },
  fr: {
    unknown: (w) => `${w} : inconnu.`,
    wind: 'Vent',
    wave: 'Vague',
    visibility: 'Visibilité',
    nextPort: 'Prochain port',
    ukc: 'Pied de pilote',
    time: (c, z) => `Il est ${c}, ${z}.`,
    noAlerts: 'Aucune alerte active.',
    alerts: (n, top) => `${n} alertes actives.${top ? ` Première : ${top}.` : ''}`,
    ship: (n) => `Navire ${n}.`,
    noShip: 'Aucun navire choisi.',
    observed: (w, s) => `Météo mesurée ${w}${s ? `, source ${s}` : ''}.`,
    notUnderstood: "Je n'ai pas compris. Dites état, vent, vague, visibilité, alerte, port, heure ou pied de pilote.",
    stopped: "L'écoute est arrêtée.",
  },
};

function value(label: string, v: string | null, c: AnswerCopy): string {
  return v ? `${label}: ${v}.` : c.unknown(label);
}

/** The spoken answer, built only from the telemetry the bridge screen shows. */
export function answerCaptainCommand(cmd: CaptainVoiceCommand | null, t: BridgeNightTelemetrySnapshot, locale: CaelusLocale): string {
  const c = CAPTAIN_ANSWER_COPY[locale] ?? CAPTAIN_ANSWER_COPY.en;
  switch (cmd) {
    case null:
      return c.notUnderstood;
    case 'stop':
      return c.stopped;
    case 'wind':
      return value(c.wind, t.windLabel, c);
    case 'wave':
      return value(c.wave, t.waveLabel, c);
    case 'visibility':
      return value(c.visibility, t.visibilityLabel, c);
    case 'next_port':
      return value(c.nextPort, t.nextPortLabel, c);
    case 'ukc':
      return value(c.ukc, t.ukcMarginLabel, c);
    case 'time':
      return c.time(t.clockLabel, t.clockZoneLabel);
    case 'alerts':
      return t.activeAlertCount > 0 ? c.alerts(t.activeAlertCount, t.topAlertHeadline) : c.noAlerts;
    case 'status': {
      const parts = [
        t.vesselName ? c.ship(t.vesselName) : c.noShip,
        value(c.wind, t.windLabel, c),
        value(c.wave, t.waveLabel, c),
        t.activeAlertCount > 0 ? c.alerts(t.activeAlertCount, null) : c.noAlerts,
      ];
      if (t.weatherObservedLabel) parts.push(c.observed(t.weatherObservedLabel, t.weatherSourceLabel));
      return parts.join(' ');
    }
  }
}

export const SPEECH_LANG: Record<CaelusLocale, string> = { tr: 'tr-TR', en: 'en-GB', el: 'el-GR', fr: 'fr-FR' };
