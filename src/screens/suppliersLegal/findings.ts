/** The answer each supplier, authority and legal screen gives, for the sky of its page. */
import type { CaelusLocale } from '../../i18n';

interface SupplierFindings {
  readonly quotes: { readonly none: string; readonly noneLead: string; readonly best: (name: string) => string; readonly saves: (points: string, euros: string) => string };
  readonly authorities: { readonly found: (n: number) => string; readonly none: string; readonly lead: string };
  readonly desk: { readonly lead: (basis: string) => string };
  /** No sanctions list has been loaded, so nothing was compared. */
  readonly notScreened: string;
  readonly unreadable: string;
}

export const SUPPLIER_FINDINGS: Record<CaelusLocale, SupplierFindings> = {
  tr: {
    quotes: {
      none: 'Hangi teklif daha iyi?',
      noneLead: 'Aldığınız teklifleri ekleyin, fiyat, süre, kalite ve vadeye göre sıralansın.',
      best: (n) => `Önde olan teklif: ${n}`,
      saves: (p, e) => `100 üzerinden ${p} puan. En pahalı teklife göre ${e} daha az.`,
    },
    authorities: { found: (n) => `${n} resmî kurum`, none: 'Bu aramaya uyan kurum yok', lead: 'Kime, ne zaman haber verileceği. Yerel şubenin telefonunu aramadan önce doğrulayın.' },
    desk: { lead: (b) => `Dayanağı: ${b}. Göndermeden önce bir hukukçu baksın.` },
    notScreened: 'Taranmadı, liste yüklenmedi',
    unreadable: 'Liste okunamadı, tarama yapılmadı',
  },
  en: {
    quotes: {
      none: 'Which quote is better?',
      noneLead: 'Add the quotes you received to rank them by price, time, quality and terms.',
      best: (n) => `In the lead: ${n}`,
      saves: (p, e) => `${p} points out of 100. ${e} less than the highest quote.`,
    },
    authorities: { found: (n) => `${n} official ${n === 1 ? 'authority' : 'authorities'}`, none: 'No authority matches this search', lead: 'Whom to notify, and when. Check the number of the local office before you call.' },
    desk: { lead: (b) => `Based on: ${b}. Have a lawyer look at it before it goes out.` },
    notScreened: 'Not screened, no list loaded',
    unreadable: 'The list could not be read, nothing was screened',
  },
  el: {
    quotes: {
      none: 'Ποια προσφορά είναι καλύτερη;',
      noneLead: 'Προσθέστε τις προσφορές που λάβατε για κατάταξη σε τιμή, χρόνο, ποιότητα και όρους.',
      best: (n) => `Προηγείται: ${n}`,
      saves: (p, e) => `${p} βαθμοί στους 100. ${e} λιγότερο από την ακριβότερη προσφορά.`,
    },
    authorities: { found: (n) => `Επίσημες αρχές: ${n}`, none: 'Καμία αρχή δεν ταιριάζει', lead: 'Ποιον ειδοποιείτε και πότε. Ελέγξτε το τηλέφωνο του τοπικού γραφείου πριν καλέσετε.' },
    desk: { lead: (b) => `Βάση: ${b}. Ζητήστε έλεγχο από νομικό πριν σταλεί.` },
    notScreened: 'Δεν ελέγχθηκε, δεν φορτώθηκε λίστα',
    unreadable: 'Η λίστα δεν διαβάστηκε, δεν έγινε έλεγχος',
  },
  fr: {
    quotes: {
      none: 'Quelle offre est la meilleure ?',
      noneLead: 'Ajoutez les offres reçues pour les classer par prix, délai, qualité et paiement.',
      best: (n) => `En tête : ${n}`,
      saves: (p, e) => `${p} points sur 100. ${e} de moins que l’offre la plus chère.`,
    },
    authorities: { found: (n) => `${n} ${n === 1 ? 'autorité officielle' : 'autorités officielles'}`, none: 'Aucune autorité ne correspond', lead: 'Qui prévenir, et quand. Vérifiez le numéro du bureau local avant d’appeler.' },
    desk: { lead: (b) => `Fondement : ${b}. Faites relire par un juriste avant l’envoi.` },
    notScreened: 'Non contrôlé, aucune liste chargée',
    unreadable: 'Liste illisible, aucun contrôle effectué',
  },
};
