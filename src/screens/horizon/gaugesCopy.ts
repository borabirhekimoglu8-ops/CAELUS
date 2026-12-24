/** The fifty gauges as the questions they answer, in the app's first four languages; the others show English until translated. */
import type { CaelusLocale } from '../../i18n';

/** Ten modules to a reader, in the order of their codes: M01 to M10 are the passenger's, and so on. */
export const GAUGE_READERS = ['passenger', 'captain', 'finance', 'port', 'team'] as const;
export type GaugeReader = (typeof GAUGE_READERS)[number];

export interface GaugesCopy {
  readonly readers: Record<GaugeReader, string>;
  readonly titles: Record<GaugeReader, string>;
  /** Ten questions to a reader, for the modules in the order of their codes. */
  readonly questions: Record<GaugeReader, readonly string[]>;
  readonly allReady: string;
  readonly waiting: (waiting: number, all: number) => string;
  readonly choose: string;
  readonly why: string;
  readonly critical: string;
}

const tr: GaugesCopy = {
  readers: { passenger: 'Yolcu', captain: 'Kaptan', finance: 'Finans', port: 'Liman ve acente', team: 'Ekip' },
  titles: { passenger: 'Yolcu ne hisseder?', captain: 'Gemi güvende mi?', finance: 'Para nereye gidiyor?', port: 'Liman ne bekliyor?', team: 'Ekip aynı sayfada mı?' },
  questions: {
    passenger: ['Yolcular rahat eder mi?', 'Aileler ve yaşlılar için uygun mu?', 'Bilet mil başına ne ediyor?', 'Yolculuk hangi ışıkta geçecek?', 'Limanda yürüyüş ne kadar sürer?', '30 kişilik gruba ne teklif edelim?', 'Koltuklar ne zaman doluyor?', 'İptaller geliri ne kadar düşürür?', 'Bagaj ve araç ne sürede yüklenir?', 'Sezon ne zaman açılıp kapanıyor?'],
    captain: ['Mürettebat yeterince dinlendi mi?', 'Bu rüzgârda yanaşmak zor mu?', 'Görüş düşerse hangi hız güvenli?', 'Yakıtı ne zaman almalı?', 'Bu limanda neyi unutmamalı?', 'Acil durumda kimi arayacağım?', 'Hava bozarsa hangi hız?', 'Bu yıl klasa ne harcanacak?', 'Gece karina altı su yeter mi?', 'Liman evrakı tamam mı?'],
    finance: ['Kredi ödenir mi?', 'Ortaklara ne düşer?', 'İlk 90 gün ne kadar nakit ister?', 'Kiralamak mı, almak mı?', 'Yatırımcıya tek sayfa', 'Yakıt ya da kur yüzde 15 artarsa?', 'Yeni hat açmak kaça mal olur?', 'Filo ne zaman büyümeli?', 'Sigorta ne tutar?', 'Yıl sonu hedefi tutar mı?'],
    port: ['Limanla neyi paylaşıyorum?', 'Acentem iyi çalışıyor mu?', 'Pasaport kuyruğu uzar mı?', 'Karşı ülkede tatil mi?', 'Hangi liman daha ucuz?', 'Etkinlik kalabalık getirir mi?', 'Belediyeye ne anlatmalı?', 'Acente sözleşmesi ne zaman bitiyor?', 'Tarifeyi dört dilde ver', 'Limanda su yeter mi?'],
    team: ['Hangi senaryo açık?', 'Bu kararı neden vermiştik?', 'Sabah özetinde ne var?', 'Güverteden sesli not', 'Dün plan tuttu mu?', 'Beş satırlık özet', 'Hangi rolle bakıyorum?', 'Planı kilitle', 'Nasıl başlarım?', 'Her şey yolunda mı?'],
  },
  allReady: 'Hepsinin cevabı hazır.',
  waiting: (n, all) => `${all} sorunun ${n} tanesi veri bekliyor.`,
  choose: 'Rota ve gemi seç',
  why: 'Neden?',
  critical: 'dikkat',
};

