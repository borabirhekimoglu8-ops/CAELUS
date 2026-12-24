/** Words of the company page in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';
import type { CompanyRole } from '../../domain/company/shipFields';

export const PROFILE_KEYS = [
  'legal_name', 'short_code', 'country_iso2', 'city', 'address', 'home_port_unlocode', 'imo_company_number', 'tax_number', 'website', 'email', 'phone',
] as const;
export type ProfileKey = (typeof PROFILE_KEYS)[number];

export interface CompanyCopy {
  readonly question: string;
  readonly questionLead: string;
  readonly start: string;
  readonly startLead: string;
  readonly reading: string;
  readonly unread: string;
  readonly unreadLead: string;
  readonly signIn: string;
  readonly newAccount: string;
  readonly account: string;
  readonly name: string;
  readonly email: string;
  readonly password: string;
  readonly passwordHint: string;
  readonly enter: string;
  readonly open: string;
  readonly newCompany: string;
  readonly haveCode: string;
  readonly code: string;
  readonly join: string;
  readonly openCompany: string;
  readonly openNote: string;
  readonly back: string;
  readonly complete: string;
  readonly percent: (n: number) => string;
  readonly missing: string;
  readonly gaps: Record<'logo' | 'no_ships', string>;
  readonly certificates: (n: number) => string;
  readonly shipData: (n: number) => string;
  readonly profile: string;
  readonly profileNote: string;
  readonly profileRead: string;
  readonly fields: Record<ProfileKey, string>;
  readonly hints: Partial<Record<ProfileKey, string>>;
  readonly colour: string;
  readonly logo: string;
  readonly logoAlt: string;
  readonly save: string;
  readonly saved: string;
  readonly unknown: string;
  readonly fleet: string;
  readonly fleetNote: string;
  readonly deadweight: string;
  readonly age: string;
  readonly years: (n: string) => string;
  readonly knownFor: (k: number, n: number) => string;
  readonly flags: string;
  readonly registry: string;
  readonly types: string;
  readonly team: string;
  readonly teamNote: string;
  readonly you: string;
  readonly role: string;
  readonly roles: Record<CompanyRole, readonly [string, string]>;
  readonly ships: (names: string) => string;
  readonly noShips: string;
  readonly giveShips: string;
  readonly remove: string;
  readonly leave: string;
  readonly sure: string;
  readonly invite: string;
  readonly inviteNote: string;
  readonly note: string;
  readonly makeCode: string;
  readonly codeOnce: string;
  readonly pending: string;
  readonly until: (day: string) => string;
  readonly cancel: string;
  readonly work: string;
  readonly signedIn: string;
  readonly signOut: string;
  readonly company: string;
  readonly another: string;
  readonly errors: Readonly<Record<string, string>>;
  readonly failed: (code: string) => string;
}

const tr: CompanyCopy = {
  question: 'Filonuz ekibinizle',
  questionLead: 'Şirketinizin gemileri, ekibi ve belgeleri tek hesapta durur. Girin ya da yeni hesap açın.',
  start: 'Şirketinizi açın',
  startLead: 'Yeni bir şirket açın ya da size verilen davet koduyla katılın.',
  reading: 'Okuyorum',
  unread: 'Şirketinizi okuyamadım',
  unreadLead: 'Sunucu cevap vermedi. Biraz sonra yeniden açın.',
  signIn: 'Giriş',
  newAccount: 'Yeni hesap',
  account: 'Hesap',
  name: 'Adınız ve soyadınız',
  email: 'E-posta',
  password: 'Parola',
  passwordHint: 'En az 10 karakter',
  enter: 'Giriş yap',
  open: 'Hesabı aç',
  newCompany: 'Yeni şirket',
  haveCode: 'Davet kodu',
  code: 'Davet kodunuz',
  join: 'Katıl',
  openCompany: 'Şirketi aç',
  openNote: 'Adı yeter. Kalanını sonra profilde doldurursunuz.',
  back: 'Vazgeç',
  complete: 'Profil tamam.',
  percent: (n) => `Profilin yüzde ${n} kadarı dolu.`,
  missing: 'Eksik olanlar:',
  gaps: { logo: 'logo', no_ships: 'gemi' },
  certificates: (n) => `${n} geminin sertifikaları`,
  shipData: (n) => `${n} geminin temel bilgileri`,
  profile: 'Profil',
  profileNote: 'Boş alanlar bilinmiyor diye görünür.',
  profileRead: 'Profili şirketin sahibi ya da yöneticisi değiştirir.',
  fields: {
    legal_name: 'Şirketin resmi adı', short_code: 'Kısa kod', country_iso2: 'Ülke kodu', city: 'Şehir', address: 'Adres', home_port_unlocode: 'Ana limanın kodu',
    imo_company_number: 'IMO şirket numarası', tax_number: 'Vergi numarası', website: 'Web adresi', email: 'Şirket e-postası', phone: 'Telefon',
  },
  hints: { country_iso2: 'TR', home_port_unlocode: 'TRIST', imo_company_number: '7 hane', website: 'https://' },
  colour: 'Marka rengi',
  logo: 'Logo seçin (JPG, PNG, WebP)',
  logoAlt: 'Şirket logosu',
  save: 'Profili kaydet',
  saved: 'Kaydedildi.',
  unknown: 'bilinmiyor',
  fleet: 'Filonuz sayılarla',
  fleetNote: 'Yalnız girdiğiniz gemilerden.',
  deadweight: 'Toplam taşıma kapasitesi',
  age: 'Ortalama yaş',
  years: (n) => `${n} yıl`,
  knownFor: (k, n) => `${n} geminin ${k} tanesinde girilmiş`,
  flags: 'Bayraklar',
  registry: 'Sicil limanları',
  types: 'Gemi tipleri',
  team: 'Ekip',
  teamNote: 'Herkes yalnız işine gereken kadarını görür.',
  you: 'siz',
  role: 'Rol',
  roles: {
    owner: ['Sahip', 'Her şeyi yapar, yöneticileri seçer'],
    admin: ['Yönetici', 'Profil, ekip ve davetler. Gemi silebilir'],
    fleet_manager: ['Filo sorumlusu', 'Gemi bilgilerini ve fotoğraflarını girer'],
    viewer: ['İzleyici', 'Bakar, değiştiremez'],
  },
  ships: (names) => `Sorumlu olduğu gemiler: ${names}`,
  noShips: 'Gemi verilmedi',
  giveShips: 'Gemi ver',
  remove: 'Ekipten çıkar',
  leave: 'Şirketten ayrıl',
  sure: 'Emin misiniz? Yeniden dokunun',
  invite: 'Birini davet edin',
  inviteNote: 'Kod bir kez gösterilir ve 14 gün geçerlidir.',
  note: 'Kimin için?',
  makeCode: 'Davet kodu üret',
  codeOnce: 'Bu kodu davet ettiğiniz kişiye siz iletin. Sayfadan çıkınca bir daha görünmez.',
  pending: 'Bekleyen davetler',
  until: (d) => `${d} gününe kadar`,
  cancel: 'Daveti iptal et',
  work: 'Filonuz için hazırladıklarım',
  signedIn: 'Giriş yapan',
  signOut: 'Çıkış yap',
  company: 'Şirket',
  another: 'Başka şirket aç ya da katıl',
  errors: {
    WRONG_EMAIL_OR_PASSWORD: 'E-posta ya da parola yanlış.',
    EMAIL_ALREADY_REGISTERED: 'Bu e-postanın hesabı var. Giriş yapın.',
    VALIDATION_FAILED: 'Şu alanlara yeniden bakın:',
    INVITE_NOT_VALID: 'Davet kodu yanlış, kullanılmış ya da süresi dolmuş.',
    ALREADY_A_MEMBER: 'Zaten bu şirkettesiniz.',
    COMPANY_NEEDS_AN_OWNER: 'Şirketin en az bir sahibi kalmalı.',
    ONLY_OWNER_CAN_CHANGE_ADMINS: 'Yöneticileri yalnız şirketin sahibi değiştirir.',
    ONLY_OWNER_CAN_INVITE_ADMINS: 'Yöneticiyi yalnız şirketin sahibi davet eder.',
    ROLE_TOO_LOW: 'Rolünüz buna yetmiyor.',
    COMPANY_STORAGE_NOT_CONFIGURED: 'Şirket hesapları bu sunucuda henüz açık değil.',
    IMAGE_MUST_BE_JPEG_PNG_OR_WEBP: 'Logo JPG, PNG ya da WebP olmalı.',
    IMAGE_TOO_LARGE: 'Dosya çok büyük.',
    SHIP_NOT_IN_COMPANY: 'Bu gemi şirketinizin filosunda değil.',
    NETWORK: 'Sunucu cevap vermedi. Yeniden deneyin.',
  },
  failed: (c) => `Olmadı. Sunucunun cevabı: ${c}`,
};

const en: CompanyCopy = {
  question: 'Your fleet, with your team',
  questionLead: 'Your company’s ships, people and papers live in one account. Sign in or open a new one.',
  start: 'Open your company',
  startLead: 'Open a new company, or join one with the invitation code you were given.',
  reading: 'Reading',
  unread: 'I could not read your company',
  unreadLead: 'The server did not answer. Open the page again in a little while.',
  signIn: 'Sign in',
  newAccount: 'New account',
  account: 'Account',
  name: 'Your full name',
  email: 'Email',
  password: 'Password',
  passwordHint: 'At least 10 characters',
  enter: 'Sign in',
  open: 'Open the account',
  newCompany: 'New company',
  haveCode: 'Invitation code',
  code: 'Your invitation code',
  join: 'Join',
  openCompany: 'Open the company',
  openNote: 'The name is enough. You fill in the rest in the profile later.',
  back: 'Cancel',
  complete: 'The profile is complete.',
  percent: (n) => `The profile is ${n} percent filled in.`,
  missing: 'Missing:',
  gaps: { logo: 'logo', no_ships: 'ships' },
  certificates: (n) => (n === 1 ? 'certificates of one ship' : `certificates of ${n} ships`),
  shipData: (n) => (n === 1 ? 'key details of one ship' : `key details of ${n} ships`),
  profile: 'Profile',
  profileNote: 'Empty fields read as unknown.',
  profileRead: 'The company’s owner or administrator changes the profile.',
  fields: {
    legal_name: 'Legal name of the company', short_code: 'Short code', country_iso2: 'Country code', city: 'City', address: 'Address', home_port_unlocode: 'Code of the home port',
    imo_company_number: 'IMO company number', tax_number: 'Tax number', website: 'Web address', email: 'Company email', phone: 'Phone',
  },
  hints: { country_iso2: 'TR', home_port_unlocode: 'TRIST', imo_company_number: '7 digits', website: 'https://' },
  colour: 'Brand colour',
  logo: 'Choose a logo (JPG, PNG, WebP)',
  logoAlt: 'Company logo',
  save: 'Save the profile',
  saved: 'Saved.',
  unknown: 'unknown',
  fleet: 'Your fleet in figures',
  fleetNote: 'Only from the ships you entered.',
  deadweight: 'Total deadweight',
  age: 'Average age',
  years: (n) => `${n} years`,
  knownFor: (k, n) => `entered for ${k} of ${n} ships`,
  flags: 'Flags',
  registry: 'Ports of registry',
  types: 'Ship types',
  team: 'Team',
  teamNote: 'Everyone sees only what their work needs.',
  you: 'you',
  role: 'Role',
  roles: {
    owner: ['Owner', 'Does everything, chooses the administrators'],
    admin: ['Administrator', 'Profile, team and invitations. Can delete ships'],
    fleet_manager: ['Fleet manager', 'Enters ship details and photographs'],
    viewer: ['Viewer', 'Looks, cannot change'],
  },
  ships: (names) => `Looks after: ${names}`,
  noShips: 'No ship given',
  giveShips: 'Give ships',
  remove: 'Remove from the team',
  leave: 'Leave the company',
  sure: 'Are you sure? Press again',
  invite: 'Invite someone',
  inviteNote: 'The code is shown once and is valid for 14 days.',
  note: 'Who is it for?',
  makeCode: 'Make an invitation code',
  codeOnce: 'Pass this code on to the person yourself. Once you leave the page it is not shown again.',
  pending: 'Invitations waiting',
  until: (d) => `until ${d}`,
  cancel: 'Cancel the invitation',
  work: 'What I prepared for your fleet',
  signedIn: 'Signed in',
  signOut: 'Sign out',
  company: 'Company',
  another: 'Open or join another company',
  errors: {
    WRONG_EMAIL_OR_PASSWORD: 'The email or the password is wrong.',
    EMAIL_ALREADY_REGISTERED: 'This email has an account. Sign in instead.',
    VALIDATION_FAILED: 'Look at these fields again:',
    INVITE_NOT_VALID: 'The invitation code is wrong, used or expired.',
    ALREADY_A_MEMBER: 'You are already in this company.',
    COMPANY_NEEDS_AN_OWNER: 'The company has to keep at least one owner.',
    ONLY_OWNER_CAN_CHANGE_ADMINS: 'Only the owner changes administrators.',
    ONLY_OWNER_CAN_INVITE_ADMINS: 'Only the owner invites administrators.',
    ROLE_TOO_LOW: 'Your role does not allow this.',
    COMPANY_STORAGE_NOT_CONFIGURED: 'Company accounts are not open on this server yet.',
    IMAGE_MUST_BE_JPEG_PNG_OR_WEBP: 'The logo has to be JPG, PNG or WebP.',
    IMAGE_TOO_LARGE: 'The file is too large.',
    SHIP_NOT_IN_COMPANY: 'That ship is not in your company’s fleet.',
    NETWORK: 'The server did not answer. Try again.',
  },
  failed: (c) => `That did not work. The server answered: ${c}`,
};

const el: CompanyCopy = {
  question: 'Ο στόλος σας, μαζί με την ομάδα σας',
  questionLead: 'Τα πλοία, οι άνθρωποι και τα έγγραφα της εταιρείας σας βρίσκονται σε έναν λογαριασμό. Συνδεθείτε ή ανοίξτε νέο.',
  start: 'Ανοίξτε την εταιρεία σας',
  startLead: 'Ανοίξτε νέα εταιρεία ή μπείτε σε μία με τον κωδικό πρόσκλησης που σας έδωσαν.',
  reading: 'Διαβάζω',
  unread: 'Δεν μπόρεσα να διαβάσω την εταιρεία σας',
  unreadLead: 'Ο διακομιστής δεν απάντησε. Ανοίξτε ξανά τη σελίδα σε λίγο.',
  signIn: 'Σύνδεση',
  newAccount: 'Νέος λογαριασμός',
  account: 'Λογαριασμός',
  name: 'Ονοματεπώνυμο',
  email: 'Email',
  password: 'Κωδικός πρόσβασης',
  passwordHint: 'Τουλάχιστον 10 χαρακτήρες',
  enter: 'Σύνδεση',
  open: 'Άνοιγμα λογαριασμού',
  newCompany: 'Νέα εταιρεία',
  haveCode: 'Κωδικός πρόσκλησης',
  code: 'Ο κωδικός πρόσκλησής σας',
  join: 'Συμμετοχή',
  openCompany: 'Άνοιγμα της εταιρείας',
  openNote: 'Αρκεί το όνομα. Τα υπόλοιπα τα συμπληρώνετε αργότερα στο προφίλ.',
  back: 'Άκυρο',
  complete: 'Το προφίλ είναι πλήρες.',
  percent: (n) => `Το προφίλ είναι συμπληρωμένο κατά ${n} τοις εκατό.`,
  missing: 'Λείπουν:',
  gaps: { logo: 'λογότυπο', no_ships: 'πλοία' },
  certificates: (n) => (n === 1 ? 'πιστοποιητικά ενός πλοίου' : `πιστοποιητικά ${n} πλοίων`),
  shipData: (n) => (n === 1 ? 'βασικά στοιχεία ενός πλοίου' : `βασικά στοιχεία ${n} πλοίων`),
  profile: 'Προφίλ',
  profileNote: 'Τα κενά πεδία εμφανίζονται ως άγνωστα.',
  profileRead: 'Το προφίλ το αλλάζει ο ιδιοκτήτης ή ο διαχειριστής της εταιρείας.',
  fields: {
    legal_name: 'Επίσημη επωνυμία', short_code: 'Σύντομος κωδικός', country_iso2: 'Κωδικός χώρας', city: 'Πόλη', address: 'Διεύθυνση', home_port_unlocode: 'Κωδικός λιμένα έδρας',
    imo_company_number: 'Αριθμός εταιρείας IMO', tax_number: 'ΑΦΜ', website: 'Ιστοσελίδα', email: 'Email εταιρείας', phone: 'Τηλέφωνο',
  },
  hints: { country_iso2: 'GR', home_port_unlocode: 'GRPIR', imo_company_number: '7 ψηφία', website: 'https://' },
  colour: 'Χρώμα της εταιρείας',
  logo: 'Επιλέξτε λογότυπο (JPG, PNG, WebP)',
  logoAlt: 'Λογότυπο εταιρείας',
  save: 'Αποθήκευση του προφίλ',
  saved: 'Αποθηκεύτηκε.',
  unknown: 'άγνωστο',
  fleet: 'Ο στόλος σας σε αριθμούς',
  fleetNote: 'Μόνο από τα πλοία που καταχωρίσατε.',
  deadweight: 'Συνολικό νεκρό βάρος',
  age: 'Μέση ηλικία',
  years: (n) => `${n} έτη`,
  knownFor: (k, n) => `καταχωρίστηκε για ${k} από ${n} πλοία`,
  flags: 'Σημαίες',
  registry: 'Λιμάνια νηολόγησης',
  types: 'Τύποι πλοίων',
  team: 'Ομάδα',
  teamNote: 'Ο καθένας βλέπει μόνο όσα χρειάζεται η δουλειά του.',
  you: 'εσείς',
  role: 'Ρόλος',
  roles: {
    owner: ['Ιδιοκτήτης', 'Κάνει τα πάντα, επιλέγει τους διαχειριστές'],
    admin: ['Διαχειριστής', 'Προφίλ, ομάδα και προσκλήσεις. Μπορεί να διαγράψει πλοία'],
    fleet_manager: ['Υπεύθυνος στόλου', 'Καταχωρίζει στοιχεία και φωτογραφίες πλοίων'],
    viewer: ['Θεατής', 'Βλέπει, δεν αλλάζει'],
  },
  ships: (names) => `Υπεύθυνος για: ${names}`,
  noShips: 'Δεν έχει δοθεί πλοίο',
  giveShips: 'Ανάθεση πλοίων',
  remove: 'Αφαίρεση από την ομάδα',
  leave: 'Αποχώρηση από την εταιρεία',
  sure: 'Είστε βέβαιοι; Πατήστε ξανά',
  invite: 'Προσκαλέστε κάποιον',
  inviteNote: 'Ο κωδικός εμφανίζεται μία φορά και ισχύει 14 ημέρες.',
  note: 'Για ποιον είναι;',
  makeCode: 'Δημιουργία κωδικού πρόσκλησης',
  codeOnce: 'Δώστε εσείς αυτόν τον κωδικό στο άτομο. Μόλις φύγετε από τη σελίδα δεν εμφανίζεται ξανά.',
  pending: 'Προσκλήσεις σε αναμονή',
  until: (d) => `έως ${d}`,
  cancel: 'Ακύρωση της πρόσκλησης',
  work: 'Όσα ετοίμασα για τον στόλο σας',
  signedIn: 'Συνδεδεμένος λογαριασμός',
  signOut: 'Αποσύνδεση',
  company: 'Εταιρεία',
  another: 'Άνοιγμα ή συμμετοχή σε άλλη εταιρεία',
  errors: {
    WRONG_EMAIL_OR_PASSWORD: 'Το email ή ο κωδικός είναι λάθος.',
    EMAIL_ALREADY_REGISTERED: 'Αυτό το email έχει ήδη λογαριασμό. Συνδεθείτε.',
    VALIDATION_FAILED: 'Δείτε ξανά αυτά τα πεδία:',
    INVITE_NOT_VALID: 'Ο κωδικός πρόσκλησης είναι λάθος, χρησιμοποιημένος ή έληξε.',
    ALREADY_A_MEMBER: 'Είστε ήδη σε αυτή την εταιρεία.',
    COMPANY_NEEDS_AN_OWNER: 'Η εταιρεία πρέπει να έχει τουλάχιστον έναν ιδιοκτήτη.',
    ONLY_OWNER_CAN_CHANGE_ADMINS: 'Μόνο ο ιδιοκτήτης αλλάζει τους διαχειριστές.',
    ONLY_OWNER_CAN_INVITE_ADMINS: 'Μόνο ο ιδιοκτήτης προσκαλεί διαχειριστές.',
    ROLE_TOO_LOW: 'Ο ρόλος σας δεν το επιτρέπει.',
    COMPANY_STORAGE_NOT_CONFIGURED: 'Οι εταιρικοί λογαριασμοί δεν έχουν ανοίξει ακόμη σε αυτόν τον διακομιστή.',
    IMAGE_MUST_BE_JPEG_PNG_OR_WEBP: 'Το λογότυπο πρέπει να είναι JPG, PNG ή WebP.',
    IMAGE_TOO_LARGE: 'Το αρχείο είναι πολύ μεγάλο.',
    SHIP_NOT_IN_COMPANY: 'Αυτό το πλοίο δεν ανήκει στον στόλο της εταιρείας σας.',
    NETWORK: 'Ο διακομιστής δεν απάντησε. Δοκιμάστε ξανά.',
  },
  failed: (c) => `Δεν έγινε. Ο διακομιστής απάντησε: ${c}`,
};

const fr: CompanyCopy = {
  question: 'Votre flotte, avec votre équipe',
  questionLead: 'Les navires, l’équipe et les documents de votre société tiennent dans un seul compte. Connectez-vous ou ouvrez-en un.',
  start: 'Ouvrez votre société',
  startLead: 'Ouvrez une nouvelle société, ou rejoignez-en une avec le code d’invitation reçu.',
  reading: 'Je lis',
  unread: 'Je n’ai pas pu lire votre société',
  unreadLead: 'Le serveur n’a pas répondu. Rouvrez la page dans un moment.',
  signIn: 'Connexion',
  newAccount: 'Nouveau compte',
  account: 'Compte',
  name: 'Vos nom et prénom',
  email: 'E-mail',
  password: 'Mot de passe',
  passwordHint: 'Au moins 10 caractères',
  enter: 'Se connecter',
  open: 'Ouvrir le compte',
  newCompany: 'Nouvelle société',
  haveCode: 'Code d’invitation',
  code: 'Votre code d’invitation',
  join: 'Rejoindre',
  openCompany: 'Ouvrir la société',
  openNote: 'Le nom suffit. Vous compléterez le reste plus tard dans le profil.',
  back: 'Annuler',
  complete: 'Le profil est complet.',
  percent: (n) => `Le profil est rempli à ${n} pour cent.`,
  missing: 'Il manque :',
  gaps: { logo: 'logo', no_ships: 'navires' },
  certificates: (n) => (n === 1 ? 'certificats d’un navire' : `certificats de ${n} navires`),
  shipData: (n) => (n === 1 ? 'données de base d’un navire' : `données de base de ${n} navires`),
  profile: 'Profil',
  profileNote: 'Les champs vides s’affichent comme inconnus.',
  profileRead: 'Le propriétaire ou l’administrateur de la société modifie le profil.',
  fields: {
    legal_name: 'Raison sociale', short_code: 'Code court', country_iso2: 'Code du pays', city: 'Ville', address: 'Adresse', home_port_unlocode: 'Code du port d’attache',
    imo_company_number: 'Numéro de société OMI', tax_number: 'Numéro fiscal', website: 'Site web', email: 'E-mail de la société', phone: 'Téléphone',
  },
  hints: { country_iso2: 'FR', home_port_unlocode: 'FRMRS', imo_company_number: '7 chiffres', website: 'https://' },
  colour: 'Couleur de la société',
  logo: 'Choisir un logo (JPG, PNG, WebP)',
  logoAlt: 'Logo de la société',
  save: 'Enregistrer le profil',
  saved: 'Enregistré.',
  unknown: 'inconnu',
  fleet: 'Votre flotte en chiffres',
  fleetNote: 'Uniquement d’après les navires saisis.',
  deadweight: 'Port en lourd total',
  age: 'Âge moyen',
  years: (n) => `${n} ans`,
  knownFor: (k, n) => `saisi pour ${k} navires sur ${n}`,
  flags: 'Pavillons',
  registry: 'Ports d’immatriculation',
  types: 'Types de navires',
  team: 'Équipe',
  teamNote: 'Chacun ne voit que ce dont son travail a besoin.',
  you: 'vous',
  role: 'Rôle',
  roles: {
    owner: ['Propriétaire', 'Fait tout, choisit les administrateurs'],
    admin: ['Administrateur', 'Profil, équipe et invitations. Peut supprimer des navires'],
    fleet_manager: ['Gestionnaire de flotte', 'Saisit les données et les photos des navires'],
    viewer: ['Lecteur', 'Regarde, ne modifie pas'],
  },
  ships: (names) => `Responsable de : ${names}`,
  noShips: 'Aucun navire confié',
  giveShips: 'Confier des navires',
  remove: 'Retirer de l’équipe',
  leave: 'Quitter la société',
  sure: 'Êtes-vous sûr ? Appuyez encore',
  invite: 'Inviter quelqu’un',
  inviteNote: 'Le code s’affiche une seule fois et vaut 14 jours.',
  note: 'Pour qui ?',
  makeCode: 'Créer un code d’invitation',
  codeOnce: 'Transmettez vous-même ce code à la personne. Une fois la page quittée, il ne s’affiche plus.',
  pending: 'Invitations en attente',
  until: (d) => `jusqu’au ${d}`,
  cancel: 'Annuler l’invitation',
  work: 'Ce que j’ai préparé pour votre flotte',
  signedIn: 'Connecté',
  signOut: 'Se déconnecter',
  company: 'Société',
  another: 'Ouvrir ou rejoindre une autre société',
  errors: {
    WRONG_EMAIL_OR_PASSWORD: 'L’e-mail ou le mot de passe est faux.',
    EMAIL_ALREADY_REGISTERED: 'Cet e-mail a déjà un compte. Connectez-vous.',
    VALIDATION_FAILED: 'Revoyez ces champs :',
    INVITE_NOT_VALID: 'Le code d’invitation est faux, déjà utilisé ou expiré.',
    ALREADY_A_MEMBER: 'Vous êtes déjà dans cette société.',
    COMPANY_NEEDS_AN_OWNER: 'La société doit garder au moins un propriétaire.',
    ONLY_OWNER_CAN_CHANGE_ADMINS: 'Seul le propriétaire change les administrateurs.',
    ONLY_OWNER_CAN_INVITE_ADMINS: 'Seul le propriétaire invite des administrateurs.',
    ROLE_TOO_LOW: 'Votre rôle ne le permet pas.',
    COMPANY_STORAGE_NOT_CONFIGURED: 'Les comptes société ne sont pas encore ouverts sur ce serveur.',
    IMAGE_MUST_BE_JPEG_PNG_OR_WEBP: 'Le logo doit être en JPG, PNG ou WebP.',
    IMAGE_TOO_LARGE: 'Le fichier est trop lourd.',
    SHIP_NOT_IN_COMPANY: 'Ce navire n’est pas dans la flotte de votre société.',
    NETWORK: 'Le serveur n’a pas répondu. Réessayez.',
  },
  failed: (c) => `Cela n’a pas marché. Le serveur a répondu : ${c}`,
};

export const COMPANY_COPY: Record<CaelusLocale, CompanyCopy> = { tr, en, el, fr };
