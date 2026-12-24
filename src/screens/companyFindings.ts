/** The answers of the season, cash, investment and network screens, for the sky of their pages. */
import type { CaelusLocale } from '../i18n';

type Say<A extends string[]> = (...words: A) => string;

interface CompanyFindings {
  readonly season: { readonly extra: Say<[trips: string]>; readonly none: string; readonly peak: Say<[day: string, demand: string, over: string]>; readonly limit: string; readonly how: string; readonly day: Say<[day: string, demand: string]> };
  readonly cash: { readonly under: Say<[week: string]>; readonly above: string; readonly deepest: Say<[cash: string, need: string]>; readonly narrow: Say<[week: string, cash: string]>; readonly how: string; readonly week: Say<[day: string, cash: string]> };
  readonly hedge: { readonly loses: Say<[euros: string]>; readonly gains: Say<[euros: string]>; readonly match: Say<[share: string]>; readonly assumed: Say<[lira: string, dollar: string]> };
  readonly autopsy: { readonly ask: string; readonly plan: Say<[profit: string]>; readonly less: Say<[euros: string]>; readonly more: Say<[euros: string]>; readonly even: string; readonly biggest: Say<[driver: string, euros: string]> };
  readonly studio: { readonly best: Record<'buy' | 'charter' | 'newbuild', string>; readonly none: string; readonly left: Say<[euros: string]>; readonly least: Say<[option: string, euros: string]>; readonly now: string; readonly later: string };
  readonly valuation: { readonly ask: string; readonly unknown: string; readonly worth: Say<[euros: string]>; readonly charter: Say<[euros: string]> };
  readonly shock: { readonly loss: Say<[share: string]>; readonly safe: string; readonly bad: Say<[worst: string, middle: string]>; readonly marks: readonly [string, string, string] };
  readonly hub: { readonly better: Say<[port: string, share: string]>; readonly direct: string; readonly lines: Say<[direct: string, hub: string, minutes: string]> };
  readonly nash: { readonly answer: readonly [string, string, string]; readonly pay: Say<[euros: string]> };
}

