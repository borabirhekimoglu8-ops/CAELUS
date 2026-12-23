import type { CaelusLocale } from '../../i18n';
import type { PlaceKind } from '../../domain/coast/coastalPlaces';

export interface CoastCopy {
  readonly title: string;
  readonly number: string;
  readonly numberNote: string;
  readonly lead: (n: string) => string;
  readonly none: string;
  readonly hint: string;
  readonly searchLabel: string;
  readonly searchHint: string;
  readonly noMatch: string;
  readonly all: string;
  readonly kind: Readonly<Record<PlaceKind, string>>;
  readonly kinds: Readonly<Record<PlaceKind, string>>;
  readonly unnamed: string;
  readonly nearest: string;
  readonly nearestTo: (name: string) => string;
  readonly atBerth: (n: number) => string;
  readonly agentsUnknown: string;
  readonly fromPort: (distance: string, port: string) => string;
  readonly operator: string;
  readonly allRows: (n: number) => string;
  readonly show: (name: string) => string;
  readonly inWorld: string;
  readonly note: string;
  readonly openSea: (distance: string) => string;
}

export const COAST_COPY: Record<CaelusLocale, CoastCopy> = {
  tr: {
    title: 'Kıyı tesisleri ve en yakın acenteleri',
    number: 'Kıyı tesisi',
    numberNote: '16 deniz mili içinde',
    lead: (n) => `Bu kıyıda adı bilinen ${n} tesis var. Her birinin yanında en yakın gemi acentesi yazar.`,
    none: 'Açık haritada bu kıyıda adı bilinen tesis yok.',
    hint: 'Haritada adsız bir iskeleye dokunursan ona da en yakın acenteler çıkar.',
    searchLabel: 'Bu kıyıda tesis ara',
    searchHint: 'İskele, marina, tersane adı',
    noMatch: 'Bu adla bir tesis yok.',
    all: 'Hepsi',
    kind: { port: 'liman', shipyard: 'tersane', terminal: 'terminal', marina: 'marina', ferry: 'feribot iskelesi', quay: 'rıhtım', pier: 'iskele' },
    kinds: { port: 'Liman', shipyard: 'Tersane', terminal: 'Terminal', marina: 'Marina', ferry: 'Feribot', quay: 'Rıhtım', pier: 'İskele' },
    unnamed: 'Adsız iskele',
    nearest: 'En yakın acenteler',
    nearestTo: (n) => `${n} için en yakın acenteler`,
    atBerth: (n) => `şu an bu tesiste ${n} gemisi var`,
    agentsUnknown: 'Acente listesi şu an cevap vermedi.',
    fromPort: (d, p) => `${p} limanına ${d}`,
    operator: 'İşleten',
    allRows: (n) => `${n} tesisin hepsi`,
    show: (n) => `${n} tesisini haritada göster`,
    inWorld: 'Kıyı tesisleri',
    note: 'Sıra yakınlığa göredir; tesisin kendi acentesi olduğu anlamına gelmez. Yola çıkmadan önce arayıp sor.',
    openSea: (d) => `açık deniz, ${d}`,
  },
  en: {
    title: 'Coastal facilities and their nearest agents',
    number: 'Facilities',
    numberNote: 'within 16 nautical miles',
    lead: (n) => `${n} named facilities stand on this coast. Each one shows the ship agent nearest to it.`,
    none: 'The open map names no facility on this coast.',
    hint: 'Press an unnamed pier on the map to see the agents nearest to it as well.',
    searchLabel: 'Find a facility on this coast',
    searchHint: 'Name of a pier, marina or yard',
    noMatch: 'No facility with this name.',
    all: 'All',
    kind: { port: 'port', shipyard: 'shipyard', terminal: 'terminal', marina: 'marina', ferry: 'ferry landing', quay: 'quay', pier: 'pier' },
    kinds: { port: 'Ports', shipyard: 'Shipyards', terminal: 'Terminals', marina: 'Marinas', ferry: 'Ferries', quay: 'Quays', pier: 'Piers' },
    unnamed: 'Unnamed pier',
    nearest: 'Nearest agents',
    nearestTo: (n) => `Agents nearest to ${n}`,
    atBerth: (n) => (n === 1 ? 'has a ship here now' : `has ${n} ships here now`),
    agentsUnknown: 'The agent list did not answer just now.',
    fromPort: (d, p) => `${d} from the port of ${p}`,
    operator: 'Operator',
    allRows: (n) => `All ${n} facilities`,
    show: (n) => `Show ${n} on the map`,
    inWorld: 'Coastal facilities',
    note: 'The order is by distance; it does not mean that the agent works for the facility. Call before you rely on it.',
    openSea: (d) => `open sea, ${d} away`,
  },
  el: {
    title: 'Παράκτιες εγκαταστάσεις και οι πλησιέστεροι πράκτορες',
    number: 'Εγκαταστάσεις',
    numberNote: 'σε ακτίνα 16 ναυτικών μιλίων',
    lead: (n) => `Σε αυτή την ακτή υπάρχουν ${n} εγκαταστάσεις με όνομα. Δίπλα σε καθεμία φαίνεται ο πλησιέστερος ναυτικός πράκτορας.`,
    none: 'Ο ανοικτός χάρτης δεν έχει εγκατάσταση με όνομα σε αυτή την ακτή.',
    hint: 'Πατήστε μια ανώνυμη προβλήτα στον χάρτη για να δείτε και τους δικούς της πλησιέστερους πράκτορες.',
    searchLabel: 'Αναζήτηση εγκατάστασης σε αυτή την ακτή',
    searchHint: 'Όνομα προβλήτας, μαρίνας ή ναυπηγείου',
    noMatch: 'Δεν υπάρχει εγκατάσταση με αυτό το όνομα.',
    all: 'Όλες',
    kind: { port: 'λιμάνι', shipyard: 'ναυπηγείο', terminal: 'τερματικός σταθμός', marina: 'μαρίνα', ferry: 'σταθμός πορθμείων', quay: 'αποβάθρα', pier: 'προβλήτα' },
    kinds: { port: 'Λιμάνια', shipyard: 'Ναυπηγεία', terminal: 'Τερματικοί', marina: 'Μαρίνες', ferry: 'Πορθμεία', quay: 'Αποβάθρες', pier: 'Προβλήτες' },
    unnamed: 'Ανώνυμη προβλήτα',
    nearest: 'Πλησιέστεροι πράκτορες',
    nearestTo: (n) => `Πλησιέστεροι πράκτορες για ${n}`,
    atBerth: (n) => (n === 1 ? 'έχει πλοίο εδώ τώρα' : `έχει ${n} πλοία εδώ τώρα`),
    agentsUnknown: 'Η λίστα πρακτόρων δεν απάντησε αυτή τη στιγμή.',
    fromPort: (d, p) => `${d} από το λιμάνι ${p}`,
    operator: 'Διαχειριστής',
    allRows: (n) => `Και οι ${n} εγκαταστάσεις`,
    show: (n) => `Εμφάνιση στον χάρτη: ${n}`,
    inWorld: 'Παράκτιες εγκαταστάσεις',
    note: 'Η σειρά είναι κατά απόσταση· δεν σημαίνει ότι ο πράκτορας συνεργάζεται με την εγκατάσταση. Τηλεφωνήστε πρώτα.',
    openSea: (d) => `ανοικτή θάλασσα, ${d} μακριά`,
  },
  fr: {
    title: 'Installations côtières et agents les plus proches',
    number: 'Installations',
    numberNote: 'à moins de 16 milles marins',
    lead: (n) => `Cette côte compte ${n} installations nommées. Chacune indique l’agent maritime le plus proche.`,
    none: 'La carte ouverte ne nomme aucune installation sur cette côte.',
    hint: 'Touchez une jetée sans nom sur la carte pour voir aussi ses agents les plus proches.',
    searchLabel: 'Chercher une installation sur cette côte',
    searchHint: 'Nom d’une jetée, marina ou chantier',
    noMatch: 'Aucune installation de ce nom.',
    all: 'Toutes',
    kind: { port: 'port', shipyard: 'chantier naval', terminal: 'terminal', marina: 'marina', ferry: 'gare de ferry', quay: 'quai', pier: 'jetée' },
    kinds: { port: 'Ports', shipyard: 'Chantiers', terminal: 'Terminaux', marina: 'Marinas', ferry: 'Ferries', quay: 'Quais', pier: 'Jetées' },
    unnamed: 'Jetée sans nom',
    nearest: 'Agents les plus proches',
    nearestTo: (n) => `Agents les plus proches de ${n}`,
    atBerth: (n) => (n === 1 ? 'a un navire ici en ce moment' : `a ${n} navires ici en ce moment`),
    agentsUnknown: 'La liste des agents n’a pas répondu.',
    fromPort: (d, p) => `à ${d} du port de ${p}`,
    operator: 'Exploitant',
    allRows: (n) => `Les ${n} installations`,
    show: (n) => `Montrer ${n} sur la carte`,
    inWorld: 'Installations côtières',
    note: 'L’ordre suit la distance ; il ne signifie pas que l’agent travaille pour l’installation. Appelez d’abord.',
    openSea: (d) => `en mer ouverte, à ${d}`,
  },
};
