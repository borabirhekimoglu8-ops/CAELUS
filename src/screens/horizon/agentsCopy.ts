/** Words of the agents' page: who works at a port, how good an agency's record is, the statement of facts, and native port/authority tools (M31–M40). */
import type { CaelusLocale } from '../../i18n';

type Say<A extends string[]> = (...words: A) => string;

export interface AgentsCopy {
  readonly tabs: {
    readonly who: string;
    readonly score: string;
    readonly facts: string;
    readonly tools: string;
  };
  readonly ask: string;
  readonly askLead: string;
  readonly found: Say<[port: string, n: string]>;
  readonly foundLead: string;
  readonly none: Say<[port: string]>;
  readonly noneLead: string;
  readonly reading: string;
  readonly unread: string;
  readonly unreadLead: string;
  readonly again: string;
  readonly port: string;
  readonly portHint: string;
  readonly narrow: string;
  readonly portPage: string;
  readonly km: Say<[km: string]>;
  readonly seal: string;
  readonly score: {
    readonly of: Say<[name: string, points: string]>;
    readonly bare: Say<[name: string]>;
    readonly bareLead: string;
    readonly lead: string;
    readonly which: string;
  };
  readonly facts: {
    readonly ask: string;
    readonly askLead: string;
    readonly net: Say<[time: string]>;
    readonly open: string;
    readonly openLead: string;
    readonly lead: Say<[total: string, off: string]>;
    readonly picture: string;
    readonly kept: string;
    readonly add: string;
    readonly utc: string;
    readonly files: string;
    readonly happened: string;
    readonly save: string;
  };
  readonly tools: {
    readonly title: string;
    readonly allReady: string;
    readonly waiting: (waiting: number, all: number) => string;
    readonly section: string;
    readonly sectionNote: string;
    readonly chooseRoute: string;
    readonly why: string;
    readonly critical: string;
  };
}