export const COMPANY_FINDINGS: Record<CaelusLocale, CompanyFindings> = {
  tr: {
    season: {
      extra: (n) => `Yılda ${n} ek sefer`,
      none: 'Ek sefer gerekmiyor',
      peak: (d, p, o) => `En yoğun gün ${d}, talep ${p}. Sınırın aşıldığı ${o} gün var.`,
      limit: 'ek sefer sınırı',
      how: 'Parmağınızı gezdirin, gün aşağıda açılır. Alttaki kısa çizgiler tatilleri gösterir.',
      day: (d, p) => `${d}: talep ${p}`,
    },
    cash: {
      under: (w) => `Kasanız ${w} haftasında suyun altında`,
      above: 'Kasanız yıl boyu su üstünde',
      deepest: (c, n) => `En derin yer ${c}. Başlarken en az ${n} ile girin.`,
      narrow: (w, c) => `En dar hafta ${w}, kasada ${c}.`,
      how: 'Parmağınızı gezdirin, haftanın kasası üstte yazar. Kesik çizgi istediğiniz en az para.',
      week: (d, c) => `${d} haftası ${c}`,
    },
    hedge: {
      loses: (e) => `Kur sarsıntısı yılda ${e} götürür`,
      gains: (e) => `Kur sarsıntısı yılda ${e} getirir`,
      match: (s) => `Gelirle giderin ${s} kadarı aynı para biriminde, o kısım kurdan etkilenmez.`,
      assumed: (l, d) => `1 € = ${l} TL ve ${d} USD varsayıldı. Bugünkü kuru yazınca değişir.`,
    },
    autopsy: {
      ask: 'Sefer kaç para bıraktı?',
      plan: (p) => `Plana göre ${p}. Gerçekleşen rakamları yazınca fark kalem kalem çıkar.`,
      less: (e) => `Plandan ${e} eksik`,
      more: (e) => `Plandan ${e} fazla`,
      even: 'Sefer plana uydu',
      biggest: (d, e) => `En büyük fark: ${d}, ${e}.`,
    },
    studio: {
      best: { buy: 'İkinci el almak en iyisi', charter: 'Kiralamak en iyisi', newbuild: 'Yeni yaptırmak en iyisi' },
      none: 'Üçü de kendini ödemiyor',
      left: (e) => `Bugünün parasıyla on yılda ${e} kalıyor. Fiyatlar varsayım, teklifleri yazınca değişir.`,
      least: (o, e) => `En az zarar "${o}" seçeneğinde, ${e}. Önce doluluğu ya da bileti yükseltin.`,
      now: 'Bugün',
      later: '10. yıl',
    },
    valuation: {
      ask: 'Geminiz kaça satılır?',
      unknown: 'Yapım yılı ya da gros tonajı kayıtlı değil. Yaşını ve çelik ağırlığını yazınca değer çıkar.',
      worth: (e) => `Geminiz yaklaşık ${e} eder`,
      charter: (e) => `Kira sözleşmesiyle birlikte ${e}. Yeni gemi fiyatı ve kira varsayım, kendi rakamlarınızı yazın.`,
    },
    shock: {
      loss: (s) => `Yılların ${s} kadarı zararla biter`,
      safe: 'Denenen hiçbir yıl zararla bitmiyor',
      bad: (w, m) => `Kötü bir yılda ${w}, ortalama bir yılda ${m} kalır.`,
      marks: ['Kötü yıl', 'Ortalama yıl', 'İyi yıl'],
    },
    hub: {
      better: (p, s) => `${p} aktarmalı, yakıt ${s} az`,
      direct: 'Doğrudan hatlar daha ucuz',
      lines: (d, h, m) => `${d} hat yerine ${h} hat. Yolculuk ortalama ${m} dakika uzar.`,
    },
    nash: {
      answer: ['Rakip indirirse siz yükseltin', 'Rakip indirirse fiyatınızı koruyun', 'Rakip indirirse siz de indirin'],
      pay: (e) => `Günlük katkınız ${e} olur. Rakibin giderleri bilinmediği için bu bir varsayımdır.`,
    },
  },
  en: {
    season: {
      extra: (n) => `${n} extra trips a year`,
      none: 'No extra trips needed',
      peak: (d, p, o) => `The busiest day is ${d}, demand ${p}. ${o} days pass the limit.`,
      limit: 'limit for an extra trip',
      how: 'Slide your finger; the day opens below. The short marks underneath are holidays.',
      day: (d, p) => `${d}: demand ${p}`,
    },
    cash: {
      under: (w) => `Your cash is under water in the week of ${w}`,
      above: 'Your cash stays above water all year',
      deepest: (c, n) => `At its deepest ${c}. Start with at least ${n}.`,
      narrow: (w, c) => `The tightest week is ${w}, with ${c} in hand.`,
      how: 'Slide your finger; the cash of the week is written on top. The broken line is the least you want in hand.',
      week: (d, c) => `Week of ${d}: ${c}`,
    },
    hedge: {
      loses: (e) => `This currency shock costs ${e} a year`,
      gains: (e) => `This currency shock brings ${e} a year`,
      match: (s) => `${s} of income and cost is in the same currency, and that part does not feel the rate.`,
      assumed: (l, d) => `€1 = ${l} TRY and ${d} USD are assumed. Write today’s rates and this changes.`,
    },
    autopsy: {
      ask: 'What did the trip leave?',
      plan: (p) => `The plan says ${p}. Write what really happened and the difference is split line by line.`,
      less: (e) => `${e} less than planned`,
      more: (e) => `${e} more than planned`,
      even: 'The trip kept to the plan',
      biggest: (d, e) => `The biggest difference: ${d}, ${e}.`,
    },
    studio: {
      best: { buy: 'Buying second-hand is best', charter: 'Chartering is best', newbuild: 'A new ship is best' },
      none: 'None of the three pays for itself',
      left: (e) => `In today’s money ${e} is left after ten years. The prices are assumed; write your quotes and this changes.`,
      least: (o, e) => `“${o}” loses least, ${e}. Raise the load or the fare first.`,
      now: 'Today',
      later: 'Year 10',
    },
    valuation: {
      ask: 'What would your ship sell for?',
      unknown: 'Its year of build or gross tonnage is not on record. Write its age and steel weight to see a value.',
      worth: (e) => `Your ship is worth about ${e}`,
      charter: (e) => `With its charter, ${e}. The price of a new ship and the hire are assumed; write your own.`,
    },
    shock: {
      loss: (s) => `${s} of the years end in a loss`,
      safe: 'None of the years tried ends in a loss',
      bad: (w, m) => `A bad year leaves ${w}, an average one ${m}.`,
      marks: ['Bad year', 'Average year', 'Good year'],
    },
    hub: {
      better: (p, s) => `Through ${p}, ${s} less fuel`,
      direct: 'Direct lines cost less',
      lines: (d, h, m) => `${h} lines instead of ${d}. A journey takes ${m} minutes longer on average.`,
    },
    nash: {
      answer: ['If the rival cuts, raise your fare', 'If the rival cuts, keep your fare', 'If the rival cuts, cut too'],
      pay: (e) => `That brings ${e} a day. The rival’s costs are not known, so this is an assumption.`,
    },
  },
  el: {
    season: {
      extra: (n) => `${n} έκτακτα δρομολόγια τον χρόνο`,
      none: 'Δεν χρειάζονται έκτακτα δρομολόγια',
      peak: (d, p, o) => `Η πιο γεμάτη μέρα είναι ${d}, ζήτηση ${p}. Το όριο ξεπερνιέται ${o} ημέρες.`,
      limit: 'όριο έκτακτου δρομολογίου',
      how: 'Σύρετε το δάχτυλο και η ημέρα ανοίγει από κάτω. Οι μικρές γραμμές είναι αργίες.',
      day: (d, p) => `${d}: ζήτηση ${p}`,
    },
    cash: {
      under: (w) => `Το ταμείο σας είναι κάτω από το νερό την εβδομάδα ${w}`,
      above: 'Το ταμείο σας μένει πάνω από το νερό όλο τον χρόνο',
      deepest: (c, n) => `Στο βαθύτερο σημείο ${c}. Ξεκινήστε με τουλάχιστον ${n}.`,
      narrow: (w, c) => `Η πιο στενή εβδομάδα είναι ${w}, με ${c} στο ταμείο.`,
      how: 'Σύρετε το δάχτυλο και το ταμείο της εβδομάδας γράφεται επάνω. Η διακεκομμένη είναι το ελάχιστο που θέλετε.',
      week: (d, c) => `Εβδομάδα ${d}: ${c}`,
    },
    hedge: {
      loses: (e) => `Αυτό το συναλλαγματικό σοκ κοστίζει ${e} τον χρόνο`,
      gains: (e) => `Αυτό το συναλλαγματικό σοκ φέρνει ${e} τον χρόνο`,
      match: (s) => `Το ${s} εσόδων και εξόδων είναι στο ίδιο νόμισμα και δεν επηρεάζεται από την ισοτιμία.`,
      assumed: (l, d) => `Υποθέσαμε 1 € = ${l} TRY και ${d} USD. Γράψτε τις σημερινές ισοτιμίες και αλλάζει.`,
    },
    autopsy: {
      ask: 'Τι άφησε το ταξίδι;',
      plan: (p) => `Κατά το σχέδιο ${p}. Γράψτε τα πραγματικά ποσά και η διαφορά χωρίζεται ανά γραμμή.`,
      less: (e) => `${e} λιγότερα από το σχέδιο`,
      more: (e) => `${e} περισσότερα από το σχέδιο`,
      even: 'Το ταξίδι τήρησε το σχέδιο',
      biggest: (d, e) => `Η μεγαλύτερη διαφορά: ${d}, ${e}.`,
    },
    studio: {
      best: { buy: 'Καλύτερη η αγορά μεταχειρισμένου', charter: 'Καλύτερη η ναύλωση', newbuild: 'Καλύτερο το νεότευκτο' },
      none: 'Κανένα από τα τρία δεν βγάζει τα έξοδά του',
      left: (e) => `Σε σημερινά χρήματα μένουν ${e} σε δέκα χρόνια. Οι τιμές είναι υποθέσεις, γράψτε τις προσφορές σας.`,
      least: (o, e) => `Λιγότερο χάνει η επιλογή «${o}», ${e}. Ανεβάστε πρώτα την πληρότητα ή το εισιτήριο.`,
      now: 'Σήμερα',
      later: 'Έτος 10',
    },
    valuation: {
      ask: 'Πόσο θα πουλιόταν το πλοίο σας;',
      unknown: 'Το έτος ναυπήγησης ή η ολική χωρητικότητα δεν είναι καταγεγραμμένα. Γράψτε την ηλικία και το βάρος του χάλυβα.',
      worth: (e) => `Το πλοίο σας αξίζει περίπου ${e}`,
      charter: (e) => `Μαζί με τη ναύλωση ${e}. Η τιμή νεότευκτου και ο ναύλος είναι υποθέσεις, γράψτε τα δικά σας.`,
    },
    shock: {
      loss: (s) => `Το ${s} των ετών κλείνει με ζημία`,
      safe: 'Κανένα από τα έτη που δοκιμάστηκαν δεν κλείνει με ζημία',
      bad: (w, m) => `Μια κακή χρονιά αφήνει ${w}, μια μέση ${m}.`,
      marks: ['Κακή χρονιά', 'Μέση χρονιά', 'Καλή χρονιά'],
    },
    hub: {
      better: (p, s) => `Μέσω ${p}, ${s} λιγότερα καύσιμα`,
      direct: 'Οι απευθείας γραμμές κοστίζουν λιγότερο',
      lines: (d, h, m) => `${h} γραμμές αντί για ${d}. Το ταξίδι διαρκεί κατά μέσο όρο ${m} λεπτά παραπάνω.`,
    },
    nash: {
      answer: ['Αν ο ανταγωνιστής ρίξει τιμή, ανεβάστε τη δική σας', 'Αν ο ανταγωνιστής ρίξει τιμή, κρατήστε τη δική σας', 'Αν ο ανταγωνιστής ρίξει τιμή, ρίξτε και εσείς'],
      pay: (e) => `Φέρνει ${e} την ημέρα. Τα έξοδα του ανταγωνιστή δεν είναι γνωστά, άρα είναι υπόθεση.`,
    },
  },
  fr: {
    season: {
      extra: (n) => `${n} traversées de plus par an`,
      none: 'Aucune traversée de plus',
      peak: (d, p, o) => `Le jour le plus chargé est le ${d}, demande ${p}. La limite est dépassée ${o} jours.`,
      limit: 'limite pour une traversée de plus',
      how: 'Glissez le doigt, le jour s’ouvre plus bas. Les petits traits sont les jours fériés.',
      day: (d, p) => `${d} : demande ${p}`,
    },
    cash: {
      under: (w) => `Votre caisse passe sous l’eau la semaine du ${w}`,
      above: 'Votre caisse reste hors de l’eau toute l’année',
      deepest: (c, n) => `Au plus bas ${c}. Commencez avec au moins ${n}.`,
      narrow: (w, c) => `La semaine la plus juste est celle du ${w}, avec ${c} en caisse.`,
      how: 'Glissez le doigt, la caisse de la semaine s’écrit en haut. Le trait coupé est le minimum voulu.',
      week: (d, c) => `Semaine du ${d} : ${c}`,
    },
    hedge: {
      loses: (e) => `Ce choc de change coûte ${e} par an`,
      gains: (e) => `Ce choc de change rapporte ${e} par an`,
      match: (s) => `${s} des recettes et des dépenses sont dans la même devise et ne sentent pas le change.`,
      assumed: (l, d) => `1 € = ${l} TRY et ${d} USD sont supposés. Écrivez les cours du jour et le résultat change.`,
    },
    autopsy: {
      ask: 'Combien le voyage a-t-il laissé ?',
      plan: (p) => `Le plan dit ${p}. Écrivez les montants réels et l’écart se répartit ligne par ligne.`,
      less: (e) => `${e} de moins que prévu`,
      more: (e) => `${e} de plus que prévu`,
      even: 'Le voyage a suivi le plan',
      biggest: (d, e) => `Le plus grand écart : ${d}, ${e}.`,
    },
    studio: {
      best: { buy: 'Acheter d’occasion est le mieux', charter: 'Affréter est le mieux', newbuild: 'Faire construire est le mieux' },
      none: 'Aucun des trois ne se rembourse',
      left: (e) => `En argent d’aujourd’hui, il reste ${e} après dix ans. Les prix sont supposés, écrivez vos devis.`,
      least: (o, e) => `« ${o} » perd le moins, ${e}. Relevez d’abord le remplissage ou le billet.`,
      now: 'Aujourd’hui',
      later: 'Année 10',
    },
    valuation: {
      ask: 'Combien se vendrait votre navire ?',
      unknown: 'Son année de construction ou sa jauge brute n’est pas connue. Écrivez son âge et son poids d’acier.',
      worth: (e) => `Votre navire vaut environ ${e}`,
      charter: (e) => `Avec son affrètement, ${e}. Le prix du neuf et le loyer sont supposés, écrivez les vôtres.`,
    },
    shock: {
      loss: (s) => `${s} des années finissent en perte`,
      safe: 'Aucune des années essayées ne finit en perte',
      bad: (w, m) => `Une mauvaise année laisse ${w}, une année moyenne ${m}.`,
      marks: ['Mauvaise année', 'Année moyenne', 'Bonne année'],
    },
    hub: {
      better: (p, s) => `Par ${p}, ${s} de carburant en moins`,
      direct: 'Les lignes directes coûtent moins',
      lines: (d, h, m) => `${h} lignes au lieu de ${d}. Un trajet dure en moyenne ${m} minutes de plus.`,
    },
    nash: {
      answer: ['Si le concurrent baisse, montez votre prix', 'Si le concurrent baisse, gardez votre prix', 'Si le concurrent baisse, baissez aussi'],
      pay: (e) => `Cela rapporte ${e} par jour. Les coûts du concurrent sont inconnus, c’est donc une hypothèse.`,
    },
  },
};
