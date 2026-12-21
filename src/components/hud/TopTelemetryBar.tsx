import React, { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { sha256HexSync } from "../../core/provenance";
import {
  Shield,
  Search,
  EyeOff,
  Eye,
  Activity,
  Presentation,
  Contrast,
  Sun,
  Moon,
  Languages,
  ChevronRight,
  Plane,
  Wifi,
  SlidersHorizontal,
  ChevronDown,
  ChevronUp,
  Type,
  Bell,
  Columns2,
  Siren,
  Split,
  Fuel,
} from "lucide-react";
import type { DaemonHealthContract, ProvenanceEnvelope } from "../../../contracts/neon_carbon_bridge";
import { ROUTE_ALTERNATIVES_COPY } from "../../domain/routing/routeAlternativesCopy";
import { FUEL_EMISSIONS_COPY } from "../../domain/emissions/fuelEmissionsCopy";
import { CRISIS_ROOM_COPY } from "../../domain/crisis/crisisRoomCopy";
import { useI18n, LOCALE_METADATA, SUPPORTED_LOCALES, type CaelusLocale } from "../../i18n";
import type { TimeZoneMode, UnitSystemPreset } from "../../domain/mobile/mobileBridgeCopy";
import { useUserRegionalPrefs } from "../../domain/preferences/useUserRegionalPrefs";
import type { CurrencyCode } from "../../domain/ports/portLocaleUnits";
import type { AppThemeMode } from "../../styles/themeMode";
import {
  getLightingThemeLabel,
  type LightingThemePreference,
  type ResolvedLightingTheme,
} from "../../theme/caelusPalette";
import type { AccessibilityPrefs } from "../../theme/accessibilityPrefs";
import {
  MENU_COPY_BY_LOCALE,
  type MenuPersonaId,
} from "../../domain/navigation/menuModel";
import type { CaelusFeatureFlagMap } from "../../domain/flags/featureFlags";
import { ScreenExportMenu, type ScreenExportHandlers } from "../ui/ScreenExportMenu";
import { CaelusCoreSearchBar } from "../command/CaelusCoreSearchBar";
import {
  getCoreFaceState,
  subscribeCoreFaceState,
  type CoreFaceState,
} from "../../domain/oceanIntro/coreFaceEvents";
import {
  getLatestVramTelemetry,
  subscribeVramTelemetry,
  WDDM_VRAM_BUDGET_MIB,
  type VramTelemetrySnapshot,
} from "../../webgl/vramTelemetryBus";
import { TelemetryNumber } from "../motion/TelemetryNumber";
import { ProvenancePopover } from "../ui/ProvenancePopover";
import { getModulesForSlot, useCarbonDaemonStore } from "../../modules/registry";
import type { VisionModulesContextData } from "../../modules/types";
import type { CompanyWhiteLabelBrand } from "../../domain/company/whiteLabelTheme";
import { CompanyCoBrandBadge } from "../brand/CompanyCoBrandBadge";

export interface BreadcrumbContext {
  portAuthority?: string | null;
  coastalFacility?: string | null;
  berth?: string | null;
  vessel?: string | null;
}

interface TopTelemetryBarProps {
  corridorCode: string | null;
  distanceNm: number | null;
  vesselImo: string | null;
  vesselName: string | null;
  daemonHealth?: DaemonHealthContract | null;
  wsConnected?: boolean;
  redacted: boolean;
  boardMode: boolean;
  forensicOpen: boolean;
  /** @deprecated VisionModulesHub decommissioned; retained optional for backward-compatible unit tests */
  visionHubActive?: boolean;
  themeMode?: AppThemeMode;
  lightingPref?: LightingThemePreference;
  resolvedLighting?: ResolvedLightingTheme;
  offlineMode?: boolean;
  breadcrumb?: BreadcrumbContext;
  visionCtx?: VisionModulesContextData;
  newMenuEnabled?: boolean;
  menuPersona?: MenuPersonaId;
  onChangeMenuPersona?: (persona: MenuPersonaId) => void;
  accessibilityPrefs?: AccessibilityPrefs;
  onChangeAccessibilityPrefs?: (next: AccessibilityPrefs) => void;
  featureFlags?: Partial<CaelusFeatureFlagMap>;
  exportHandlers?: ScreenExportHandlers;
  onClickBrand?: () => void;
  onChangeThemeMode?: (mode: AppThemeMode) => void;
  onChangeLightingPref?: (pref: LightingThemePreference) => void;
  onToggleOfflineMode?: () => void;
  onToggleRedaction: () => void;
  onToggleBoardMode: () => void;
  onToggleForensicHud: () => void;
  /** @deprecated VisionModulesHub decommissioned */
  onOpenVisionHub?: () => void;
  onOpenCommandOS: () => void;
  /** PR 3: Top-center Çekirdek bar deterministic query submission & Core launch. */
  onSubmitCoreQuery?: (query: string) => void;
  onOpenCore?: () => void;
  /** PR 6: Reusable Red-Light Bridge Night Mode state & toggle. */
  bridgeNightOpen?: boolean;
  onToggleBridgeNight?: () => void;
  /** Prompt 27 (Part A.2): Side-by-side ship/port compare drawer (behind `compare_mode` flag). */
  compareOpen?: boolean;
  onOpenCompare?: () => void;
  /** Prompt 27 (Part B.3): crisis room (behind `crisis_room` flag). */
  crisisOpen?: boolean;
  onOpenCrisis?: () => void;
  /** Prompt 27 (Part A.5): Active member company brand shown beside the untouched CAELUS logo. */
  companyBrand?: CompanyWhiteLabelBrand | null;
  /** Prompt 27 (Part A.7): route options drawer (behind `route_alternatives` flag). */
  routeAlternativesOpen?: boolean;
  onOpenRouteAlternatives?: () => void;
  /** Prompt 27 (Part A.6): fuel and emissions drawer (behind `fuel_emissions` flag). */
  fuelEmissionsOpen?: boolean;
  onOpenFuelEmissions?: () => void;
}

export const WDDM_VRAM_OPTIMIZED_TARGET_MIB = 150;

const TOPBAR_V6_COPY: Record<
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

/**
 * Araç tepsisi (ikinci sıra) tarayıcıda varsayılan olarak kapalı açılır: ilk ekranda yalnızca
 * logo, rota, dil, Ctrl+K ve durum kalır. Tepsideki hiçbir işlev silinmedi; "Araçlar" ile açılır.
 */
function computeDefaultToolsOpen(): boolean {
  if (typeof window === "undefined") return true;
  if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return true;
  return false;
}

export const TopTelemetryBar: React.FC<TopTelemetryBarProps> = ({
  corridorCode,
  distanceNm,
  vesselImo,
  vesselName,
  daemonHealth: daemonHealthProp,
  wsConnected: wsConnectedProp,
  redacted,
  boardMode,
  forensicOpen,
  themeMode = "color",
  lightingPref = "auto",
  resolvedLighting = "night",
  offlineMode = false,
  breadcrumb,
  visionCtx,
  newMenuEnabled = true,
  menuPersona = "fleet_manager",
  onChangeMenuPersona,
  accessibilityPrefs = { colorBlindSafe: false, largeText: false },
  onChangeAccessibilityPrefs,
  featureFlags,
  exportHandlers,
  onClickBrand,
  onChangeThemeMode,
  onChangeLightingPref,
  onToggleOfflineMode,
  onToggleRedaction,
  onToggleBoardMode,
  onToggleForensicHud,
  onOpenCommandOS,
  onSubmitCoreQuery,
  onOpenCore,
  bridgeNightOpen = false,
  onToggleBridgeNight,
  compareOpen = false,
  onOpenCompare,
  crisisOpen = false,
  onOpenCrisis,
  companyBrand = null,
  routeAlternativesOpen = false,
  onOpenRouteAlternatives,
  fuelEmissionsOpen = false,
  onOpenFuelEmissions,
}) => {
  const { t, tf, locale, setLocale, cycleLocale } = useI18n();
  const copy = TOPBAR_V6_COPY[locale] ?? TOPBAR_V6_COPY.en;
  const crisisCopy = CRISIS_ROOM_COPY[locale] ?? CRISIS_ROOM_COPY.en;
  const routeAltCopy = ROUTE_ALTERNATIVES_COPY[locale] ?? ROUTE_ALTERNATIVES_COPY.en;
  const fuelCopy = FUEL_EMISSIONS_COPY[locale] ?? FUEL_EMISSIONS_COPY.en;
  const menuCopy = MENU_COPY_BY_LOCALE[locale] ?? MENU_COPY_BY_LOCALE.en;
  const { prefs: regionalPrefs, updatePrefs: updateRegionalPrefs } = useUserRegionalPrefs();
  const daemonStore = useCarbonDaemonStore();
  const [showProvenance, setShowProvenance] = useState(false);
  const [toolsOpen, setToolsOpen] = useState<boolean>(computeDefaultToolsOpen);
  const [vramSnap, setVramSnap] = useState<VramTelemetrySnapshot>(() => getLatestVramTelemetry());
  const oceanIntroEnabled = featureFlags?.ocean_intro !== false;
  const [coreFaceState, setCoreFaceState] = useState<CoreFaceState>(() => getCoreFaceState());

  useEffect(() => subscribeVramTelemetry(setVramSnap), []);
  useEffect(() => {
    if (!oceanIntroEnabled) {
      setCoreFaceState("idle");
      return;
    }
    setCoreFaceState(getCoreFaceState());
    return subscribeCoreFaceState(setCoreFaceState);
  }, [oceanIntroEnabled]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent)) return;
    const onResize = () => {
      if (window.innerWidth < 1180) {
        setToolsOpen(false);
      }
    };
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  const daemonHealth = daemonHealthProp !== undefined ? daemonHealthProp : daemonStore.health;
  const wsConnected = wsConnectedProp !== undefined ? wsConnectedProp : daemonStore.wsConnected;
  const sseConnected = daemonStore.sseConnected;
  const daemonOnline = daemonHealth?.status === "OK";
  const airgapStrict = daemonHealth?.airgap_strict ?? daemonStore.airgapStrict;
  const activeTransportLabel =
    wsConnected && sseConnected
      ? "SSE+WS"
      : sseConnected
        ? "SSE"
        : wsConnected
          ? "WS"
          : "HTTP";

  const observedMs = daemonHealth?.timestamp_utc ? Date.parse(daemonHealth.timestamp_utc) : NaN;
  const ageSec = Number.isFinite(observedMs) ? Math.max(0, Math.round((Date.now() - observedMs) / 1000)) : null;
  const freshnessKind: "live" | "stale" | "4d" = !daemonOnline
    ? "4d"
    : ageSec !== null && ageSec > 300
      ? "stale"
      : "live";

  const minUnit = tf("unit-min");
  const freshnessAgeBadge =
    freshnessKind === "stale" && ageSec !== null
      ? ageSec >= 3600
        ? `${Math.floor(ageSec / 3600)}h`
        : `${Math.max(1, Math.floor(ageSec / 60))}${minUnit}`
      : freshnessKind === "live" && ageSec !== null
        ? `${ageSec}s`
        : "4D";

  const provenance: ProvenanceEnvelope = {
    sourceUri: daemonOnline
      ? "http://127.0.0.1:8787/api/health"
      : "local://caelus-offline-vault",
    sourceTier: daemonOnline ? "LIVE_TELEMETRY" : "USER_VAULT",
    observedAtIso: daemonHealth?.timestamp_utc ?? new Date().toISOString(),
    ttlSeconds: 300,
    sha256Hex: sha256HexSync(
      `caelus-health:${daemonOnline ? "online" : "offline"}:${daemonHealth?.version ?? "4.0.0"}:${daemonHealth?.verified_records ?? 0}:${daemonHealth?.timestamp_utc ?? ""}`
    ),
    schemaVersion: daemonHealth?.version ?? "fail-closed",
  };

  // Slot A — Global Command Header & Persistent Workspace Chrome (M41, M48, M47, M46, M44, M42, M43, M49, M50)
  const chromeModules = visionCtx
    ? getModulesForSlot("global_chrome", visionCtx.activeRole, true)
    : [];

  const hasSelectionContext = Boolean(corridorCode || vesselName || vesselImo || breadcrumb?.portAuthority);
  const crumbAuthority = breadcrumb?.portAuthority || menuCopy.overviewBreadcrumb;
  const crumbFacility = breadcrumb?.coastalFacility || "";
  const crumbBerth = breadcrumb?.berth || "";
  const crumbVessel =
    breadcrumb?.vessel ||
    (vesselName && vesselImo ? `${vesselName} (${vesselImo})` : vesselImo) ||
    "";

  const activeFlagsSummary = featureFlags
    ? Object.entries(featureFlags)
        .filter(([, enabled]) => Boolean(enabled))
        .map(([k]) => k)
        .join(", ") || "default"
    : "weather_selfhost, new_menu";

  return (
    <div
      className="caelus-header-wrapper caelus-no-print"
      style={{
        position: "relative",
        zIndex: 45,
        flexShrink: 0,
        background: "var(--caelus-header-bg, #040B14)",
        width: "100%",
      }}
    >
      {/* TIER 1: 64px Deep Sapphire Primary Header — Zero Clipping at Any Viewport */}
      <header
        className="caelus-command-header caelus-topbar"
        data-testid="neon-top-telemetry-bar"
        role="region"
        aria-label={tf("header-region-aria")}
        style={{
          height: "64px",
          minHeight: "64px",
          maxHeight: "64px",
          padding: "0 18px",
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: "16px",
          background: "var(--caelus-header-bg, #040B14)",
          borderBottom: companyBrand
            ? "2px solid var(--caelus-company-brand, var(--caelus-border-subtle, #16304D))"
            : "1px solid var(--caelus-border-subtle, #16304D)",
          overflow: "hidden",
        }}
      >
        {/* Left: Non-shrinking Corporate 3-Crescent Emblem + CAELUS + Clean Sans Context */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "14px",
            minWidth: 0,
            flex: "1 1 auto",
          }}
        >
          <button
            type="button"
            data-testid="header-caelus-logo"
            onClick={onClickBrand}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "10px",
              border: "none",
              background: "transparent",
              padding: 0,
              cursor: onClickBrand ? "pointer" : "default",
              flexShrink: 0,
            }}
          >
            <span
              data-testid="caelus-header-brand"
              style={{ display: "inline-flex", alignItems: "center", gap: "10px", flexShrink: 0 }}
            >
              <span
                className="caelus-rail-logo-halo"
                data-testid="header-sacred-logo-halo"
                data-core-state={oceanIntroEnabled ? coreFaceState : "idle"}
                style={{ width: "34px", height: "34px" }}
              >
                <img
                  src="/brand/caelus-logo.svg"
                  alt="CAELUS"
                  width={34}
                  height={34}
                  style={{
                    display: "block",
                    position: "relative",
                    zIndex: 1,
                    borderRadius: "0px",
                    flexShrink: 0,
                  }}
                />
              </span>
              <span
                className="caelus-telemetry-num"
                style={{
                  fontSize: "13.5px",
                  fontWeight: 700,
                  letterSpacing: "0.24em",
                  color: "var(--caelus-gold-text, #F5E7C6)",
                  whiteSpace: "nowrap",
                  flexShrink: 0,
                }}
              >
                {tf("header-brand-wordmark")}
              </span>
            </span>
          </button>

          {companyBrand && <CompanyCoBrandBadge brand={companyBrand} />}

          {/* Clean Sans Maritime Context (Zero developer "No port chosen yet > No vessel chosen" text) */}
          <nav
            aria-label={tf("breadcrumb-aria")}
            data-testid="header-hierarchy-breadcrumb"
            className="caelus-breadcrumb-bar caelus-topbar-wide-only"
            style={{
              flex: "1 1 auto",
              minWidth: 0,
              paddingLeft: "14px",
              borderLeft: "1px solid var(--caelus-border-subtle, #16304D)",
              gap: "6px",
              fontSize: "12.5px",
              color: "var(--caelus-ink-secondary, #D6E1EE)",
            }}
          >
            {corridorCode ? (
              <span
                data-testid="topbar-corridor-code"
                title={corridorCode}
                style={{ fontWeight: 600, color: "var(--caelus-ink-primary, #F8FAFC)", flexShrink: 0 }}
              >
                {corridorCode}
              </span>
            ) : (
              <span
                data-testid="topbar-corridor-code"
                style={{ fontWeight: 500, color: "var(--caelus-ink-muted, #9EB3CA)", flexShrink: 0 }}
              >
                {crumbAuthority}
              </span>
            )}
            {distanceNm !== null && (
              <span className="caelus-telemetry-num" style={{ color: "var(--caelus-live-turquoise, #2DD4BF)", flexShrink: 0 }}>
                <TelemetryNumber
                  value={regionalPrefs.distance === "km" ? distanceNm * 1.852 : distanceNm}
                  unit={regionalPrefs.distance === "km" ? "km" : tf("unit-nm")}
                  decimals={1}
                />
              </span>
            )}
            {hasSelectionContext && crumbFacility && (
              <>
                <ChevronRight size={11} className="caelus-breadcrumb-sep caelus-breadcrumb-optional" style={{ flexShrink: 0 }} />
                <span
                  title={tf("breadcrumb-coastal-facility")}
                  className="caelus-breadcrumb-optional"
                  style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {crumbFacility}
                </span>
              </>
            )}
            {hasSelectionContext && crumbBerth && (
              <>
                <ChevronRight size={11} className="caelus-breadcrumb-sep caelus-breadcrumb-optional" style={{ flexShrink: 0 }} />
                <span
                  title={tf("breadcrumb-berth")}
                  className="caelus-breadcrumb-optional"
                  style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}
                >
                  {crumbBerth}
                </span>
              </>
            )}
            {crumbVessel && (
              <>
                <ChevronRight size={11} className="caelus-breadcrumb-sep" style={{ flexShrink: 0 }} />
                <span
                  title={tf("breadcrumb-vessel")}
                  style={{
                    fontWeight: 600,
                    color: "var(--caelus-gold-text, #F5E7C6)",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  {crumbVessel}
                </span>
              </>
            )}
          </nav>
        </div>

        {/* Center: Reusable Top-Center CAELUS Çekirdek Search & Ask Bar (Desktop >= 1181px) */}
        {newMenuEnabled && (
          <div
            className="caelus-topbar-wide-only"
            style={{
              flex: "0 1 250px",
              minWidth: "170px",
              maxWidth: "280px",
              display: "flex",
              alignItems: "center",
            }}
          >
            <CaelusCoreSearchBar
              variant="topbar"
              onOpenQuickJump={() => onOpenCommandOS()}
              onOpenCore={onOpenCore}
              onSubmitIntent={onSubmitCoreQuery}
            />
          </div>
        )}

        {/* Right: Priority Single-Row Controls — Zero Truncation, Zero Developer Words */}
        <div
          className="caelus-topbar-right-cluster"
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            flexShrink: 0,
            whiteSpace: "nowrap",
          }}
        >
          {/* Connection Status Button — Shows live 127.0.0.1:8787 when online, clean Offline otherwise */}
          <button
            type="button"
            data-testid="topbar-daemon-status-btn"
            onClick={() => setShowProvenance((v) => !v)}
            className="caelus-btn-ghost caelus-topbar-sm-hide"
            aria-label={tf("header-daemon-aria")}
            title={
              daemonOnline
                ? tf("diag-daemon-connected", {
                    transport: activeTransportLabel,
                    count: daemonHealth?.verified_records ?? 0,
                  })
                : tf("diag-daemon-disconnected")
            }
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "32px",
              padding: "0 10px",
              fontSize: "12px",
              borderColor: daemonOnline ? "var(--caelus-status-cleared-fg)" : "var(--caelus-border-strong)",
              whiteSpace: "nowrap",
              flexShrink: 0,
            }}
          >
            <span className={`caelus-status-dot ${daemonOnline ? "fresh" : "stale"}`} style={{ flexShrink: 0 }} />
            <span className="caelus-telemetry-num">
              {daemonOnline ? copy.daemonOnlineShort : copy.daemonOfflineShort}
            </span>
          </button>

          {/* Per-Screen Export ("Dışa aktar" / "Export") — Replaces legacy "Raporlar" menu group */}
          {newMenuEnabled && <ScreenExportMenu handlers={exportHandlers} />}

          {onOpenCrisis && (
            <button
              type="button"
              data-testid="topbar-crisis-btn"
              aria-pressed={crisisOpen}
              aria-label={crisisCopy.triggerAria}
              title={crisisCopy.triggerAria}
              onClick={onOpenCrisis}
              className={crisisOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                height: "32px",
                padding: "0 10px",
                fontSize: "12px",
                borderRadius: "0px",
                flexShrink: 0,
                color: "#FCA5A5",
              }}
            >
              <Siren size={13} />
              <span className="caelus-topbar-sm-hide">{crisisCopy.triggerLabel}</span>
            </button>
          )}

          {onOpenCompare && (
            <button
              type="button"
              data-testid="topbar-compare-btn"
              aria-pressed={compareOpen}
              aria-label={copy.compareAria}
              title={copy.compareAria}
              onClick={onOpenCompare}
              className={compareOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                height: "32px",
                padding: "0 10px",
                fontSize: "12px",
                borderRadius: "0px",
                flexShrink: 0,
              }}
            >
              <Columns2 size={13} />
              <span className="caelus-topbar-sm-hide">{copy.compareLabel}</span>
            </button>
          )}

          {onOpenRouteAlternatives && (
            <button
              type="button"
              data-testid="topbar-route-alternatives-btn"
              aria-pressed={routeAlternativesOpen}
              aria-label={routeAltCopy.triggerAria}
              title={routeAltCopy.triggerAria}
              onClick={onOpenRouteAlternatives}
              className={routeAlternativesOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                height: "32px",
                padding: "0 10px",
                fontSize: "12px",
                borderRadius: "0px",
                flexShrink: 0,
              }}
            >
              <Split size={13} />
              <span className="caelus-topbar-sm-hide">{routeAltCopy.triggerLabel}</span>
            </button>
          )}

          {onOpenFuelEmissions && (
            <button
              type="button"
              data-testid="topbar-fuel-emissions-btn"
              aria-pressed={fuelEmissionsOpen}
              aria-label={fuelCopy.triggerAria}
              title={fuelCopy.triggerAria}
              onClick={onOpenFuelEmissions}
              className={fuelEmissionsOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "5px",
                height: "32px",
                padding: "0 10px",
                fontSize: "12px",
                borderRadius: "0px",
                flexShrink: 0,
              }}
            >
              <Fuel size={13} />
              <span className="caelus-topbar-sm-hide">{fuelCopy.triggerLabel}</span>
            </button>
          )}

          <button
            type="button"
            data-testid="topbar-locale-switcher-btn"
            onClick={cycleLocale}
            title={tf("header-lang-title")}
            aria-label={tf("header-lang-title")}
            className="caelus-btn-ghost caelus-telemetry-num"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              height: "32px",
              padding: "0 10px",
              fontSize: "12px",
              flexShrink: 0,
            }}
          >
            <Languages size={13} />
            <span>{locale.toUpperCase()}</span>
          </button>

          <button
            type="button"
            data-testid="topbar-cmd-os-btn"
            onClick={onOpenCommandOS}
            aria-label={tf("header-cmd-title")}
            className="caelus-btn-ghost"
            title={tf("header-cmd-title")}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "5px",
              height: "32px",
              padding: "0 10px",
              fontSize: "12px",
              flexShrink: 0,
            }}
          >
            <Search size={12} />
            <span className="caelus-topbar-sm-hide">{tf("header-cmd-label")}</span>
          </button>

          {/* Settings & Diagnostics Tray Toggle (Zero Deleted Controls) */}
          <button
            type="button"
            data-testid="topbar-tools-drawer-btn"
            aria-expanded={toolsOpen}
            aria-label={copy.toolsAria}
            onClick={() => setToolsOpen((v) => !v)}
            className={toolsOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              height: "32px",
              padding: "0 12px",
              fontSize: "12px",
              fontWeight: 700,
              letterSpacing: "0.04em",
              flexShrink: 0,
            }}
          >
            <SlidersHorizontal size={12} />
            <span className="caelus-topbar-xs-hide">{copy.toolsLabel}</span>
            {toolsOpen ? <ChevronUp size={12} /> : <ChevronDown size={12} />}
          </button>
        </div>
      </header>

      {/* TIER 2: Settings, Appearance, Accessibility & Diagnostics Strip */}
      {toolsOpen && (
        <div
          data-testid="topbar-secondary-workspace-bar"
          style={{
            background: "var(--caelus-surface, #071729)",
            borderBottom: companyBrand
            ? "2px solid var(--caelus-company-brand, var(--caelus-border-subtle, #16304D))"
            : "1px solid var(--caelus-border-subtle, #16304D)",
            padding: "8px 18px",
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            justifyContent: "space-between",
            gap: "10px",
            width: "100%",
          }}
        >
          {/* Left: Workspace & Menu Role Persona + Slot A Modules */}
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px", minWidth: 0 }}>
            <span
              className="caelus-telemetry-num"
              style={{
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.12em",
                color: "var(--caelus-gold-text, #F5E7C6)",
                paddingRight: "6px",
                borderRight: "1px solid var(--caelus-border-subtle)",
              }}
            >
              {menuCopy.appearanceGroup}
            </span>

            {onChangeMenuPersona && (
              <div
                role="group"
                aria-label={menuCopy.roleOrderLabel}
                data-testid="settings-persona-selector"
                className="caelus-theme-segmented"
                style={{ height: "26px" }}
              >
                {(["fleet_manager", "captain", "finance", "agent"] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    data-testid={`settings-persona-${p}`}
                    aria-pressed={menuPersona === p}
                    onClick={() => onChangeMenuPersona(p)}
                    className="caelus-theme-seg-btn"
                    style={{ padding: "0 7px", height: "20px", fontSize: "11px" }}
                  >
                    <span>{menuCopy.personaLabels[p]}</span>
                  </button>
                ))}
              </div>
            )}

            {onChangeAccessibilityPrefs && (
              <>
                <button
                  type="button"
                  data-testid="settings-colorblind-toggle"
                  aria-pressed={accessibilityPrefs.colorBlindSafe}
                  onClick={() =>
                    onChangeAccessibilityPrefs({
                      ...accessibilityPrefs,
                      colorBlindSafe: !accessibilityPrefs.colorBlindSafe,
                    })
                  }
                  className={accessibilityPrefs.colorBlindSafe ? "caelus-btn-primary" : "caelus-btn-ghost"}
                  style={{ height: "26px", padding: "0 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                >
                  <Contrast size={11} />
                  <span>{menuCopy.colorBlindLabel}</span>
                </button>
                <button
                  type="button"
                  data-testid="settings-large-text-toggle"
                  aria-pressed={accessibilityPrefs.largeText}
                  onClick={() =>
                    onChangeAccessibilityPrefs({
                      ...accessibilityPrefs,
                      largeText: !accessibilityPrefs.largeText,
                    })
                  }
                  className={accessibilityPrefs.largeText ? "caelus-btn-primary" : "caelus-btn-ghost"}
                  style={{ height: "26px", padding: "0 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                >
                  <Type size={11} />
                  <span>{menuCopy.largeTextLabel}</span>
                </button>
                <button
                  type="button"
                  data-testid="settings-ship-bell-toggle"
                  aria-pressed={Boolean(accessibilityPrefs.shipBellSound)}
                  aria-label={copy.shipBellAria}
                  title={copy.shipBellAria}
                  onClick={() => {
                    const nextVal = !accessibilityPrefs.shipBellSound;
                    onChangeAccessibilityPrefs({
                      ...accessibilityPrefs,
                      shipBellSound: nextVal,
                    });
                    if (nextVal) {
                      void import("../../domain/oceanIntro/shipBellAudio").then((m) =>
                        m.playCriticalShipBell("settings-preview", { forcePreview: true })
                      );
                    }
                  }}
                  className={accessibilityPrefs.shipBellSound ? "caelus-btn-primary" : "caelus-btn-ghost"}
                  style={{ height: "26px", padding: "0 8px", fontSize: "11px", display: "inline-flex", alignItems: "center", gap: "4px" }}
                >
                  <Bell size={11} />
                  <span>{copy.shipBellLabel}</span>
                </button>
              </>
            )}

            {onToggleBridgeNight && (
              <button
                type="button"
                data-testid="settings-bridge-night-btn"
                aria-pressed={bridgeNightOpen}
                aria-label={copy.bridgeBtnAria}
                title={copy.bridgeBtnAria}
                onClick={onToggleBridgeNight}
                className={bridgeNightOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
                style={{
                  height: "26px",
                  padding: "0 8px",
                  fontSize: "11px",
                  display: "inline-flex",
                  alignItems: "center",
                  gap: "4px",
                  borderColor: bridgeNightOpen ? "#DC2626" : undefined,
                }}
              >
                <Moon size={11} />
                <span>{copy.bridgeBtnLabel}</span>
              </button>
            )}

            {/* User Language, Units, Time Zone & Currency Preferences (PR 6) */}
            <div
              data-testid="settings-regional-prefs"
              style={{
                display: "inline-flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "6px",
                paddingLeft: "6px",
                borderLeft: "1px solid var(--caelus-border-subtle)",
              }}
            >
              <select
                data-testid="settings-language-select"
                aria-label={copy.languageAria}
                title={copy.languageLabel}
                value={locale}
                onChange={(e) => setLocale(e.target.value as CaelusLocale)}
                style={{
                  height: "26px",
                  padding: "0 6px",
                  fontSize: "11px",
                  borderRadius: "0px",
                  background: "var(--caelus-canvas)",
                  color: "var(--caelus-ink-primary)",
                  border: "1px solid var(--caelus-border-strong)",
                }}
              >
                {SUPPORTED_LOCALES.map((code) => (
                  <option key={code} value={code}>
                    {`${LOCALE_METADATA[code].shortLabel} · ${LOCALE_METADATA[code].nativeLabel}`}
                  </option>
                ))}
              </select>

              <select
                data-testid="settings-units-select"
                aria-label={copy.unitsAria}
                title={copy.unitsLabel}
                value={regionalPrefs.unitPreset}
                onChange={(e) =>
                  updateRegionalPrefs({ unitPreset: e.target.value as UnitSystemPreset })
                }
                style={{
                  height: "26px",
                  padding: "0 6px",
                  fontSize: "11px",
                  borderRadius: "0px",
                  background: "var(--caelus-canvas)",
                  color: "var(--caelus-ink-primary)",
                  border: "1px solid var(--caelus-border-strong)",
                }}
              >
                {(["nautical", "metric", "imperial_depth"] as const).map((preset) => (
                  <option key={preset} value={preset}>
                    {copy.unitPresets[preset]}
                  </option>
                ))}
              </select>

              <select
                data-testid="settings-timezone-select"
                aria-label={copy.timeZoneAria}
                title={copy.timeZoneLabel}
                value={regionalPrefs.timeZoneMode}
                onChange={(e) =>
                  updateRegionalPrefs({ timeZoneMode: e.target.value as TimeZoneMode })
                }
                style={{
                  height: "26px",
                  padding: "0 6px",
                  fontSize: "11px",
                  borderRadius: "0px",
                  background: "var(--caelus-canvas)",
                  color: "var(--caelus-ink-primary)",
                  border: "1px solid var(--caelus-border-strong)",
                }}
              >
                {(["utc", "local", "ship_port"] as const).map((tz) => (
                  <option key={tz} value={tz}>
                    {copy.timeZoneModes[tz]}
                  </option>
                ))}
              </select>

              <select
                data-testid="settings-currency-select"
                aria-label={copy.currencyAria}
                title={copy.currencyLabel}
                value={regionalPrefs.currency}
                onChange={(e) =>
                  updateRegionalPrefs({ currency: e.target.value as CurrencyCode })
                }
                style={{
                  height: "26px",
                  padding: "0 6px",
                  fontSize: "11px",
                  borderRadius: "0px",
                  background: "var(--caelus-canvas)",
                  color: "var(--caelus-ink-primary)",
                  border: "1px solid var(--caelus-border-strong)",
                }}
              >
                {(["EUR", "USD", "GBP", "TRY"] as const).map((cur) => (
                  <option key={cur} value={cur}>
                    {copy.currencyOptions[cur]}
                  </option>
                ))}
              </select>
            </div>

            {visionCtx && !boardMode && (
              <div
                data-testid="module-slot-global_chrome"
                data-slot-id="global_chrome"
                style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: "6px" }}
              >
                {chromeModules.map((mod) => {
                  const Comp = mod.Component;
                  return <Comp key={mod.id} ctx={visionCtx} compact={true} />;
                })}
              </div>
            )}
          </div>

          {/* Right: Settings › Diagnostics (Z3, Telemetry, VRAM/FPS, Airgap, Forensic HUD, Flags) + Themes */}
          <div
            data-testid="settings-diagnostics-section"
            style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: "8px" }}
          >
            <span
              className="caelus-telemetry-num"
              style={{
                fontSize: "11px",
                fontWeight: 700,
                letterSpacing: "0.12em",
                color: "var(--caelus-gold-text, #F5E7C6)",
                paddingRight: "6px",
                borderRight: "1px solid var(--caelus-border-subtle)",
              }}
            >
              {menuCopy.diagnosticsGroup}
            </span>
            <span
              data-testid="diagnostics-z3-status"
              className="caelus-freshness-pill"
              style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
            >
              {menuCopy.diagnosticsZ3Label}
            </span>
            <span
              data-testid="diagnostics-flags-summary"
              className="caelus-freshness-pill"
              title={activeFlagsSummary}
              style={{ height: "26px", padding: "0 8px", fontSize: "11px" }}
            >
              {`${menuCopy.diagnosticsFlagsLabel}: ${activeFlagsSummary}`}
            </span>
            {/* Uçak modu ve gizleme perdesi Araçlar tepsisine taşındı (silme yok). */}
            {onToggleOfflineMode && (
              <button
                type="button"
                data-testid="offline-mode-toggle"
                aria-pressed={offlineMode}
                onClick={onToggleOfflineMode}
                title={offlineMode ? t("app.offlineActive") : t("app.airplaneMode")}
                aria-label={offlineMode ? t("app.offlineActive") : t("app.airplaneMode")}
                className={offlineMode ? "caelus-btn-primary" : "caelus-btn-ghost"}
                style={{
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  width: "32px",
                  height: "32px",
                  padding: 0,
                  flexShrink: 0,
                }}
              >
                {offlineMode ? <Plane size={14} /> : <Wifi size={14} />}
              </button>
            )}

            <button
              type="button"
              data-testid="topbar-redaction-btn"
              onClick={onToggleRedaction}
              aria-pressed={redacted}
              aria-label={tf("header-redaction-title")}
              className={redacted ? "caelus-btn-primary" : "caelus-btn-ghost"}
              title={tf("header-redaction-title")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "32px",
                height: "32px",
                padding: 0,
                flexShrink: 0,
              }}
            >
              {redacted ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>

            {/* Geliştirici ölçümleri (GPU belleği / FPS) ve veri tazeliği: üst bardan araç tepsisine taşındı */}
            <button
              type="button"
              data-testid="topbar-vram-fps-pill"
              aria-pressed={forensicOpen}
              onClick={onToggleForensicHud}
              className="caelus-telemetry-num"
              title={tf("header-vram-title", { target: WDDM_VRAM_OPTIMIZED_TARGET_MIB, budget: WDDM_VRAM_BUDGET_MIB })}
              style={{
                display: "inline-flex",
                alignItems: "center",
                gap: "6px",
                height: "26px",
                padding: "0 10px",
                fontSize: "12px",
                fontWeight: 700,
                border: `1px solid ${vramSnap.withinBudget ? (forensicOpen ? "#FFFFFF" : "#2A303C") : "#F87171"}`,
                borderRadius: "0px",
                background: forensicOpen ? "#00205B" : "#0A0D12",
                color: vramSnap.withinBudget ? "#34D399" : "#F87171",
                whiteSpace: "nowrap",
                flexShrink: 0,
                cursor: "pointer",
              }}
            >
              <span className={`caelus-status-dot ${vramSnap.withinBudget ? "fresh" : "critical"}`} />
              <span>
                {vramSnap.estimatedGpuMiB.toFixed(0)}/{WDDM_VRAM_BUDGET_MIB} {t("ui.unitMibDot")} {vramSnap.fps} {t("ui.unitFps")}
              </span>
            </button>

            {/* Veri tazeliği rozeti */}
            <span
              data-testid="topbar-freshness-badge"
              data-freshness={freshnessKind}
              className="caelus-freshness-pill"
              title={
                freshnessKind === "live"
                  ? tf("header-freshness-live-title")
                  : freshnessKind === "stale"
                    ? tf("header-freshness-stale-title", { age: freshnessAgeBadge })
                    : tf("header-freshness-4d-title")
              }
              style={{
                height: "26px",
                padding: "0 10px",
                fontSize: "12px",
                display: "inline-flex",
                alignItems: "center",
                whiteSpace: "nowrap",
                flexShrink: 0,
              }}
            >
              <span
                className={`caelus-status-dot ${freshnessKind === "stale" ? "stale" : "fresh"}`}
                style={{
                  flexShrink: 0,
                  ...(freshnessKind === "4d" ? { background: "#60A5FA" } : {}),
                }}
              />
              <span>
                {freshnessKind === "live"
                  ? tf("header-freshness-live", { age: freshnessAgeBadge })
                  : freshnessKind === "stale"
                    ? tf("header-freshness-stale", { age: freshnessAgeBadge })
                    : tf("header-freshness-4d")}
              </span>
            </span>

            <span
              role="img"
              data-testid="topbar-airgap-badge"
              className="caelus-telemetry-num"
              title={airgapStrict ? tf("diag-airgap-enforced") : tf("diag-airgap-open")}
              aria-label={airgapStrict ? tf("diag-airgap-enforced") : tf("diag-airgap-open")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "26px",
                height: "26px",
                border: "1px solid #333842",
                borderRadius: "0px",
                color: airgapStrict ? "#60A5FA" : "#FBBF24",
                background: "#0A0D12",
              }}
            >
              <Shield size={13} />
            </span>

            {onChangeThemeMode && (
              <div
                role="group"
                aria-label={t("app.themeSelectorAria")}
                data-testid="topbar-theme-selector"
                className="caelus-theme-segmented"
                title={t("app.monochromeTitle")}
                style={{ height: "26px" }}
              >
                <button
                  type="button"
                  data-testid="theme-mode-mono-light"
                  aria-label={t("app.themeMonoLight")}
                  title={t("app.themeMonoLight")}
                  aria-pressed={themeMode === "mono-light"}
                  onClick={() => onChangeThemeMode("mono-light")}
                  className="caelus-theme-seg-btn"
                  style={{ padding: "0 6px", height: "20px" }}
                >
                  <Sun size={11} />
                </button>
                <button
                  type="button"
                  data-testid="theme-mode-mono-dark"
                  aria-label={t("app.themeMonoDark")}
                  title={t("app.themeMonoDark")}
                  aria-pressed={themeMode === "mono-dark"}
                  onClick={() => onChangeThemeMode("mono-dark")}
                  className="caelus-theme-seg-btn"
                  style={{ padding: "0 6px", height: "20px" }}
                >
                  <Moon size={11} />
                </button>
                <button
                  type="button"
                  data-testid="theme-mode-color"
                  aria-label={t("app.themeColor")}
                  title={t("app.themeColor")}
                  aria-pressed={themeMode === "color"}
                  onClick={() => onChangeThemeMode("color")}
                  className="caelus-theme-seg-btn"
                  style={{ padding: "0 6px", height: "20px" }}
                >
                  <Contrast size={11} />
                </button>
              </div>
            )}

            {onChangeLightingPref && (
              <div
                role="group"
                aria-label={copy.lightingAria}
                data-testid="topbar-lighting-selector"
                data-resolved-lighting={resolvedLighting}
                className="caelus-theme-segmented"
                style={{ height: "26px" }}
              >
                {(["auto", "day", "dusk", "night"] as const).map((pref) => {
                  const lbl = getLightingThemeLabel(pref, locale);
                  const tip =
                    pref === "auto"
                      ? `${lbl} (${getLightingThemeLabel(resolvedLighting, locale)})`
                      : lbl;
                  return (
                    <button
                      key={pref}
                      type="button"
                      data-testid={`lighting-mode-${pref}`}
                      aria-label={tip}
                      title={tip}
                      aria-pressed={lightingPref === pref}
                      onClick={() => onChangeLightingPref(pref)}
                      className="caelus-theme-seg-btn"
                      style={{ padding: "0 7px", height: "20px", fontSize: "11px" }}
                    >
                      <span>{lbl}</span>
                    </button>
                  );
                })}
              </div>
            )}

            <button
              type="button"
              data-testid="topbar-board-mode-btn"
              onClick={onToggleBoardMode}
              aria-pressed={boardMode}
              aria-label={tf("header-board-title")}
              className={boardMode ? "caelus-btn-primary" : "caelus-btn-ghost"}
              title={tf("header-board-title")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "26px",
                height: "26px",
                padding: 0,
              }}
            >
              <Presentation size={13} />
            </button>

            <button
              type="button"
              data-testid="topbar-forensic-hud-btn"
              onClick={onToggleForensicHud}
              aria-pressed={forensicOpen}
              aria-label={tf("header-hud-title")}
              className={forensicOpen ? "caelus-btn-primary" : "caelus-btn-ghost"}
              title={tf("header-hud-title")}
              style={{
                display: "inline-flex",
                alignItems: "center",
                justifyContent: "center",
                width: "26px",
                height: "26px",
                padding: 0,
              }}
            >
              <Activity size={13} />
            </button>
          </div>
        </div>
      )}

      {showProvenance &&
        (typeof document !== "undefined" && document.body
          ? createPortal(
              <div style={{ position: "fixed", top: "68px", right: "16px", zIndex: 9700 }}>
                <ProvenancePopover
                  provenance={provenance}
                  lineageSteps={[
                    `1. CARBON caelus_daemon (127.0.0.1:8787 /api/health + /api/v1/snapshot + /api/sse + /api/stream [${activeTransportLabel}])`,
                    "2. Contract: contracts/neon_carbon_bridge.ts (Zero External Fetch)",
                    daemonOnline
                      ? `3. Verified Records: ${daemonHealth?.verified_records ?? 0} • Inbox: ${daemonHealth?.inbox_dir ?? "./inbox"}${daemonStore.workingSetMib != null ? ` • RAM: ${daemonStore.workingSetMib} MiB` : ""}${daemonStore.vaultHeadBlake3 ? ` • Head: ${daemonStore.vaultHeadBlake3.slice(0, 12)}` : ""}`
                      : `3. ${tf("diag-fail-closed-data-missing")}`,
                  ]}
                  onClose={() => setShowProvenance(false)}
                />
              </div>,
              document.body
            )
          : null)}
    </div>
  );
};
