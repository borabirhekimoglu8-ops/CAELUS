/** Words every page of the horizon design shares, in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';

/** What a page asks for when it cannot work anything out yet. */
interface Missing {
  readonly title: string;
  readonly lead: string;
  readonly choose: string;
}

interface PageCopy {
  readonly locale: string;
  readonly back: string;
  readonly loading: string;
  /** A screen that works out a voyage, before there is one. */
  readonly route: Missing;
  readonly ship: Missing;
  /** A ship whose speed, seats and fuel nobody has written down. */
  readonly figures: {
    readonly title: string;
    readonly lead: string;
    readonly speed: string;
    readonly seats: string;
    readonly fuel: string;
    readonly save: string;
    readonly kept: string;
    readonly yours: (speed: string, seats: string, fuel: string) => string;
    readonly change: string;
  };
  /** Where the sea in the picture is, how high it is and who computed it. */
  readonly sea: (where: string, metres: string, roughest: boolean, source: string | null) => string;
}

export const PAGE_COPY: Record<CaelusLocale, PageCopy> = {
  tr: {
    locale: 'tr-TR',
    back: 'Geri',
    loading: 'Açılıyor',
    route: { title: 'Önce rotanızı seçin', lead: 'Bu hesap kalkış ve varış limanına göre yapılır.', choose: 'Limanları seç' },
    ship: { title: 'Önce geminizi seçin', lead: 'Bu hesap geminin koltuk sayısına ve ölçülerine göre yapılır.', choose: 'Gemiyi seç' },
    figures: {
      title: 'Geminizin üç rakamı eksik',
      lead: 'Hız, koltuk ya da yakıt kaydı yok, sicillerde de bulunmuyor. Yazınca hesap açılır.',
      speed: 'Servis hızı (knot)', seats: 'Koltuk sayısı', fuel: 'Saatte yakıt (kg)', save: 'Hesabı aç',
      kept: 'Rakamlar bu cihazda kalır.',
      yours: (s, p, f) => `Hesaptaki gemi: ${s} knot, ${p} koltuk, saatte ${f} kg yakıt.`, change: 'Değiştir',
    },
    sea: (where, m, roughest, source) => `${roughest ? `Şu an dünyanın en dalgalı yeri, ${where}` : `${where} önündeki deniz`}: dalga ${m} m${source ? `. Kaynak: ${source}` : ''}`,
  },
  en: {
    locale: 'en-GB',
    back: 'Back',
    loading: 'Opening',
    route: { title: 'Choose a route first', lead: 'This is worked out from the ports you leave and reach.', choose: 'Choose the ports' },
    ship: { title: 'Choose your ship first', lead: 'This is worked out from the ship’s seats and measurements.', choose: 'Choose the ship' },
    figures: {
      title: 'Three figures of your ship are missing',
      lead: 'Its speed, seats or fuel are not on record, and the registers do not have them. Write them and this opens.',
      speed: 'Service speed (knots)', seats: 'Seats', fuel: 'Fuel an hour (kg)', save: 'Work it out',
      kept: 'The figures stay on this device.',
      yours: (s, p, f) => `The ship in this calculation: ${s} knots, ${p} seats, ${f} kg of fuel an hour.`, change: 'Change',
    },
    sea: (where, m, roughest, source) => `${roughest ? `The roughest sea in the world right now, ${where}` : `The sea off ${where}`}: waves of ${m} m${source ? `. Source: ${source}` : ''}`,
  },
  el: {
    locale: 'el-GR',
    back: 'Πίσω',
    loading: 'Ανοίγει',
    route: { title: 'Επιλέξτε πρώτα διαδρομή', lead: 'Ο υπολογισμός γίνεται από τα λιμάνια αναχώρησης και άφιξης.', choose: 'Επιλογή λιμανιών' },
    ship: { title: 'Επιλέξτε πρώτα το πλοίο σας', lead: 'Ο υπολογισμός γίνεται από τις θέσεις και τις διαστάσεις του πλοίου.', choose: 'Επιλογή πλοίου' },
    figures: {
      title: 'Λείπουν τρία στοιχεία του πλοίου σας',
      lead: 'Η ταχύτητα, οι θέσεις ή τα καύσιμα δεν είναι καταγεγραμμένα ούτε στα μητρώα. Γράψτε τα και ο υπολογισμός ανοίγει.',
      speed: 'Υπηρεσιακή ταχύτητα (κόμβοι)', seats: 'Θέσεις', fuel: 'Καύσιμα ανά ώρα (kg)', save: 'Υπολογισμός',
      kept: 'Τα στοιχεία μένουν σε αυτή τη συσκευή.',
      yours: (s, p, f) => `Το πλοίο του υπολογισμού: ${s} κόμβοι, ${p} θέσεις, ${f} kg καύσιμα ανά ώρα.`, change: 'Αλλαγή',
    },
    sea: (where, m, roughest, source) => `${roughest ? `Η πιο ταραγμένη θάλασσα του κόσμου τώρα, ${where}` : `Η θάλασσα στα ανοιχτά: ${where}`}, κύμα ${m} m${source ? `. Πηγή: ${source}` : ''}`,
  },
  fr: {
    locale: 'fr-FR',
    back: 'Retour',
    loading: 'Ouverture',
    route: { title: 'Choisissez d’abord une route', lead: 'Le calcul part des ports de départ et d’arrivée.', choose: 'Choisir les ports' },
    ship: { title: 'Choisissez d’abord votre navire', lead: 'Le calcul part des places et des dimensions du navire.', choose: 'Choisir le navire' },
    figures: {
      title: 'Il manque trois chiffres de votre navire',
      lead: 'Sa vitesse, ses places ou son carburant ne sont pas connus, les registres ne les ont pas non plus. Écrivez-les et le calcul s’ouvre.',
      speed: 'Vitesse de service (nœuds)', seats: 'Places', fuel: 'Carburant par heure (kg)', save: 'Calculer',
      kept: 'Les chiffres restent sur cet appareil.',
      yours: (s, p, f) => `Le navire du calcul : ${s} nœuds, ${p} places, ${f} kg de carburant par heure.`, change: 'Modifier',
    },
    sea: (where, m, roughest, source) => `${roughest ? `La mer la plus agitée du monde en ce moment, ${where}` : `La mer au large de ${where}`} : vagues de ${m} m${source ? `. Source : ${source}` : ''}`,
  },
};
