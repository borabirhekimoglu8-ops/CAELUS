/**
 * CAELUS Task 11 PR 6 — 4-Locale Copy Dictionary for Mobile Tabs, Swipe Cards,
 * Reusable Bridge Night Mode & User Regional Preferences (TR / EN / EL / FR).
 *
 * Strictly zero banned phrases and zero Turkish-only characters in non-TR locales.
 */
import type { CaelusLocale } from '../../i18n';
import type { CurrencyCode } from '../ports/portLocaleUnits';

export type MobileTabId = 'filo' | 'sefer' | 'cekirdek' | 'sirket';
export type UnitSystemPreset = 'nautical' | 'metric' | 'imperial_depth';
export type TimeZoneMode = 'utc' | 'local' | 'ship_port';

export interface MobileBridgeCopy {
  readonly mobileNavAria: string;
  readonly mobileSubNavAria: string;
  readonly tabs: Record<MobileTabId, string>;
  readonly swipeHintRight: string;
  readonly swipeHintLeft: string;
  readonly swipeAckBtn: string;
  readonly swipeRestoreBtn: string;
  readonly acknowledgedBadge: string;
  readonly swipeAriaHelp: string;

  readonly bridgeBtnLabel: string;
  readonly bridgeBtnAria: string;
  readonly bridgeQuickActionTitle: string;
  readonly bridgeQuickActionSubtitle: string;
  readonly bridgeTitle: string;
  readonly bridgeDialogAria: string;
  readonly bridgeSubtitle: string;
  readonly bridgeAirgapBadge: string;
  readonly bridgeAirgapDetail: string;
  readonly bridgeNoData: string;
  readonly bridgeVesselTile: string;
  readonly bridgeCorridorTile: string;
  readonly bridgeSpeedCourseTile: string;
  readonly bridgeSeaStateTile: string;
  readonly bridgeVisibilityUkcTile: string;
  readonly bridgeAlertsTile: string;
  readonly bridgeNoActiveAlerts: string;
  readonly bridgeAlertsCount: (n: number) => string;
  readonly bridgeLastObserved: string;
  readonly bridgeFullscreenEnter: string;
  readonly bridgeFullscreenExit: string;
  readonly bridgeAutoDimOn: string;
  readonly bridgeAutoDimOff: string;
  readonly bridgeDimmedStatus: string;
  readonly bridgeActiveStatus: string;
  readonly bridgeBrightnessLabel: string;
  readonly bridgeDimDownAria: string;
  readonly bridgeDimUpAria: string;
  readonly bridgeAlwaysOnTopOn: string;
  readonly bridgeAlwaysOnTopOff: string;
  readonly bridgeVoiceSlotTitle: string;
  readonly bridgeExitBtn: string;
  readonly bridgeQuickNavMap: string;
  readonly bridgeQuickNavShip: string;
  readonly bridgeQuickNavPort: string;
  readonly bridgeQuickNavCore: string;

  readonly prefsGroupLabel: string;
  readonly languageLabel: string;
  readonly languageAria: string;
  readonly unitsLabel: string;
  readonly unitsAria: string;
  readonly unitPresets: Record<UnitSystemPreset, string>;
  readonly timeZoneLabel: string;
  readonly timeZoneAria: string;
  readonly timeZoneModes: Record<TimeZoneMode, string>;
  readonly currencyLabel: string;
  readonly currencyAria: string;
  readonly currencyOptions: Record<CurrencyCode, string>;
  readonly fxSourceDatePrefix: string;
  readonly fxOriginalNote: string;
}

