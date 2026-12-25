/** Words of the crew page in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';

export interface CrewCopy {
  readonly locale: string;
  readonly rested: string;
  readonly tired: string;
  readonly expired: (n: number) => string;
  readonly lead: (week: number, worst: number) => string;
  readonly week: string;
  readonly weekNote: string;
  readonly patterns: string;
  /** In the order of REST_TEMPLATES. */
  readonly pattern: Record<'on4off8' | 'on6off6' | 'on12off12' | 'day8' | 'long15', string>;
  readonly picture: (work: number, rest: number) => string;
  readonly range: string;
  readonly day: string;
  readonly everyDay: string;
  readonly from: string;
  readonly to: string;
  readonly makeWatch: string;
  readonly makeRest: string;
  readonly repeats: string;
  readonly rules: string;
  readonly rulesNote: string;
  readonly weekRest: string;
  readonly worst: string;
  readonly longest: string;
  readonly weekWork: string;
  readonly atLeast: (h: number) => string;
  readonly atMost: (h: number) => string;
  readonly hours: (h: number) => string;
  readonly byDay: string;
  readonly dayLine: (rest: number, periods: number) => string;
  readonly fine: string;
  readonly broken: string;
  readonly how: string;
  readonly papers: string;
  readonly papersNote: string;
  readonly noPosts: string;
  readonly add: string;
  readonly remove: string;
  readonly nearest: (paper: string, days: number) => string;
  readonly missing: (n: number) => string;
  readonly left: (days: number) => string;
  readonly past: (days: number) => string;
  readonly expiry: string;
  readonly issued: string;
  readonly capped: (date: string) => string;
  readonly seaTime: string;
  readonly total: string;
  readonly inRank: string;
  readonly unknownDays: string;
  readonly met: (next: string) => string;
  readonly short: (next: string, days: number) => string;
  readonly needs: (days: number, reduced: boolean) => string;
  readonly counts: { readonly expired: string; readonly d30: string; readonly d60: string; readonly d90: string; readonly valid: string; readonly missing: string };
}

