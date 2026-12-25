/** Words of the Field Mode page (K5.29, glove-sized >= 48 px controls), in four languages. */
import type { CaelusLocale } from '../../i18n';
import type { VoyageStatus } from '../../voyage/voyageStore';

export interface FieldModeCopy {
  readonly titleActive: (route: string) => string;
  readonly titleEmpty: string;
  readonly lead: string;
  readonly voyageHeading: string;
  readonly noVoyage: string;
  readonly startVoyage: string;
  readonly pickLabel: string;
  readonly statusLabel: Record<VoyageStatus, string>;
  readonly advanceLabel: (next: VoyageStatus) => string;
  readonly done: string;
  readonly noteLabel: string;
  readonly notePlaceholder: string;
  readonly noteAdd: string;
  readonly noteSaved: string;
  readonly weatherHeading: string;
  readonly weatherNote: string;
  readonly waveLabel: string;
  readonly windLabel: string;
  readonly visibilityLabel: string;
  readonly unknown: string;
  readonly weatherOff: string;
  readonly shortcutsHeading: string;
  readonly openEmergency: string;
  readonly openLogbook: string;
  readonly openDataStatus: string;
  readonly sourcesSummary: (live: number, total: number) => string;
}

const tr: FieldModeCopy = {
  titleActive: (route) => `${route} · Saha modu`,
  titleEmpty: 'İskelede tek elle kullanım',
  lead: 'Eldivenle kullanılan büyük düğmeler (>= 48 px). Eksik hava verisi uydurulmaz.',
  voyageHeading: 'Açık sefer',
  noVoyage: 'Açık sefer yok. Yeni sefer başlatıp adımları buradan ilerletebilirsiniz.',
  startVoyage: 'Sefer başlat',
  pickLabel: 'Açık seferi seç',
  statusLabel: {
    plan: 'Planlandı',
    monitor: 'İzleniyor',
    report: 'Raporlandı',
  },
  advanceLabel: (next) => {
    const names: Record<VoyageStatus, string> = {
      plan: 'Planla',
      monitor: 'İzlemeye al',
      report: 'Raporla',
    };
    return `Sonraki adım: ${names[next]}`;
  },
  done: 'Bu sefer raporlandı.',
  noteLabel: 'Kısa operasyon notu',
  notePlaceholder: 'Örn. Yolcu binişi 10 dakika gecikti',
  noteAdd: 'Notu sefere ekle',
  noteSaved: 'Not sefere kaydedildi.',
  weatherHeading: 'Hava ve deniz',
  weatherNote: 'Yalnızca bağlı canlı kaynak veya son kayıt gösterilir.',
  waveLabel: 'Dalga',
  windLabel: 'Rüzgâr',
  visibilityLabel: 'Görüş',
  unknown: 'bilinmiyor',
  weatherOff: 'Hava kaynağı bağlı değil.',
  shortcutsHeading: 'Hızlı köprüüstü araçları',
  openEmergency: 'Acil durum kartları',
  openLogbook: 'Seyir defteri',
  openDataStatus: 'Veri durumu',
  sourcesSummary: (live, total) => `${total} kaynaktan ${live} tanesi canlı`,
};

const en: FieldModeCopy = {
  titleActive: (route) => `${route} · Field mode`,
  titleEmpty: 'One-handed use on the quay',
  lead: 'Glove-sized controls (>= 48 px). Missing weather data is never guessed.',
  voyageHeading: 'Open voyage',
  noVoyage: 'No open voyage. Start a voyage and step through it here.',
  startVoyage: 'Start a voyage',
  pickLabel: 'Pick open voyage',
  statusLabel: {
    plan: 'Planned',
    monitor: 'Monitoring',
    report: 'Reported',
  },
  advanceLabel: (next) => {
    const names: Record<VoyageStatus, string> = {
      plan: 'Plan',
      monitor: 'Start monitoring',
      report: 'Mark reported',
    };
    return `Next step: ${names[next]}`;
  },
  done: 'This voyage is reported.',
  noteLabel: 'Short operations note',
  notePlaceholder: 'Example: Boarding started 10 minutes late',
  noteAdd: 'Add note to voyage',
  noteSaved: 'Note added to the voyage.',
  weatherHeading: 'Weather and sea',
  weatherNote: 'Shows only a live connected source or last real record.',
  waveLabel: 'Wave',
  windLabel: 'Wind',
  visibilityLabel: 'Visibility',
  unknown: 'unknown',
  weatherOff: 'No weather source connected.',
  shortcutsHeading: 'Quick bridge tools',
  openEmergency: 'Emergency cards',
  openLogbook: 'Deck logbook',
  openDataStatus: 'Data status',
  sourcesSummary: (live, total) => `${live} of ${total} sources live`,
};

