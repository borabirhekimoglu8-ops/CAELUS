/** Answers and questions of the fuel, route options and compare pages; the rest of their words live with their calculations. */
import type { CaelusLocale } from '../../i18n';

type Say<A extends string[]> = (...words: A) => string;

export interface VoyageToolCopy {
  readonly fuel: { readonly ask: string; readonly lead: string; readonly carbon: Say<[tonnes: string]>; readonly graded: Say<[tonnes: string, grade: string]>; readonly against: Say<[reached: string, allowed: string]>; readonly needs: Say<[what: string]>; readonly scale: string };
  readonly ways: { readonly shortest: Say<[miles: string]>; readonly around: Say<[passage: string, miles: string]>; readonly picture: string; readonly length: Say<[miles: string, hours: string]>; readonly none: string };
  readonly compare: { readonly ask: string; readonly lead: string; readonly longer: Say<[name: string, metres: string]>; readonly busier: Say<[name: string, calls: string]>; readonly same: string; readonly both: Say<[a: string, b: string]>; readonly bothLead: string; readonly port: string; readonly portHint: string; readonly imo: string };
}

export const VOYAGE_TOOL_COPY: Record<CaelusLocale, VoyageToolCopy> = {
  tr: {
    fuel: {
      ask: 'Ne kadar yakıt yaktınız?', lead: 'Miktarı yazın, karbonu ve CII notu çıksın. Tahmini tüketim eklenmez.',
      carbon: (t) => `${t} ton karbon`, graded: (t, g) => `${t} ton karbon, not ${g}`,
      against: (a, r) => `Ulaşılan ${a}, izin verilen ${r}.`, needs: (w) => `CII notu için şunlar eksik: ${w}.`, scale: 'CII notu, A en iyi',
    },
    ways: {
      shortest: (m) => `En kısa yol ${m} deniz mili`, around: (p, m) => `${p} kullanılmazsa yol ${m} mil uzar.`,
      picture: 'Yolların uzunluğu', length: (m, h) => `${m} mil, ${h} saat`, none: 'Hız yazılmadı',
    },
    compare: {
      ask: 'Hangi ikisini karşılaştıralım?', lead: 'İki gemi ya da iki liman seçin. Bilinmeyen alan boş kalır.',
      longer: (n, m) => `${n} ${m} metre daha uzun`, busier: (n, c) => `${n} günde ${c} gemi daha fazla karşılıyor`, same: 'İkisi aynı boyda',
      both: (a, b) => `${a} ve ${b}`, bothLead: 'Her değerin altında geldiği kayıt yazar.',
      port: 'Liman', portHint: 'Adı ya da kodu', imo: 'IMO numarası',
    },
  },
  en: {
    fuel: {
      ask: 'How much fuel did you burn?', lead: 'Write the amount to see its carbon and CII grade. No consumption is guessed.',
      carbon: (t) => `${t} tonnes of carbon`, graded: (t, g) => `${t} tonnes of carbon, grade ${g}`,
      against: (a, r) => `Reached ${a}, allowed ${r}.`, needs: (w) => `Still missing for the CII grade: ${w}.`, scale: 'CII grade, A is best',
    },
    ways: {
      shortest: (m) => `The shortest way is ${m} nautical miles`, around: (p, m) => `Without ${p} the way is ${m} miles longer.`,
      picture: 'Length of the ways', length: (m, h) => `${m} miles, ${h} hours`, none: 'No speed written',
    },
    compare: {
      ask: 'Which two shall we compare?', lead: 'Choose two ships or two ports. What is not known stays empty.',
      longer: (n, m) => `${n} is ${m} metres longer`, busier: (n, c) => `${n} takes ${c} more ships a day`, same: 'Both are the same length',
      both: (a, b) => `${a} and ${b}`, bothLead: 'The record each value came from is written under it.',
      port: 'Port', portHint: 'Name or code', imo: 'IMO number',
    },
  },
  el: {
    fuel: {
      ask: 'Πόσο καύσιμο κάψατε;', lead: 'Γράψτε την ποσότητα για τον άνθρακα και τον βαθμό CII. Καμία κατανάλωση δεν εκτιμάται.',
      carbon: (t) => `${t} τόνοι άνθρακα`, graded: (t, g) => `${t} τόνοι άνθρακα, βαθμός ${g}`,
      against: (a, r) => `Επιτεύχθηκε ${a}, επιτρέπεται ${r}.`, needs: (w) => `Για τον βαθμό CII λείπουν: ${w}.`, scale: 'Βαθμός CII, το A είναι το καλύτερο',
    },
    ways: {
      shortest: (m) => `Ο συντομότερος δρόμος είναι ${m} ναυτικά μίλια`, around: (p, m) => `Χωρίς το πέρασμα ${p} ο δρόμος είναι ${m} μίλια μακρύτερος.`,
      picture: 'Μήκος των δρόμων', length: (m, h) => `${m} μίλια, ${h} ώρες`, none: 'Δεν γράφτηκε ταχύτητα',
    },
    compare: {
      ask: 'Ποια δύο να συγκρίνουμε;', lead: 'Επιλέξτε δύο πλοία ή δύο λιμάνια. Ό,τι δεν είναι γνωστό μένει κενό.',
      longer: (n, m) => `${n}: ${m} μέτρα μακρύτερο`, busier: (n, c) => `${n}: ${c} περισσότερα πλοία την ημέρα`, same: 'Και τα δύο έχουν το ίδιο μήκος',
      both: (a, b) => `${a} και ${b}`, bothLead: 'Κάτω από κάθε τιμή γράφεται η εγγραφή από όπου προέρχεται.',
      port: 'Λιμάνι', portHint: 'Όνομα ή κωδικός', imo: 'Αριθμός IMO',
    },
  },
  fr: {
    fuel: {
      ask: 'Combien de carburant avez-vous brûlé ?', lead: 'Écrivez la quantité pour voir le carbone et la note CII. Aucune consommation n’est estimée.',
      carbon: (t) => `${t} tonnes de carbone`, graded: (t, g) => `${t} tonnes de carbone, note ${g}`,
      against: (a, r) => `Atteint ${a}, autorisé ${r}.`, needs: (w) => `Il manque pour la note CII : ${w}.`, scale: 'Note CII, A est la meilleure',
    },
    ways: {
      shortest: (m) => `La voie la plus courte fait ${m} milles marins`, around: (p, m) => `Sans ${p}, la voie est plus longue de ${m} milles.`,
      picture: 'Longueur des voies', length: (m, h) => `${m} milles, ${h} heures`, none: 'Vitesse non écrite',
    },
    compare: {
      ask: 'Lesquels comparer ?', lead: 'Choisissez deux navires ou deux ports. Ce qui n’est pas connu reste vide.',
      longer: (n, m) => `${n} fait ${m} mètres de plus`, busier: (n, c) => `${n} reçoit ${c} navires de plus par jour`, same: 'Les deux ont la même longueur',
      both: (a, b) => `${a} et ${b}`, bothLead: 'Sous chaque valeur est écrit le registre d’où elle vient.',
      port: 'Port', portHint: 'Nom ou code', imo: 'Numéro IMO',
    },
  },
};
