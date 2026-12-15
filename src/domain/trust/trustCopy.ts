import type { CaelusLocale } from '../../i18n';
import type { TrustLevel } from './trustModel';

export interface TrustUiCopy {
  readonly askCoreLabel: string;
  readonly askCoreAria: string;
  readonly dotAria: string;
  readonly levelLabel: Record<TrustLevel, string>;
  readonly sourceLabel: string;
  readonly timeLabel: string;
  readonly methodLabel: string;
  readonly confidenceLabel: string;
  readonly unknownValue: string;
  readonly closeAria: string;
  readonly skeletonLoadingAria: string;
}

export const TRUST_UI_COPY: Record<CaelusLocale, TrustUiCopy> = {
  tr: {
    askCoreLabel: "Çekirdek'e sor",
    askCoreAria: 'Bu ekranın bağlamıyla CAELUS Çekirdek sorgusunu aç',
    dotAria: 'Veri güveni ve kanıt zincirini göster',
    levelLabel: {
      green: 'Canlı ve doğrulanmış',
      amber: 'Eski veri veya tek kaynak',
      grey: 'Tahmin veya bilinmiyor',
    },
    sourceLabel: 'Kaynak',
    timeLabel: 'Zaman (UTC)',
    methodLabel: 'Yöntem',
    confidenceLabel: 'Güven',
    unknownValue: 'Bilinmiyor',
    closeAria: 'Kanıt penceresini kapat',
    skeletonLoadingAria: 'Canlı veri yükleniyor',
  },
  en: {
    askCoreLabel: 'Ask Core',
    askCoreAria: 'Ask CAELUS Core with the active screen context',
    dotAria: 'Show data trust level and evidence chain',
    levelLabel: {
      green: 'Live and verified',
      amber: 'Aged or single source',
      grey: 'Estimate or unknown',
    },
    sourceLabel: 'Source',
    timeLabel: 'Observed (UTC)',
    methodLabel: 'Method',
    confidenceLabel: 'Confidence',
    unknownValue: 'Unknown',
    closeAria: 'Close evidence chain',
    skeletonLoadingAria: 'Loading live data',
  },
  el: {
    askCoreLabel: 'Ρώτησε τον Πυρήνα',
    askCoreAria: 'Ερώτηση στον Πυρήνα CAELUS με το τρέχον πλαίσιο',
    dotAria: 'Εμφάνιση εμπιστοσύνης δεδομένων και αλυσίδας τεκμηρίων',
    levelLabel: {
      green: 'Ζωντανό και επαληθευμένο',
      amber: 'Παλαιό ή μίας πηγής',
      grey: 'Εκτίμηση ή άγνωστο',
    },
    sourceLabel: 'Πηγή',
    timeLabel: 'Χρόνος (UTC)',
    methodLabel: 'Μέθοδος',
    confidenceLabel: 'Εμπιστοσύνη',
    unknownValue: 'Άγνωστο',
    closeAria: 'Κλείσιμο τεκμηρίων',
    skeletonLoadingAria: 'Φόρτωση ζωντανών δεδομένων',
  },
  fr: {
    askCoreLabel: 'Demander au Noyau',
    askCoreAria: 'Interroger le Noyau CAELUS avec le contexte actif',
    dotAria: 'Afficher la fiabilité des données et la chaîne de preuves',
    levelLabel: {
      green: 'En direct et vérifié',
      amber: 'Ancien ou source unique',
      grey: 'Estimation ou inconnu',
    },
    sourceLabel: 'Source',
    timeLabel: 'Observé (UTC)',
    methodLabel: 'Méthode',
    confidenceLabel: 'Confiance',
    unknownValue: 'Inconnu',
    closeAria: 'Fermer la chaîne de preuves',
    skeletonLoadingAria: 'Chargement des données en direct',
  },
};
