/** The answer each class and certificate screen gives, for the sky of its page. */
import type { CaelusLocale } from '../../i18n';

interface ClassFindings {
  readonly certs: {
    readonly none: string;
    readonly noneLead: string;
    readonly expired: (n: number) => string;
    readonly next: (days: number) => string;
    readonly ends: (certificate: string, date: string) => string;
  };
  readonly pi: { readonly noShip: string; readonly noShipLead: string; readonly ready: (n: number, of: number) => string; readonly alerts: (n: number, days: number) => string };
  readonly drydock: { readonly noShip: string; readonly noShipLead: string; readonly total: (euros: string) => string; readonly split: (work: string, lost: string, days: number) => string; readonly noRoute: (work: string) => string };
  readonly iacs: { readonly member: (name: string) => string; readonly former: (name: string) => string; readonly seat: (place: string, year: number) => string };
  readonly fit: {
    readonly noShip: string;
    readonly noShipLead: string;
    readonly fits: (n: number) => string;
    readonly not: (port: string) => string;
    readonly rest: (ship: string, tight: number, no: number) => string;
  };
}

export const CLASS_FINDINGS: Record<CaelusLocale, ClassFindings> = {
  tr: {
    certs: {
      none: 'Belgeleriniz ne zaman bitiyor?',
      noneLead: 'Henüz tarih girilmedi. Aşağıya yazdığınız her bitiş günü takvime işlenir.',
      expired: (n) => `${n} belgenin süresi doldu`,
      next: (d) => (d === 0 ? 'Bir belge bugün bitiyor' : `Sıradaki belge ${d} gün sonra bitiyor`),
      ends: (c, d) => `${c}, bitişi ${d}.`,
    },
    pi: {
      noShip: 'Geminin teminatı tam mı?',
      noShipLead: 'IMO numarasını yazın, gerekli belgeler ve eksikler burada görünsün.',
      ready: (n, of) => (n === of ? 'Bütün teminat belgeleri hazır' : `${of} belgeden ${n} tanesi hazır`),
      alerts: (n, d) => `${n === 0 ? 'Uyarı yok' : `${n} uyarı var`}. Kulüp yenilemesine ${d} gün kaldı.`,
    },
    drydock: {
      noShip: 'Havuz ve bakım kaça mal olur?',
      noShipLead: 'Hesap için ölçüleri doğrulanmış bir gemi seçin.',
      total: (e) => `Beş yılda ${e}`,
      split: (w, l, d) => `Bakım ${w}, havuzda geçen ${d} günün gelir kaybı beş yılda ${l}.`,
      noRoute: (w) => `Bakım ${w}. Havuzdaki günlerin gelir kaybı bir rota seçince eklenir.`,
    },
    iacs: {
      member: (n) => `${n}, IACS üyesi`,
      former: (n) => `${n}, artık IACS üyesi değil`,
      seat: (p, y) => `Merkezi ${p}, kuruluşu ${y}.`,
    },
    fit: {
      noShip: 'Geminiz hangi limana sığar?',
      noShipLead: 'Adını ya da IMO numarasını yazıp bir gemi seçin.',
      fits: (n) => `${n} limana rahat girer`,
      not: (p) => `${p} bu gemiye uymuyor`,
      rest: (s, t, n) => `${s}: ${t} limanda sınırda, ${n} limana sığmıyor.`,
    },
  },
  en: {
    certs: {
      none: 'When do your certificates run out?',
      noneLead: 'No dates entered yet. Each expiry date you write below goes on the calendar.',
      expired: (n) => (n === 1 ? 'One certificate has expired' : `${n} certificates have expired`),
      next: (d) => (d === 0 ? 'A certificate expires today' : `The next one expires in ${d} ${d === 1 ? 'day' : 'days'}`),
      ends: (c, d) => `${c}, valid until ${d}.`,
    },
    pi: {
      noShip: 'Is the ship fully covered?',
      noShipLead: 'Enter the IMO number to see the documents it needs and what is missing.',
      ready: (n, of) => (n === of ? 'All cover documents are ready' : `${n} of ${of} documents are ready`),
      alerts: (n, d) => `${n === 0 ? 'No warnings' : n === 1 ? '1 warning' : `${n} warnings`}. The club renewal is in ${d} days.`,
    },
    drydock: {
      noShip: 'What will docking and upkeep cost?',
      noShipLead: 'Choose a ship with verified measurements to work it out.',
      total: (e) => `${e} over five years`,
      split: (w, l, d) => `Upkeep ${w}; ${d} days in dock each year lose ${l} of income over five years.`,
      noRoute: (w) => `Upkeep ${w}. Income lost in dock is added once a route is chosen.`,
    },
    iacs: {
      member: (n) => `${n}, a member of IACS`,
      former: (n) => `${n}, no longer in IACS`,
      seat: (p, y) => `Based in ${p}, founded in ${y}.`,
    },
    fit: {
      noShip: 'Which ports does your ship fit?',
      noShipLead: 'Write its name or IMO number and choose a ship.',
      fits: (n) => `It fits ${n} ports with room to spare`,
      not: (p) => `${p} does not fit this ship`,
      rest: (s, t, n) => `${s}: tight in ${t} ports, too big for ${n}.`,
    },
  },
  el: {
    certs: {
      none: 'Πότε λήγουν τα πιστοποιητικά σας;',
      noneLead: 'Δεν έχει καταχωριστεί ημερομηνία. Κάθε λήξη που γράφετε παρακάτω μπαίνει στο ημερολόγιο.',
      expired: (n) => (n === 1 ? 'Ένα πιστοποιητικό έληξε' : `${n} πιστοποιητικά έληξαν`),
      next: (d) => (d === 0 ? 'Ένα πιστοποιητικό λήγει σήμερα' : `Το επόμενο λήγει σε ${d} ${d === 1 ? 'ημέρα' : 'ημέρες'}`),
      ends: (c, d) => `${c}, λήξη ${d}.`,
    },
    pi: {
      noShip: 'Είναι το πλοίο πλήρως καλυμμένο;',
      noShipLead: 'Γράψτε τον αριθμό IMO για να δείτε τα απαραίτητα έγγραφα και τι λείπει.',
      ready: (n, of) => (n === of ? 'Όλα τα έγγραφα κάλυψης είναι έτοιμα' : `Έτοιμα ${n} από τα ${of} έγγραφα`),
      alerts: (n, d) => `${n === 0 ? 'Καμία προειδοποίηση' : `Προειδοποιήσεις: ${n}`}. Η ανανέωση του συλλόγου είναι σε ${d} ημέρες.`,
    },
    drydock: {
      noShip: 'Πόσο κοστίζουν δεξαμενισμός και συντήρηση;',
      noShipLead: 'Επιλέξτε πλοίο με επαληθευμένες διαστάσεις για τον υπολογισμό.',
      total: (e) => `${e} σε πέντε χρόνια`,
      split: (w, l, d) => `Συντήρηση ${w}. Οι ${d} ημέρες δεξαμενής τον χρόνο κοστίζουν ${l} σε έσοδα σε πέντε χρόνια.`,
      noRoute: (w) => `Συντήρηση ${w}. Τα χαμένα έσοδα προστίθενται όταν επιλεγεί διαδρομή.`,
    },
    iacs: {
      member: (n) => `${n}, μέλος του IACS`,
      former: (n) => `${n}, δεν είναι πια μέλος του IACS`,
      seat: (p, y) => `Έδρα ${p}, ίδρυση ${y}.`,
    },
    fit: {
      noShip: 'Σε ποια λιμάνια χωράει το πλοίο σας;',
      noShipLead: 'Γράψτε το όνομα ή τον αριθμό IMO και επιλέξτε πλοίο.',
      fits: (n) => `Χωράει άνετα σε ${n} λιμάνια`,
      not: (p) => `${p}: δεν χωράει αυτό το πλοίο`,
      rest: (s, t, n) => `${s}: οριακά σε ${t} λιμάνια, δεν χωράει σε ${n}.`,
    },
  },
  fr: {
    certs: {
      none: 'Quand expirent vos certificats ?',
      noneLead: 'Aucune date saisie. Chaque échéance écrite ci-dessous entre au calendrier.',
      expired: (n) => (n === 1 ? 'Un certificat a expiré' : `${n} certificats ont expiré`),
      next: (d) => (d === 0 ? 'Un certificat expire aujourd’hui' : `Le prochain expire dans ${d} ${d === 1 ? 'jour' : 'jours'}`),
      ends: (c, d) => `${c}, échéance le ${d}.`,
    },
    pi: {
      noShip: 'Le navire est-il bien couvert ?',
      noShipLead: 'Saisissez le numéro IMO pour voir les documents requis et ceux qui manquent.',
      ready: (n, of) => (n === of ? 'Tous les documents de couverture sont prêts' : `${n} documents prêts sur ${of}`),
      alerts: (n, d) => `${n === 0 ? 'Aucune alerte' : n === 1 ? '1 alerte' : `${n} alertes`}. Renouvellement du club dans ${d} jours.`,
    },
    drydock: {
      noShip: 'Que coûtent la cale sèche et l’entretien ?',
      noShipLead: 'Choisissez un navire aux dimensions vérifiées pour le calcul.',
      total: (e) => `${e} sur cinq ans`,
      split: (w, l, d) => `Entretien ${w} ; ${d} jours de cale par an font perdre ${l} de recettes en cinq ans.`,
      noRoute: (w) => `Entretien ${w}. Les recettes perdues en cale s’ajoutent dès qu’une route est choisie.`,
    },
    iacs: {
      member: (n) => `${n}, membre de l’IACS`,
      former: (n) => `${n}, n’est plus membre de l’IACS`,
      seat: (p, y) => `Siège : ${p}, fondée en ${y}.`,
    },
    fit: {
      noShip: 'Dans quels ports votre navire entre-t-il ?',
      noShipLead: 'Écrivez son nom ou son numéro IMO et choisissez un navire.',
      fits: (n) => `Il entre à l’aise dans ${n} ports`,
      not: (p) => `${p} ne convient pas à ce navire`,
      rest: (s, t, n) => `${s} : juste dans ${t} ports, trop grand pour ${n}.`,
    },
  },
};
