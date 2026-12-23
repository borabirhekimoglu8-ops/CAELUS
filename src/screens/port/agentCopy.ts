import type { CaelusLocale } from '../../i18n';

export interface AgentCopy {
  readonly title: string;
  readonly number: string;
  readonly numberWorking: string;
  readonly numberOffices: string;
  readonly leadWorking: (agents: number, ships: number) => string;
  readonly leadNotPublished: string;
  readonly leadSilent: string;
  readonly leadOffices: (agents: number, others: number) => string;
  readonly none: string;
  readonly searchLabel: string;
  readonly searchHint: string;
  readonly noMatch: string;
  readonly views: { readonly working: string; readonly agent: string; readonly all: string; readonly records: string };
  readonly ships: (n: number) => string;
  readonly worksFor: string;
  readonly more: (n: number) => string;
  readonly role: { readonly agent: string; readonly maritime: string; readonly supply: string };
  readonly unsure: string;
  readonly seen: (day: string) => string;
  readonly call: string;
  readonly show: string;
  readonly showAria: (name: string) => string;
  readonly showing: (inSight: number, all: number) => string;
  readonly office: string;
  readonly noPlace: string;
  readonly allRows: (n: number) => string;
  readonly sourceShips: string;
  readonly sourceOffices: (release: string) => string;
  readonly note: string;
}

