import type { CaelusLocale } from '../../i18n';

export interface FleetDraftsCopy {
  readonly title: string;
  readonly intro: string;
  readonly prepare: string;
  readonly preparing: string;
  readonly addedNone: string;
  readonly added: (n: number) => string;
  readonly empty: string;
  readonly loadFailed: string;
  readonly actionFailed: string;
  readonly approve: string;
  readonly dismiss: string;
  readonly readOnly: string;
  readonly pendingHeading: string;
  readonly decidedHeading: string;
  readonly certTitle: (cert: string, ship: string) => string;
  readonly certBody: (date: string, days: number) => string;
  readonly certExpired: (date: string, days: number) => string;
  readonly certBasis: string;
  readonly certTask: (cert: string, date: string) => string;
  readonly agencyTitle: (port: string, ship: string) => string;
  readonly agencyBody: (dest: string, when: string, source: string) => string;
  readonly agencyApproved: (port: string) => string;
  readonly routeTitle: (from: string, to: string, ship: string) => string;
  readonly routeFromAis: (from: string, to: string, when: string) => string;
  readonly routeFromCalls: (from: string, to: string, when: string, times: number, legs: number) => string;
  readonly routeSailed: (times: number, legs: number) => string;
  readonly routeBasis: string;
  readonly routeOpened: string;
  readonly approvedBy: (who: string, when: string) => string;
  readonly dismissedBy: (who: string, when: string) => string;
  readonly taskAdded: string;
  readonly someone: string;
}

