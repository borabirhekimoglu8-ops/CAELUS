import type { CaelusLocale } from '../../i18n';
import type { ApprovedSelfDrawingComponentId } from '../../domain/selfDrawing/schema';

export interface SelfDrawingUiCopy {
  readonly sectionTitle: string;
  readonly sectionSubtitle: string;
  readonly inputLabel: string;
  readonly inputPlaceholder: string;
  readonly submitBtn: string;
  readonly busyBtn: string;
  readonly emptyStateNote: string;
  readonly modeModelFreeFresh: string;
  readonly modeModelFreeCached: string;
  readonly modeModelValidated: string;
  readonly pinInputPlaceholder: string;
  readonly pinBtn: string;
  readonly pinnedSectionTitle: string;
  readonly pinnedEmptyNote: string;
  readonly openPinnedBtn: string;
  readonly renamePinnedBtn: string;
  readonly saveRenameBtn: string;
  readonly cancelRenameBtn: string;
  readonly removePinnedBtn: string;
  readonly scenariosSectionTitle: string;
  readonly sourcesLabel: string;
  readonly refBadgePrefix: string;
  readonly coordsLabel: string;
  readonly suppressedTitle: string;
  readonly samplePrompts: readonly string[];
  readonly componentTitles: Readonly<Record<ApprovedSelfDrawingComponentId, string>>;
}