export const AGENTS_COPY: Record<CaelusLocale, AgentsCopy> = {
  tr: {
    tabs: { who: 'Acenteler', score: 'Karne', facts: 'Olay beyanı', tools: 'Liman araçları' },
    ask: 'Limanda kim çalışıyor?', askLead: 'Bir liman yazın. Haritaya ve resmî sicillere bakılır.',
    found: (p, n) => `${p} için ${n} kayıt`, foundLead: 'Haritadan ve resmî sicillerden. Kayıtta olmak, geminize hizmet verdikleri anlamına gelmez.',
    none: (p) => `${p} için kayıt bulunamadı`, noneLead: 'Açık kayıtlarda bu limana yazılmış acente yok. Süzgeci kaldırın ya da başka bir liman deneyin.',
    reading: 'Kayıtlar okunuyor', unread: 'Kayıtlara ulaşılamadı', unreadLead: 'Bağlantı kurulamadı, bu yüzden liste boş. Yeniden deneyin.', again: 'Yeniden oku',
    port: 'Liman', portHint: 'Adı ya da kodu', narrow: 'Listeyi daralt', portPage: 'Liman sayfasını aç', km: (k) => `${k} km uzakta`, seal: 'Kaydın mührü',
    score: {
      of: (n, p) => `${n}: ${p} puan`, bare: (n) => `${n} için puan hesaplanamadı`, bareLead: 'Kayıtta puan verecek kadar bilgi yok. Eksik puan boş bırakılır.',
      lead: 'Yüz üzerinden. Belgeler, hizmetler, liman ağı ve sizin olay beyanlarınızdan hesaplanır.', which: 'Önce listeden bir acente seçin',
    },
    facts: {
      ask: 'Limanda ne kadar kaldınız?', askLead: 'Olayları saatleriyle yazın, net starya süresi çıksın.',
      net: (t) => `Net starya ${t}`, open: 'Süre henüz hesaplanamıyor', openLead: 'Bağlama ve kalkış saatleri yazılınca süre çıkar.',
      lead: (a, b) => `Limanda toplam ${a}, indirilebilir gecikme ${b}.`, picture: 'Liman süresinden net staryaya', kept: 'Kayıtlı beyanlar', add: 'Yeni olay beyanı',
      utc: 'Bütün saatler UTC olarak yazılır.', files: 'Beyanı alın', happened: 'Olaylar', save: 'Kaydet ve mühürle',
    },
    tools: {
      title: 'Liman ve otorite ne bekliyor?',
      allReady: 'Bütün liman ve otorite sorularının cevabı hazır.',
      waiting: (n, all) => `${all} sorunun ${n} tanesi rota, gemi ya da sözleşme dosyası bekliyor.`,
      section: 'Otorite, sınır, sözleşme ve rıhtım denetimleri',
      sectionNote: 'Satıra dokununca dayanağı, karartılmış otorite çıktısı veya yerel sözleşme yükleme alanı açılır.',
      chooseRoute: 'Rota ve gemi seç',
      why: 'Neden?',
      critical: 'dikkat',
    },
  },
  en: {
    tabs: { who: 'Agencies', score: 'Scorecard', facts: 'Statement of facts', tools: 'Port tools' },
    ask: 'Who works at the port?', askLead: 'Write a port. The map and the official registers are searched.',
    found: (p, n) => `${n} records for ${p}`, foundLead: 'From the map and the official registers. Being on record does not mean that they serve your ship.',
    none: (p) => `No record for ${p}`, noneLead: 'The open registers list no agency at this port. Clear the filter or try another port.',
    reading: 'Reading the records', unread: 'The records could not be reached', unreadLead: 'There was no connection, so the list is empty. Try again.', again: 'Read again',
    port: 'Port', portHint: 'Name or code', narrow: 'Narrow the list', portPage: 'Open the port page', km: (k) => `${k} km away`, seal: 'Seal of the record',
    score: {
      of: (n, p) => `${n}: ${p} points`, bare: (n) => `No score for ${n}`, bareLead: 'The record does not hold enough to score. A missing score stays empty.',
      lead: 'Out of a hundred, from its certificates, services, port network and your own statements of facts.', which: 'Choose an agency from the list first',
    },
    facts: {
      ask: 'How long were you in port?', askLead: 'Write the events with their times to see the net laytime.',
      net: (t) => `Net laytime ${t}`, open: 'The time cannot be worked out yet', openLead: 'It appears once the all fast and departure times are written.',
      lead: (a, b) => `${a} in port, ${b} of it deductible delay.`, picture: 'From time in port to net laytime', kept: 'Kept statements', add: 'New statement of facts',
      utc: 'All times are written in UTC.', files: 'Take the statement', happened: 'Events', save: 'Save and seal',
    },
    tools: {
      title: 'What do the port and authorities expect?',
      allReady: 'All port and authority answers are ready.',
      waiting: (n, all) => (n === 1 ? `1 of ${all} questions waits for route, ship or contract data.` : `${n} of ${all} questions wait for route, ship or contract data.`),
      section: 'Authority, border, contract and berth checks',
      sectionNote: 'Open any question for its basis, redacted authority print or local contract upload.',
      chooseRoute: 'Choose route and ship',
      why: 'Why?',
      critical: 'attention',
    },
  },
  el: {
    tabs: { who: 'Πράκτορες', score: 'Βαθμολογία', facts: 'Δήλωση γεγονότων', tools: 'Εργαλεία λιμένα' },
    ask: 'Ποιος εργάζεται στο λιμάνι;', askLead: 'Γράψτε ένα λιμάνι. Ελέγχονται ο χάρτης και τα επίσημα μητρώα.',
    found: (p, n) => `${n} εγγραφές για ${p}`, foundLead: 'Από τον χάρτη και τα επίσημα μητρώα. Η εγγραφή δεν σημαίνει ότι εξυπηρετούν το πλοίο σας.',
    none: (p) => `Καμία εγγραφή για ${p}`, noneLead: 'Τα ανοιχτά μητρώα δεν έχουν πράκτορα σε αυτό το λιμάνι. Αφαιρέστε το φίλτρο ή δοκιμάστε άλλο λιμάνι.',
    reading: 'Ανάγνωση εγγραφών', unread: 'Οι εγγραφές δεν είναι προσβάσιμες', unreadLead: 'Δεν υπήρξε σύνδεση, γι’ αυτό η λίστα είναι κενή. Δοκιμάστε ξανά.', again: 'Ανάγνωση ξανά',
    port: 'Λιμάνι', portHint: 'Όνομα ή κωδικός', narrow: 'Περιορισμός λίστας', portPage: 'Άνοιγμα σελίδας λιμανιού', km: (k) => `${k} km μακριά`, seal: 'Σφραγίδα εγγραφής',
    score: {
      of: (n, p) => `${n}: ${p} βαθμοί`, bare: (n) => `Χωρίς βαθμολογία: ${n}`, bareLead: 'Η εγγραφή δεν έχει αρκετά στοιχεία. Ό,τι λείπει μένει κενό.',
      lead: 'Στα εκατό, από πιστοποιητικά, υπηρεσίες, δίκτυο λιμανιών και τις δικές σας δηλώσεις γεγονότων.', which: 'Επιλέξτε πρώτα πράκτορα από τη λίστα',
    },
    facts: {
      ask: 'Πόση ώρα μείνατε στο λιμάνι;', askLead: 'Γράψτε τα γεγονότα με τις ώρες τους για τον καθαρό χρόνο.',
      net: (t) => `Καθαρός χρόνος ${t}`, open: 'Ο χρόνος δεν υπολογίζεται ακόμη', openLead: 'Εμφανίζεται όταν γραφτούν οι ώρες πρόσδεσης και αναχώρησης.',
      lead: (a, b) => `Στο λιμάνι ${a}, εκπίπτουσα καθυστέρηση ${b}.`, picture: 'Από τον χρόνο στο λιμάνι στον καθαρό χρόνο', kept: 'Αποθηκευμένες δηλώσεις', add: 'Νέα δήλωση γεγονότων',
      utc: 'Όλες οι ώρες γράφονται σε UTC.', files: 'Λήψη της δήλωσης', happened: 'Γεγονότα', save: 'Αποθήκευση και σφράγιση',
    },
    tools: {
      title: 'Τι περιμένουν το λιμάνι και οι αρχές;',
      allReady: 'Όλες οι ερωτήσεις λιμένα και αρχών έχουν απάντηση.',
      waiting: (n, all) => (n === 1 ? `1 από τις ${all} ερωτήσεις περιμένει διαδρομή, πλοίο ή σύμβαση.` : `${n} από τις ${all} ερωτήσεις περιμένουν διαδρομή, πλοίο ή σύμβαση.`),
      section: 'Έλεγχοι αρχών, συνόρων, σύμβασης και θέσης',
      sectionNote: 'Πατήστε σε μια ερώτηση για τεκμηρίωση, εκτύπωση αρχών ή φόρτωση τοπικής σύμβασης.',
      chooseRoute: 'Επιλογή διαδρομής και πλοίου',
      why: 'Γιατί;',
      critical: 'προσοχή',
    },
  },
  fr: {
    tabs: { who: 'Agences', score: 'Notation', facts: 'Relevé des faits', tools: 'Outils portuaires' },
    ask: 'Qui travaille au port ?', askLead: 'Écrivez un port. La carte et les registres officiels sont consultés.',
    found: (p, n) => `${n} fiches pour ${p}`, foundLead: 'De la carte et des registres officiels. Y figurer ne veut pas dire servir votre navire.',
    none: (p) => `Aucune fiche pour ${p}`, noneLead: 'Les registres ouverts ne citent aucune agence dans ce port. Retirez le filtre ou essayez un autre port.',
    reading: 'Lecture des registres', unread: 'Registres inaccessibles', unreadLead: 'Pas de connexion, la liste est donc vide. Réessayez.', again: 'Relire',
    port: 'Port', portHint: 'Nom ou code', narrow: 'Affiner la liste', portPage: 'Ouvrir la page du port', km: (k) => `à ${k} km`, seal: 'Sceau de la fiche',
    score: {
      of: (n, p) => `${n} : ${p} points`, bare: (n) => `Pas de note pour ${n}`, bareLead: 'La fiche n’en dit pas assez. Une note absente reste vide.',
      lead: 'Sur cent, d’après ses certificats, ses services, son réseau et vos propres relevés des faits.', which: 'Choisissez d’abord une agence dans la liste',
    },
    facts: {
      ask: 'Combien de temps au port ?', askLead: 'Écrivez les événements et leurs heures pour obtenir les staries nettes.',
      net: (t) => `Staries nettes ${t}`, open: 'Durée pas encore calculable', openLead: 'Elle apparaît quand l’amarrage et le départ sont écrits.',
      lead: (a, b) => `${a} au port, dont ${b} de retard déductible.`, picture: 'Du temps au port aux staries nettes', kept: 'Relevés conservés', add: 'Nouveau relevé des faits',
      utc: 'Toutes les heures s’écrivent en UTC.', files: 'Prendre le relevé', happened: 'Événements', save: 'Enregistrer et sceller',
    },
    tools: {
      title: 'Qu’attendent le port et les autorités ?',
      allReady: 'Toutes les réponses du port et des autorités sont prêtes.',
      waiting: (n, all) => (n === 1 ? `1 question sur ${all} attend la route, le navire ou le contrat.` : `${n} questions sur ${all} attendent la route, le navire ou le contrat.`),
      section: 'Contrôles des autorités, frontières, contrat et quai',
      sectionNote: 'Ouvrez une ligne pour voir sa source, imprimer pour l’autorité ou charger un contrat local.',
      chooseRoute: 'Choisir la ligne et le navire',
      why: 'Pourquoi ?',
      critical: 'attention',
    },
  },
};
