/** Words of the port-call market page in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';
import type { MarketAction } from '../../components/marketplace/usePortCallMarket';

export const MARKET_TABS = ['ask', 'requests', 'costs', 'coverage', 'mail'] as const;
export type MarketTab = (typeof MARKET_TABS)[number];

type Role = 'owner' | 'admin' | 'fleet_manager' | 'viewer';

export interface MarketCopy {
  readonly tabs: Record<MarketTab, string>;
  readonly ask: string;
  readonly askLead: string;
  readonly yours: (open: number) => string;
  readonly none: string;
  readonly reading: string;
  readonly unread: string;
  readonly unreadLead: string;
  readonly requestsLead: string;
  readonly costs: (port: string, amount: string) => string;
  readonly tooFew: string;
  readonly whichPort: string;
  readonly costsLead: string;
  readonly agents: (port: string, n: number) => string;
  readonly uncounted: (port: string) => string;
  readonly coverageLead: string;
  readonly waiting: (n: number) => string;
  readonly forward: string;
  readonly mailLead: string;
  readonly account: string;
  readonly signIn: string;
  readonly openCompany: string;
  readonly viewer: string;
  readonly company: string;
  readonly roles: Record<Role, string>;
  readonly port: string;
  readonly portHint: string;
  readonly portWrong: string;
  readonly ship: string;
  readonly noShip: string;
  readonly from: string;
  readonly to: string;
  readonly days: string;
  readonly cargo: string;
  readonly cargoHint: string;
  readonly needs: string;
  readonly publish: string;
  readonly publishNote: string;
  readonly requests: string;
  readonly others: string;
  readonly states: Record<'open' | 'awarded' | 'cancelled', string>;
  readonly offers: (n: number) => string;
  readonly noOffers: string;
  readonly offersUnread: string;
  readonly papers: string;
  readonly choose: string;
  readonly validUntil: (day: string) => string;
  readonly accept: (who: string) => string;
  readonly acceptNote: string;
  readonly benchmark: string;
  readonly calls: string;
  readonly noCalls: string;
  readonly final: string;
  readonly proforma: string;
  readonly difference: (amount: string) => string;
  readonly notices: string;
  readonly noNotices: string;
  readonly currency: string;
  readonly median: string;
  readonly middleHalf: string;
  readonly samples: string;
  readonly samplesNote: string;
  readonly unknown: string;
  readonly verified: string;
  readonly verifiedNote: string;
  readonly tugs: string;
  readonly authorities: string;
  readonly lineup: string;
  readonly lineupOn: string;
  readonly lineupOff: string;
  readonly owners: string;
  readonly open: string;
  readonly awaiting: string;
  readonly noMail: string;
  readonly confirm: string;
  readonly reject: string;
  readonly confirmed: string;
  readonly rejected: string;
  readonly deleted: string;
  readonly sealed: string;
  readonly address: string;
  readonly slug: string;
  readonly domains: string;
  readonly retain: readonly [string, string];
  readonly consent: readonly [string, string];
  readonly save: string;
  readonly adminOnly: string;
  readonly privacy: string;
  readonly privacyNote: string;
  readonly proof: string;
  readonly proofNote: string;
  readonly proven: string;
  readonly unproven: string;
  readonly check: string;
  readonly checked: (when: string) => string;
  readonly refresh: string;
  readonly done: Record<MarketAction, string>;
  readonly failed: (code: string) => string;
  readonly reasons: Readonly<Record<string, string>>;
}

const tr: MarketCopy = {
  tabs: { ask: 'Teklif iste', requests: 'Talepler ve teklifler', costs: 'Masraf emsali', coverage: 'Liman kapsaması', mail: 'Gelen kutusu' },
  ask: 'Uğrağınızı ilan edin',
  askLead: 'Doğrulanmış acenteler teklif verir. Yayından önce geminin belgeleri denetlenir.',
  yours: (n) => (n === 1 ? 'Bir açık talebiniz var' : `${n} açık talebiniz var`),
  none: 'Açık talebiniz yok',
  reading: 'Okuyorum',
  unread: 'Kayıtları okuyamadım',
  unreadLead: 'Sunucu cevap vermedi. Biraz sonra yenileyin.',
  requestsLead: 'Teklifler geldikçe burada görünür. Kabul ettiğiniz teklif liman uğrağına dönüşür.',
  costs: (p, a) => `${p} ortancası ${a}`,
  tooFew: 'Emsal için yeterli veri yok',
  whichPort: 'Hangi liman?',
  costsLead: 'En az beş onaylı masraf dökümü gelmeden ortanca göstermiyorum. Şirket adları hiç görünmez.',
  agents: (p, n) => `${p} limanında ${n} acente`,
  uncounted: (p) => `${p} için sayım yok`,
  coverageLead: 'Limanda kimlerin kayıtlı olduğunu açık kayıtlardan sayarım. Sayamadığım bilinmiyor diye durur.',
  waiting: (n) => (n === 1 ? 'Bir mektup onayınızı bekliyor' : `${n} mektup onayınızı bekliyor`),
  forward: 'E-postayı buraya yönlendirin',
  mailLead: 'Şirketinizin adresine gelen mektupları okur, ne yazdığını çıkarırım. Siz onaylamadan hiçbir kayıt değişmez.',
  account: 'Şirket hesabı gerekiyor',
  signIn: 'Talepler, teklifler ve gelen kutusu şirketinize aittir. Görmek için şirket hesabınızla girin.',
  openCompany: 'Şirketi aç',
  viewer: 'Rolünüz izleyici. Yayınlamak ve onaylamak için en az filo yöneticisi olmanız gerekir.',
  company: 'Şirket',
  roles: { owner: 'sahip', admin: 'yönetici', fleet_manager: 'filo yöneticisi', viewer: 'izleyici' },
  port: 'Liman',
  portHint: 'Örneğin Rotterdam',
  portWrong: 'Bu adla bir liman bulamadım. Listeden seçin ya da beş harfli kodunu yazın.',
  ship: 'Gemi',
  noShip: 'Şirketinizin filosunda gemi yok. Önce gemiyi ekleyin.',
  from: 'Varış, en erken (UTC)',
  to: 'Varış, en geç (UTC)',
  days: 'Rıhtımda kaç gün',
  cargo: 'Yük türü',
  cargoHint: 'Örneğin araç, yolcu',
  needs: 'Neye ihtiyacınız var?',
  publish: 'Talebi yayınla',
  publishNote: 'Yayınlayınca bu limanın CAELUS’a kayıtlı acentelerine bildirim gider.',
  requests: 'Talepleriniz',
  others: 'Pazardaki diğer talepler',
  states: { open: 'açık', awarded: 'teklif kabul edildi', cancelled: 'iptal' },
  offers: (n) => (n === 0 ? 'Teklif yok' : n === 1 ? 'Bir teklif' : `${n} teklif`),
  noOffers: 'Bu talebe henüz teklif gelmedi.',
  offersUnread: 'Teklifleri okuyamadım. Biraz sonra yeniden açın.',
  papers: 'Eksik ya da bilinmeyen belge:',
  choose: 'Bu teklifi seç',
  validUntil: (d) => `${d} tarihine kadar geçerli`,
  accept: (w) => `${w} teklifini kabul et`,
  acceptNote: 'Kabul edince talep kapanır ve liman uğrağı kaydı açılır.',
  benchmark: 'Bu limanda ortanca masraf',
  calls: 'Kabul edilen uğraklar',
  noCalls: 'Kabul edilmiş uğrak yok.',
  final: 'kesin masraf',
  proforma: 'tahmini masraf',
  difference: (a) => `tahminden fark ${a}`,
  notices: 'Bildirimler',
  noNotices: 'Yeni bildirim yok.',
  currency: 'Para birimi',
  median: 'Ortanca toplam',
  middleHalf: 'Ortadaki yarı',
  samples: 'Onaylı döküm',
  samplesNote: 'Şirket adları gizlenir',
  unknown: 'bilinmiyor',
  verified: 'Doğrulanmış acente',
  verifiedNote: 'Açık kayıtlardan. Sıra parayla değişmez.',
  tugs: 'Römorkör ve kılavuz',
  authorities: 'Liman otoritesi',
  lineup: 'Rıhtım sırası',
  lineupOn: 'geliyor',
  lineupOff: 'gelmiyor',
  owners: 'CAELUS kullanan armatör',
  open: 'Açık talep',
  awaiting: 'Onayınızı bekleyenler',
  noMail: 'Bekleyen mektup yok.',
  confirm: 'Onayla',
  reject: 'Reddet',
  confirmed: 'onaylandı',
  rejected: 'reddedildi',
  deleted: 'mektup silindi',
  sealed: 'mektup şifreli saklanıyor',
  address: 'Yönlendirme adresiniz',
  slug: 'Adresin başındaki kısa ad',
  domains: 'Hangi alan adlarından gelen okunsun?',
  retain: ['Mektupların aslını sakla', 'Şirketinizin anahtarıyla şifrelenir. Kapalıyken okunur okunmaz silinir.'],
  consent: ['Masraf tutarlarını emsale kat', 'Adınız gizlenir. İstediğiniz an kapatırsınız.'],
  save: 'Yönlendirmeyi kaydet',
  adminOnly: 'Bu ayarı şirketin sahibi ya da yöneticisi değiştirir.',
  privacy: 'Mektuplarınıza ne olur?',
  privacyNote:
    'Önce gönderenin alan adı doğrulanır. Mektubun aslı okunduktan sonra silinir, saklamayı açarsanız yalnız şirketinizin anahtarıyla şifrelenir. Başka şirketle paylaşılmaz. Masraf tutarları ancak siz izin verirseniz adsız olarak emsale girer.',
  proof: 'Alan adı sizin mi?',
  proofNote: 'Aşağıdaki kaydı alan adınızın DNS ayarlarına ekleyin, sonra denetleyin. O zamana kadar bu addan gelen mektup okunmaz.',
  proven: 'doğrulandı',
  unproven: 'kayıt bekleniyor',
  check: 'DNS kaydını denetle',
  checked: (w) => `Son denetim: ${w}`,
  refresh: 'Yenile',
  done: {
    publish: 'Talebiniz yayınlandı.',
    accept: 'Teklifi kabul ettiniz. Uğrak kaydı açıldı.',
    inbox: 'Yönlendirme kaydedildi.',
    domain: 'DNS kaydına baktım. Sonuç alan adının yanında.',
    review: 'Kararınız kaydedildi.',
  },
  failed: (c) => `Olmadı. Sunucunun cevabı: ${c}`,
  reasons: {
    NO_ANSWER: 'Sunucu cevap vermedi. Hiçbir şey kaydedilmedi sayın ve yeniden deneyin.',
    ETA_WINDOW_INVALID: 'En geç varış, en erken varıştan önce olamaz.',
    INVALID_ETA_FROM_UTC: 'En erken varışı yazın.',
    INVALID_ETA_TO_UTC: 'En geç varışı yazın.',
    INVALID_DAYS_ALONGSIDE: 'Rıhtım süresi 0 ile 120 gün arasında olmalı.',
    INVALID_UNLOCODE: 'Limanı listeden seçin.',
    RFQ_NOT_OPEN: 'Bu talep artık açık değil.',
    RFQ_ALREADY_CLOSED: 'Bu talep kapanmış.',
    INVALID_INBOX_SLUG: 'Kısa adda yalnız harf, rakam ve tire olur.',
    INBOX_SLUG_ALREADY_TAKEN: 'Bu kısa ad alınmış. Başka bir ad yazın.',
    DNS_LOOKUP_UNAVAILABLE: 'DNS sunucusu cevap vermedi. Biraz sonra yeniden deneyin.',
    EXTRACTION_ALREADY_REVIEWED: 'Bu mektuba daha önce karar verilmiş.',
  },
};

const en: MarketCopy = {
  tabs: { ask: 'Ask for quotes', requests: 'Requests and offers', costs: 'Usual costs', coverage: 'Port coverage', mail: 'Inbox' },
  ask: 'Announce your call',
  askLead: 'Verified agents send offers. The ship’s papers are checked before the request goes out.',
  yours: (n) => (n === 1 ? 'You have one open request' : `You have ${n} open requests`),
  none: 'You have no open request',
  reading: 'Reading',
  unread: 'I could not read the records',
  unreadLead: 'The server did not answer. Refresh in a little while.',
  requestsLead: 'Offers appear here as they arrive. The one you accept becomes a port call.',
  costs: (p, a) => `The median in ${p} is ${a}`,
  tooFew: 'Not enough data for a median',
  whichPort: 'Which port?',
  costsLead: 'I show no median before five consented accounts have come in. Company names are never shown.',
  agents: (p, n) => (n === 1 ? `One agent in ${p}` : `${n} agents in ${p}`),
  uncounted: (p) => `Nothing counted for ${p}`,
  coverageLead: 'I count who is registered at the port from public records. What I cannot count stays unknown.',
  waiting: (n) => (n === 1 ? 'One letter awaits your approval' : `${n} letters await your approval`),
  forward: 'Forward your mail here',
  mailLead: 'I read the mail sent to your company’s address and take out what it says. No record changes until you approve it.',
  account: 'A company account is needed',
  signIn: 'Requests, offers and the inbox belong to your company. Sign in with your company account to see them.',
  openCompany: 'Open the company',
  viewer: 'Your role is viewer. Publishing and approving need at least a fleet manager.',
  company: 'Company',
  roles: { owner: 'owner', admin: 'administrator', fleet_manager: 'fleet manager', viewer: 'viewer' },
  port: 'Port',
  portHint: 'For example Rotterdam',
  portWrong: 'I found no port of that name. Choose one from the list or type its five-letter code.',
  ship: 'Ship',
  noShip: 'Your company has no ship in its fleet. Add the ship first.',
  from: 'Earliest arrival (UTC)',
  to: 'Latest arrival (UTC)',
  days: 'Days alongside',
  cargo: 'Cargo',
  cargoHint: 'For example vehicles, passengers',
  needs: 'What do you need?',
  publish: 'Publish the request',
  publishNote: 'Publishing notifies the agents of this port that are registered with CAELUS.',
  requests: 'Your requests',
  others: 'Other requests on the market',
  states: { open: 'open', awarded: 'offer accepted', cancelled: 'cancelled' },
  offers: (n) => (n === 0 ? 'No offers' : n === 1 ? 'One offer' : `${n} offers`),
  noOffers: 'No offer has come for this request yet.',
  offersUnread: 'I could not read the offers. Open them again in a little while.',
  papers: 'Missing or unknown papers:',
  choose: 'Choose this offer',
  validUntil: (d) => `valid until ${d}`,
  accept: (w) => `Accept the offer of ${w}`,
  acceptNote: 'Accepting closes the request and opens a port call record.',
  benchmark: 'Median cost at this port',
  calls: 'Accepted calls',
  noCalls: 'No accepted call yet.',
  final: 'final cost',
  proforma: 'estimated cost',
  difference: (a) => `${a} from the estimate`,
  notices: 'Notices',
  noNotices: 'No new notice.',
  currency: 'Currency',
  median: 'Median total',
  middleHalf: 'Middle half',
  samples: 'Consented accounts',
  samplesNote: 'Company names are hidden',
  unknown: 'unknown',
  verified: 'Verified agents',
  verifiedNote: 'From public records. Money does not change the order.',
  tugs: 'Tugs and pilots',
  authorities: 'Port authorities',
  lineup: 'Berth line-up',
  lineupOn: 'coming in',
  lineupOff: 'not coming in',
  owners: 'Owners using CAELUS',
  open: 'Open requests',
  awaiting: 'Awaiting your approval',
  noMail: 'No letter is waiting.',
  confirm: 'Approve',
  reject: 'Reject',
  confirmed: 'approved',
  rejected: 'rejected',
  deleted: 'the letter was deleted',
  sealed: 'the letter is kept encrypted',
  address: 'Your forwarding address',
  slug: 'Short name at the start of the address',
  domains: 'Mail from which domains should be read?',
  retain: ['Keep the original letters', 'Encrypted with your company’s key. When off, they are deleted once read.'],
  consent: ['Add our costs to the medians', 'Your name is hidden. You can turn it off at any time.'],
  save: 'Save the forwarding',
  adminOnly: 'The company’s owner or administrator changes this.',
  privacy: 'What happens to your letters?',
  privacyNote:
    'First the sender’s domain is verified. The original letter is deleted once read, or encrypted with your company’s key alone if you choose to keep it. It is shared with no other company. Costs enter the medians, without a name, only if you allow it.',
  proof: 'Is the domain yours?',
  proofNote: 'Add the record below to your domain’s DNS settings, then check it. Until then mail from this domain is not read.',
  proven: 'verified',
  unproven: 'awaiting the record',
  check: 'Check the DNS record',
  checked: (w) => `Last checked: ${w}`,
  refresh: 'Refresh',
  done: {
    publish: 'Your request is published.',
    accept: 'You accepted the offer. A port call record is open.',
    inbox: 'The forwarding is saved.',
    domain: 'I looked at the DNS record. The result is next to the domain.',
    review: 'Your decision is recorded.',
  },
  failed: (c) => `That did not work. The server answered: ${c}`,
  reasons: {
    NO_ANSWER: 'The server did not answer. Take it that nothing was saved and try again.',
    ETA_WINDOW_INVALID: 'The latest arrival cannot be before the earliest.',
    INVALID_ETA_FROM_UTC: 'Enter the earliest arrival.',
    INVALID_ETA_TO_UTC: 'Enter the latest arrival.',
    INVALID_DAYS_ALONGSIDE: 'The stay must be between 0 and 120 days.',
    INVALID_UNLOCODE: 'Choose the port from the list.',
    RFQ_NOT_OPEN: 'This request is no longer open.',
    RFQ_ALREADY_CLOSED: 'This request is closed.',
    INVALID_INBOX_SLUG: 'The short name takes only letters, digits and hyphens.',
    INBOX_SLUG_ALREADY_TAKEN: 'That short name is taken. Choose another.',
    DNS_LOOKUP_UNAVAILABLE: 'The DNS server did not answer. Try again in a little while.',
    EXTRACTION_ALREADY_REVIEWED: 'This letter has already been decided on.',
  },
};

const el: MarketCopy = {
  tabs: { ask: 'Ζητήστε προσφορές', requests: 'Αιτήματα και προσφορές', costs: 'Συνήθη έξοδα', coverage: 'Κάλυψη λιμένα', mail: 'Εισερχόμενα' },
  ask: 'Ανακοινώστε την προσέγγισή σας',
  askLead: 'Επαληθευμένοι πράκτορες στέλνουν προσφορές. Τα έγγραφα του πλοίου ελέγχονται πριν από τη δημοσίευση.',
  yours: (n) => (n === 1 ? 'Έχετε ένα ανοιχτό αίτημα' : `Έχετε ${n} ανοιχτά αιτήματα`),
  none: 'Δεν έχετε ανοιχτό αίτημα',
  reading: 'Διαβάζω',
  unread: 'Δεν μπόρεσα να διαβάσω τα αρχεία',
  unreadLead: 'Ο διακομιστής δεν απάντησε. Ανανεώστε σε λίγο.',
  requestsLead: 'Οι προσφορές εμφανίζονται εδώ μόλις φτάσουν. Αυτή που αποδέχεστε γίνεται προσέγγιση.',
  costs: (p, a) => `Η διάμεσος στο λιμάνι ${p} είναι ${a}`,
  tooFew: 'Δεν αρκούν τα στοιχεία για διάμεσο',
  whichPort: 'Ποιο λιμάνι;',
  costsLead: 'Δεν δείχνω διάμεσο πριν από πέντε λογαριασμούς με συναίνεση. Τα ονόματα εταιρειών δεν φαίνονται ποτέ.',
  agents: (p, n) => (n === 1 ? `Ένας πράκτορας στο λιμάνι ${p}` : `${n} πράκτορες στο λιμάνι ${p}`),
  uncounted: (p) => `Καμία μέτρηση για ${p}`,
  coverageLead: 'Μετρώ από δημόσια μητρώα ποιοι είναι εγγεγραμμένοι στο λιμάνι. Ό,τι δεν μπορώ να μετρήσω μένει άγνωστο.',
  waiting: (n) => (n === 1 ? 'Μία επιστολή περιμένει την έγκρισή σας' : `${n} επιστολές περιμένουν την έγκρισή σας`),
  forward: 'Προωθήστε εδώ την αλληλογραφία σας',
  mailLead: 'Διαβάζω όσα φτάνουν στη διεύθυνση της εταιρείας σας και βγάζω τι λένε. Κανένα αρχείο δεν αλλάζει χωρίς την έγκρισή σας.',
  account: 'Χρειάζεται εταιρικός λογαριασμός',
  signIn: 'Τα αιτήματα, οι προσφορές και τα εισερχόμενα ανήκουν στην εταιρεία σας. Συνδεθείτε με τον εταιρικό λογαριασμό για να τα δείτε.',
  openCompany: 'Άνοιγμα της εταιρείας',
  viewer: 'Ο ρόλος σας είναι θεατής. Για δημοσίευση και έγκριση χρειάζεται τουλάχιστον διαχειριστής στόλου.',
  company: 'Εταιρεία',
  roles: { owner: 'ιδιοκτήτης', admin: 'διαχειριστής', fleet_manager: 'διαχειριστής στόλου', viewer: 'θεατής' },
  port: 'Λιμάνι',
  portHint: 'Για παράδειγμα Rotterdam',
  portWrong: 'Δεν βρήκα λιμάνι με αυτό το όνομα. Επιλέξτε από τη λίστα ή γράψτε τον πενταψήφιο κωδικό.',
  ship: 'Πλοίο',
  noShip: 'Η εταιρεία σας δεν έχει πλοίο στον στόλο. Προσθέστε πρώτα το πλοίο.',
  from: 'Νωρίτερη άφιξη (UTC)',
  to: 'Αργότερη άφιξη (UTC)',
  days: 'Ημέρες στην αποβάθρα',
  cargo: 'Φορτίο',
  cargoHint: 'Για παράδειγμα οχήματα, επιβάτες',
  needs: 'Τι χρειάζεστε;',
  publish: 'Δημοσίευση του αιτήματος',
  publishNote: 'Με τη δημοσίευση ειδοποιούνται οι πράκτορες του λιμανιού που είναι εγγεγραμμένοι στο CAELUS.',
  requests: 'Τα αιτήματά σας',
  others: 'Άλλα αιτήματα στην αγορά',
  states: { open: 'ανοιχτό', awarded: 'προσφορά αποδεκτή', cancelled: 'ακυρώθηκε' },
  offers: (n) => (n === 0 ? 'Καμία προσφορά' : n === 1 ? 'Μία προσφορά' : `${n} προσφορές`),
  noOffers: 'Δεν έχει έρθει ακόμη προσφορά για αυτό το αίτημα.',
  offersUnread: 'Δεν μπόρεσα να διαβάσω τις προσφορές. Ανοίξτε τις ξανά σε λίγο.',
  papers: 'Έγγραφα που λείπουν ή είναι άγνωστα:',
  choose: 'Επιλογή αυτής της προσφοράς',
  validUntil: (d) => `ισχύει έως ${d}`,
  accept: (w) => `Αποδοχή της προσφοράς: ${w}`,
  acceptNote: 'Η αποδοχή κλείνει το αίτημα και ανοίγει εγγραφή προσέγγισης.',
  benchmark: 'Διάμεσο κόστος σε αυτό το λιμάνι',
  calls: 'Αποδεκτές προσεγγίσεις',
  noCalls: 'Καμία αποδεκτή προσέγγιση ακόμη.',
  final: 'τελικό κόστος',
  proforma: 'εκτιμώμενο κόστος',
  difference: (a) => `${a} από την εκτίμηση`,
  notices: 'Ειδοποιήσεις',
  noNotices: 'Καμία νέα ειδοποίηση.',
  currency: 'Νόμισμα',
  median: 'Διάμεσο σύνολο',
  middleHalf: 'Μεσαίο μισό',
  samples: 'Λογαριασμοί με συναίνεση',
  samplesNote: 'Τα ονόματα εταιρειών κρύβονται',
  unknown: 'άγνωστο',
  verified: 'Επαληθευμένοι πράκτορες',
  verifiedNote: 'Από δημόσια μητρώα. Τα χρήματα δεν αλλάζουν τη σειρά.',
  tugs: 'Ρυμουλκά και πλοηγοί',
  authorities: 'Λιμενικές αρχές',
  lineup: 'Σειρά στις αποβάθρες',
  lineupOn: 'έρχεται',
  lineupOff: 'δεν έρχεται',
  owners: 'Πλοιοκτήτες που χρησιμοποιούν το CAELUS',
  open: 'Ανοιχτά αιτήματα',
  awaiting: 'Περιμένουν την έγκρισή σας',
  noMail: 'Καμία επιστολή δεν περιμένει.',
  confirm: 'Έγκριση',
  reject: 'Απόρριψη',
  confirmed: 'εγκρίθηκε',
  rejected: 'απορρίφθηκε',
  deleted: 'η επιστολή διαγράφηκε',
  sealed: 'η επιστολή φυλάσσεται κρυπτογραφημένη',
  address: 'Η διεύθυνση προώθησης',
  slug: 'Σύντομο όνομα στην αρχή της διεύθυνσης',
  domains: 'Από ποιους τομείς να διαβάζεται η αλληλογραφία;',
  retain: ['Φύλαξη των πρωτότυπων επιστολών', 'Κρυπτογραφούνται με το κλειδί της εταιρείας σας. Αλλιώς διαγράφονται μόλις διαβαστούν.'],
  consent: ['Τα έξοδά μας στις διαμέσους', 'Το όνομά σας κρύβεται. Το κλείνετε όποτε θέλετε.'],
  save: 'Αποθήκευση της προώθησης',
  adminOnly: 'Το αλλάζει ο ιδιοκτήτης ή ο διαχειριστής της εταιρείας.',
  privacy: 'Τι γίνονται οι επιστολές σας;',
  privacyNote:
    'Πρώτα επαληθεύεται ο τομέας του αποστολέα. Η πρωτότυπη επιστολή διαγράφεται μόλις διαβαστεί ή, αν επιλέξετε να τη φυλάξετε, κρυπτογραφείται μόνο με το κλειδί της εταιρείας σας. Δεν κοινοποιείται σε άλλη εταιρεία. Τα έξοδα μπαίνουν ανώνυμα στις διαμέσους μόνο αν το επιτρέψετε.',
  proof: 'Είναι δικός σας ο τομέας;',
  proofNote: 'Προσθέστε την παρακάτω εγγραφή στις ρυθμίσεις DNS του τομέα σας και μετά ελέγξτε την. Μέχρι τότε η αλληλογραφία από αυτόν δεν διαβάζεται.',
  proven: 'επαληθεύτηκε',
  unproven: 'αναμένεται η εγγραφή',
  check: 'Έλεγχος της εγγραφής DNS',
  checked: (w) => `Τελευταίος έλεγχος: ${w}`,
  refresh: 'Ανανέωση',
  done: {
    publish: 'Το αίτημά σας δημοσιεύτηκε.',
    accept: 'Αποδεχτήκατε την προσφορά. Άνοιξε εγγραφή προσέγγισης.',
    inbox: 'Η προώθηση αποθηκεύτηκε.',
    domain: 'Κοίταξα την εγγραφή DNS. Το αποτέλεσμα είναι δίπλα στον τομέα.',
    review: 'Η απόφασή σας καταγράφηκε.',
  },
  failed: (c) => `Δεν έγινε. Ο διακομιστής απάντησε: ${c}`,
  reasons: {
    NO_ANSWER: 'Ο διακομιστής δεν απάντησε. Θεωρήστε ότι τίποτα δεν αποθηκεύτηκε και δοκιμάστε ξανά.',
    ETA_WINDOW_INVALID: 'Η αργότερη άφιξη δεν μπορεί να είναι πριν από τη νωρίτερη.',
    INVALID_ETA_FROM_UTC: 'Γράψτε τη νωρίτερη άφιξη.',
    INVALID_ETA_TO_UTC: 'Γράψτε την αργότερη άφιξη.',
    INVALID_DAYS_ALONGSIDE: 'Η παραμονή πρέπει να είναι από 0 έως 120 ημέρες.',
    INVALID_UNLOCODE: 'Επιλέξτε το λιμάνι από τη λίστα.',
    RFQ_NOT_OPEN: 'Αυτό το αίτημα δεν είναι πια ανοιχτό.',
    RFQ_ALREADY_CLOSED: 'Αυτό το αίτημα έχει κλείσει.',
    INVALID_INBOX_SLUG: 'Το σύντομο όνομα δέχεται μόνο γράμματα, ψηφία και παύλες.',
    INBOX_SLUG_ALREADY_TAKEN: 'Αυτό το σύντομο όνομα χρησιμοποιείται. Επιλέξτε άλλο.',
    DNS_LOOKUP_UNAVAILABLE: 'Ο διακομιστής DNS δεν απάντησε. Δοκιμάστε ξανά σε λίγο.',
    EXTRACTION_ALREADY_REVIEWED: 'Έχει ήδη ληφθεί απόφαση για αυτή την επιστολή.',
  },
};

const fr: MarketCopy = {
  tabs: { ask: 'Demander des devis', requests: 'Demandes et offres', costs: 'Coûts habituels', coverage: 'Couverture du port', mail: 'Boîte de réception' },
  ask: 'Annoncez votre escale',
  askLead: 'Des agents vérifiés envoient leurs offres. Les documents du navire sont contrôlés avant la publication.',
  yours: (n) => (n === 1 ? 'Vous avez une demande ouverte' : `Vous avez ${n} demandes ouvertes`),
  none: 'Vous n’avez aucune demande ouverte',
  reading: 'Je lis',
  unread: 'Je n’ai pas pu lire les dossiers',
  unreadLead: 'Le serveur n’a pas répondu. Actualisez dans un moment.',
  requestsLead: 'Les offres apparaissent ici à leur arrivée. Celle que vous acceptez devient une escale.',
  costs: (p, a) => `La médiane à ${p} est de ${a}`,
  tooFew: 'Pas assez de données pour une médiane',
  whichPort: 'Quel port ?',
  costsLead: 'Je ne montre aucune médiane avant cinq comptes consentis. Les noms des sociétés n’apparaissent jamais.',
  agents: (p, n) => (n <= 1 ? `${n} agent à ${p}` : `${n} agents à ${p}`),
  uncounted: (p) => `Rien de compté pour ${p}`,
  coverageLead: 'Je compte dans les registres publics qui est inscrit au port. Ce que je ne peux pas compter reste inconnu.',
  waiting: (n) => (n === 1 ? 'Une lettre attend votre accord' : `${n} lettres attendent votre accord`),
  forward: 'Transférez votre courrier ici',
  mailLead: 'Je lis le courrier envoyé à l’adresse de votre société et j’en tire l’essentiel. Aucun dossier ne change sans votre accord.',
  account: 'Un compte société est nécessaire',
  signIn: 'Les demandes, les offres et la boîte appartiennent à votre société. Connectez-vous avec le compte société pour les voir.',
  openCompany: 'Ouvrir la société',
  viewer: 'Votre rôle est lecteur. Pour publier et approuver, il faut au moins être gestionnaire de flotte.',
  company: 'Société',
  roles: { owner: 'propriétaire', admin: 'administrateur', fleet_manager: 'gestionnaire de flotte', viewer: 'lecteur' },
  port: 'Port',
  portHint: 'Par exemple Rotterdam',
  portWrong: 'Je n’ai trouvé aucun port de ce nom. Choisissez dans la liste ou tapez son code à cinq lettres.',
  ship: 'Navire',
  noShip: 'Votre société n’a aucun navire dans sa flotte. Ajoutez d’abord le navire.',
  from: 'Arrivée au plus tôt (UTC)',
  to: 'Arrivée au plus tard (UTC)',
  days: 'Jours à quai',
  cargo: 'Cargaison',
  cargoHint: 'Par exemple véhicules, passagers',
  needs: 'De quoi avez-vous besoin ?',
  publish: 'Publier la demande',
  publishNote: 'La publication prévient les agents de ce port inscrits sur CAELUS.',
  requests: 'Vos demandes',
  others: 'Autres demandes du marché',
  states: { open: 'ouverte', awarded: 'offre acceptée', cancelled: 'annulée' },
  offers: (n) => (n === 0 ? 'Aucune offre' : n === 1 ? 'Une offre' : `${n} offres`),
  noOffers: 'Aucune offre pour cette demande pour l’instant.',
  offersUnread: 'Je n’ai pas pu lire les offres. Rouvrez-les dans un moment.',
  papers: 'Documents manquants ou inconnus :',
  choose: 'Choisir cette offre',
  validUntil: (d) => `valable jusqu’au ${d}`,
  accept: (w) => `Accepter l’offre de ${w}`,
  acceptNote: 'L’acceptation ferme la demande et ouvre un dossier d’escale.',
  benchmark: 'Coût médian dans ce port',
  calls: 'Escales acceptées',
  noCalls: 'Aucune escale acceptée.',
  final: 'coût final',
  proforma: 'coût estimé',
  difference: (a) => `${a} par rapport à l’estimation`,
  notices: 'Avis',
  noNotices: 'Aucun nouvel avis.',
  currency: 'Devise',
  median: 'Total médian',
  middleHalf: 'Moitié centrale',
  samples: 'Comptes consentis',
  samplesNote: 'Les noms des sociétés sont masqués',
  unknown: 'inconnu',
  verified: 'Agents vérifiés',
  verifiedNote: 'D’après les registres publics. L’argent ne change pas l’ordre.',
  tugs: 'Remorqueurs et pilotes',
  authorities: 'Autorités portuaires',
  lineup: 'File des quais',
  lineupOn: 'reçue',
  lineupOff: 'non reçue',
  owners: 'Armateurs utilisant CAELUS',
  open: 'Demandes ouvertes',
  awaiting: 'En attente de votre accord',
  noMail: 'Aucune lettre en attente.',
  confirm: 'Approuver',
  reject: 'Refuser',
  confirmed: 'approuvée',
  rejected: 'refusée',
  deleted: 'la lettre a été supprimée',
  sealed: 'la lettre est conservée chiffrée',
  address: 'Votre adresse de transfert',
  slug: 'Nom court au début de l’adresse',
  domains: 'De quels domaines faut-il lire le courrier ?',
  retain: ['Conserver les lettres d’origine', 'Chiffrées avec la clé de votre société. Sinon, elles sont supprimées dès leur lecture.'],
  consent: ['Ajouter nos coûts aux médianes', 'Votre nom est masqué. Vous pouvez l’arrêter à tout moment.'],
  save: 'Enregistrer le transfert',
  adminOnly: 'Le propriétaire ou l’administrateur de la société modifie ce réglage.',
  privacy: 'Que deviennent vos lettres ?',
  privacyNote:
    'Le domaine de l’expéditeur est d’abord vérifié. La lettre d’origine est supprimée dès sa lecture ou, si vous choisissez de la garder, chiffrée avec la seule clé de votre société. Elle n’est partagée avec aucune autre société. Les coûts n’entrent dans les médianes, sans nom, que si vous l’autorisez.',
  proof: 'Le domaine est-il à vous ?',
  proofNote: 'Ajoutez l’enregistrement ci-dessous aux réglages DNS de votre domaine, puis contrôlez-le. D’ici là, le courrier de ce domaine n’est pas lu.',
  proven: 'vérifié',
  unproven: 'enregistrement attendu',
  check: 'Contrôler l’enregistrement DNS',
  checked: (w) => `Dernier contrôle : ${w}`,
  refresh: 'Actualiser',
  done: {
    publish: 'Votre demande est publiée.',
    accept: 'Vous avez accepté l’offre. Un dossier d’escale est ouvert.',
    inbox: 'Le transfert est enregistré.',
    domain: 'J’ai regardé l’enregistrement DNS. Le résultat est à côté du domaine.',
    review: 'Votre décision est enregistrée.',
  },
  failed: (c) => `Cela n’a pas marché. Le serveur a répondu : ${c}`,
  reasons: {
    NO_ANSWER: 'Le serveur n’a pas répondu. Considérez que rien n’a été enregistré et réessayez.',
    ETA_WINDOW_INVALID: 'L’arrivée au plus tard ne peut pas précéder l’arrivée au plus tôt.',
    INVALID_ETA_FROM_UTC: 'Saisissez l’arrivée au plus tôt.',
    INVALID_ETA_TO_UTC: 'Saisissez l’arrivée au plus tard.',
    INVALID_DAYS_ALONGSIDE: 'Le séjour doit être compris entre 0 et 120 jours.',
    INVALID_UNLOCODE: 'Choisissez le port dans la liste.',
    RFQ_NOT_OPEN: 'Cette demande n’est plus ouverte.',
    RFQ_ALREADY_CLOSED: 'Cette demande est fermée.',
    INVALID_INBOX_SLUG: 'Le nom court n’accepte que des lettres, des chiffres et des tirets.',
    INBOX_SLUG_ALREADY_TAKEN: 'Ce nom court est déjà pris. Choisissez-en un autre.',
    DNS_LOOKUP_UNAVAILABLE: 'Le serveur DNS n’a pas répondu. Réessayez dans un moment.',
    EXTRACTION_ALREADY_REVIEWED: 'Cette lettre a déjà fait l’objet d’une décision.',
  },
};

export const MARKET_COPY: Record<CaelusLocale, MarketCopy> = { tr, en, el, fr };