export const SELF_DRAWING_COPY: Readonly<Record<CaelusLocale, SelfDrawingUiCopy>> = {
  tr: {
    sectionTitle: 'CAELUS Çekirdek · Kendini Çizen Ekran',
    sectionSubtitle:
      'Sorunuza göre yalnızca onaylı denizcilik bileşenlerini seçer; her sayı doğrudan doğrulanmış araç sonucundan referansla bağlanır.',
    inputLabel: 'Denizcilik sorusu',
    inputPlaceholder: 'Örn. Rotterdam limanında şu an hava ve dalga nasıl?',
    submitBtn: 'Ekranı Çiz',
    busyBtn: 'Doğrulanıyor…',
    emptyStateNote:
      'Henüz çizilmiş bir ekran yok. Liman, gemi IMO numarası, boğaz veya emisyon hesabı sorarak doğrulanmış verilerle ekran oluşturun.',
    modeModelFreeFresh: 'Kurallı Çözücü · Sıfır Model Çağrısı',
    modeModelFreeCached: 'Soru Kalıbı Önbelleği · Sıfır Model Çağrısı',
    modeModelValidated: 'Şema Doğrulamalı Plan',
    pinInputPlaceholder: 'Görünüm adı yazın',
    pinBtn: 'Görünümü Sabitle',
    pinnedSectionTitle: 'Sabitlenen Görünümler (Dünya + İki Senaryo + Tek Karar)',
    pinnedEmptyNote: 'Sabitlenmiş görünüm bulunmuyor.',
    openPinnedBtn: 'Aç',
    renamePinnedBtn: 'Adlandır',
    saveRenameBtn: 'Kaydet',
    cancelRenameBtn: 'Vazgeç',
    removePinnedBtn: 'Kaldır',
    scenariosSectionTitle: 'İki Senaryo Karşılaştırması',
    sourcesLabel: 'Doğrulanan Veri Kaynakları',
    refBadgePrefix: 'Kaynak alanı:',
    coordsLabel: 'Konum',
    suppressedTitle: 'Doğrulanmış Veri Eksik — Ekran Gizlendi',
    samplePrompts: [
      'Rotterdam limanında şu an hava ve dalga nasıl?',
      'Mersin limanında çalışan gemi acenteleri hangileri?',
      'İstanbul Boğazı canlı geçiş ve sıra durumu nedir?',
      'Pire limanına giriş için hangi belgeler gerekir?',
    ],
    componentTitles: {
      world_viewport: 'Dünya Odağı',
      port_entry_checklist: 'Liman Giriş Denetimi',
      marine_weather_window: 'Deniz ve Hava Penceresi',
      voyage_eta_speed: 'Mesafe, Hız ve Varış',
      port_cost_da_benchmark: 'Liman Maliyet Emsali',
      fuel_emissions_cii: 'Yakıt ve Karbon Yoğunluğu',
      port_agents_directory: 'Açık Sicil Acenteleri',
      strait_chokepoint_watch: 'Boğaz Geçiş İzleme',
      vessel_particulars_card: 'Resmi Gemi Sicili',
      scenario_comparison_pair: 'Senaryo',
      single_decision_action: 'Tek Karar',
    },
  },
  en: {
    sectionTitle: 'CAELUS Core · Self-Drawing Screen',
    sectionSubtitle:
      'Composes approved maritime domain components for your question; every rendered figure is bound by explicit tool reference.',
    inputLabel: 'Maritime operator question',
    inputPlaceholder: 'e.g. What is the current wave and wind state at Rotterdam port?',
    submitBtn: 'Draw Screen',
    busyBtn: 'Verifying…',
    emptyStateNote:
      'No screen drawn yet. Ask about a port, 7-digit ship IMO, strait transit, or fuel burn to compose a verified view.',
    modeModelFreeFresh: 'Rule Resolver · Zero Model Calls',
    modeModelFreeCached: 'Question-Shape Cache · Zero Model Calls',
    modeModelValidated: 'Schema-Verified Plan',
    pinInputPlaceholder: 'Name this view',
    pinBtn: 'Pin View',
    pinnedSectionTitle: 'Pinned Views (World + Two Scenarios + One Decision)',
    pinnedEmptyNote: 'No pinned views saved in this browser.',
    openPinnedBtn: 'Open',
    renamePinnedBtn: 'Rename',
    saveRenameBtn: 'Save',
    cancelRenameBtn: 'Cancel',
    removePinnedBtn: 'Remove',
    scenariosSectionTitle: 'Two-Scenario Comparison',
    sourcesLabel: 'Verified Tool Sources',
    refBadgePrefix: 'Ref:',
    coordsLabel: 'Coordinates',
    suppressedTitle: 'Verified Data Missing — Layout Suppressed',
    samplePrompts: [
      'What is the current wave and wind state at Rotterdam port?',
      'Which ship agents operate at Mersin port?',
      'What is the live transit queue in the Bosphorus?',
      'Which documents are required to enter Piraeus port?',
    ],
    componentTitles: {
      world_viewport: 'World Focus',
      port_entry_checklist: 'Port-Entry Checklist',
      marine_weather_window: 'Marine Weather Window',
      voyage_eta_speed: 'Distance, Speed & ETA',
      port_cost_da_benchmark: 'Port Cost Benchmark',
      fuel_emissions_cii: 'Fuel & Carbon Intensity',
      port_agents_directory: 'Open-Registry Agents',
      strait_chokepoint_watch: 'Strait Transit Watch',
      vessel_particulars_card: 'Official Vessel Record',
      scenario_comparison_pair: 'Scenario',
      single_decision_action: 'Decision',
    },
  },
  el: {
    sectionTitle: 'Πυρήνας CAELUS · Αυτοσχεδιαζόμενη Οθόνη',
    sectionSubtitle:
      'Συνθέτει εγκεκριμένα ναυτιλιακά στοιχεία· κάθε αριθμός προέρχεται αποκλειστικά από επαληθευμένα εργαλεία.',
    inputLabel: 'Ναυτιλιακή ερώτηση',
    inputPlaceholder: 'π.χ. Ποια είναι η κατάσταση ανέμου και κύματος στον Πειραιά;',
    submitBtn: 'Σχεδίαση Οθόνης',
    busyBtn: 'Επαλήθευση…',
    emptyStateNote: 'Δεν έχει σχεδιαστεί ακόμη οθόνη. Ρωτήστε για λιμένα, IMO πλοίου ή στενά.',
    modeModelFreeFresh: 'Κανόνες Χωρίς Κλήση Μοντέλου',
    modeModelFreeCached: 'Μνήμη Μορφής Ερώτησης',
    modeModelValidated: 'Επαληθευμένο Σχήμα',
    pinInputPlaceholder: 'Όνομα προβολής',
    pinBtn: 'Καρφίτσωμα Προβολής',
    pinnedSectionTitle: 'Καρφιτσωμένες Προβολές',
    pinnedEmptyNote: 'Δεν υπάρχουν αποθηκευμένες προβολές.',
    openPinnedBtn: 'Άνοιγμα',
    renamePinnedBtn: 'Μετονομασία',
    saveRenameBtn: 'Αποθήκευση',
    cancelRenameBtn: 'Ακύρωση',
    removePinnedBtn: 'Διαγραφή',
    scenariosSectionTitle: 'Σύγκριση Δύο Σεναρίων',
    sourcesLabel: 'Επαληθευμένες Πηγές',
    refBadgePrefix: 'Αναφορά:',
    coordsLabel: 'Συντεταγμένες',
    suppressedTitle: 'Ελλιπή Επαληθευμένα Δεδομένα — Απόκρυψη Διάταξης',
    samplePrompts: [
      'Ποια είναι η κατάσταση κύματος και ανέμου στον λιμένα Πειραιά;',
      'Ποιοι ναυτικοί πράκτορες δραστηριοποιούνται στον λιμένα Μερσίνης;',
      'Ποια είναι η τρέχουσα ουρά διέλευσης στον Βόσπορο;',
      'Ποια έγγραφα απαιτούνται για είσοδο στον λιμένα Ρότερνταμ;',
    ],
    componentTitles: {
      world_viewport: 'Εστίαση Κόσμου',
      port_entry_checklist: 'Έλεγχος Εισόδου Λιμένα',
      marine_weather_window: 'Παράθυρο Καιρού',
      voyage_eta_speed: 'Απόσταση & Άφιξη',
      port_cost_da_benchmark: 'Κόστος Λιμένα',
      fuel_emissions_cii: 'Καύσιμα & Εκπομπές',
      port_agents_directory: 'Πράκτορες Λιμένα',
      strait_chokepoint_watch: 'Επιτήρηση Στενών',
      vessel_particulars_card: 'Στοιχεία Πλοίου',
      scenario_comparison_pair: 'Σενάριο',
      single_decision_action: 'Απόφαση',
    },
  },
  fr: {
    sectionTitle: 'Noyau CAELUS · Écran Auto-Tracé',
    sectionSubtitle:
      'Assemble uniquement des composants maritimes approuvés ; chaque chiffre provient d’une référence d’outil vérifiée.',
    inputLabel: 'Question maritime',
    inputPlaceholder: 'ex. Quel est l’état des vagues et du vent au port de Rotterdam ?',
    submitBtn: 'Tracer l’Écran',
    busyBtn: 'Vérification…',
    emptyStateNote: 'Aucun écran tracé. Posez une question sur un port, un numéro IMO ou un détroit.',
    modeModelFreeFresh: 'Résolveur Déterministe · Zéro Appel Modèle',
    modeModelFreeCached: 'Cache de Forme · Zéro Appel Modèle',
    modeModelValidated: 'Schéma Vérifié',
    pinInputPlaceholder: 'Nom de la vue',
    pinBtn: 'Épingler la Vue',
    pinnedSectionTitle: 'Vues Épinglées (Monde + Deux Scénarios + Une Décision)',
    pinnedEmptyNote: 'Aucune vue épinglée dans ce navigateur.',
    openPinnedBtn: 'Ouvrir',
    renamePinnedBtn: 'Renommer',
    saveRenameBtn: 'Enregistrer',
    cancelRenameBtn: 'Annuler',
    removePinnedBtn: 'Supprimer',
    scenariosSectionTitle: 'Comparaison de Deux Scénarios',
    sourcesLabel: 'Sources Vérifiées',
    refBadgePrefix: 'Réf :',
    coordsLabel: 'Coordonnées',
    suppressedTitle: 'Données Vérifiées Manquantes — Écran Masqué',
    samplePrompts: [
      'Quel est l’état actuel des vagues et du vent au port de Rotterdam ?',
      'Quels agents maritimes opèrent au port de Mersin ?',
      'Quelle est la file de transit en direct dans le Bosphore ?',
      'Quels documents sont requis pour entrer au port du Pirée ?',
    ],
    componentTitles: {
      world_viewport: 'Focus Monde',
      port_entry_checklist: 'Contrôle d’Entrée au Port',
      marine_weather_window: 'Fenêtre Météo Marine',
      voyage_eta_speed: 'Distance, Vitesse & ETA',
      port_cost_da_benchmark: 'Repère Coût d’Escale',
      fuel_emissions_cii: 'Carburant & Intensité Carbone',
      port_agents_directory: 'Agents Maritimes',
      strait_chokepoint_watch: 'Surveillance Détroit',
      vessel_particulars_card: 'Fiche Officielle Navire',
      scenario_comparison_pair: 'Scénario',
      single_decision_action: 'Décision',
    },
  },
};