const en: GaugesCopy = {
  readers: { passenger: 'Passenger', captain: 'Captain', finance: 'Finance', port: 'Port and agent', team: 'Team' },
  titles: { passenger: 'What will passengers feel?', captain: 'Is the ship safe?', finance: 'Where does the money go?', port: 'What does the port expect?', team: 'Is the team on one page?' },
  questions: {
    passenger: ['Will passengers be comfortable?', 'Is it right for families and the elderly?', 'What does a ticket earn per mile?', 'In what light will the voyage be?', 'How long is the walk in port?', 'What to offer a group of 30?', 'When do the seats fill?', 'How much do cancellations cost?', 'How long does loading take?', 'When does the season open and close?'],
    captain: ['Has the crew rested enough?', 'Is berthing hard in this wind?', 'What speed is safe in poor visibility?', 'When to take on fuel?', 'What not to forget in this port?', 'Whom do I call in an emergency?', 'What speed if the weather turns?', 'What will class cost this year?', 'Is there water enough under the keel at night?', 'Are the port papers complete?'],
    finance: ['Can the loan be repaid?', 'What do the partners get?', 'How much cash do the first 90 days need?', 'Charter or buy?', 'One page for the investor', 'What if fuel or currency rises 15 per cent?', 'What does a new route cost?', 'When should the fleet grow?', 'What does insurance cost?', 'Will the year-end target hold?'],
    port: ['What am I sharing with the port?', 'Is my agent doing well?', 'Will the passport queue grow?', 'Is it a holiday over there?', 'Which port is cheaper?', 'Will an event bring crowds?', 'What to tell the municipality?', 'When does the agency contract end?', 'The timetable in four languages', 'Is there water enough in port?'],
    team: ['Which scenario is open?', 'Why did we decide this?', 'What is in the morning summary?', 'A spoken note from the deck', 'Did yesterday’s plan hold?', 'A summary in five lines', 'In which role am I looking?', 'Lock the plan', 'How do I start?', 'Is everything in order?'],
  },
  allReady: 'All of them have an answer.',
  waiting: (n, all) => (n === 1 ? `1 of ${all} questions waits for data.` : `${n} of ${all} questions wait for data.`),
  choose: 'Choose route and ship',
  why: 'Why?',
  critical: 'attention',
};

const el: GaugesCopy = {
  readers: { passenger: 'Επιβάτης', captain: 'Πλοίαρχος', finance: 'Οικονομικά', port: 'Λιμάνι και πράκτορας', team: 'Ομάδα' },
  titles: { passenger: 'Τι θα νιώσει ο επιβάτης;', captain: 'Είναι ασφαλές το πλοίο;', finance: 'Πού πάνε τα χρήματα;', port: 'Τι περιμένει το λιμάνι;', team: 'Είναι η ομάδα στην ίδια σελίδα;' },
  questions: {
    passenger: ['Θα είναι άνετα οι επιβάτες;', 'Κατάλληλο για οικογένειες και ηλικιωμένους;', 'Τι αποδίδει το εισιτήριο ανά μίλι;', 'Με τι φως θα γίνει το ταξίδι;', 'Πόσο είναι το περπάτημα στο λιμάνι;', 'Τι προσφέρουμε σε ομάδα 30 ατόμων;', 'Πότε γεμίζουν οι θέσεις;', 'Πόσο κοστίζουν οι ακυρώσεις;', 'Πόσο διαρκεί η φόρτωση;', 'Πότε ανοίγει και κλείνει η σεζόν;'],
    captain: ['Ξεκουράστηκε αρκετά το πλήρωμα;', 'Είναι δύσκολη η πρόσδεση με αυτόν τον άνεμο;', 'Ποια ταχύτητα είναι ασφαλής με κακή ορατότητα;', 'Πότε να ανεφοδιαστούμε;', 'Τι να μην ξεχάσω σε αυτό το λιμάνι;', 'Ποιον καλώ σε έκτακτη ανάγκη;', 'Ποια ταχύτητα αν χαλάσει ο καιρός;', 'Τι θα κοστίσει φέτος η κλάση;', 'Φτάνει το νερό κάτω από την καρίνα τη νύχτα;', 'Είναι πλήρη τα έγγραφα λιμένα;'],
    finance: ['Αποπληρώνεται το δάνειο;', 'Τι παίρνουν οι εταίροι;', 'Πόσα μετρητά θέλουν οι πρώτες 90 ημέρες;', 'Ναύλωση ή αγορά;', 'Μία σελίδα για τον επενδυτή', 'Αν καύσιμο ή συνάλλαγμα ανέβουν 15%;', 'Πόσο κοστίζει μια νέα γραμμή;', 'Πότε να μεγαλώσει ο στόλος;', 'Πόσο κοστίζει η ασφάλιση;', 'Θα πιαστεί ο ετήσιος στόχος;'],
    port: ['Τι μοιράζομαι με το λιμάνι;', 'Δουλεύει καλά ο πράκτοράς μου;', 'Θα μεγαλώσει η ουρά διαβατηρίων;', 'Είναι αργία απέναντι;', 'Ποιο λιμάνι είναι φθηνότερο;', 'Θα φέρει κόσμο κάποια εκδήλωση;', 'Τι να πούμε στον δήμο;', 'Πότε λήγει η σύμβαση πρακτόρευσης;', 'Το δρομολόγιο σε τέσσερις γλώσσες', 'Φτάνει το νερό στο λιμάνι;'],
    team: ['Ποιο σενάριο είναι ανοιχτό;', 'Γιατί το αποφασίσαμε;', 'Τι έχει η πρωινή σύνοψη;', 'Φωνητική σημείωση από το κατάστρωμα', 'Τηρήθηκε το χθεσινό πλάνο;', 'Σύνοψη σε πέντε γραμμές', 'Με ποιον ρόλο κοιτάζω;', 'Κλείδωμα πλάνου', 'Πώς ξεκινώ;', 'Είναι όλα εντάξει;'],
  },
  allReady: 'Όλες έχουν απάντηση.',
  waiting: (n, all) => (n === 1 ? `1 από τις ${all} ερωτήσεις περιμένει δεδομένα.` : `${n} από τις ${all} ερωτήσεις περιμένουν δεδομένα.`),
  choose: 'Επιλογή διαδρομής και πλοίου',
  why: 'Γιατί;',
  critical: 'προσοχή',
};

