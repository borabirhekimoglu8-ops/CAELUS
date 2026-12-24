/** Words of the old top bar and its settings strip; the settings page of the horizon design uses the choices too. */
import type { CaelusLocale } from "../../i18n";
import type { TimeZoneMode, UnitSystemPreset } from "../../domain/mobile/mobileBridgeCopy";
import type { CurrencyCode } from "../../domain/ports/portLocaleUnits";

export const TOPBAR_V6_COPY: Record<
  CaelusLocale,
  {
    toolsLabel: string;
    toolsAria: string;
    workspaceGroup: string;
    viewGroup: string;
    daemonOnlineShort: string;
    daemonOfflineShort: string;
    lightingAria: string;
    shipBellLabel: string;
    shipBellAria: string;
    bridgeBtnLabel: string;
    bridgeBtnAria: string;
    languageLabel: string;
    languageAria: string;
    unitsLabel: string;
    unitsAria: string;
    unitPresets: Record<UnitSystemPreset, string>;
    timeZoneLabel: string;
    timeZoneAria: string;
    timeZoneModes: Record<TimeZoneMode, string>;
    currencyLabel: string;
    currencyAria: string;
    currencyOptions: Record<CurrencyCode, string>;
    compareLabel: string;
    compareAria: string;
  }
> = {
  tr: {
    toolsLabel: "Ayarlar",
    toolsAria: "Ayarlar, görünüm ve tanılama panelini aç veya kapat",
    workspaceGroup: "ÇALIŞMA ALANI",
    viewGroup: "AYARLAR › TANILAMA",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Çevrimdışı",
    lightingAria: "Gündüz, alacakaranlık ve gece aydınlatma teması",
    shipBellLabel: "Kritik Çan",
    shipBellAria: "Yalnızca kritik uyarılar için kısa gemi çanı sesini aç veya kapat",
    bridgeBtnLabel: "Köprü Gece",
    bridgeBtnAria: "Köprü Gece Modunu aç veya kapat (kırmızı gece görüşü)",
    languageLabel: "Dil",
    languageAria: "Uygulama dilini seç",
    unitsLabel: "Birimler",
    unitsAria: "Mesafe, hız, derinlik ve sıcaklık birimi seç",
    unitPresets: {
      nautical: "Denizcilik (NM · kn · m · °C)",
      metric: "Metrik (km · km/h · m · °C)",
      imperial_depth: "Ayak / °F (NM · kn · ft · °F)",
    },
    timeZoneLabel: "Saat Dilimi",
    timeZoneAria: "Saat dilimi görünümünü seç",
    timeZoneModes: { utc: "UTC", local: "Cihaz Yerel", ship_port: "Gemi / Liman Yerel" },
    currencyLabel: "Para Birimi",
    currencyAria: "Tercih edilen para birimini seç",
    currencyOptions: { EUR: "EUR (€)", USD: "USD ($)", GBP: "GBP (£)", TRY: "TRY (₺)" },
    compareLabel: "Karşılaştır",
    compareAria: "İki gemi veya iki limanı yan yana karşılaştır",
  },
  en: {
    toolsLabel: "Settings",
    toolsAria: "Toggle settings, appearance, and diagnostics panel",
    workspaceGroup: "WORKSPACE",
    viewGroup: "SETTINGS › DIAGNOSTICS",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Offline",
    lightingAria: "Day, dusk, and night lighting theme",
    shipBellLabel: "Alert Bell",
    shipBellAria: "Toggle short ship-bell sound for critical alerts only",
    bridgeBtnLabel: "Bridge Night",
    bridgeBtnAria: "Toggle Bridge Night Mode (red-light night vision)",
    languageLabel: "Language",
    languageAria: "Select application language",
    unitsLabel: "Units",
    unitsAria: "Select distance, speed, depth and temperature units",
    unitPresets: {
      nautical: "Nautical (NM · kn · m · °C)",
      metric: "Metric (km · km/h · m · °C)",
      imperial_depth: "Feet / °F (NM · kn · ft · °F)",
    },
    timeZoneLabel: "Time Zone",
    timeZoneAria: "Select timestamp time zone",
    timeZoneModes: { utc: "UTC", local: "Device Local", ship_port: "Ship / Port Local" },
    currencyLabel: "Currency",
    currencyAria: "Select preferred display currency",
    currencyOptions: { EUR: "EUR (€)", USD: "USD ($)", GBP: "GBP (£)", TRY: "TRY (₺)" },
    compareLabel: "Compare",
    compareAria: "Compare two ships or two ports side by side",
  },
  el: {
    toolsLabel: "Ρυθμίσεις",
    toolsAria: "Άνοιγμα ή κλείσιμο ρυθμίσεων, εμφάνισης και διαγνωστικών",
    workspaceGroup: "ΧΩΡΟΣ ΕΡΓΑΣΙΑΣ",
    viewGroup: "ΡΥΘΜΙΣΕΙΣ › ΔΙΑΓΝΩΣΤΙΚΑ",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Εκτός σύνδεσης",
    lightingAria: "Θέμα φωτισμού ημέρας, λυκόφωτος και νύχτας",
    shipBellLabel: "Καμπάνα",
    shipBellAria: "Ενεργοποίηση ή απενεργοποίηση σύντομης καμπάνας πλοίου για κρίσιμες ειδοποιήσεις",
    bridgeBtnLabel: "Νύχτα Γέφυρας",
    bridgeBtnAria: "Εναλλαγή Νυχτερινής Λειτουργίας Γέφυρας",
    languageLabel: "Γλώσσα",
    languageAria: "Επιλογή γλώσσας εφαρμογής",
    unitsLabel: "Μονάδες",
    unitsAria: "Επιλογή μονάδων απόστασης, ταχύτητας, βάθους και θερμοκρασίας",
    unitPresets: {
      nautical: "Ναυτικές (NM · kn · m · °C)",
      metric: "Μετρικές (km · km/h · m · °C)",
      imperial_depth: "Πόδια / °F (NM · kn · ft · °F)",
    },
    timeZoneLabel: "Ζώνη Ώρας",
    timeZoneAria: "Επιλογή ζώνης ώρας",
    timeZoneModes: { utc: "UTC", local: "Τοπική Συσκευής", ship_port: "Τοπική Πλοίου / Λιμένα" },
    currencyLabel: "Νόμισμα",
    currencyAria: "Επιλογή προτιμώμενου νομίσματος",
    currencyOptions: { EUR: "EUR (€)", USD: "USD ($)", GBP: "GBP (£)", TRY: "TRY (₺)" },
    compareLabel: "Σύγκριση",
    compareAria: "Σύγκριση δύο πλοίων ή δύο λιμανιών δίπλα-δίπλα",
  },
  fr: {
    toolsLabel: "Paramètres",
    toolsAria: "Ouvrir ou fermer les paramètres, l’apparence et le diagnostic",
    workspaceGroup: "ESPACE DE TRAVAIL",
    viewGroup: "PARAMÈTRES › DIAGNOSTIC",
    daemonOnlineShort: "127.0.0.1:8787",
    daemonOfflineShort: "Hors ligne",
    lightingAria: "Thème d’éclairage jour, crépuscule et nuit",
    shipBellLabel: "Cloche",
    shipBellAria: "Activer ou désactiver la courte cloche de bord pour les alertes critiques uniquement",
    bridgeBtnLabel: "Nuit Passerelle",
    bridgeBtnAria: "Activer ou quitter le Mode Nuit Passerelle (lumière rouge)",
    languageLabel: "Langue",
    languageAria: "Choisir la langue de l’application",
    unitsLabel: "Unités",
    unitsAria: "Choisir les unités de distance, vitesse, profondeur et température",
    unitPresets: {
      nautical: "Nautique (NM · kn · m · °C)",
      metric: "Métrique (km · km/h · m · °C)",
      imperial_depth: "Pieds / °F (NM · kn · ft · °F)",
    },
    timeZoneLabel: "Fuseau Horaire",
    timeZoneAria: "Choisir le fuseau horaire d’affichage",
    timeZoneModes: { utc: "UTC", local: "Local Appareil", ship_port: "Local Navire / Port" },
    currencyLabel: "Devise",
    currencyAria: "Choisir la devise préférée",
    currencyOptions: { EUR: "EUR (€)", USD: "USD ($)", GBP: "GBP (£)", TRY: "TRY (₺)" },
    compareLabel: "Comparer",
    compareAria: "Comparer deux navires ou deux ports côte à côte",
  },
};