export const CREW_COPY: Record<CaelusLocale, CrewCopy> = {
  tr: {
    locale: 'tr-TR',
    rested: 'Herkes yeterince dinleniyor',
    tired: 'Bu düzen kurala uymuyor',
    expired: (n) => `${n} mürettebat belgesinin süresi doldu`,
    lead: (w, d) => `Haftada ${w} saat dinlenme, sınır 77. En kötü 24 saatte ${d} saat, sınır 10.`,
    week: 'Bir haftanın nöbetleri',
    weekNote: 'Saatlere dokunun ya da parmağınızı yana sürükleyin. Açık yerler nöbet, koyu yerler dinlenme.',
    patterns: 'Hazır düzenler',
    pattern: { on4off8: '4 / 8', on6off6: '6 / 6', on12off12: '12 / 12', day8: 'Gündüz', long15: '15 saat' },
    picture: (w, r) => `Haftalık çizelge: ${w} saat nöbet, ${r} saat dinlenme`,
    range: 'Saat yazarak değiştirin',
    day: 'Gün',
    everyDay: 'Her gün',
    from: 'Başlangıç',
    to: 'Bitiş',
    makeWatch: 'Nöbet yap',
    makeRest: 'Dinlenme yap',
    repeats: 'Düzen her hafta tekrar eder',
    rules: 'Dinlenme kuralları',
    rulesNote: 'STCW Kodu A-VIII/1. Bayrak devletinin tanıdığı istisnalar bu hesapta yoktur.',
    weekRest: 'Haftalık dinlenme',
    worst: 'En kötü 24 saatte dinlenme',
    longest: 'En uzun aralıksız çalışma',
    weekWork: 'Haftalık çalışma',
    atLeast: (h) => `En az ${h} saat olmalı`,
    atMost: (h) => `En çok ${h} saat olabilir`,
    hours: (h) => `${h} saat`,
    byDay: 'Günlere göre',
    dayLine: (r, p) => `${r} saat dinlenme, ${p} parça`,
    fine: 'Uygun',
    broken: 'Kurala uymuyor',
    how: 'Nasıl hesaplandı',
    papers: 'Belgeler ve deniz hizmeti',
    papersNote: 'Kişi adı yazılmaz, yalnız görev. Kayıt bu cihazda durur.',
    noPosts: 'Henüz görev eklenmedi. Bir görev seçin, gereken belgeleri açılsın.',
    add: 'Görev ekleyin',
    remove: 'Bu görevi çıkar',
    nearest: (p, d) => `En yakın bitiş: ${p}, ${d} gün`,
    missing: (n) => `${n} belgenin tarihi yazılmadı`,
    left: (d) => (d === 0 ? 'Bugün bitiyor' : `${d} gün kaldı`),
    past: (d) => `${d} gün önce bitti`,
    expiry: 'Bitiş günü',
    issued: 'Verildiği gün',
    capped: (d) => `Sağlık raporu en çok iki yıl geçerlidir, bitişi ${d} sayıldı.`,
    seaTime: 'Deniz hizmeti',
    total: 'Toplam deniz günü',
    inRank: 'Bu görevde deniz günü',
    unknownDays: 'Gün sayısını yazınca bir üst yeterliğe ne kaldığı görünür.',
    met: (n) => `${n} için hizmet süresi yeterli`,
    short: (n, d) => `${n} için ${d} gün eksik`,
    needs: (d, r) => `Gereken toplam ${d} gün${r ? ', görevde 12 ay dolduğu için indirilmiş süre' : ''}. Bir ay 30 gün sayılır.`,
    counts: { expired: 'Süresi dolan', d30: '30 gün içinde biten', d60: '60 gün içinde biten', d90: '90 gün içinde biten', valid: 'Geçerli', missing: 'Tarihi yazılmayan' },
  },
  en: {
    locale: 'en-GB',
    rested: 'Everyone gets enough rest',
    tired: 'This pattern breaks the rules',
    expired: (n) => (n === 1 ? 'One crew document has expired' : `${n} crew documents have expired`),
    lead: (w, d) => `${w} hours of rest a week, the limit is 77. ${d} hours in the worst 24, the limit is 10.`,
    week: 'The watches of a week',
    weekNote: 'Touch the hours or draw your finger sideways. Light is watch, dark is rest.',
    patterns: 'Ready patterns',
    pattern: { on4off8: '4 / 8', on6off6: '6 / 6', on12off12: '12 / 12', day8: 'Day work', long15: '15 hours' },
    picture: (w, r) => `Chart of the week: ${w} hours on watch, ${r} hours of rest`,
    range: 'Or write the hours',
    day: 'Day',
    everyDay: 'Every day',
    from: 'From',
    to: 'To',
    makeWatch: 'Make it watch',
    makeRest: 'Make it rest',
    repeats: 'The pattern repeats every week',
    rules: 'Rest rules',
    rulesNote: 'STCW Code A-VIII/1. Exceptions allowed by a flag state are not part of this.',
    weekRest: 'Rest in the week',
    worst: 'Rest in the worst 24 hours',
    longest: 'Longest work without a break',
    weekWork: 'Work in the week',
    atLeast: (h) => `At least ${h} hours`,
    atMost: (h) => `At most ${h} hours`,
    hours: (h) => `${h} hours`,
    byDay: 'Day by day',
    dayLine: (r, p) => `${r} hours of rest in ${p} ${p === 1 ? 'part' : 'parts'}`,
    fine: 'Fine',
    broken: 'Breaks a rule',
    how: 'How it is worked out',
    papers: 'Documents and sea service',
    papersNote: 'No names, only posts. The record stays on this device.',
    noPosts: 'No posts yet. Choose one to open the documents it needs.',
    add: 'Add a post',
    remove: 'Remove this post',
    nearest: (p, d) => `Next to expire: ${p}, ${d} days`,
    missing: (n) => `${n} ${n === 1 ? 'document has' : 'documents have'} no date yet`,
    left: (d) => (d === 0 ? 'Expires today' : `${d} days left`),
    past: (d) => `Expired ${d} days ago`,
    expiry: 'Expiry date',
    issued: 'Issue date',
    capped: (d) => `A medical certificate lasts two years at most, so it is counted until ${d}.`,
    seaTime: 'Sea service',
    total: 'Days at sea in all',
    inRank: 'Days at sea in this post',
    unknownDays: 'Write the days to see what is left for the next certificate.',
    met: (n) => `Service is enough for: ${n}`,
    short: (n, d) => `${d} days short for: ${n}`,
    needs: (d, r) => `${d} days are needed in all${r ? ', the reduced time after 12 months in the post' : ''}. A month counts as 30 days.`,
    counts: { expired: 'Expired', d30: 'Within 30 days', d60: 'Within 60 days', d90: 'Within 90 days', valid: 'Valid', missing: 'No date yet' },
  },
  el: {
    locale: 'el-GR',
    rested: 'Όλοι ξεκουράζονται αρκετά',
    tired: 'Αυτό το πρόγραμμα παραβαίνει τους κανόνες',
    expired: (n) => (n === 1 ? 'Ένα έγγραφο πληρώματος έληξε' : `${n} έγγραφα πληρώματος έληξαν`),
    lead: (w, d) => `${w} ώρες ανάπαυσης την εβδομάδα, όριο 77. ${d} ώρες στο χειρότερο 24ωρο, όριο 10.`,
    week: 'Οι βάρδιες μιας εβδομάδας',
    weekNote: 'Αγγίξτε τις ώρες ή σύρετε το δάχτυλο στο πλάι. Ανοιχτό είναι βάρδια, σκούρο ανάπαυση.',
    patterns: 'Έτοιμα προγράμματα',
    pattern: { on4off8: '4 / 8', on6off6: '6 / 6', on12off12: '12 / 12', day8: 'Ημέρα', long15: '15 ώρες' },
    picture: (w, r) => `Εβδομαδιαίος πίνακας: ${w} ώρες βάρδια, ${r} ώρες ανάπαυση`,
    range: 'Ή γράψτε τις ώρες',
    day: 'Ημέρα',
    everyDay: 'Κάθε μέρα',
    from: 'Από',
    to: 'Έως',
    makeWatch: 'Βάρδια',
    makeRest: 'Ανάπαυση',
    repeats: 'Το πρόγραμμα επαναλαμβάνεται κάθε εβδομάδα',
    rules: 'Κανόνες ανάπαυσης',
    rulesNote: 'Κώδικας STCW A-VIII/1. Οι εξαιρέσεις του κράτους σημαίας δεν περιλαμβάνονται.',
    weekRest: 'Ανάπαυση την εβδομάδα',
    worst: 'Ανάπαυση στο χειρότερο 24ωρο',
    longest: 'Μεγαλύτερη συνεχής εργασία',
    weekWork: 'Εργασία την εβδομάδα',
    atLeast: (h) => `Τουλάχιστον ${h} ώρες`,
    atMost: (h) => `Το πολύ ${h} ώρες`,
    hours: (h) => `${h} ώρες`,
    byDay: 'Ανά ημέρα',
    dayLine: (r, p) => `${r} ώρες ανάπαυσης σε ${p} ${p === 1 ? 'μέρος' : 'μέρη'}`,
    fine: 'Εντάξει',
    broken: 'Παραβαίνει κανόνα',
    how: 'Πώς υπολογίστηκε',
    papers: 'Έγγραφα και θαλάσσια υπηρεσία',
    papersNote: 'Χωρίς ονόματα, μόνο θέσεις. Η καταγραφή μένει σε αυτή τη συσκευή.',
    noPosts: 'Δεν υπάρχει θέση ακόμα. Επιλέξτε μία για να ανοίξουν τα έγγραφά της.',
    add: 'Προσθέστε θέση',
    remove: 'Αφαίρεση θέσης',
    nearest: (p, d) => `Επόμενη λήξη: ${p}, ${d} ημέρες`,
    missing: (n) => `Χωρίς ημερομηνία: ${n}`,
    left: (d) => (d === 0 ? 'Λήγει σήμερα' : `Απομένουν ${d} ημέρες`),
    past: (d) => `Έληξε πριν από ${d} ημέρες`,
    expiry: 'Ημερομηνία λήξης',
    issued: 'Ημερομηνία έκδοσης',
    capped: (d) => `Το ιατρικό πιστοποιητικό ισχύει το πολύ δύο χρόνια, άρα υπολογίζεται έως ${d}.`,
    seaTime: 'Θαλάσσια υπηρεσία',
    total: 'Συνολικές ημέρες στη θάλασσα',
    inRank: 'Ημέρες στη θάλασσα σε αυτή τη θέση',
    unknownDays: 'Γράψτε τις ημέρες για να δείτε τι απομένει για το επόμενο δίπλωμα.',
    met: (n) => `Η υπηρεσία αρκεί για: ${n}`,
    short: (n, d) => `Λείπουν ${d} ημέρες για: ${n}`,
    needs: (d, r) => `Απαιτούνται συνολικά ${d} ημέρες${r ? ', μειωμένος χρόνος μετά από 12 μήνες στη θέση' : ''}. Ο μήνας μετρά 30 ημέρες.`,
    counts: { expired: 'Έληξαν', d30: 'Εντός 30 ημερών', d60: 'Εντός 60 ημερών', d90: 'Εντός 90 ημερών', valid: 'Σε ισχύ', missing: 'Χωρίς ημερομηνία' },
  },
  fr: {
    locale: 'fr-FR',
    rested: 'Tout le monde se repose assez',
    tired: 'Ce rythme enfreint les règles',
    expired: (n) => (n === 1 ? 'Un document d’équipage a expiré' : `${n} documents d’équipage ont expiré`),
    lead: (w, d) => `${w} heures de repos par semaine, minimum 77. ${d} heures dans les pires 24 heures, minimum 10.`,
    week: 'Les quarts d’une semaine',
    weekNote: 'Touchez les heures ou glissez le doigt sur le côté. Clair : quart, sombre : repos.',
    patterns: 'Rythmes prêts',
    pattern: { on4off8: '4 / 8', on6off6: '6 / 6', on12off12: '12 / 12', day8: 'Journée', long15: '15 heures' },
    picture: (w, r) => `Tableau de la semaine : ${w} heures de quart, ${r} heures de repos`,
    range: 'Ou écrivez les heures',
    day: 'Jour',
    everyDay: 'Tous les jours',
    from: 'De',
    to: 'À',
    makeWatch: 'Mettre en quart',
    makeRest: 'Mettre en repos',
    repeats: 'Le rythme se répète chaque semaine',
    rules: 'Règles de repos',
    rulesNote: 'Code STCW A-VIII/1. Les dérogations de l’État du pavillon ne sont pas comprises.',
    weekRest: 'Repos dans la semaine',
    worst: 'Repos dans les pires 24 heures',
    longest: 'Plus long travail sans pause',
    weekWork: 'Travail dans la semaine',
    atLeast: (h) => `Au moins ${h} heures`,
    atMost: (h) => `Au plus ${h} heures`,
    hours: (h) => `${h} heures`,
    byDay: 'Jour par jour',
    dayLine: (r, p) => `${r} heures de repos en ${p} ${p === 1 ? 'partie' : 'parties'}`,
    fine: 'Conforme',
    broken: 'Enfreint une règle',
    how: 'Comment c’est calculé',
    papers: 'Documents et temps de mer',
    papersNote: 'Aucun nom, seulement les postes. L’enregistrement reste sur cet appareil.',
    noPosts: 'Aucun poste pour l’instant. Choisissez-en un pour ouvrir ses documents.',
    add: 'Ajouter un poste',
    remove: 'Retirer ce poste',
    nearest: (p, d) => `Prochaine échéance : ${p}, ${d} jours`,
    missing: (n) => `Sans date : ${n}`,
    left: (d) => (d === 0 ? 'Expire aujourd’hui' : `${d} jours restants`),
    past: (d) => `Expiré depuis ${d} jours`,
    expiry: 'Date d’échéance',
    issued: 'Date d’émission',
    capped: (d) => `Un certificat médical vaut deux ans au plus : il est compté jusqu’au ${d}.`,
    seaTime: 'Temps de mer',
    total: 'Jours de mer au total',
    inRank: 'Jours de mer à ce poste',
    unknownDays: 'Écrivez les jours pour voir ce qui manque pour le brevet suivant.',
    met: (n) => `Temps de mer suffisant pour : ${n}`,
    short: (n, d) => `Il manque ${d} jours pour : ${n}`,
    needs: (d, r) => `${d} jours requis au total${r ? ', durée réduite après 12 mois à ce poste' : ''}. Un mois compte 30 jours.`,
    counts: { expired: 'Expirés', d30: 'Sous 30 jours', d60: 'Sous 60 jours', d90: 'Sous 90 jours', valid: 'Valides', missing: 'Sans date' },
  },
};