const fr: GaugesCopy = {
  readers: { passenger: 'Passager', captain: 'Capitaine', finance: 'Finances', port: 'Port et agent', team: 'Équipe' },
  titles: { passenger: 'Que ressent le passager ?', captain: 'Le navire est-il en sécurité ?', finance: 'Où va l’argent ?', port: 'Qu’attend le port ?', team: 'L’équipe est-elle d’accord ?' },
  questions: {
    passenger: ['Les passagers seront-ils à l’aise ?', 'Convient-il aux familles et aux aînés ?', 'Que rapporte un billet par mille ?', 'Dans quelle lumière se fera le voyage ?', 'Combien de marche au port ?', 'Que proposer à un groupe de 30 ?', 'Quand les places se remplissent-elles ?', 'Que coûtent les annulations ?', 'Combien de temps dure le chargement ?', 'Quand la saison ouvre-t-elle et ferme-t-elle ?'],
    captain: ['L’équipage est-il assez reposé ?', 'L’accostage est-il dur par ce vent ?', 'Quelle vitesse par mauvaise visibilité ?', 'Quand prendre du carburant ?', 'Que ne pas oublier dans ce port ?', 'Qui appeler en cas d’urgence ?', 'Quelle vitesse si le temps se gâte ?', 'Que coûtera la classe cette année ?', 'Assez d’eau sous la quille la nuit ?', 'Les papiers du port sont-ils complets ?'],
    finance: ['Le prêt peut-il être remboursé ?', 'Que reçoivent les associés ?', 'Quelle trésorerie pour les 90 premiers jours ?', 'Affréter ou acheter ?', 'Une page pour l’investisseur', 'Et si carburant ou change montent de 15 % ?', 'Que coûte une nouvelle ligne ?', 'Quand agrandir la flotte ?', 'Que coûte l’assurance ?', 'L’objectif annuel tiendra-t-il ?'],
    port: ['Que partagé-je avec le port ?', 'Mon agent travaille-t-il bien ?', 'La file des passeports va-t-elle s’allonger ?', 'Est-ce férié en face ?', 'Quel port est le moins cher ?', 'Un événement attirera-t-il du monde ?', 'Que dire à la mairie ?', 'Quand finit le contrat d’agence ?', 'Les horaires en quatre langues', 'Assez d’eau dans le port ?'],
    team: ['Quel scénario est ouvert ?', 'Pourquoi avions-nous décidé cela ?', 'Que dit le résumé du matin ?', 'Une note vocale du pont', 'Le plan d’hier a-t-il tenu ?', 'Un résumé en cinq lignes', 'Dans quel rôle suis-je ?', 'Verrouiller le plan', 'Comment commencer ?', 'Tout est-il en ordre ?'],
  },
  allReady: 'Toutes ont une réponse.',
  waiting: (n, all) => (n === 1 ? `1 question sur ${all} attend des données.` : `${n} questions sur ${all} attendent des données.`),
  choose: 'Choisir la ligne et le navire',
  why: 'Pourquoi ?',
  critical: 'attention',
};

export const GAUGES_COPY: Record<CaelusLocale, GaugesCopy> = { tr, en, el, fr };
