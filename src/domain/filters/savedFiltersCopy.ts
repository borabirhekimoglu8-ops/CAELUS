import type { CaelusLocale } from '../../i18n';

export interface SavedFiltersCopy {
  readonly heading: string;
  readonly counterLabel: string;
  readonly emptyHint: string;
  readonly signInHint: string;
  readonly saveToggleLabel: string;
  readonly saveSubmitLabel: string;
  readonly cancelLabel: string;
  readonly namePlaceholder: string;
  readonly nameAria: string;
  readonly applyAria: string;
  readonly deleteAria: string;
  readonly limitReachedHint: string;
  readonly loadingLabel: string;
  readonly errorGeneric: string;
  readonly errorEmptyName: string;
}

export const SAVED_FILTERS_COPY: Record<CaelusLocale, SavedFiltersCopy> = {
  tr: {
    heading: 'Kayıtlı filtreler',
    counterLabel: 'kullanıcı limiti',
    emptyHint: 'Bu ekran için henüz kayıtlı filtreniz yok.',
    signInHint: 'Filtrelerinizi kaydetmek için şirket hesabınızla giriş yapın.',
    saveToggleLabel: 'Mevcut filtreyi kaydet',
    saveSubmitLabel: 'Kaydet',
    cancelLabel: 'Vazgeç',
    namePlaceholder: 'Filtre adı (ör. İstanbul kuyruk)',
    nameAria: 'Kaydedilecek filtre adı',
    applyAria: 'Kayıtlı filtreyi uygula',
    deleteAria: 'Kayıtlı filtreyi sil',
    limitReachedHint: 'Kullanıcı başına en fazla 20 kayıtlı filtre sınırına ulaşıldı.',
    loadingLabel: 'Kayıtlı filtreler okunuyor...',
    errorGeneric: 'Kayıtlı filtre işlemi tamamlanamadı.',
    errorEmptyName: 'Kaydetmek için bir filtre adı girin.',
  },
  en: {
    heading: 'Saved filters',
    counterLabel: 'per-user limit',
    emptyHint: 'No saved filters for this screen yet.',
    signInHint: 'Sign in with your company account to save filters.',
    saveToggleLabel: 'Save current filter',
    saveSubmitLabel: 'Save',
    cancelLabel: 'Cancel',
    namePlaceholder: 'Filter name (e.g. Istanbul queue)',
    nameAria: 'Name for the saved filter',
    applyAria: 'Apply saved filter',
    deleteAria: 'Delete saved filter',
    limitReachedHint: 'Maximum of 20 saved filters per user reached.',
    loadingLabel: 'Loading saved filters...',
    errorGeneric: 'Saved filter request could not be completed.',
    errorEmptyName: 'Enter a name before saving this filter.',
  },
  el: {
    heading: 'Αποθηκευμένα φίλτρα',
    counterLabel: 'όριο χρήστη',
    emptyHint: 'Δεν υπάρχουν ακόμη αποθηκευμένα φίλτρα για αυτήν την οθόνη.',
    signInHint: 'Συνδεθείτε στον εταιρικό λογαριασμό σας για να αποθηκεύετε φίλτρα.',
    saveToggleLabel: 'Αποθήκευση τρέχοντος φίλτρου',
    saveSubmitLabel: 'Αποθήκευση',
    cancelLabel: 'Ακύρωση',
    namePlaceholder: 'Όνομα φίλτρου (π.χ. Αναμονή στενών)',
    nameAria: 'Όνομα αποθηκευμένου φίλτρου',
    applyAria: 'Εφαρμογή αποθηκευμένου φίλτρου',
    deleteAria: 'Διαγραφή αποθηκευμένου φίλτρου',
    limitReachedHint: 'Συμπληρώθηκε το μέγιστο όριο των 20 φίλτρων ανά χρήστη.',
    loadingLabel: 'Φόρτωση αποθηκευμένων φίλτρων...',
    errorGeneric: 'Η ενέργεια για τα αποθηκευμένα φίλτρα απέτυχε.',
    errorEmptyName: 'Εισάγετε όνομα πριν από την αποθήκευση.',
  },
  fr: {
    heading: 'Filtres enregistrés',
    counterLabel: 'limite par utilisateur',
    emptyHint: 'Aucun filtre enregistré pour cet écran.',
    signInHint: 'Connectez-vous avec votre compte compagnie pour enregistrer des filtres.',
    saveToggleLabel: 'Enregistrer le filtre actuel',
    saveSubmitLabel: 'Enregistrer',
    cancelLabel: 'Annuler',
    namePlaceholder: 'Nom du filtre (ex. File Istanbul)',
    nameAria: 'Nom du filtre enregistré',
    applyAria: 'Appliquer le filtre enregistré',
    deleteAria: 'Supprimer le filtre enregistré',
    limitReachedHint: 'Limite maximale de 20 filtres enregistrés par utilisateur atteinte.',
    loadingLabel: 'Chargement des filtres enregistrés...',
    errorGeneric: 'L’opération sur les filtres enregistrés a échoué.',
    errorEmptyName: 'Saisissez un nom avant d’enregistrer ce filtre.',
  },
};