export const FLEET_DRAFTS_COPY: Record<CaelusLocale, FleetDraftsCopy> = {
  tr: {
    title: 'Hazırlanan taslaklar',
    intro: 'CAELUS filonuzun kayıtlarından taslak hazırlar. Filo yöneticisi ya da üstü bir üye onaylayana kadar hiçbiri bu listeden çıkmaz ve hiçbir şey dışarı gönderilmez.',
    prepare: 'Taslakları yeniden hazırla',
    preparing: 'Hazırlanıyor…',
    addedNone: 'Yeni taslak yok.',
    added: (n) => `${n} yeni taslak eklendi.`,
    empty: 'Bekleyen taslak yok.',
    loadFailed: 'Taslaklar okunamadı.',
    actionFailed: 'İşlem yapılamadı.',
    approve: 'Onayla',
    dismiss: 'Gerek yok',
    readOnly: 'Taslakları yalnızca filo yöneticisi ya da üstü onaylayabilir.',
    pendingHeading: 'Karar bekleyenler',
    decidedHeading: 'Karar verilenler',
    certTitle: (cert, ship) => `${ship}: ${cert} yenilemesi`,
    certBody: (date, days) => `Belge ${days} gün sonra, ${date} tarihinde bitiyor. Onaylarsanız gemiye bu tarihe kadar bir yenileme görevi eklenir.`,
    certExpired: (date, days) => `Belge ${date} tarihinde, ${days} gün önce bitti. Onaylarsanız gemiye bir yenileme görevi eklenir.`,
    certBasis: 'Kaynak: bu tarayıcıda girilen belge kaydı.',
    certTask: (cert, date) => `${cert} yenile (bitiş ${date})`,
    agencyTitle: (port, ship) => `${ship}: ${port} için acente talebi`,
    agencyBody: (dest, when, source) => `Geminin AIS mesajındaki varış yeri "${dest}" (${when}, kaynak ${source}). Onaylarsanız pazar yerindeki talep formu bu liman ve gemi için doldurulur; Yayınla düğmesine siz basana kadar gönderilmez.`,
    agencyApproved: (port) => `${port} için talep formu dolduruldu. Acente pazar yerini açıp kontrol edin ve kendiniz yayınlayın.`,
    routeTitle: (from, to, ship) => `${ship}: ${from} - ${to} rotası`,
    routeFromAis: (from, to, when) => `Geminin kayıtlı son limanı ${from} (${when}), AIS mesajındaki varış yeri ${to}. Onaylarsanız bu rota haritada açılır.`,
    routeFromCalls: (from, to, when, times, legs) => `Geminin kayıtlı son limanı ${from} (${when}). Kayıtlarına göre buradan çıktığı ${legs} seferin ${times} tanesinde ${to} limanına gitti. Onaylarsanız bu rota haritada açılır.`,
    routeSailed: (times, legs) => `Buradan çıktığı kayıtlı ${legs} seferin ${times} tanesi de bu rotaydı.`,
    routeBasis: 'Kaynak: CAELUS’un AIS’ten kaydettiği liman uğrakları. AIS kapsamı dışındaki uğraklar bu kayıtta yoktur.',
    routeOpened: 'Rota haritada açıldı.',
    approvedBy: (who, when) => `${who} onayladı, ${when}`,
    dismissedBy: (who, when) => `${who} gerek görmedi, ${when}`,
    taskAdded: 'Gemiye görev eklendi.',
    someone: 'Bir üye',
  },
  en: {
    title: 'Prepared drafts',
    intro: "CAELUS prepares drafts from your fleet's records. None leaves this list, and nothing is sent anywhere, until a member with the fleet manager role or above approves it.",
    prepare: 'Prepare drafts again',
    preparing: 'Preparing…',
    addedNone: 'No new drafts.',
    added: (n) => `${n} new drafts added.`,
    empty: 'No drafts are waiting.',
    loadFailed: 'Could not read the drafts.',
    actionFailed: 'That did not work.',
    approve: 'Approve',
    dismiss: 'Not needed',
    readOnly: 'Only a fleet manager or above can approve drafts.',
    pendingHeading: 'Waiting for a decision',
    decidedHeading: 'Decided',
    certTitle: (cert, ship) => `${ship}: renew ${cert}`,
    certBody: (date, days) => `The certificate ends in ${days} days, on ${date}. If you approve, a renewal task due that day is added to the ship.`,
    certExpired: (date, days) => `The certificate ended on ${date}, ${days} days ago. If you approve, a renewal task is added to the ship.`,
    certBasis: 'Source: the certificate record entered in this browser.',
    certTask: (cert, date) => `Renew ${cert} (ends ${date})`,
    agencyTitle: (port, ship) => `${ship}: agency request for ${port}`,
    agencyBody: (dest, when, source) => `The ship's AIS message gives its destination as "${dest}" (${when}, source ${source}). If you approve, the marketplace request form is filled for this port and ship; it is not sent until you press Publish.`,
    agencyApproved: (port) => `The request form is filled for ${port}. Open the agency marketplace, check it and publish it yourself.`,
    routeTitle: (from, to, ship) => `${ship}: route ${from} - ${to}`,
    routeFromAis: (from, to, when) => `The ship's last recorded port is ${from} (${when}) and its AIS message gives ${to} as the destination. If you approve, this route opens on the map.`,
    routeFromCalls: (from, to, when, times, legs) => `The ship's last recorded port is ${from} (${when}). Its records show it went to ${to} on ${times} of ${legs} voyages from there. If you approve, this route opens on the map.`,
    routeSailed: (times, legs) => `${times} of its ${legs} recorded voyages from there were on this route.`,
    routeBasis: 'Source: port calls CAELUS recorded from AIS. Calls outside AIS coverage are not in this record.',
    routeOpened: 'The route is open on the map.',
    approvedBy: (who, when) => `Approved by ${who}, ${when}`,
    dismissedBy: (who, when) => `Marked not needed by ${who}, ${when}`,
    taskAdded: 'Task added to the ship.',
    someone: 'A member',
  },
  el: {
    title: 'Προετοιμασμένα προσχέδια',
    intro: 'Το CAELUS προετοιμάζει προσχέδια από τα αρχεία του στόλου σας. Κανένα δεν βγαίνει από αυτή τη λίστα και τίποτα δεν αποστέλλεται, μέχρι να το εγκρίνει μέλος με ρόλο διαχειριστή στόλου ή ανώτερο.',
    prepare: 'Νέα προετοιμασία προσχεδίων',
    preparing: 'Προετοιμασία…',
    addedNone: 'Κανένα νέο προσχέδιο.',
    added: (n) => `Προστέθηκαν ${n} νέα προσχέδια.`,
    empty: 'Δεν υπάρχουν προσχέδια σε αναμονή.',
    loadFailed: 'Δεν ήταν δυνατή η ανάγνωση των προσχεδίων.',
    actionFailed: 'Η ενέργεια δεν ολοκληρώθηκε.',
    approve: 'Έγκριση',
    dismiss: 'Δεν χρειάζεται',
    readOnly: 'Μόνο διαχειριστής στόλου ή ανώτερος μπορεί να εγκρίνει προσχέδια.',
    pendingHeading: 'Αναμένουν απόφαση',
    decidedHeading: 'Αποφασισμένα',
    certTitle: (cert, ship) => `${ship}: ανανέωση ${cert}`,
    certBody: (date, days) => `Το πιστοποιητικό λήγει σε ${days} ημέρες, στις ${date}. Αν εγκρίνετε, προστίθεται στο πλοίο εργασία ανανέωσης με προθεσμία εκείνη την ημέρα.`,
    certExpired: (date, days) => `Το πιστοποιητικό έληξε στις ${date}, πριν από ${days} ημέρες. Αν εγκρίνετε, προστίθεται στο πλοίο εργασία ανανέωσης.`,
    certBasis: 'Πηγή: η εγγραφή πιστοποιητικού σε αυτό το πρόγραμμα περιήγησης.',
    certTask: (cert, date) => `Ανανέωση ${cert} (λήξη ${date})`,
    agencyTitle: (port, ship) => `${ship}: αίτημα πρακτόρευσης για ${port}`,
    agencyBody: (dest, when, source) => `Το μήνυμα AIS του πλοίου δηλώνει προορισμό "${dest}" (${when}, πηγή ${source}). Αν εγκρίνετε, συμπληρώνεται η φόρμα αιτήματος της αγοράς για αυτό το λιμάνι και πλοίο· δεν αποστέλλεται μέχρι να πατήσετε Δημοσίευση.`,
    agencyApproved: (port) => `Η φόρμα αιτήματος συμπληρώθηκε για ${port}. Ανοίξτε την αγορά πρακτόρευσης, ελέγξτε τη και δημοσιεύστε τη εσείς.`,
    routeTitle: (from, to, ship) => `${ship}: διαδρομή ${from} - ${to}`,
    routeFromAis: (from, to, when) => `Το τελευταίο καταγεγραμμένο λιμάνι του πλοίου είναι ${from} (${when}) και το μήνυμα AIS δηλώνει προορισμό ${to}. Αν εγκρίνετε, η διαδρομή ανοίγει στον χάρτη.`,
    routeFromCalls: (from, to, when, times, legs) => `Το τελευταίο καταγεγραμμένο λιμάνι του πλοίου είναι ${from} (${when}). Σύμφωνα με τις καταγραφές, σε ${times} από τα ${legs} ταξίδια από εκεί πήγε στο ${to}. Αν εγκρίνετε, η διαδρομή ανοίγει στον χάρτη.`,
    routeSailed: (times, legs) => `${times} από τα ${legs} καταγεγραμμένα ταξίδια από εκεί ήταν σε αυτή τη διαδρομή.`,
    routeBasis: 'Πηγή: προσεγγίσεις λιμένων που κατέγραψε το CAELUS από το AIS. Όσες είναι εκτός κάλυψης AIS δεν υπάρχουν εδώ.',
    routeOpened: 'Η διαδρομή άνοιξε στον χάρτη.',
    approvedBy: (who, when) => `Εγκρίθηκε από ${who}, ${when}`,
    dismissedBy: (who, when) => `Ο/Η ${who} το σημείωσε ως μη αναγκαίο, ${when}`,
    taskAdded: 'Προστέθηκε εργασία στο πλοίο.',
    someone: 'Ένα μέλος',
  },
  fr: {
    title: 'Brouillons préparés',
    intro: "CAELUS prépare des brouillons à partir des données de votre flotte. Aucun ne quitte cette liste, et rien n'est envoyé, tant qu'un membre avec le rôle de gestionnaire de flotte ou plus ne l'a pas approuvé.",
    prepare: 'Préparer à nouveau',
    preparing: 'Préparation…',
    addedNone: 'Aucun nouveau brouillon.',
    added: (n) => `${n} nouveaux brouillons ajoutés.`,
    empty: 'Aucun brouillon en attente.',
    loadFailed: 'Impossible de lire les brouillons.',
    actionFailed: "L'action a échoué.",
    approve: 'Approuver',
    dismiss: 'Inutile',
    readOnly: 'Seul un gestionnaire de flotte ou plus peut approuver les brouillons.',
    pendingHeading: 'En attente de décision',
    decidedHeading: 'Décidés',
    certTitle: (cert, ship) => `${ship} : renouveler ${cert}`,
    certBody: (date, days) => `Le certificat expire dans ${days} jours, le ${date}. Si vous approuvez, une tâche de renouvellement avec cette échéance est ajoutée au navire.`,
    certExpired: (date, days) => `Le certificat a expiré le ${date}, il y a ${days} jours. Si vous approuvez, une tâche de renouvellement est ajoutée au navire.`,
    certBasis: 'Source : le certificat saisi dans ce navigateur.',
    certTask: (cert, date) => `Renouveler ${cert} (expire le ${date})`,
    agencyTitle: (port, ship) => `${ship} : demande d'agence pour ${port}`,
    agencyBody: (dest, when, source) => `Le message AIS du navire indique la destination « ${dest} » (${when}, source ${source}). Si vous approuvez, le formulaire de demande de la place de marché est rempli pour ce port et ce navire ; il n'est envoyé que lorsque vous appuyez sur Publier.`,
    agencyApproved: (port) => `Le formulaire de demande est rempli pour ${port}. Ouvrez la place de marché des agences, vérifiez-le et publiez-le vous-même.`,
    routeTitle: (from, to, ship) => `${ship} : route ${from} - ${to}`,
    routeFromAis: (from, to, when) => `Le dernier port enregistré du navire est ${from} (${when}) et son message AIS indique la destination ${to}. Si vous approuvez, cette route s'ouvre sur la carte.`,
    routeFromCalls: (from, to, when, times, legs) => `Le dernier port enregistré du navire est ${from} (${when}). Selon ses enregistrements, il est allé à ${to} lors de ${times} voyages sur ${legs} au départ de ce port. Si vous approuvez, cette route s'ouvre sur la carte.`,
    routeSailed: (times, legs) => `${times} de ses ${legs} voyages enregistrés au départ de ce port suivaient cette route.`,
    routeBasis: "Source : escales enregistrées par CAELUS à partir de l'AIS. Les escales hors couverture AIS n'y figurent pas.",
    routeOpened: 'La route est ouverte sur la carte.',
    approvedBy: (who, when) => `Approuvé par ${who}, ${when}`,
    dismissedBy: (who, when) => `Jugé inutile par ${who}, ${when}`,
    taskAdded: 'Tâche ajoutée au navire.',
    someone: 'Un membre',
  },
};