const el: FieldModeCopy = {
  titleActive: (route) => `${route} · Λειτουργία πεδίου`,
  titleEmpty: 'Χρήση με ένα χέρι στην προβλήτα',
  lead: 'Μεγάλα πλήκτρα για γάντια (>= 48 px). Τα ελλιπή καιρικά στοιχεία δεν επινοούνται.',
  voyageHeading: 'Ανοιχτός πλους',
  noVoyage: 'Δεν υπάρχει ανοιχτός πλους. Ξεκινήστε έναν πλου για να προχωρήσετε εδώ.',
  startVoyage: 'Έναρξη πλου',
  pickLabel: 'Επιλογή ανοιχτού πλου',
  statusLabel: {
    plan: 'Προγραμματισμένος',
    monitor: 'Σε παρακολούθηση',
    report: 'Αναφέρθηκε',
  },
  advanceLabel: (next) => {
    const names: Record<VoyageStatus, string> = {
      plan: 'Σχεδίαση',
      monitor: 'Παρακολούθηση',
      report: 'Αναφορά',
    };
    return `Επόμενο βήμα: ${names[next]}`;
  },
  done: 'Αυτός ο πλους έχει αναφερθεί.',
  noteLabel: 'Σύντομη σημείωση',
  notePlaceholder: 'Π.χ. Η επιβίβαση καθυστέρησε 10 λεπτά',
  noteAdd: 'Προσθήκη σημείωσης',
  noteSaved: 'Η σημείωση αποθηκεύτηκε στον πλου.',
  weatherHeading: 'Καιρός και θάλασσα',
  weatherNote: 'Εμφανίζεται μόνο ζωντανή πηγή ή τελευταία πραγματική καταγραφή.',
  waveLabel: 'Κύμα',
  windLabel: 'Άνεμος',
  visibilityLabel: 'Ορατότητα',
  unknown: 'άγνωστο',
  weatherOff: 'Καμία συνδεδεμένη πηγή καιρού.',
  shortcutsHeading: 'Γρήγορα εργαλεία γέφυρας',
  openEmergency: 'Κάρτες έκτακτης ανάγκης',
  openLogbook: 'Ημερολόγιο γέφυρας',
  openDataStatus: 'Κατάσταση δεδομένων',
  sourcesSummary: (live, total) => `${live} από ${total} πηγές ζωντανές`,
};

const fr: FieldModeCopy = {
  titleActive: (route) => `${route} · Mode terrain`,
  titleEmpty: 'Utilisation à une main sur le quai',
  lead: 'Commandes adaptées aux gants (>= 48 px). Aucune donnée météo manquante n’est inventée.',
  voyageHeading: 'Voyage ouvert',
  noVoyage: 'Aucun voyage ouvert. Lancez un voyage puis avancez chaque étape ici.',
  startVoyage: 'Lancer un voyage',
  pickLabel: 'Choisir un voyage ouvert',
  statusLabel: {
    plan: 'Planifié',
    monitor: 'En suivi',
    report: 'Rapporté',
  },
  advanceLabel: (next) => {
    const names: Record<VoyageStatus, string> = {
      plan: 'Planifier',
      monitor: 'Passer en suivi',
      report: 'Marquer rapporté',
    };
    return `Étape suivante : ${names[next]}`;
  },
  done: 'Ce voyage est rapporté.',
  noteLabel: 'Note opérationnelle courte',
  notePlaceholder: 'Exemple : Embarquement retardé de 10 minutes',
  noteAdd: 'Ajouter la note au voyage',
  noteSaved: 'Note ajoutée au voyage.',
  weatherHeading: 'Météo et mer',
  weatherNote: 'Affiche uniquement une source en direct ou le dernier relevé réel.',
  waveLabel: 'Vague',
  windLabel: 'Vent',
  visibilityLabel: 'Visibilité',
  unknown: 'inconnu',
  weatherOff: 'Aucune source météo connectée.',
  shortcutsHeading: 'Outils passerelle rapides',
  openEmergency: 'Fiches d’urgence',
  openLogbook: 'Journal de bord',
  openDataStatus: 'État des données',
  sourcesSummary: (live, total) => `${live} sources en direct sur ${total}`,
};

export const FIELD_MODE_COPY: Record<CaelusLocale, FieldModeCopy> = { tr, en, el, fr };