export const MOBILE_BRIDGE_COPY_BY_LOCALE: Record<CaelusLocale, MobileBridgeCopy> = {
  tr: {
    mobileNavAria: 'Mobil ana sekmeler',
    mobileSubNavAria: 'Bölüm alt ekranları',
    tabs: {
      filo: 'Filo',
      sefer: 'Sefer',
      cekirdek: 'Çekirdek',
      sirket: 'Şirket',
    },
    swipeHintRight: 'Sağa kaydır: Aç',
    swipeHintLeft: 'Sola kaydır: Okundu',
    swipeAckBtn: 'Okundu',
    swipeRestoreBtn: 'Geri al',
    acknowledgedBadge: 'Okundu',
    swipeAriaHelp: 'Sağa kaydırarak açın veya sola kaydırarak okundu işaretleyin',

    bridgeBtnLabel: 'Köprü Gece',
    bridgeBtnAria: 'Köprü Gece Modunu aç veya kapat (kırmızı gece görüşü)',
    bridgeQuickActionTitle: 'Köprü Gece Modu (Kırmızı Gece Görüşü)',
    bridgeQuickActionSubtitle: 'Kırmızı palet, büyük dokunma alanları, otomatik karartma, tam ekran — ECDIS/OT bağlantısı yoktur',
    bridgeTitle: 'KÖPRÜ GECE MODU',
    bridgeDialogAria: 'Köprü Gece Modu kırmızı gece görüşü ekranı',
    bridgeSubtitle: 'Kırmızı ışık gece görüşü koruması · Bağımsız karar desteği',
    bridgeAirgapBadge: 'ECDIS / OT BAĞLANTISI YOK · IACS UR E26/E27',
    bridgeAirgapDetail: 'Bu ekran ECDIS, gemi NMEA ağı veya gemi OT ağlarına hiçbir zaman bağlanmaz.',
    bridgeNoData: 'Veri yok',
    bridgeVesselTile: 'SEÇİLİ GEMİ',
    bridgeCorridorTile: 'SEFER KORİDORU',
    bridgeSpeedCourseTile: 'HIZ / ROTA',
    bridgeSeaStateTile: 'RÜZGAR / DALGA',
    bridgeVisibilityUkcTile: 'GÖRÜŞ / UKC',
    bridgeAlertsTile: 'AKTİF UYARILAR',
    bridgeNoActiveAlerts: 'Aktif kritik uyarı yok',
    bridgeAlertsCount: (n) => `${n} aktif uyarı`,
    bridgeLastObserved: 'Son gerçek veri',
    bridgeFullscreenEnter: 'Tam Ekran',
    bridgeFullscreenExit: 'Tam Ekrandan Çık',
    bridgeAutoDimOn: 'Oto Karartma: Açık',
    bridgeAutoDimOff: 'Oto Karartma: Kapalı',
    bridgeDimmedStatus: 'BEKLEME KARARTMASI AKTİF · Dokunarak uyandırın',
    bridgeActiveStatus: 'KÖPRÜ GECE GÖRÜŞÜ AKTİF',
    bridgeBrightnessLabel: 'Parlaklık',
    bridgeDimDownAria: 'Köprü parlaklığını azalt',
    bridgeDimUpAria: 'Köprü parlaklığını artır',
    bridgeAlwaysOnTopOn: 'Üstte Tut: Açık',
    bridgeAlwaysOnTopOff: 'Üstte Tut: Kapalı',
    bridgeVoiceSlotTitle: 'Kaptan Ses Kanalı',
    bridgeExitBtn: 'Köprü Modundan Çık',
    bridgeQuickNavMap: 'Harita',
    bridgeQuickNavShip: 'Gemi',
    bridgeQuickNavPort: 'Liman / Sefer',
    bridgeQuickNavCore: 'Çekirdek',

    prefsGroupLabel: 'BÖLGE & BİRİMLER',
    languageLabel: 'Dil',
    languageAria: 'Uygulama dilini seç',
    unitsLabel: 'Birimler',
    unitsAria: 'Mesafe, hız, derinlik ve sıcaklık birimi seç',
    unitPresets: {
      nautical: 'Denizcilik (NM · kn · m · °C)',
      metric: 'Metrik (km · km/h · m · °C)',
      imperial_depth: 'Ayak / °F (NM · kn · ft · °F)',
    },
    timeZoneLabel: 'Saat Dilimi',
    timeZoneAria: 'Saat dilimi görünümünü seç',
    timeZoneModes: {
      utc: 'UTC',
      local: 'Cihaz Yerel',
      ship_port: 'Gemi / Liman Yerel',
    },
    currencyLabel: 'Para Birimi',
    currencyAria: 'Tercih edilen para birimini seç',
    currencyOptions: {
      EUR: 'EUR (€)',
      USD: 'USD ($)',
      GBP: 'GBP (£)',
      TRY: 'TRY (₺)',
    },
    fxSourceDatePrefix: 'AMB kuru',
    fxOriginalNote: 'Kaynak para birimi',
  },
  en: {
    mobileNavAria: 'Mobile primary tabs',
    mobileSubNavAria: 'Section views',
    tabs: {
      filo: 'Fleet',
      sefer: 'Voyage',
      cekirdek: 'Core',
      sirket: 'Company',
    },
    swipeHintRight: 'Swipe right: Open',
    swipeHintLeft: 'Swipe left: Acknowledge',
    swipeAckBtn: 'Done',
    swipeRestoreBtn: 'Restore',
    acknowledgedBadge: 'Acknowledged',
    swipeAriaHelp: 'Swipe right to open or swipe left to acknowledge',

    bridgeBtnLabel: 'Bridge Night',
    bridgeBtnAria: 'Toggle Bridge Night Mode (red-light night vision)',
    bridgeQuickActionTitle: 'Bridge Night Mode (Red-Light Night Vision)',
    bridgeQuickActionSubtitle: 'Red palette, large touch targets, auto-dim, full screen — zero ECDIS/OT link',
    bridgeTitle: 'BRIDGE NIGHT MODE',
    bridgeDialogAria: 'Bridge Night Mode red-light night vision screen',
    bridgeSubtitle: 'Red-light night vision protection · Standalone decision support',
    bridgeAirgapBadge: 'NO ECDIS / OT LINK · IACS UR E26/E27',
    bridgeAirgapDetail: 'This screen never connects to ECDIS, vessel NMEA buses, or ship OT networks.',
    bridgeNoData: 'No data',
    bridgeVesselTile: 'SELECTED VESSEL',
    bridgeCorridorTile: 'VOYAGE CORRIDOR',
    bridgeSpeedCourseTile: 'SPEED / COURSE',
    bridgeSeaStateTile: 'WIND / WAVE',
    bridgeVisibilityUkcTile: 'VISIBILITY / UKC',
    bridgeAlertsTile: 'ACTIVE ALERTS',
    bridgeNoActiveAlerts: 'No active critical alerts',
    bridgeAlertsCount: (n) => `${n} active alert${n === 1 ? '' : 's'}`,
    bridgeLastObserved: 'Last real data',
    bridgeFullscreenEnter: 'Full Screen',
    bridgeFullscreenExit: 'Exit Full Screen',
    bridgeAutoDimOn: 'Auto-Dim: On',
    bridgeAutoDimOff: 'Auto-Dim: Off',
    bridgeDimmedStatus: 'IDLE DIM ACTIVE · Touch to wake',
    bridgeActiveStatus: 'BRIDGE NIGHT VISION ACTIVE',
    bridgeBrightnessLabel: 'Brightness',
    bridgeDimDownAria: 'Decrease bridge brightness',
    bridgeDimUpAria: 'Increase bridge brightness',
    bridgeAlwaysOnTopOn: 'Always on Top: On',
    bridgeAlwaysOnTopOff: 'Always on Top: Off',
    bridgeVoiceSlotTitle: 'Captain Voice Channel',
    bridgeExitBtn: 'Exit Bridge Mode',
    bridgeQuickNavMap: 'Map',
    bridgeQuickNavShip: 'Ship',
    bridgeQuickNavPort: 'Port / Voyage',
    bridgeQuickNavCore: 'Core',

    prefsGroupLabel: 'LOCALE & UNITS',
    languageLabel: 'Language',
    languageAria: 'Select application language',
    unitsLabel: 'Units',
    unitsAria: 'Select distance, speed, depth and temperature units',
    unitPresets: {
      nautical: 'Nautical (NM · kn · m · °C)',
      metric: 'Metric (km · km/h · m · °C)',
      imperial_depth: 'Feet / °F (NM · kn · ft · °F)',
    },
    timeZoneLabel: 'Time Zone',
    timeZoneAria: 'Select timestamp time zone',
    timeZoneModes: {
      utc: 'UTC',
      local: 'Device Local',
      ship_port: 'Ship / Port Local',
    },
    currencyLabel: 'Currency',
    currencyAria: 'Select preferred display currency',
    currencyOptions: {
      EUR: 'EUR (€)',
      USD: 'USD ($)',
      GBP: 'GBP (£)',
      TRY: 'TRY (₺)',
    },
    fxSourceDatePrefix: 'ECB rate',
    fxOriginalNote: 'Source currency',
  },
  el: {
    mobileNavAria: 'Κύριες καρτέλες κινητού',
    mobileSubNavAria: 'Υποενότητες τομέα',
    tabs: {
      filo: 'Στόλος',
      sefer: 'Ταξίδι',
      cekirdek: 'Πυρήνας',
      sirket: 'Εταιρεία',
    },
    swipeHintRight: 'Σύρετε δεξιά: Άνοιγμα',
    swipeHintLeft: 'Σύρετε αριστερά: Επιβεβαίωση',
    swipeAckBtn: 'Ελήφθη',
    swipeRestoreBtn: 'Επαναφορά',
    acknowledgedBadge: 'Επιβεβαιωμένο',
    swipeAriaHelp: 'Σύρετε δεξιά για άνοιγμα ή αριστερά για επιβεβαίωση',

    bridgeBtnLabel: 'Νύχτα Γέφυρας',
    bridgeBtnAria: 'Εναλλαγή Νυχτερινής Λειτουργίας Γέφυρας',
    bridgeQuickActionTitle: 'Νυχτερινή Λειτουργία Γέφυρας (Κόκκινος φωτισμός)',
    bridgeQuickActionSubtitle: 'Κόκκινη παλέτα, μεγάλα πλήκτρα αφής, αυτόματη εξασθένηση, πλήρης οθόνη — χωρίς σύνδεση ECDIS/OT',
    bridgeTitle: 'ΝΥΧΤΕΡΙΝΗ ΛΕΙΤΟΥΡΓΙΑ ΓΕΦΥΡΑΣ',
    bridgeDialogAria: 'Οθόνη νυχτερινής όρασης γέφυρας με κόκκινο φως',
    bridgeSubtitle: 'Προστασία νυχτερινής όρασης · Αυτόνομη υποστήριξη αποφάσεων',
    bridgeAirgapBadge: 'ΧΩΡΙΣ ΣΥΝΔΕΣΗ ECDIS / OT · IACS UR E26/E27',
    bridgeAirgapDetail: 'Αυτή η οθόνη δεν συνδέεται ποτέ με ECDIS, δίκτυο NMEA ή δίκτυο OT του πλοίου.',
    bridgeNoData: 'Χωρίς δεδομένα',
    bridgeVesselTile: 'ΕΠΙΛΕΓΜΕΝΟ ΠΛΟΙΟ',
    bridgeCorridorTile: 'ΔΙΑΔΡΟΜΟΣ ΤΑΞΙΔΙΟΥ',
    bridgeSpeedCourseTile: 'ΤΑΧΥΤΗΤΑ / ΠΟΡΕΙΑ',
    bridgeSeaStateTile: 'ΑΝΕΜΟΣ / ΚΥΜΑ',
    bridgeVisibilityUkcTile: 'ΟΡΑΤΟΤΗΤΑ / UKC',
    bridgeAlertsTile: 'ΕΝΕΡΓΕΣ ΕΙΔΟΠΟΙΗΣΕΙΣ',
    bridgeNoActiveAlerts: 'Καμία ενεργή κρίσιμη ειδοποίηση',
    bridgeAlertsCount: (n) => `${n} ενεργές ειδοποιήσεις`,
    bridgeLastObserved: 'Τελευταία πραγματικά δεδομένα',
    bridgeFullscreenEnter: 'Πλήρης Οθόνη',
    bridgeFullscreenExit: 'Έξοδος Πλήρους Οθόνης',
    bridgeAutoDimOn: 'Αυτόματη Εξασθένηση: Ναι',
    bridgeAutoDimOff: 'Αυτόματη Εξασθένηση: Όχι',
    bridgeDimmedStatus: 'ΑΥΤΟΜΑΤΗ ΕΞΑΣΘΕΝΗΣΗ · Αγγίξτε για επαναφορά',
    bridgeActiveStatus: 'ΝΥΧΤΕΡΙΝΗ ΟΡΑΣΗ ΓΕΦΥΡΑΣ ΕΝΕΡΓΗ',
    bridgeBrightnessLabel: 'Φωτεινότητα',
    bridgeDimDownAria: 'Μείωση φωτεινότητας γέφυρας',
    bridgeDimUpAria: 'Αύξηση φωτεινότητας γέφυρας',
    bridgeAlwaysOnTopOn: 'Πάντα στην Κορυφή: Ναι',
    bridgeAlwaysOnTopOff: 'Πάντα στην Κορυφή: Όχι',
    bridgeVoiceSlotTitle: 'Φωνητικό Κανάλι Πλοιάρχου',
    bridgeExitBtn: 'Έξοδος Λειτουργίας Γέφυρας',
    bridgeQuickNavMap: 'Χάρτης',
    bridgeQuickNavShip: 'Πλοίο',
    bridgeQuickNavPort: 'Λιμένας / Ταξίδι',
    bridgeQuickNavCore: 'Πυρήνας',

    prefsGroupLabel: 'ΓΛΩΣΣΑ & ΜΟΝΑΔΕΣ',
    languageLabel: 'Γλώσσα',
    languageAria: 'Επιλογή γλώσσας εφαρμογής',
    unitsLabel: 'Μονάδες',
    unitsAria: 'Επιλογή μονάδων απόστασης, ταχύτητας, βάθους και θερμοκρασίας',
    unitPresets: {
      nautical: 'Ναυτικές (NM · kn · m · °C)',
      metric: 'Μετρικές (km · km/h · m · °C)',
      imperial_depth: 'Πόδια / °F (NM · kn · ft · °F)',
    },
    timeZoneLabel: 'Ζώνη Ώρας',
    timeZoneAria: 'Επιλογή ζώνης ώρας',
    timeZoneModes: {
      utc: 'UTC',
      local: 'Τοπική Συσκευής',
      ship_port: 'Τοπική Πλοίου / Λιμένα',
    },
    currencyLabel: 'Νόμισμα',
    currencyAria: 'Επιλογή προτιμώμενου νομίσματος',
    currencyOptions: {
      EUR: 'EUR (€)',
      USD: 'USD ($)',
      GBP: 'GBP (£)',
      TRY: 'TRY (₺)',
    },
    fxSourceDatePrefix: 'Ισοτιμία ΕΚΤ',
    fxOriginalNote: 'Νόμισμα πηγής',
  },
  fr: {
    mobileNavAria: 'Onglets principaux mobiles',
    mobileSubNavAria: 'Sous-vues de section',
    tabs: {
      filo: 'Flotte',
      sefer: 'Voyage',
      cekirdek: 'Noyau',
      sirket: 'Société',
    },
    swipeHintRight: 'Glisser à droite : Ouvrir',
    swipeHintLeft: 'Glisser à gauche : Acquitter',
    swipeAckBtn: 'Vu',
    swipeRestoreBtn: 'Rétablir',
    acknowledgedBadge: 'Acquitté',
    swipeAriaHelp: 'Glissez à droite pour ouvrir ou à gauche pour acquitter',

    bridgeBtnLabel: 'Nuit Passerelle',
    bridgeBtnAria: 'Activer ou quitter le Mode Nuit Passerelle (lumière rouge)',
    bridgeQuickActionTitle: 'Mode Nuit Passerelle (Vision nocturne rouge)',
    bridgeQuickActionSubtitle: 'Palette rouge, grandes zones tactiles, atténuation auto, plein écran — sans lien ECDIS/OT',
    bridgeTitle: 'MODE NUIT PASSERELLE',
    bridgeDialogAria: 'Écran de vision nocturne rouge pour passerelle',
    bridgeSubtitle: 'Préservation vision nocturne · Aide à la décision autonome',
    bridgeAirgapBadge: 'AUCUN LIEN ECDIS / OT · IACS UR E26/E27',
    bridgeAirgapDetail: 'Cet écran ne se connecte jamais à l’ECDIS, au bus NMEA ou au réseau OT du navire.',
    bridgeNoData: 'Aucune donnée',
    bridgeVesselTile: 'NAVIRE SÉLECTIONNÉ',
    bridgeCorridorTile: 'CORRIDOR DE VOYAGE',
    bridgeSpeedCourseTile: 'VITESSE / CAP',
    bridgeSeaStateTile: 'VENT / HOULE',
    bridgeVisibilityUkcTile: 'VISIBILITÉ / UKC',
    bridgeAlertsTile: 'ALERTES ACTIVES',
    bridgeNoActiveAlerts: 'Aucune alerte critique active',
    bridgeAlertsCount: (n) => `${n} alerte${n === 1 ? '' : 's'} active${n === 1 ? '' : 's'}`,
    bridgeLastObserved: 'Dernière donnée réelle',
    bridgeFullscreenEnter: 'Plein Écran',
    bridgeFullscreenExit: 'Quitter Plein Écran',
    bridgeAutoDimOn: 'Atténuation Auto : Oui',
    bridgeAutoDimOff: 'Atténuation Auto : Non',
    bridgeDimmedStatus: 'ATTÉNUATION VEILLE · Touchez pour réveiller',
    bridgeActiveStatus: 'VISION NOCTURNE PASSERELLE ACTIVE',
    bridgeBrightnessLabel: 'Luminosité',
    bridgeDimDownAria: 'Réduire la luminosité passerelle',
    bridgeDimUpAria: 'Augmenter la luminosité passerelle',
    bridgeAlwaysOnTopOn: 'Toujours au Premier Plan : Oui',
    bridgeAlwaysOnTopOff: 'Toujours au Premier Plan : Non',
    bridgeVoiceSlotTitle: 'Canal Vocal Commandant',
    bridgeExitBtn: 'Quitter le Mode Passerelle',
    bridgeQuickNavMap: 'Carte',
    bridgeQuickNavShip: 'Navire',
    bridgeQuickNavPort: 'Port / Voyage',
    bridgeQuickNavCore: 'Noyau',

    prefsGroupLabel: 'LANGUE & UNITÉS',
    languageLabel: 'Langue',
    languageAria: 'Choisir la langue de l’application',
    unitsLabel: 'Unités',
    unitsAria: 'Choisir les unités de distance, vitesse, profondeur et température',
    unitPresets: {
      nautical: 'Nautique (NM · kn · m · °C)',
      metric: 'Métrique (km · km/h · m · °C)',
      imperial_depth: 'Pieds / °F (NM · kn · ft · °F)',
    },
    timeZoneLabel: 'Fuseau Horaire',
    timeZoneAria: 'Choisir le fuseau horaire d’affichage',
    timeZoneModes: {
      utc: 'UTC',
      local: 'Local Appareil',
      ship_port: 'Local Navire / Port',
    },
    currencyLabel: 'Devise',
    currencyAria: 'Choisir la devise préférée',
    currencyOptions: {
      EUR: 'EUR (€)',
      USD: 'USD ($)',
      GBP: 'GBP (£)',
      TRY: 'TRY (₺)',
    },
    fxSourceDatePrefix: 'Taux BCE',
    fxOriginalNote: 'Devise source',
  },
};