export const AGENT_COPY: Record<CaelusLocale, AgentCopy> = {
  tr: {
    title: 'Bu limanın acenteleri',
    number: 'Acente',
    numberWorking: 'listede gemisi var',
    numberOffices: 'ofisi bu çevrede',
    leadWorking: (a, s) => `Limanın gemi listesinde ${s} gemiye ${a} acente bakıyor.`,
    leadNotPublished: 'Bu liman hangi gemiye kimin baktığını açık olarak yayımlamıyor. O yüzden kimin kiminle çalıştığı burada bilinmiyor.',
    leadSilent: 'Limanın gemi listesi şu an cevap vermedi. Hangi gemiye kimin baktığı bilinmiyor.',
    leadOffices: (a, o) => `Liman çevresinde ${a} acente ofisi ve ${o} başka denizcilik firması kayıtlı.`,
    none: 'Açık kaynaklarda bu limanın çevresinde kayıtlı acente yok.',
    searchLabel: 'Acente, firma ya da gemi ara',
    searchHint: 'Acente, firma ya da gemi adı',
    noMatch: 'Bu adla bir kayıt yok.',
    views: { working: 'Gemisi olanlar', agent: 'Acenteler', all: 'Bütün firmalar', records: 'Kurumlar ve şirket sicili' },
    ships: (n) => `${n} gemi`,
    worksFor: 'Çalıştığı firmalar',
    more: (n) => `ve ${n} gemi daha`,
    role: { agent: 'gemi acentesi', maritime: 'denizcilik firması', supply: 'gemi ikmali ve yükleme' },
    unsure: 'tek ve zayıf kayıt, aramadan önce doğrula',
    seen: (d) => `kayıt ${d}`,
    call: 'Ara',
    show: 'Haritada göster',
    showAria: (n) => `${n} firmasını haritada göster`,
    showing: (n, all) => (all === 0 ? 'ofisi haritada' : `${all} gemisinden ${n} tanesi şu an haritada`),
    office: 'ofis',
    noPlace: 'ofisi bilinmiyor',
    allRows: (n) => `${n} firmanın hepsi`,
    sourceShips: 'Limanın kendi gemi listesi',
    sourceOffices: (r) => `Ofisler: Overture Maps, ${r} · OpenStreetMap ve açık ulusal siciller`,
    note: 'Firmanın türü kendi adından okunur; bu liste bir yetki belgesi yerine geçmez.',
  },
  en: {
    title: 'The agents of this port',
    number: 'Agents',
    numberWorking: 'with a ship on the list',
    numberOffices: 'with an office here',
    leadWorking: (a, s) => `On the port’s ship list, ${a} agents handle ${s} ships.`,
    leadNotPublished: 'This port does not publish which agent handles which ship, so who works with whom is not known here.',
    leadSilent: 'The port’s ship list did not answer just now, so who handles which ship is not known.',
    leadOffices: (a, o) => `${a} agency offices and ${o} other shipping firms are listed around the port.`,
    none: 'No agent is listed around this port in the open sources.',
    searchLabel: 'Find an agent, a firm or a ship',
    searchHint: 'Name of an agent, a firm or a ship',
    noMatch: 'No record with this name.',
    views: { working: 'With ships now', agent: 'Agents', all: 'All firms', records: 'Authorities and company records' },
    ships: (n) => (n === 1 ? '1 ship' : `${n} ships`),
    worksFor: 'Works for',
    more: (n) => `and ${n} more`,
    role: { agent: 'ship agent', maritime: 'shipping company', supply: 'ship supply and stevedoring' },
    unsure: 'one weak listing, check before you call',
    seen: (d) => `listed ${d}`,
    call: 'Call',
    show: 'Show on the map',
    showAria: (n) => `Show ${n} on the map`,
    showing: (n, all) => (all === 0 ? 'office on the map' : `${n} of its ${all} ships are on the map now`),
    office: 'office',
    noPlace: 'office not known',
    allRows: (n) => `All ${n} firms`,
    sourceShips: 'The port’s own ship list',
    sourceOffices: (r) => `Offices: Overture Maps, ${r} · OpenStreetMap and open national registers`,
    note: 'The kind of firm is read from its own name; this list does not replace a licence.',
  },
  el: {
    title: 'Οι πράκτορες αυτού του λιμανιού',
    number: 'Πράκτορες',
    numberWorking: 'με πλοίο στη λίστα',
    numberOffices: 'με γραφείο εδώ',
    leadWorking: (a, s) => `Στη λίστα πλοίων του λιμανιού, ${a} πράκτορες εξυπηρετούν ${s} πλοία.`,
    leadNotPublished: 'Αυτό το λιμάνι δεν δημοσιεύει ποιος πράκτορας εξυπηρετεί κάθε πλοίο, άρα δεν είναι γνωστό ποιος συνεργάζεται με ποιον.',
    leadSilent: 'Η λίστα πλοίων του λιμανιού δεν απάντησε τώρα, άρα δεν είναι γνωστό ποιος εξυπηρετεί κάθε πλοίο.',
    leadOffices: (a, o) => `Γύρω από το λιμάνι είναι καταχωρισμένα ${a} πρακτορεία και ${o} άλλες ναυτιλιακές εταιρείες.`,
    none: 'Δεν υπάρχει καταχωρισμένος πράκτορας γύρω από αυτό το λιμάνι στις ανοικτές πηγές.',
    searchLabel: 'Αναζήτηση πράκτορα, εταιρείας ή πλοίου',
    searchHint: 'Όνομα πράκτορα, εταιρείας ή πλοίου',
    noMatch: 'Καμία εγγραφή με αυτό το όνομα.',
    views: { working: 'Με πλοία τώρα', agent: 'Πράκτορες', all: 'Όλες οι εταιρείες', records: 'Αρχές και μητρώα εταιρειών' },
    ships: (n) => (n === 1 ? '1 πλοίο' : `${n} πλοία`),
    worksFor: 'Συνεργάζεται με',
    more: (n) => `και ${n} ακόμη`,
    role: { agent: 'ναυτικός πράκτορας', maritime: 'ναυτιλιακή εταιρεία', supply: 'εφοδιασμός και φορτοεκφόρτωση' },
    unsure: 'μία αδύναμη καταχώριση, επιβεβαιώστε πριν καλέσετε',
    seen: (d) => `καταχώριση ${d}`,
    call: 'Κλήση',
    show: 'Στον χάρτη',
    showAria: (n) => `Εμφάνιση της ${n} στον χάρτη`,
    showing: (n, all) => (all === 0 ? 'το γραφείο στον χάρτη' : `${n} από τα ${all} πλοία της είναι τώρα στον χάρτη`),
    office: 'γραφείο',
    noPlace: 'άγνωστο γραφείο',
    allRows: (n) => `Και οι ${n} εταιρείες`,
    sourceShips: 'Η λίστα πλοίων του ίδιου του λιμανιού',
    sourceOffices: (r) => `Γραφεία: Overture Maps, ${r} · OpenStreetMap και ανοικτά εθνικά μητρώα`,
    note: 'Το είδος της εταιρείας προκύπτει από το όνομά της· η λίστα δεν αντικαθιστά άδεια.',
  },
  fr: {
    title: 'Les agents de ce port',
    number: 'Agents',
    numberWorking: 'avec un navire en liste',
    numberOffices: 'avec un bureau ici',
    leadWorking: (a, s) => `Sur la liste des navires du port, ${a} agents s’occupent de ${s} navires.`,
    leadNotPublished: 'Ce port ne publie pas quel agent s’occupe de quel navire : on ne sait donc pas ici qui travaille avec qui.',
    leadSilent: 'La liste des navires du port n’a pas répondu : on ne sait pas qui s’occupe de quel navire.',
    leadOffices: (a, o) => `${a} agences maritimes et ${o} autres sociétés maritimes sont répertoriées autour du port.`,
    none: 'Aucun agent répertorié autour de ce port dans les sources ouvertes.',
    searchLabel: 'Chercher un agent, une société ou un navire',
    searchHint: 'Nom d’un agent, d’une société ou d’un navire',
    noMatch: 'Aucune fiche à ce nom.',
    views: { working: 'Avec navires', agent: 'Agents', all: 'Toutes les sociétés', records: 'Autorités et registres' },
    ships: (n) => (n === 1 ? '1 navire' : `${n} navires`),
    worksFor: 'Travaille pour',
    more: (n) => `et ${n} de plus`,
    role: { agent: 'agent maritime', maritime: 'société maritime', supply: 'avitaillement et manutention' },
    unsure: 'une seule fiche fragile, à vérifier avant d’appeler',
    seen: (d) => `fiche du ${d}`,
    call: 'Appeler',
    show: 'Voir sur la carte',
    showAria: (n) => `Voir ${n} sur la carte`,
    showing: (n, all) => (all === 0 ? 'bureau sur la carte' : `${n} de ses ${all} navires sont sur la carte`),
    office: 'bureau',
    noPlace: 'bureau inconnu',
    allRows: (n) => `Les ${n} sociétés`,
    sourceShips: 'La liste des navires du port lui-même',
    sourceOffices: (r) => `Bureaux : Overture Maps, ${r} · OpenStreetMap et registres nationaux ouverts`,
    note: 'Le type de société est lu dans son nom ; cette liste ne remplace pas une licence.',
  },
};
