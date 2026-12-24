/** The answers of the sales screens, for the sky of their page. */
import type { CaelusLocale } from '../i18n';

type Say<A extends string[]> = (...words: A) => string;

interface SalesFindings {
  readonly channels: {
    readonly year: Say<[euros: string]>;
    readonly first: Say<[channel: string, share: string]>;
    readonly assumed: string;
    readonly source: string;
    readonly channel: string;
    readonly share: string;
    readonly commission: string;
    readonly passengers: string;
    readonly society: string;
    readonly upkeep: string;
  };
  readonly pricing: { readonly more: Say<[tiers: string, euros: string]>; readonly less: string; readonly average: Say<[fare: string, load: string]> };
  readonly campaign: { readonly gains: Say<[euros: string]>; readonly loses: Say<[euros: string]>; readonly who: Say<[fresh: string, already: string]> };
  readonly allotment: { readonly best: Say<[channel: string]>; readonly over: Say<[seats: string]>; readonly left: Say<[euros: string, average: string]> };
  readonly segments: { readonly most: Say<[segment: string]>; readonly share: Say<[share: string]> };
  readonly onboard: { readonly each: Say<[euros: string]>; readonly year: Say<[euros: string]> };
}

export const SALES_FINDINGS: Record<CaelusLocale, SalesFindings> = {
  tr: {
    channels: {
      year: (e) => `Yılda ${e} net bilet geliri`,
      first: (c, s) => `En çok gelir şu kanaldan: ${c}, ${s}.`,
      assumed: 'Kanal payları ve komisyonlar modelin varsayımı, sizin satış kaydınız değil.',
      source: 'CAELUS altı kanal ve bakım modeli',
      channel: 'Satış kanalı', share: 'Pay', commission: 'Komisyon',
      passengers: 'Yolcu ve manifesto ekranını aç',
      society: 'Klas kuruluşu', upkeep: 'Yıllık bakım',
    },
    pricing: {
      more: (n, e) => `${n} kademe, sefer başına ${e} fazla`,
      less: 'Tek fiyat daha iyi sonuç veriyor',
      average: (f, l) => `Ortalama bilet ${f}, doluluk ${l}. Yolcunun fiyata tepkisi varsayım.`,
    },
    campaign: {
      gains: (e) => `Kampanya sefer başına ${e} kazandırır`,
      loses: (e) => `Kampanya sefer başına ${e} kaybettirir`,
      who: (f, a) => `${f} yeni yolcu gelir, ${a} yolcu zaten tam fiyattan alacaktı.`,
    },
    allotment: {
      best: (c) => `Koltuk başına en çok bırakan: ${c}`,
      over: (n) => `Kontenjan gemiden ${n} koltuk fazla`,
      left: (e, a) => `Komisyondan sonra ${e}. Bütün kanalların ortalaması ${a}.`,
    },
    segments: {
      most: (s) => `En çok gelir getiren yolcu: ${s}`,
      share: (s) => `Bilet gelirinin ${s} kadarı. Paylar referans, kendi dağılımınızı yazın.`,
    },
    onboard: {
      each: (e) => `Yolcu başına ${e} yan gelir`,
      year: (e) => `Yılda ${e}. Rakamlar varsayım, kendi satışlarınızı yazınca değişir.`,
    },
  },
  en: {
    channels: {
      year: (e) => `${e} of net ticket income a year`,
      first: (c, s) => `Most of it comes through ${c}, ${s}.`,
      assumed: 'The shares and commissions are the model’s assumption, not your own sales records.',
      source: 'CAELUS six-channel and upkeep model',
      channel: 'Sales channel', share: 'Share', commission: 'Commission',
      passengers: 'Open passengers and manifests',
      society: 'Class society', upkeep: 'Yearly upkeep',
    },
    pricing: {
      more: (n, e) => `${n} fare steps, ${e} more each sailing`,
      less: 'One fare does better',
      average: (f, l) => `Average fare ${f}, load ${l}. How passengers react to price is assumed.`,
    },
    campaign: {
      gains: (e) => `The campaign brings ${e} each sailing`,
      loses: (e) => `The campaign costs ${e} each sailing`,
      who: (f, a) => `${f} new passengers come; ${a} would have paid the full fare anyway.`,
    },
    allotment: {
      best: (c) => `Leaves most for each seat: ${c}`,
      over: (n) => `The allotment is ${n} seats more than the ship has`,
      left: (e, a) => `${e} after commission. The average of all channels is ${a}.`,
    },
    segments: {
      most: (s) => `The passengers who bring most: ${s}`,
      share: (s) => `${s} of ticket income. The shares are a reference; write your own.`,
    },
    onboard: {
      each: (e) => `${e} of extra income a passenger`,
      year: (e) => `${e} a year. The figures are assumed; write your own sales and this changes.`,
    },
  },
  el: {
    channels: {
      year: (e) => `${e} καθαρά έσοδα εισιτηρίων τον χρόνο`,
      first: (c, s) => `Τα περισσότερα έρχονται από: ${c}, ${s}.`,
      assumed: 'Τα μερίδια και οι προμήθειες είναι υπόθεση του μοντέλου, όχι δικές σας πωλήσεις.',
      source: 'Μοντέλο έξι καναλιών και συντήρησης CAELUS',
      channel: 'Κανάλι πώλησης', share: 'Μερίδιο', commission: 'Προμήθεια',
      passengers: 'Άνοιγμα επιβατών και δηλωτικών',
      society: 'Νηογνώμονας', upkeep: 'Ετήσια συντήρηση',
    },
    pricing: {
      more: (n, e) => `${n} βαθμίδες, ${e} παραπάνω ανά δρομολόγιο`,
      less: 'Η ενιαία τιμή αποδίδει καλύτερα',
      average: (f, l) => `Μέσο εισιτήριο ${f}, πληρότητα ${l}. Η αντίδραση στην τιμή είναι υπόθεση.`,
    },
    campaign: {
      gains: (e) => `Η καμπάνια φέρνει ${e} ανά δρομολόγιο`,
      loses: (e) => `Η καμπάνια κοστίζει ${e} ανά δρομολόγιο`,
      who: (f, a) => `Έρχονται ${f} νέοι επιβάτες· ${a} θα πλήρωναν ούτως ή άλλως ολόκληρο.`,
    },
    allotment: {
      best: (c) => `Αφήνει τα περισσότερα ανά θέση: ${c}`,
      over: (n) => `Η κατανομή ξεπερνά το πλοίο κατά ${n} θέσεις`,
      left: (e, a) => `${e} μετά την προμήθεια. Ο μέσος όρος όλων των καναλιών είναι ${a}.`,
    },
    segments: {
      most: (s) => `Οι επιβάτες που φέρνουν τα περισσότερα: ${s}`,
      share: (s) => `Το ${s} των εσόδων εισιτηρίων. Τα μερίδια είναι αναφορά, γράψτε τα δικά σας.`,
    },
    onboard: {
      each: (e) => `${e} πρόσθετα έσοδα ανά επιβάτη`,
      year: (e) => `${e} τον χρόνο. Τα ποσά είναι υποθέσεις, γράψτε τις δικές σας πωλήσεις.`,
    },
  },
  fr: {
    channels: {
      year: (e) => `${e} de recettes nettes de billets par an`,
      first: (c, s) => `L’essentiel vient de : ${c}, ${s}.`,
      assumed: 'Les parts et commissions sont une hypothèse du modèle, pas vos ventes.',
      source: 'Modèle CAELUS à six canaux et entretien',
      channel: 'Canal de vente', share: 'Part', commission: 'Commission',
      passengers: 'Ouvrir passagers et manifestes',
      society: 'Société de classe', upkeep: 'Entretien annuel',
    },
    pricing: {
      more: (n, e) => `${n} paliers, ${e} de plus par traversée`,
      less: 'Un prix unique fait mieux',
      average: (f, l) => `Billet moyen ${f}, remplissage ${l}. La réaction au prix est supposée.`,
    },
    campaign: {
      gains: (e) => `La campagne rapporte ${e} par traversée`,
      loses: (e) => `La campagne coûte ${e} par traversée`,
      who: (f, a) => `${f} nouveaux passagers viennent ; ${a} auraient de toute façon payé plein tarif.`,
    },
    allotment: {
      best: (c) => `Laisse le plus par place : ${c}`,
      over: (n) => `Le contingent dépasse le navire de ${n} places`,
      left: (e, a) => `${e} après commission. La moyenne de tous les canaux est de ${a}.`,
    },
    segments: {
      most: (s) => `Les passagers qui rapportent le plus : ${s}`,
      share: (s) => `${s} des recettes de billets. Les parts sont indicatives, écrivez les vôtres.`,
    },
    onboard: {
      each: (e) => `${e} de recettes annexes par passager`,
      year: (e) => `${e} par an. Les chiffres sont supposés, écrivez vos ventes et cela change.`,
    },
  },
};
