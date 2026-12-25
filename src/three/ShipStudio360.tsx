import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { formatVesselMetric, type VerifiedImoVessel } from '../data/imoVesselsRegistry';
import { webglBudgetGuard } from '../webgl/webglBudgetGuard';
import { sharedWebGLRenderer } from './sharedWebGLRenderer';
import {
  normalizeShipGlbWaterlineAndLoa,
  saveImoVesselGlbToVault,
} from './glbVault';
import {
  resolveOrSynthesizeVesselGlb,
  runHybridGlbBuildOrAiUpgrade,
  type GlbProvenanceTier,
} from './hybridGlbPipeline';
import { exportGlbDownload } from '../naval/glbVaultStore';
import { sha256HexSync } from '../core/provenance';
import { VesselTechnicalGaCard } from '../components/VesselTechnicalGaCard';
import {
  applyStabilityAttitudeToHull,
  evaluateStabilityTrimAndGm,
} from '../studio3d/StabilityTrimSim';
import {
  buildBridgeVisibilityThreeGroup,
  evaluateSolasBridgeVisibility,
} from '../studio3d/BridgeVisibilityCone';
import {
  buildBerthRampThreeGroup,
  evaluateBerthRampSlope,
} from '../studio3d/BerthRampCalibrator';
import {
  clampDpr,
  createSafeSilhouetteFallbackGroup,
  disposeObject3DRecursive,
  neonGlbManager,
  OnDemandRenderController,
  seatVesselAtWaterline,
} from './neonGlbManager';
import {
  createKelvinWakeRibbon,
  createPhysicalSeaSurface,
  disposeOfflineAegeanIbl,
  loadOfflineAegeanIbl,
  type KelvinWakeHandle,
  type PhysicalSeaHandle,
} from './physicalSeaShader';
import {
  CinematicCameraController,
  computePhysicalSolarAngle,
  computeSeaStateAttitude,
  createColregsNavigationLights,
  createDaylightShadowRig,
  createOrthographicCadCamera,
  createSilhouetteOutlineOverlay,
  type ColregsNavLightsHandle,
  type DaylightRigHandle,
} from './vesselMotionAndLights';
import {
  buildParametricPort3D,
  createRestrictedZoneVolume3D,
  type PortInfrastructure3DHandle,
} from './portInfrastructure3D';
import { vesselClassIdFromHullCategory, vesselClassKeyFromId } from '../contracts/ipcArrowContract';
import { useI18n } from '../i18n';
import { type ActiveLocaleCode } from '../i18n/activeLocale';

interface ShipStudio360Props {
  vessel: VerifiedImoVessel | null;
  onOpenVesselSelector: () => void;
  windSpeedKnots?: number;
  windDirectionDeg?: number;
  utcEpochMs?: number;
}

type InspectorLayerMode = 'exterior' | 'underwater_draft' | 'cross_section' | 'port_moored';

const TIER_LABELS_BY_LOCALE: Record<ActiveLocaleCode, Record<GlbProvenanceTier, string>> = {
  tr: {
    TIER1_OFFLINE_PARAMETRIC: 'Kademe 1 · Çevrimdışı 3B Model',
    TIER2_AI_RECONSTRUCTED: 'Kademe 2 · Yüksek Detay 3B Model',
    LOCAL_UPLOAD: 'Yerel Yüklü 3B Model',
    VAULT_CACHED: 'Çevrimdışı Filo · Mühürlü 3B',
  },
  en: {
    TIER1_OFFLINE_PARAMETRIC: 'Tier 1 · Offline 3D Model',
    TIER2_AI_RECONSTRUCTED: 'Tier 2 · High-Detail 3D Model',
    LOCAL_UPLOAD: 'Local Uploaded 3D Model',
    VAULT_CACHED: 'Offline Fleet · Sealed 3D',
  },
  el: {
    TIER1_OFFLINE_PARAMETRIC: 'Επίπεδο 1 · Μοντέλο 3D Εκτός Σύνδεσης',
    TIER2_AI_RECONSTRUCTED: 'Επίπεδο 2 · Μοντέλο 3D Υψηλής Λεπτομέρειας',
    LOCAL_UPLOAD: 'Τοπικά Μεταφορτωμένο 3D',
    VAULT_CACHED: 'Στόλος Εκτός Σύνδεσης · Σφραγισμένο 3D',
  },
  fr: {
    TIER1_OFFLINE_PARAMETRIC: 'Niveau 1 · Modèle 3D Hors Ligne',
    TIER2_AI_RECONSTRUCTED: 'Niveau 2 · Modèle 3D Haute Définition',
    LOCAL_UPLOAD: 'Modèle 3D Local Importé',
    VAULT_CACHED: 'Flotte Hors Ligne · 3D Scellé',
  },
};

const STUDIO360_COPY: Record<
  ActiveLocaleCode,
  {
    resolvingVault: (imo: string) => string;
    loadFailedFallback: string;
    portName: string;
    berthSafetyBox: string;
    fallbackSilhouette: string;
    riskEnvelope: string;
    normalizingGlb: string;
    localSealed: (loa: number, hash: string) => string;
    invalidGlbFile: string;
    runningHybrid: string;
    hybridError: string;
    emptyTitle: string;
    emptyBody: string;
    selectImoVessel: string;
    engTitleWithRamp: string;
    engTitleNoRamp: string;
    collapse: string;
    calibrate: string;
    layerExterior: string;
    layerUnderwater: string;
    layerCrossSection: string;
    layerPortMoored: string;
    toggleHull: string;
    toggleDeck: string;
    toggleRouteVec: string;
    toggleRisk: string;
    mooredBadge: string;
    sunLabel: string;
    colregsLightsOn: string;
    solarHourLabel: string;
    solarHourAria: string;
    heelLabel: string;
    blindZoneLabel: string;
    rampLabel: string;
    foreLoad: string;
    aftLoad: string;
    portStbdBalance: string;
    tideHeight: string;
    solasConeBtn: string;
    roroRampBtn: string;
    cadOrthoBtn: string;
    tab3dModel: string;
    tabPhotoGa: string;
    modeStudio: string;
    modePhysicalSea: string;
    modeCadPlan: string;
    orbitLock: string;
    silhouetteOutline: string;
    building3d: string;
    refresh3d: string;
    downloadGlb: string;
    uploadGlb: string;
  }
> = {
  tr: {
    resolvingVault: (imo) => `IMO ${imo} 3B modeli yerel kasadan çözümleniyor...`,
    loadFailedFallback: '3B model yüklenemedi; doğrulanmış gemi fotoğrafı ve teknik plan gösteriliyor.',
    portName: 'Ege Terminali',
    berthSafetyBox: 'Rıhtım Emniyet Hacmi',
    fallbackSilhouette: 'YEDEK SİLUET',
    riskEnvelope: 'Manevra Risk Zarfı',
    normalizingGlb: '3B gemi modeli su hattı (y = 0) ve gerçek tam boya ölçekleniyor...',
    localSealed: (loa, hash) => `Yerel model kasaya mühürlendi (${loa} m LOA, SHA-256: ${hash}).`,
    invalidGlbFile: 'Seçilen dosya geçerli bir 3B gemi modeli olarak okunamadı.',
    runningHybrid: 'Hibrit 3B üretim ve sıkıştırma boru hattı çalıştırılıyor...',
    hybridError: 'Hibrit 3B boru hattında beklenmeyen hata oluştu.',
    emptyTitle: '360° Gemi İnceleme Stüdyosu',
    emptyBody:
      'Varsayılan veya sahte gemi gösterilmez. Gerçek IMO fotoğrafı, teknik yerleşim planı ve çevrimdışı 3B gemi modelini incelemek için sağ üstten IMO sicilli bir gemi seçin.',
    selectImoVessel: 'IMO Sicilli Gemi Seçin',
    engTitleWithRamp: 'Stabilite, Görüş Hattı ve Ro-Ro Rampa',
    engTitleNoRamp: 'Stabilite ve SOLAS Görüş Hattı',
    collapse: 'Daralt',
    calibrate: 'Kalibre Et',
    layerExterior: 'Dış Kabuk',
    layerUnderwater: 'Su Altı & Plimsoll',
    layerCrossSection: 'Kesit',
    layerPortMoored: '3B Rıhtım & Bağlı',
    toggleHull: 'Gövde',
    toggleDeck: 'Güverte',
    toggleRouteVec: 'Rota Vektörü',
    toggleRisk: 'Risk Zarfı',
    mooredBadge: 'RIHTIMDA BAĞLI (4 HALAT)',
    sunLabel: 'GÜNEŞ',
    colregsLightsOn: ' · COLREGS FENERLER AÇIK',
    solarHourLabel: '4B Güneş Saati',
    solarHourAria: '4B Güneş Saati UTC',
    heelLabel: 'Meyil',
    blindZoneLabel: 'Kör Nokta',
    rampLabel: 'Rampa',
    foreLoad: 'Baş Yük',
    aftLoad: 'Kıç Yük',
    portStbdBalance: 'İskele / Sancak Dengesi',
    tideHeight: 'Gelgit Yüksekliği',
    solasConeBtn: 'SOLAS Görüş Konisi',
    roroRampBtn: '3B Ro-Ro Rampa',
    cadOrthoBtn: 'CAD Ortografik',
    tab3dModel: '360° 3B Model',
    tabPhotoGa: 'Fotoğraf ve GA Planı',
    modeStudio: 'Stüdyo',
    modePhysicalSea: 'Fiziksel Deniz',
    modeCadPlan: 'CAD Plan',
    orbitLock: 'Yörünge Kilidi',
    silhouetteOutline: 'Siluet Hattı',
    building3d: 'Üretiliyor...',
    refresh3d: '3B Yenile',
    downloadGlb: '.GLB İndir',
    uploadGlb: '.GLB Yükle',
  },
  en: {
    resolvingVault: (imo) => `Resolving IMO ${imo} 3D model from local vault...`,
    loadFailedFallback: '3D model could not be loaded; displaying verified vessel photo and technical plan.',
    portName: 'Aegean Terminal',
    berthSafetyBox: 'Berth Safety Volume',
    fallbackSilhouette: 'FALLBACK SILHOUETTE',
    riskEnvelope: 'Maneuvering Risk Envelope',
    normalizingGlb: 'Scaling 3D vessel model to waterline (y = 0) and true LOA...',
    localSealed: (loa, hash) => `Local model sealed in vault (${loa} m LOA, SHA-256: ${hash}).`,
    invalidGlbFile: 'Selected file could not be read as a valid 3D vessel model.',
    runningHybrid: 'Running hybrid 3D build and compression pipeline...',
    hybridError: 'Unexpected error in hybrid 3D pipeline.',
    emptyTitle: '360° Vessel Inspection Studio',
    emptyBody:
      'No placeholder or synthetic default vessel is displayed. Select an IMO-registered vessel from the top bar to inspect verified photos, general arrangement plan, and offline 3D model.',
    selectImoVessel: 'Select IMO-Registered Vessel',
    engTitleWithRamp: 'Stability, Line of Sight & Ro-Ro Ramp',
    engTitleNoRamp: 'Stability & SOLAS Line of Sight',
    collapse: 'Collapse',
    calibrate: 'Calibrate',
    layerExterior: 'Exterior Hull',
    layerUnderwater: 'Underwater & Plimsoll',
    layerCrossSection: 'Cross-Section',
    layerPortMoored: '3D Berth & Moored',
    toggleHull: 'Hull',
    toggleDeck: 'Deck',
    toggleRouteVec: 'Route Vector',
    toggleRisk: 'Risk Envelope',
    mooredBadge: 'MOORED ALONGSIDE (4 LINES)',
    sunLabel: 'SUN',
    colregsLightsOn: ' · COLREGS NAV LIGHTS ON',
    solarHourLabel: '4D Solar Hour',
    solarHourAria: '4D Solar Hour UTC',
    heelLabel: 'Heel',
    blindZoneLabel: 'Blind Zone',
    rampLabel: 'Ramp',
    foreLoad: 'Fore Load',
    aftLoad: 'Aft Load',
    portStbdBalance: 'Port / Starboard Balance',
    tideHeight: 'Tide Height',
    solasConeBtn: 'SOLAS Visibility Cone',
    roroRampBtn: '3D Ro-Ro Ramp',
    cadOrthoBtn: 'CAD Orthographic',
    tab3dModel: '360° 3D Model',
    tabPhotoGa: 'Photo & GA Plan',
    modeStudio: 'Studio',
    modePhysicalSea: 'Physical Sea',
    modeCadPlan: 'CAD Plan',
    orbitLock: 'Orbit Lock',
    silhouetteOutline: 'Silhouette Outline',
    building3d: 'Building...',
    refresh3d: 'Rebuild 3D',
    downloadGlb: 'Download .GLB',
    uploadGlb: 'Upload .GLB',
  },
  el: {
    resolvingVault: (imo) => `Ανάκτηση μοντέλου 3D IMO ${imo} από τοπικό θησαυροφυλάκιο...`,
    loadFailedFallback: 'Αδυναμία φόρτωσης 3D· προβολή επαληθευμένης φωτογραφίας και σχεδίου GA.',
    portName: 'Τερματικός Αιγαίου',
    berthSafetyBox: 'Όγκος Ασφαλείας Προβλήτας',
    fallbackSilhouette: 'ΕΦΕΔΡΙΚΗ ΣΙΛΟΥΕΤΑ',
    riskEnvelope: 'Περίβλημα Κινδύνου Ελιγμών',
    normalizingGlb: 'Κλιμάκωση μοντέλου 3D στην ίσαλο γραμμή (y = 0) και πραγματικό LOA...',
    localSealed: (loa, hash) => `Τοπικό μοντέλο σφραγίστηκε (${loa} m LOA, SHA-256: ${hash}).`,
    invalidGlbFile: 'Το επιλεγμένο αρχείο δεν είναι έγκυρο μοντέλο 3D πλοίου.',
    runningHybrid: 'Εκτέλεση υβριδικής ροής κατασκευής και συμπίεσης 3D...',
    hybridError: 'Απρόσμενο σφάλμα στην υβριδική ροή 3D.',
    emptyTitle: 'Στούντιο Επιθεώρησης Πλοίου 360°',
    emptyBody:
      'Δεν εμφανίζεται προεπιλεγμένο ή εικονικό πλοίο. Επιλέξτε πλοίο με αριθμό IMO από επάνω δεξιά για επιθεώρηση φωτογραφίας, σχεδίου GA και 3D μοντέλου.',
    selectImoVessel: 'Επιλογή Πλοίου IMO',
    engTitleWithRamp: 'Ευστάθεια, Ορατότητα & Ράμπα Ro-Ro',
    engTitleNoRamp: 'Ευστάθεια & Ορατότητα SOLAS',
    collapse: 'Σύμπτυξη',
    calibrate: 'Βαθμονόμηση',
    layerExterior: 'Εξωτερικό Κύτος',
    layerUnderwater: 'Ύφαλα & Plimsoll',
    layerCrossSection: 'Διατομή',
    layerPortMoored: 'Προβλήτα 3D & Πρόσδεση',
    toggleHull: 'Κύτος',
    toggleDeck: 'Κατάστρωμα',
    toggleRouteVec: 'Διάνυσμα Πορείας',
    toggleRisk: 'Ζώνη Κινδύνου',
    mooredBadge: 'ΠΡΟΣΔΕΜΕΝΟ ΣΤΗΝ ΠΡΟΒΛΗΤΑ (4 ΚΑΒΟΙ)',
    sunLabel: 'ΗΛΙΟΣ',
    colregsLightsOn: ' · ΦΑΝΟΙ COLREGS ΑΝΟΙΚΤΟΙ',
    solarHourLabel: '4D Ηλιακή Ώρα',
    solarHourAria: '4D Ηλιακή Ώρα UTC',
    heelLabel: 'Κλίση',
    blindZoneLabel: 'Τυφλό Σημείο',
    rampLabel: 'Ράμπα',
    foreLoad: 'Πλωριό Φορτίο',
    aftLoad: 'Πρυμναίο Φορτίο',
    portStbdBalance: 'Ισορροπία Αριστερά/Δεξιά',
    tideHeight: 'Ύψος Παλίρροιας',
    solasConeBtn: 'Κώνος Ορατότητας SOLAS',
    roroRampBtn: '3D Ράμπα Ro-Ro',
    cadOrthoBtn: 'Ορθογραφικό CAD',
    tab3dModel: '360° Μοντέλο 3D',
    tabPhotoGa: 'Φωτογραφία & Σχέδιο GA',
    modeStudio: 'Στούντιο',
    modePhysicalSea: 'Φυσική Θάλασσα',
    modeCadPlan: 'Σχέδιο CAD',
    orbitLock: 'Κλείδωμα Τροχιάς',
    silhouetteOutline: 'Περίγραμμα Σιλουέτας',
    building3d: 'Κατασκευή...',
    refresh3d: 'Ανανέωση 3D',
    downloadGlb: 'Λήψη .GLB',
    uploadGlb: 'Μεταφόρτωση .GLB',
  },
  fr: {
    resolvingVault: (imo) => `Résolution du modèle 3D IMO ${imo} depuis le coffre local...`,
    loadFailedFallback: 'Modèle 3D indisponible ; affichage de la photo vérifiée et du plan GA.',
    portName: 'Terminal Égéen',
    berthSafetyBox: 'Volume de Sécurité Quai',
    fallbackSilhouette: 'SILHOUETTE DE SECOURS',
    riskEnvelope: 'Enveloppe de Risque Manœuvre',
    normalizingGlb: 'Mise à l’échelle du modèle 3D à la flottaison (y = 0) et LOA réelle...',
    localSealed: (loa, hash) => `Modèle local scellé au coffre (${loa} m LOA, SHA-256 : ${hash}).`,
    invalidGlbFile: 'Le fichier sélectionné n’est pas un modèle 3D de navire valide.',
    runningHybrid: 'Exécution du pipeline hybride de construction et compression 3D...',
    hybridError: 'Erreur inattendue dans le pipeline 3D hybride.',
    emptyTitle: 'Studio d’Inspection Navire 360°',
    emptyBody:
      'Aucun navire fictif n’est affiché par défaut. Sélectionnez un navire immatriculé IMO en haut à droite pour inspecter la photo vérifiée, le plan GA et le modèle 3D hors ligne.',
    selectImoVessel: 'Sélectionner Navire IMO',
    engTitleWithRamp: 'Stabilité, Ligne de Vue & Rampe Ro-Ro',
    engTitleNoRamp: 'Stabilité & Ligne de Vue SOLAS',
    collapse: 'Réduire',
    calibrate: 'Calibrer',
    layerExterior: 'Coque Extérieure',
    layerUnderwater: 'Carène & Plimsoll',
    layerCrossSection: 'Coupe',
    layerPortMoored: 'Quai 3D & Amarré',
    toggleHull: 'Coque',
    toggleDeck: 'Pont',
    toggleRouteVec: 'Vecteur Route',
    toggleRisk: 'Enveloppe Risque',
    mooredBadge: 'AMARRÉ À QUAI (4 HAUSSIÈRES)',
    sunLabel: 'SOLEIL',
    colregsLightsOn: ' · FEUX COLREGS ACTIFS',
    solarHourLabel: 'Heure Solaire 4D',
    solarHourAria: 'Heure Solaire 4D UTC',
    heelLabel: 'Gîte',
    blindZoneLabel: 'Angle Mort',
    rampLabel: 'Rampe',
    foreLoad: 'Charge Avant',
    aftLoad: 'Charge Arrière',
    portStbdBalance: 'Équilibre Bâbord / Tribord',
    tideHeight: 'Hauteur de Marée',
    solasConeBtn: 'Cône Visibilité SOLAS',
    roroRampBtn: 'Rampe Ro-Ro 3D',
    cadOrthoBtn: 'CAO Orthographique',
    tab3dModel: 'Modèle 3D 360°',
    tabPhotoGa: 'Photo & Plan GA',
    modeStudio: 'Studio',
    modePhysicalSea: 'Mer Physique',
    modeCadPlan: 'Plan CAO',
    orbitLock: 'Verrou Orbite',
    silhouetteOutline: 'Contour Silhouette',
    building3d: 'Construction...',
    refresh3d: 'Reconstruire 3D',
    downloadGlb: 'Télécharger .GLB',
    uploadGlb: 'Importer .GLB',
  },
};

const FROSTED_PANEL_STYLE: React.CSSProperties = {
  background: 'rgba(15, 25, 45, 0.80)',
  backdropFilter: 'blur(12px)',
  WebkitBackdropFilter: 'blur(12px)',
  border: '1px solid rgba(148, 179, 214, 0.16)',
  borderRadius: '6px',
  color: '#F1F5F9',
};

/**
 * 360° Gemi İnceleme Stüdyosu — CAELUS NEON Yüksek Kalite 3B/4B Sahne:
 * - Meshopt + KTX2/BasisU çevrimdışı 3B gemi yükleyici ve tekil WebGL bütçesi
 * - Batimetri tabanlı fiziksel deniz, su altı kırılması, Kelvin dümen suyu, önceden pişirilmiş Ege IBL
 * - 4B UTC fiziksel güneş açısı, yumuşak gölgeler ve sıfır parlamalı COLREGs seyir fenerleri
 * - DEM zemin kenetlemeli parametrik 3B rıhtım, vinç, usturmaça, bağlama halatları ve koridor hacmi
 * - Blueprint/Ortografik CAD modu, gemiye kilitli yörünge kamera ve katmanlı gemi denetleyici
 */
export const ShipStudio360: React.FC<ShipStudio360Props> = ({
  vessel,
  onOpenVesselSelector,
  windSpeedKnots = 14,
  windDirectionDeg = 315,
  utcEpochMs,
}) => {
  const { locale } = useI18n();
  const sCopy = STUDIO360_COPY[locale] ?? STUDIO360_COPY.en;
  const tierLabels = TIER_LABELS_BY_LOCALE[locale] ?? TIER_LABELS_BY_LOCALE.en;
  const mountRef = useRef<HTMLDivElement | null>(null);
  const hullNodeRef = useRef<THREE.Group | null>(null);
  const overlayGroupRef = useRef<THREE.Group | null>(null);
  const cameraCtrlRef = useRef<CinematicCameraController>(new CinematicCameraController());
  const renderCtrlRef = useRef<OnDemandRenderController>(new OnDemandRenderController(650));

  const [glbBytes, setGlbBytes] = useState<Uint8Array | null>(null);
  const [glbImo, setGlbImo] = useState<string>('');
  const [mountedGlbImo, setMountedGlbImo] = useState<string>('');
  const [glbSha256, setGlbSha256] = useState<string>('');
  const [glbTier, setGlbTier] = useState<GlbProvenanceTier>('VAULT_CACHED');
  const [fallbackBadge, setFallbackBadge] = useState<string | null>(null);
  const [studioTab, setStudioTab] = useState<'3d' | 'ga'>('3d');
  const [oceanShaderMode, setOceanShaderMode] = useState<boolean>(true);
  const [blueprintCadMode, setBlueprintCadMode] = useState<boolean>(false);
  const [orbitLockActive, setOrbitLockActive] = useState<boolean>(false);
  const [silhouetteSelected, setSilhouetteSelected] = useState<boolean>(true);
  const [inspectorLayer, setInspectorLayer] = useState<InspectorLayerMode>('exterior');
  // Item 54: Layered Vessel Inspector toggles (Hull, Deck/Superstructure, Route Vector, Risk Overlays)
  const [showHullLayer, setShowHullLayer] = useState<boolean>(true);
  const [showDeckLayer, setShowDeckLayer] = useState<boolean>(true);
  const [showRouteVectorLayer, setShowRouteVectorLayer] = useState<boolean>(false);
  const [showRiskOverlayLayer, setShowRiskOverlayLayer] = useState<boolean>(false);
  const [utcHourOffset, setUtcHourOffset] = useState<number>(10.5); // Default 10:30 UTC bright Aegean daylight
  const [buildingPipeline, setBuildingPipeline] = useState<boolean>(false);
  const [pipelineNote, setPipelineNote] = useState<string>('');

  // Mühendislik Simülatörü (Stabilite/GM, SOLAS V/22 Görüş ve koşullu Ro-Ro Rampa)
  const [simPanelOpen, setSimPanelOpen] = useState<boolean>(false);
  const [showSolasCone, setShowSolasCone] = useState<boolean>(true);
  const [showBerthRamp, setShowBerthRamp] = useState<boolean>(true);
  const [foreLoadTons, setForeLoadTons] = useState<number>(45);
  const [aftLoadTons, setAftLoadTons] = useState<number>(52);
  const [starboardBiasTons, setStarboardBiasTons] = useState<number>(0);
  const [tideHeightMeters, setTideHeightMeters] = useState<number>(0.6);

  const hasVehicleCapacity = Boolean(
    vessel && vessel.hasVerifiedParticulars !== false && vessel.carCapacity > 0
  );
  const hasRealDims = Boolean(
    vessel &&
      vessel.hasVerifiedParticulars !== false &&
      vessel.loaMeters > 5 &&
      vessel.beamMeters > 3 &&
      vessel.draftMeters > 0.5
  );
  const effLoa = vessel && vessel.loaMeters > 5 ? vessel.loaMeters : 95;
  const effBeam = vessel && vessel.beamMeters > 3 ? vessel.beamMeters : 16;
  const effDraft = vessel && vessel.draftMeters > 0.5 ? vessel.draftMeters : 4.2;

  const activeUtcMs = useMemo(() => {
    if (typeof utcEpochMs === 'number' && Number.isFinite(utcEpochMs)) return utcEpochMs;
    const baseDayUtc = Date.UTC(2026, 6, 15, 0, 0, 0);
    return baseDayUtc + Math.round(utcHourOffset * 3_600_000);
  }, [utcEpochMs, utcHourOffset]);

  const solarState = useMemo(
    () => computePhysicalSolarAngle(activeUtcMs, 38.42, 26.85),
    [activeUtcMs]
  );

  const stabilityResult = useMemo(() => {
    if (!vessel) return null;
    const isOceanShip =
      effDraft >= 6.5 ||
      vessel.hullType === 'container_ulcv' ||
      vessel.hullType === 'product_tanker' ||
      vessel.hullType === 'lng_carrier' ||
      vessel.hullType === 'bulk_carrier';
    const cb = isOceanShip ? 0.66 : 0.58;
    const cwp = isOceanShip ? 0.8 : 0.76;
    const estLightship = Math.max(
      120,
      Math.round(effLoa * effBeam * effDraft * (isOceanShip ? 0.54 : 0.44))
    );
    const lightshipKgMeters = isOceanShip
      ? Number((effDraft * 0.86 + effBeam * 0.08).toFixed(2))
      : undefined;
    return evaluateStabilityTrimAndGm({
      loaMeters: effLoa,
      beamMeters: effBeam,
      designDraftMeters: effDraft,
      lightshipTons: estLightship,
      lightshipKgMeters,
      blockCoefficient: cb,
      waterplaneCoefficient: cwp,
      foreLoadTons,
      midLoadTons: 60,
      aftLoadTons,
      portBiasTons: starboardBiasTons < 0 ? Math.abs(starboardBiasTons) : 0,
      starboardBiasTons: starboardBiasTons > 0 ? starboardBiasTons : 0,
    });
  }, [vessel, effLoa, effBeam, effDraft, foreLoadTons, aftLoadTons, starboardBiasTons]);

  const visibilityInput = useMemo(() => {
    if (!vessel) return null;
    return {
      loaMeters: effLoa,
      beamMeters: effBeam,
      bridgeEyeHeightAboveWaterMeters: Math.max(6.5, effDraft * 2.8 + 4.5),
      bowStemHeightAboveWaterMeters: Math.max(3.6, effDraft * 1.65 + 1.8),
      trimPitchDeg: stabilityResult?.trimPitchDeg ?? 0,
    };
  }, [vessel, effLoa, effBeam, effDraft, stabilityResult?.trimPitchDeg]);

  const visibilityResult = useMemo(
    () => (visibilityInput ? evaluateSolasBridgeVisibility(visibilityInput) : null),
    [visibilityInput]
  );

  const rampInput = useMemo(() => {
    if (!vessel || !hasVehicleCapacity) return null;
    const trimDropM = (stabilityResult?.trimMeters ?? 0) * 0.45;
    return {
      loaMeters: effLoa,
      beamMeters: effBeam,
      rampLengthMeters: Math.max(7.5, Math.min(18, effBeam * 0.85)),
      shipHingeHeightAboveWaterMeters: Number(
        Math.max(0.8, effDraft * 0.58 + 1.15 - trimDropM).toFixed(2)
      ),
      quayHeightAboveChartDatumMeters: 2.4,
      tideHeightMeters,
    };
  }, [vessel, hasVehicleCapacity, effLoa, effBeam, effDraft, stabilityResult?.trimMeters, tideHeightMeters]);

  const rampResult = useMemo(
    () => (rampInput ? evaluateBerthRampSlope(rampInput) : null),
    [rampInput]
  );

  const vesselImoKey = vessel?.imo ?? '';
  useEffect(() => {
    let active = true;
    setPipelineNote('');
    setMountedGlbImo('');
    setFallbackBadge(null);
    if (!vessel) {
      setGlbBytes(null);
      setGlbImo('');
      setGlbSha256('');
      return;
    }

    setGlbBytes(null);
    setGlbImo('');
    setBuildingPipeline(true);
    setPipelineNote(sCopy.resolvingVault(vessel.imo));

    resolveOrSynthesizeVesselGlb(vessel)
      .then((res) => {
        if (!active) return;
        setGlbBytes(res.glbBytes);
        setGlbImo(vessel.imo);
        setGlbSha256(res.sha256);
        setGlbTier(res.tier);
        setStudioTab('3d');
        setPipelineNote(
          `${tierLabels[res.tier]} · ${(res.byteLength / 1024).toFixed(1)} KB · SHA-256: ${res.sha256.slice(0, 12)}`
        );
      })
      .catch(() => {
        if (!active) return;
        setGlbBytes(null);
        setGlbImo('');
        setStudioTab('ga');
        setPipelineNote(sCopy.loadFailedFallback);
      })
      .finally(() => {
        if (active) setBuildingPipeline(false);
      });

    return () => {
      active = false;
    };
  }, [vesselImoKey]);

  // Keep camera mode refs synced without tearing down WebGL scene
  useEffect(() => {
    cameraCtrlRef.current.setOrbitLock(orbitLockActive);
    cameraCtrlRef.current.setOrthographicCadMode(blueprintCadMode);
    renderCtrlRef.current.markDirty();
  }, [orbitLockActive, blueprintCadMode]);

  // Item 22 & 47: One-key keyboard shortcuts inside ShipStudio360 (B = CAD, O = Orbit-Lock)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) {
        return;
      }
      if (e.key === 'b' || e.key === 'B') {
        setBlueprintCadMode((v) => !v);
      } else if (e.key === 'o' || e.key === 'O') {
        setOrbitLockActive((v) => !v);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  // Tekil WebGL bütçeli Three.js PBR + IBL + Fiziksel Deniz + 3B Rıhtım Stüdyosu
  useEffect(() => {
    const container = mountRef.current;
    if (!container || !vessel || !glbBytes || glbImo !== vessel.imo || studioTab !== '3d') {
      return;
    }

    const isJsdom =
      typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
    if (isJsdom) return;

    let cancelled = false;
    let animFrame = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let physicalSea: PhysicalSeaHandle | null = null;
    let kelvinWake: KelvinWakeHandle | null = null;
    let navLights: ColregsNavLightsHandle | null = null;
    let daylightRig: DaylightRigHandle | null = null;
    let portInfra: PortInfrastructure3DHandle | null = null;
    let corridorVol: { group: THREE.Group; dispose(): void } | null = null;
    let dryDockEnvRT: THREE.WebGLRenderTarget | null = null;
    const scene = new THREE.Scene();

    const cleanupSceneGpu = () => {
      cancelled = true;
      cancelAnimationFrame(animFrame);
      hullNodeRef.current = null;
      overlayGroupRef.current = null;
      controls?.dispose();
      physicalSea?.dispose();
      kelvinWake?.dispose();
      navLights?.dispose();
      daylightRig?.dispose();
      portInfra?.dispose();
      corridorVol?.dispose();
      dryDockEnvRT?.dispose();
      disposeOfflineAegeanIbl();
      disposeObject3DRecursive(scene);
      scene.clear();
      if (renderer) {
        renderer.localClippingEnabled = false;
        renderer.clippingPlanes = [];
      }
      sharedWebGLRenderer.release('ship-studio-360');
      renderer = null;
    };

    const releaseBudget = webglBudgetGuard.acquire('ship-studio-360', cleanupSceneGpu);

    try {
      const width = Math.max(320, container.clientWidth);
      const height = Math.max(260, container.clientHeight);
      const aspect = width / height;

      renderer = sharedWebGLRenderer.acquire(container, 'ship-studio-360');
      renderer.domElement.dataset.caelusPreserveTone = 'true';
      renderer.setPixelRatio(clampDpr());
      renderer.setSize(width, height, false);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = oceanShaderMode ? 1.04 : 1.08;
      renderer.localClippingEnabled = inspectorLayer === 'cross_section' || !showDeckLayer;

      const crossSectionPlane = new THREE.Plane(new THREE.Vector3(0, 0, -1), 0.01);
      const deckRevealPlane = new THREE.Plane(new THREE.Vector3(0, -1, 0), Math.max(3.0, effDraft * 1.15));
      const activeClipPlanes: THREE.Plane[] = [];
      if (inspectorLayer === 'cross_section') activeClipPlanes.push(crossSectionPlane);
      if (!showDeckLayer) activeClipPlanes.push(deckRevealPlane);
      renderer.clippingPlanes = activeClipPlanes;

      const perspCamera = new THREE.PerspectiveCamera(
        38,
        aspect,
        Math.max(0.25, effLoa * 0.005),
        Math.max(3200, effLoa * 32)
      );
      const dist = Math.max(32, effLoa * 1.42);
      perspCamera.position.set(dist * 0.78, dist * 0.34, dist * 0.74);

      const orthoCamera = createOrthographicCadCamera(aspect, Math.max(40, effLoa * 1.45));
      const activeCamera: THREE.Camera = blueprintCadMode ? orthoCamera : perspCamera;

      controls = new OrbitControls(activeCamera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.065;
      controls.maxPolarAngle =
        inspectorLayer === 'underwater_draft' ? Math.PI * 0.94 : Math.PI * 0.56;
      controls.minDistance = Math.max(10, effLoa * 0.34);
      controls.maxDistance = Math.max(140, effLoa * 5.8);
      controls.target.set(0, Math.max(1.2, effDraft * 0.35), 0);
      controls.addEventListener('change', () => renderCtrlRef.current.markDirty());

      // Background & Atmospheric Horizon Fog (Deep Maritime Obsidian)
      const dayBg = blueprintCadMode
        ? '#0B1528'
        : oceanShaderMode
          ? new THREE.Color('#091324').lerp(new THREE.Color('#050912'), solarState.nightFactor * 0.9)
          : '#091121';
      scene.background = new THREE.Color(dayBg);

      // Item 44 & 45: 4D UTC Physical Solar Angle + Soft Cascaded Shadows
      daylightRig = createDaylightShadowRig(Math.max(85, effLoa * 1.1));
      scene.add(daylightRig.group);
      daylightRig.updateForSolarState(solarState, scene, Math.max(85, effLoa * 1.1));

      // Item 35: Offline Pre-Baked Aegean Daylight IBL (1.125 MiB .hdr)
      if (oceanShaderMode && !blueprintCadMode) {
        loadOfflineAegeanIbl(renderer).then((iblTex) => {
          if (!cancelled && iblTex) {
            scene.environment = iblTex;
            renderCtrlRef.current.markDirty();
          }
        });
      } else {
        const pmrem = new THREE.PMREMGenerator(renderer);
        const roomEnv = new RoomEnvironment();
        dryDockEnvRT = pmrem.fromScene(roomEnv, 0.04);
        scene.environment = dryDockEnvRT.texture;
        roomEnv.dispose();
        pmrem.dispose();
      }

      // Items 31, 32, 33, 36: Physical Sea + Bathymetry + Refraction + Coastline Contact + Kelvin Wake
      if (oceanShaderMode && !blueprintCadMode && inspectorLayer !== 'underwater_draft') {
        physicalSea = createPhysicalSeaSurface({
          sizeMeters: Math.max(2400, effLoa * 22),
          meanDepthMeters: Math.max(12, effDraft * 2.4),
          sunDirection: solarState.sunDirection,
          windSpeedKnots,
          nightFactor: solarState.nightFactor,
          coastRadiusMeters: Math.max(95, effLoa * 1.15),
        });
        scene.add(physicalSea.mesh);

        if (inspectorLayer !== 'port_moored') {
          kelvinWake = createKelvinWakeRibbon(effLoa, effBeam);
          scene.add(kelvinWake.group);
        }
      } else {
        // Swiss Cartography Dry-Dock / Blueprint CAD Grid Plane
        const keelFloorY = -Math.max(effDraft + 0.8, 3.0);
        const gridSpan = Math.max(180, effLoa * 2.4);
        const grid = new THREE.GridHelper(
          gridSpan,
          36,
          blueprintCadMode ? '#0369A1' : '#94A3B8',
          '#E2E8F0'
        );
        grid.position.y = keelFloorY;
        scene.add(grid);

        // Translucent y = 0.00 m summer load waterline reference plane (shows Plimsoll & underwater hull)
        const wlGeo = new THREE.CircleGeometry(effLoa * 0.72, 72);
        const wlMat = new THREE.MeshBasicMaterial({
          color: '#0369A1',
          transparent: true,
          opacity: inspectorLayer === 'underwater_draft' ? 0.16 : 0.09,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const wlMesh = new THREE.Mesh(wlGeo, wlMat);
        wlMesh.rotation.x = -Math.PI / 2;
        wlMesh.position.y = 0;
        scene.add(wlMesh);
      }

      // Items 38–43: DEM-Clamped Parametric 3D Quay, Instanced Cranes/Fenders, Mooring Lines & Restricted Corridor
      if (inspectorLayer === 'port_moored') {
        portInfra = buildParametricPort3D({
          portName: sCopy.portName,
          berthNumber: 'UNASSIGNED',
          quayLengthMeters: Math.max(160, effLoa * 1.45),
          quayWidthMeters: 34,
          demElevationMeters: 2.6,
          seabedDepthMeters: Math.max(11, effDraft + 4.5),
          vesselLoaMeters: effLoa,
          vesselBeamMeters: effBeam,
          vesselDraftMeters: effDraft,
          isMoored: true,
          hasRoRoRamp: hasVehicleCapacity,
        });
        scene.add(portInfra.group);

        // Restricted maneuvering safety buffer corridor volume
        const halfL = effLoa * 0.78;
        const portEdgeZ = -effBeam * 1.4;
        corridorVol = createRestrictedZoneVolume3D({
          id: 'BERTH_SAFETY_BOX',
          label: sCopy.berthSafetyBox,
          polygonLocalXZ: [
            [-halfL, portEdgeZ],
            [halfL, portEdgeZ],
            [halfL, portEdgeZ - 26],
            [-halfL, portEdgeZ - 26],
          ],
          heightMeters: 16,
          severity: 'operational',
        });
        scene.add(corridorVol.group);
      }

      const hullPivot = new THREE.Group();
      hullPivot.name = 'VESSEL_HULL_PIVOT';
      scene.add(hullPivot);
      hullNodeRef.current = hullPivot;

      // Item 37: COLREGs Navigation Lights (active automatically at 4D UTC night, zero bloom)
      navLights = createColregsNavigationLights(effLoa, effBeam, Math.max(14, effDraft * 3.2));
      navLights.setNightActive(solarState.isColregsNight);
      hullPivot.add(navLights.group);

      const overlays = new THREE.Group();
      scene.add(overlays);
      overlayGroupRef.current = overlays;

      // Async Meshopt + KTX2/BasisU GLB decoding via VRAM-bounded LRU Cache (Items 1, 2, 26)
      const copyBuf = glbBytes.slice().buffer;
      const vesselImoNow = vessel.imo;
      const classId = vesselClassIdFromHullCategory(vessel.hullType);
      const classKey = vesselClassKeyFromId(classId);
      const lruKey = `imo:${vesselImoNow}:${glbSha256.slice(0, 12) || classKey}`;

      neonGlbManager
        .decodeAndCacheGlbBuffer(
          lruKey,
          classKey,
          classId,
          `/assets/models/${classKey}.glb`,
          copyBuf,
          renderer
        )
        .then((cachedEntry) => {
          if (cancelled || !renderer) return;
          const glbInstance = neonGlbManager.instantiateCachedScene(cachedEntry);
          let hasLod0 = false;
          glbInstance.traverse((obj) => {
            if (obj.name === 'LOD0' || obj.name.startsWith('LOD0')) hasLod0 = true;
          });
          glbInstance.traverse((obj) => {
            if (hasLod0 && (obj.name === 'LOD1' || obj.name === 'LOD2' || obj.name.includes('LOD2'))) {
              obj.visible = false;
            }
            if ((obj as THREE.Mesh).isMesh) {
              const m = obj as THREE.Mesh;
              m.visible = showHullLayer || obj.name.includes('ContactAO');
              m.castShadow = !obj.name.includes('ContactAO');
              m.receiveShadow = true;
              if (blueprintCadMode && m.material) {
                m.material = new THREE.MeshStandardMaterial({
                  color: '#F8FAFC',
                  roughness: 0.9,
                  metalness: 0.02,
                  wireframe: false,
                });
              }
            }
          });

          // Item 28: True Draft & Waterline Seating (keel = -draft_m, waterline y = 0)
          seatVesselAtWaterline(glbInstance, effLoa, effDraft);
          hullPivot.add(glbInstance);

          // Item 53: Crisp #0369A1 Silhouette Selection Outline (zero neon glow)
          if (silhouetteSelected && !blueprintCadMode && showHullLayer) {
            const outline = createSilhouetteOutlineOverlay(glbInstance, '#0369A1', 1.016);
            hullPivot.add(outline);
          }

          if (stabilityResult) {
            applyStabilityAttitudeToHull(hullPivot, stabilityResult, effDraft);
          }

          // Item 46: Damped Cinematic Auto-Frame to selected inspector angle
          const box = new THREE.Box3().setFromObject(glbInstance);
          if (!box.isEmpty()) {
            const center = box.getCenter(new THREE.Vector3());
            const size = box.getSize(new THREE.Vector3());
            const maxDim = Math.max(size.x, size.y, size.z, effLoa * 0.5);
            const fitDist = Math.max(26, maxDim * 1.15);

            if (!blueprintCadMode) {
              const goalPos =
                inspectorLayer === 'underwater_draft'
                  ? new THREE.Vector3(center.x + fitDist * 0.55, -effDraft * 1.15, center.z + fitDist * 0.72)
                  : inspectorLayer === 'port_moored'
                    ? new THREE.Vector3(center.x + fitDist * 0.85, fitDist * 0.42, center.z - fitDist * 0.65)
                    : new THREE.Vector3(center.x + fitDist * 0.72, Math.max(center.y + fitDist * 0.28, size.y * 0.6), center.z + fitDist * 0.68);
              cameraCtrlRef.current.setTransitionGoal(
                goalPos,
                new THREE.Vector3(center.x, center.y * 0.45, center.z)
              );
            } else {
              controls?.target.set(center.x, 0, center.z);
              controls?.update();
            }
          }

          setFallbackBadge(
            cachedEntry.metadata.isFallbackSilhouette ? sCopy.fallbackSilhouette : null
          );
          setMountedGlbImo(vesselImoNow);
          renderCtrlRef.current.markDirty();
          neonGlbManager.updateTelemetry(
            { activeLodCounts: { tier0: 1, tier1: 0, tier2: 0 } },
            renderer
          );
        })
        .catch(() => {
          if (cancelled) return;
          // Item 8: Safe Missing-Model Fallback (clean lofted silhouette + badge, NEVER raw cube)
          const fallback = createSafeSilhouetteFallbackGroup(
            classKey,
            effLoa,
            effBeam,
            effDraft,
            sCopy.fallbackSilhouette
          );
          hullPivot.add(fallback);
          setFallbackBadge(sCopy.fallbackSilhouette);
          setMountedGlbImo(vesselImoNow);
          renderCtrlRef.current.markDirty();
        });

      const onResize = () => {
        if (!renderer || !container) return;
        const nw = Math.max(320, container.clientWidth);
        const nh = Math.max(260, container.clientHeight);
        const newAspect = nw / nh;
        perspCamera.aspect = newAspect;
        perspCamera.updateProjectionMatrix();
        const halfH = Math.max(12, Math.max(40, effLoa * 1.45) * 0.55);
        orthoCamera.left = -halfH * newAspect;
        orthoCamera.right = halfH * newAspect;
        orthoCamera.top = halfH;
        orthoCamera.bottom = -halfH;
        orthoCamera.updateProjectionMatrix();
        renderer.setPixelRatio(clampDpr());
        renderer.setSize(nw, nh, false);
        renderCtrlRef.current.markDirty();
      };
      window.addEventListener('resize', onResize);

      // Continuous animation ONLY when sea shader/motion is active; On-Demand idle 0 FPS in static Studio/CAD! (Item 9)
      const isAnimatedSea = oceanShaderMode && !blueprintCadMode && inspectorLayer !== 'underwater_draft';
      renderCtrlRef.current.setContinuous(isAnimatedSea);
      renderCtrlRef.current.markDirty();

      let lastFrameMs = performance.now();
      let fpsFrames = 0;
      let fpsWindowStart = lastFrameMs;
      const fallbackTargetVec = new THREE.Vector3();

      const renderLoop = (nowMs: number) => {
        animFrame = requestAnimationFrame(renderLoop);
        const dtSec = Math.min(0.1, Math.max(0.001, (nowMs - lastFrameMs) / 1000));
        lastFrameMs = nowMs;

        const camMoving = cameraCtrlRef.current.step(
          activeCamera,
          controls ? controls.target : fallbackTargetVec,
          dtSec,
          orbitLockActive ? hullPivot.position : null
        );
        if (camMoving) renderCtrlRef.current.markDirty(nowMs);

        if (!renderCtrlRef.current.shouldRender(nowMs)) {
          return;
        }

        const timeSec = nowMs * 0.001;
        if (physicalSea) {
          physicalSea.update(timeSec, solarState.sunDirection, solarState.nightFactor, windSpeedKnots);
        }
        if (kelvinWake) {
          kelvinWake.update(timeSec, vessel.serviceSpeedKnots || 16, solarState.nightFactor);
        }

        // Item 34: Wind/Wave-Driven Subtle Roll / Pitch / Heave Motion in Physical Sea Mode
        if (isAnimatedSea && inspectorLayer !== 'port_moored') {
          const motion = computeSeaStateAttitude({
            timeSec,
            windSpeedKnots,
            waveDirectionDeg: windDirectionDeg,
            vesselHeadingDeg: 45,
            loaMeters: effLoa,
            beamMeters: effBeam,
          });
          hullPivot.rotation.x = motion.rollRad;
          hullPivot.rotation.z = motion.pitchRad;
          hullPivot.position.y = motion.heaveMeters;
        } else {
          hullPivot.position.y = 0;
        }

        controls?.update();
        if (renderer) {
          renderer.render(scene, activeCamera);
          fpsFrames += 1;
          if (nowMs - fpsWindowStart >= 1000) {
            const measuredFps = Math.round((fpsFrames * 1000) / (nowMs - fpsWindowStart));
            fpsFrames = 0;
            fpsWindowStart = nowMs;
            neonGlbManager.updateTelemetry(
              { fps: measuredFps, idleThrottled: renderCtrlRef.current.isIdle() },
              renderer
            );
          }
        }
      };
      animFrame = requestAnimationFrame(renderLoop);

      return () => {
        window.removeEventListener('resize', onResize);
        if (renderer?.domElement) {
          delete renderer.domElement.dataset.caelusPreserveTone;
        }
        releaseBudget();
      };
    } catch {
      releaseBudget();
      return;
    }
  }, [
    vesselImoKey,
    glbBytes,
    glbImo,
    oceanShaderMode,
    blueprintCadMode,
    silhouetteSelected,
    inspectorLayer,
    showHullLayer,
    showDeckLayer,
    glbSha256,
    solarState,
    studioTab,
    effLoa,
    effBeam,
    effDraft,
    windSpeedKnots,
    windDirectionDeg,
    hasVehicleCapacity,
  ]);

  // Canlı Stabilite/Trim, SOLAS V/22 Görüş Konisi ve (sadece carCapacity > 0 ise) Ro-Ro Rampa Güncellemesi
  useEffect(() => {
    if (hullNodeRef.current && vessel && stabilityResult) {
      applyStabilityAttitudeToHull(hullNodeRef.current, stabilityResult, effDraft);
    }
    const overlayRoot = overlayGroupRef.current;
    if (!overlayRoot) return;
    disposeObject3DRecursive(overlayRoot);
    overlayRoot.clear();

    if (showSolasCone && visibilityInput && visibilityResult) {
      overlayRoot.add(buildBridgeVisibilityThreeGroup(visibilityInput, visibilityResult));
    }
    if (hasVehicleCapacity && showBerthRamp && rampInput && rampResult) {
      overlayRoot.add(buildBerthRampThreeGroup(rampInput, rampResult));
    }
    // Item 54: Route Vector 3D Heading Arrow Overlay
    if (showRouteVectorLayer) {
      const vecLen = Math.max(35, effLoa * 0.65);
      const bowX = effLoa * 0.52;
      const shaftPts = [
        new THREE.Vector3(bowX, 1.2, 0),
        new THREE.Vector3(bowX + vecLen, 1.2, 0),
        new THREE.Vector3(bowX + vecLen - 7.5, 1.2, 4.5),
        new THREE.Vector3(bowX + vecLen, 1.2, 0),
        new THREE.Vector3(bowX + vecLen - 7.5, 1.2, -4.5),
      ];
      const lineGeo = new THREE.BufferGeometry().setFromPoints(shaftPts);
      const lineMat = new THREE.LineBasicMaterial({ color: '#0369A1' });
      const routeVecLine = new THREE.Line(lineGeo, lineMat);
      routeVecLine.name = 'INSPECTOR_ROUTE_VECTOR';
      overlayRoot.add(routeVecLine);
    }
    // Item 54: 3D Maneuvering Risk Envelope Overlay
    if (showRiskOverlayLayer) {
      const rx = effLoa * 0.72;
      const rz = effBeam * 1.45;
      const riskVol = createRestrictedZoneVolume3D({
        id: 'VESSEL_RISK_ENVELOPE',
        label: sCopy.riskEnvelope,
        polygonLocalXZ: [
          [-rx, -rz],
          [rx, -rz],
          [rx, rz],
          [-rx, rz],
        ],
        heightMeters: Math.max(8, effDraft * 1.8),
        severity: 'warning',
      });
      overlayRoot.add(riskVol.group);
    }
    renderCtrlRef.current.markDirty();
  }, [
    vessel,
    effLoa,
    effBeam,
    effDraft,
    hasVehicleCapacity,
    stabilityResult,
    showSolasCone,
    visibilityInput,
    visibilityResult,
    showBerthRamp,
    rampInput,
    rampResult,
    showRouteVectorLayer,
    showRiskOverlayLayer,
  ]);

  const handleUploadRealGlb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !vessel) return;
    if (!hasRealDims) {
      setPipelineNote(
        locale === 'tr'
          ? 'Ölçüler doğrulanmadı (bilinmiyor): GLB ölçeklenmeden önce gerçek tam boy ve su çekimi gereklidir.'
          : 'Dimensions unverified (unknown): verified LOA and draught are required before scaling and sealing a GLB.',
      );
      return;
    }
    setBuildingPipeline(true);
    setPipelineNote(sCopy.normalizingGlb);
    try {
      const raw = new Uint8Array(await file.arrayBuffer());
      const normalized = await normalizeShipGlbWaterlineAndLoa(raw, effLoa, effDraft);
      await saveImoVesselGlbToVault(vessel.imo, normalized.glbBytes);
      const hash = sha256HexSync(normalized.glbBytes);
      setGlbBytes(normalized.glbBytes);
      setGlbImo(vessel.imo);
      setGlbSha256(hash);
      setGlbTier('LOCAL_UPLOAD');
      setStudioTab('3d');
      setPipelineNote(sCopy.localSealed(normalized.measuredLengthMeters, hash.slice(0, 12)));
    } catch {
      setPipelineNote(sCopy.invalidGlbFile);
    } finally {
      setBuildingPipeline(false);
    }
  };

  const handleRunHybridUpgrade = async () => {
    if (!vessel) return;
    setBuildingPipeline(true);
    setPipelineNote(sCopy.runningHybrid);
    try {
      const outcome = await runHybridGlbBuildOrAiUpgrade(vessel);
      setGlbBytes(outcome.result.glbBytes);
      setGlbImo(vessel.imo);
      setGlbSha256(outcome.result.sha256);
      setGlbTier(outcome.result.tier);
      setStudioTab('3d');
      setPipelineNote(outcome.message);
    } catch {
      setPipelineNote(sCopy.hybridError);
    } finally {
      setBuildingPipeline(false);
    }
  };

  const handleExportGlb = async () => {
    if (!vessel) return;
    try {
      await exportGlbDownload(vessel.imo);
    } catch {
      if (glbBytes) {
        const blob = new Blob([glbBytes.slice()], { type: 'model/gltf-binary' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `IMO_${vessel.imo}.glb`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
    }
  };

  if (!vessel) {
    return (
      <div
        data-testid="ship-studio-360-empty"
        style={{
          width: '100%',
          height: '100%',
          background: '#070D19',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <div
          style={{
            ...FROSTED_PANEL_STYLE,
            maxWidth: '480px',
            textAlign: 'center',
            background: 'rgba(15, 25, 45, 0.84)',
            padding: '28px',
          }}
        >
          <div style={{ color: '#F1F5F9', fontSize: '18px', fontWeight: 700, marginBottom: '8px' }}>
            {sCopy.emptyTitle}
          </div>
          <p style={{ color: '#CBD5E1', fontSize: '13px', lineHeight: 1.6, marginBottom: '18px' }}>
            {sCopy.emptyBody}
          </p>
          <button
            type="button"
            onClick={onOpenVesselSelector}
            className="caelus-btn-primary"
            style={{
              borderRadius: '6px',
              padding: '10px 18px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {sCopy.selectImoVessel}
          </button>
        </div>
      </div>
    );
  }

  const utcFormatted = `${String(Math.floor(utcHourOffset) % 24).padStart(2, '0')}:${String(
    Math.round((utcHourOffset % 1) * 60) % 60
  ).padStart(2, '0')} UTC`;

  return (
    <div
      data-testid="ship-studio-360-stage"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: '#070D19',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        color: '#F1F5F9',
      }}
    >
      {/* Sol Üst: Frosted Navy Mühendislik & Katmanlı Denetleyici Paneli */}
      <div
        style={{
          ...FROSTED_PANEL_STYLE,
          position: 'absolute',
          top: '14px',
          left: '16px',
          zIndex: 12,
          maxWidth: '372px',
          padding: '10px 12px',
          fontSize: '12px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <span style={{ color: '#F1F5F9', fontWeight: 700 }}>
            {hasVehicleCapacity ? sCopy.engTitleWithRamp : sCopy.engTitleNoRamp}
          </span>
          <button
            type="button"
            data-testid="studio-engineering-sim-toggle"
            onClick={() => setSimPanelOpen((v) => !v)}
            className={simPanelOpen ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
            style={{
              borderRadius: '4px',
              padding: '3px 8px',
              fontSize: '12px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {simPanelOpen ? sCopy.collapse : sCopy.calibrate}
          </button>
        </div>

        {/* Item 54: Katmanlı Gemi Denetleyici + Item 42 Bağlı Rıhtım Rozeti + Item 8 Yedek Siluet Rozeti */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '7px' }}>
          {(
            [
              { id: 'exterior', label: sCopy.layerExterior },
              { id: 'underwater_draft', label: sCopy.layerUnderwater },
              { id: 'cross_section', label: sCopy.layerCrossSection },
              { id: 'port_moored', label: sCopy.layerPortMoored },
            ] as const
          ).map((m) => (
            <button
              key={m.id}
              type="button"
              data-testid={`studio-layer-${m.id}`}
              onClick={() => setInspectorLayer(m.id)}
              style={{
                padding: '3px 7px',
                borderRadius: '4px',
                border: inspectorLayer === m.id ? '1px solid rgba(56, 189, 248, 0.45)' : '1px solid rgba(148, 179, 214, 0.2)',
                background: inspectorLayer === m.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
                color: inspectorLayer === m.id ? '#F8FAFC' : '#CBD5E1',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {m.label}
            </button>
          ))}
        </div>

        {/* Item 54: Minimal Layered Vessel Inspector Toggles (Hull, Deck, Route Vector, Risk Overlays) */}
        <div
          data-testid="studio-layered-inspector-toggles"
          style={{ display: 'flex', flexWrap: 'wrap', gap: '4px', marginTop: '5px' }}
        >
          {(
            [
              { id: 'hull', label: sCopy.toggleHull, active: showHullLayer, toggle: () => setShowHullLayer((v) => !v) },
              { id: 'deck', label: sCopy.toggleDeck, active: showDeckLayer, toggle: () => setShowDeckLayer((v) => !v) },
              { id: 'route_vec', label: sCopy.toggleRouteVec, active: showRouteVectorLayer, toggle: () => setShowRouteVectorLayer((v) => !v) },
              { id: 'risk', label: sCopy.toggleRisk, active: showRiskOverlayLayer, toggle: () => setShowRiskOverlayLayer((v) => !v) },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              data-testid={`studio-toggle-${item.id}`}
              aria-pressed={item.active}
              onClick={item.toggle}
              style={{
                padding: '2px 6px',
                borderRadius: '4px',
                border: `1px solid ${item.active ? 'rgba(56, 189, 248, 0.45)' : 'rgba(148, 179, 214, 0.2)'}`,
                background: item.active ? 'rgba(56, 189, 248, 0.18)' : 'rgba(15, 25, 45, 0.65)',
                color: item.active ? '#F1F5F9' : '#94A3B8',
                fontSize: '12px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {item.label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '6px', alignItems: 'center' }}>
          {inspectorLayer === 'port_moored' && (
            <span
              data-testid="studio-moored-berth-badge"
              className="caelus-mono-num"
              style={{
                padding: '2px 6px',
                borderRadius: '4px',
                border: '1px solid rgba(52, 211, 153, 0.45)',
                background: 'rgba(16, 185, 129, 0.14)',
                color: '#34D399',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              {sCopy.mooredBadge}
            </span>
          )}
          {fallbackBadge && (
            <span
              data-testid="studio-fallback-silhouette-badge"
              className="caelus-mono-num"
              style={{
                padding: '2px 6px',
                borderRadius: '4px',
                border: '1px solid rgba(251, 191, 36, 0.45)',
                background: 'rgba(245, 158, 11, 0.14)',
                color: '#FBBF24',
                fontSize: '12px',
                fontWeight: 700,
              }}
            >
              {fallbackBadge}
            </span>
          )}
          <span
            className="caelus-mono-num"
            style={{
              padding: '2px 6px',
              borderRadius: '4px',
              border: '1px solid rgba(148, 179, 214, 0.2)',
              background: 'rgba(11, 20, 38, 0.78)',
              color: solarState.isColregsNight ? '#F1F5F9' : '#CBD5E1',
              fontSize: '12px',
            }}
          >
            {`${sCopy.sunLabel} ${solarState.elevationDeg}° · ${utcFormatted}${solarState.isColregsNight ? sCopy.colregsLightsOn : ''}`}
          </span>
        </div>

        {/* Item 44: 4B Fiziksel Güneş Açısı UTC Sürgüsü */}
        <label
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: '8px',
            marginTop: '6px',
            fontSize: '12px',
            color: '#CBD5E1',
          }}
        >
          <span>{sCopy.solarHourLabel}</span>
          <input
            type="range"
            aria-label={sCopy.solarHourAria}
            data-testid="studio-solar-utc-slider"
            min={0}
            max={23.75}
            step={0.25}
            value={utcHourOffset}
            onChange={(e) => setUtcHourOffset(Number(e.target.value))}
            style={{ flex: 1 }}
          />
        </label>

        {stabilityResult && visibilityResult && (
          <div
            className="caelus-mono-num"
            style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '12px', color: '#CBD5E1' }}
          >
            <span>
              {'GM: '}
              <strong style={{ color: '#F1F5F9' }}>
                {hasRealDims ? `${stabilityResult.gmEffectiveMeters} m` : '—'}
              </strong>
            </span>
            <span>
              {`${sCopy.heelLabel}: `}
              <strong style={{ color: '#F1F5F9' }}>
                {hasRealDims ? `${stabilityResult.heelAngleDeg}°` : '—'}
              </strong>
            </span>
            <span>
              {`${sCopy.blindZoneLabel}: `}
              <strong style={{ color: '#F1F5F9' }}>
                {hasRealDims ? `${visibilityResult.blindZoneAheadOfBowMeters} m` : '—'}
              </strong>
            </span>
            {hasVehicleCapacity && rampResult && (
              <span data-testid="studio-ramp-telemetry">
                {`${sCopy.rampLabel}: `}
                <strong style={{ color: '#38BDF8' }}>{rampResult.rampSlopeAngleDeg}°</strong>
              </span>
            )}
          </div>
        )}

        {simPanelOpen && stabilityResult && visibilityResult && (
          <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span>{`${sCopy.foreLoad} (${foreLoadTons} t)`}</span>
              <input
                type="range"
                min={0}
                max={200}
                value={foreLoadTons}
                onChange={(e) => setForeLoadTons(Number(e.target.value))}
              />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span>{`${sCopy.aftLoad} (${aftLoadTons} t)`}</span>
              <input
                type="range"
                min={0}
                max={200}
                value={aftLoadTons}
                onChange={(e) => setAftLoadTons(Number(e.target.value))}
              />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span>{`${sCopy.portStbdBalance} (${starboardBiasTons} t)`}</span>
              <input
                type="range"
                min={-60}
                max={60}
                value={starboardBiasTons}
                onChange={(e) => setStarboardBiasTons(Number(e.target.value))}
              />
            </label>
            {hasVehicleCapacity && (
              <label style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
                <span>{`${sCopy.tideHeight} (${tideHeightMeters} m)`}</span>
                <input
                  type="range"
                  min={-1.5}
                  max={3.5}
                  step={0.1}
                  value={tideHeightMeters}
                  onChange={(e) => setTideHeightMeters(Number(e.target.value))}
                />
              </label>
            )}
            <div style={{ display: 'flex', gap: '6px', marginTop: '2px' }}>
              <button
                type="button"
                onClick={() => setShowSolasCone((v) => !v)}
                className={showSolasCone ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                style={{
                  flex: 1,
                  padding: '5px 6px',
                  borderRadius: '4px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {sCopy.solasConeBtn}
              </button>
              {hasVehicleCapacity && (
                <button
                  type="button"
                  onClick={() => setShowBerthRamp((v) => !v)}
                  className={showBerthRamp ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                  style={{
                    flex: 1,
                    padding: '5px 6px',
                    borderRadius: '4px',
                    fontSize: '12px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  {sCopy.roroRampBtn}
                </button>
              )}
              <button
                type="button"
                data-testid="ship360-blueprint-btn"
                onClick={() => setBlueprintCadMode((v) => !v)}
                className={blueprintCadMode ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
                style={{
                  flex: 1,
                  padding: '5px 6px',
                  borderRadius: '4px',
                  fontSize: '12px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {sCopy.cadOrthoBtn}
              </button>
            </div>
            <div style={{ fontSize: '12px', color: '#94A3B8', lineHeight: 1.45 }}>
              <div className="caelus-mono-num" style={{ color: '#F1F5F9', fontWeight: 600, marginBottom: '2px' }}>
                LOA {formatVesselMetric(vessel, vessel.loaMeters, 1, 'm')} × BEAM {formatVesselMetric(vessel, vessel.beamMeters, 1, 'm')} × DRAFT {formatVesselMetric(vessel, vessel.draftMeters, 2, 'm')} (y=0)
              </div>
              <div>{stabilityResult.summaryTr}</div>
              <div>{visibilityResult.summaryTr}</div>
              {hasVehicleCapacity && rampResult && <div>{rampResult.summaryTr}</div>}
            </div>
          </div>
        )}
      </div>

      {/* Ana Sahne: Aktif 3B Canvas veya Teknik Fotoğraf + GA Planı */}
      {glbBytes && glbImo === vessel.imo && studioTab === '3d' ? (
        <div
          ref={mountRef}
          data-testid="ship-studio-360-webgl"
          data-mounted-imo={mountedGlbImo}
          style={{ width: '100%', height: '100%' }}
        />
      ) : (
        <div style={{ maxWidth: '940px', width: '92%', zIndex: 2 }}>
          <VesselTechnicalGaCard
            vessel={vessel}
            onTrigger3dBuild={handleRunHybridUpgrade}
            building3d={buildingPipeline}
          />
        </div>
      )}

      {/* Alt Orta Frosted Navy Stüdyo Kontrol Şeridi */}
      <div
        className="no-print"
        style={{
          ...FROSTED_PANEL_STYLE,
          position: 'absolute',
          bottom: '18px',
          left: '50%',
          transform: 'translateX(-50%)',
          zIndex: 14,
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          justifyContent: 'center',
          gap: '6px',
          padding: '6px 10px',
          fontSize: '12px',
        }}
      >
        <button
          type="button"
          data-testid="studio-tab-3d"
          onClick={() => setStudioTab('3d')}
          disabled={!glbBytes}
          className={studioTab === '3d' ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          style={{
            borderRadius: '4px',
            padding: '5px 9px',
            cursor: glbBytes ? 'pointer' : 'not-allowed',
            fontWeight: 600,
          }}
        >
          {sCopy.tab3dModel}
        </button>
        <button
          type="button"
          data-testid="studio-tab-ga"
          onClick={() => setStudioTab('ga')}
          className={studioTab === 'ga' ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          style={{
            borderRadius: '4px',
            padding: '5px 9px',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          {sCopy.tabPhotoGa}
        </button>

        {studioTab === '3d' && glbBytes && (
          <>
            <button
              type="button"
              onClick={() => {
                setBlueprintCadMode(false);
                setOceanShaderMode(false);
              }}
              className={!oceanShaderMode && !blueprintCadMode ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              style={{
                borderRadius: '4px',
                padding: '5px 8px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {sCopy.modeStudio}
            </button>
            <button
              type="button"
              onClick={() => {
                setBlueprintCadMode(false);
                setOceanShaderMode(true);
              }}
              className={oceanShaderMode && !blueprintCadMode ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              style={{
                borderRadius: '4px',
                padding: '5px 8px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {sCopy.modePhysicalSea}
            </button>
            <button
              type="button"
              data-testid="studio-cad-mode-btn"
              onClick={() => setBlueprintCadMode((v) => !v)}
              className={blueprintCadMode ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              style={{
                borderRadius: '4px',
                padding: '5px 8px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {sCopy.modeCadPlan}
            </button>
            <button
              type="button"
              data-testid="studio-orbit-lock-btn"
              onClick={() => setOrbitLockActive((v) => !v)}
              style={{
                background: orbitLockActive ? 'rgba(16, 185, 129, 0.22)' : 'rgba(15, 25, 45, 0.72)',
                color: orbitLockActive ? '#34D399' : '#CBD5E1',
                border: orbitLockActive ? '1px solid rgba(52, 211, 153, 0.45)' : '1px solid rgba(148, 179, 214, 0.24)',
                borderRadius: '4px',
                padding: '5px 8px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {sCopy.orbitLock}
            </button>
            <button
              type="button"
              data-testid="studio-outline-toggle-btn"
              onClick={() => setSilhouetteSelected((v) => !v)}
              className={silhouetteSelected ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
              style={{
                borderRadius: '4px',
                padding: '5px 8px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              {sCopy.silhouetteOutline}
            </button>
          </>
        )}

        <button
          type="button"
          data-testid="studio-hybrid-upgrade-btn"
          onClick={handleRunHybridUpgrade}
          disabled={buildingPipeline}
          className="caelus-btn-ghost"
          style={{
            color: '#38BDF8',
            borderColor: 'rgba(56, 189, 248, 0.45)',
            borderRadius: '4px',
            padding: '5px 8px',
            cursor: buildingPipeline ? 'wait' : 'pointer',
            fontWeight: 600,
          }}
        >
          {buildingPipeline ? sCopy.building3d : sCopy.refresh3d}
        </button>

        {glbBytes && (
          <button
            type="button"
            onClick={handleExportGlb}
            className="caelus-btn-ghost"
            style={{
              borderRadius: '4px',
              padding: '5px 8px',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            {sCopy.downloadGlb}
          </button>
        )}

        <label
          className="caelus-btn-ghost"
          style={{
            borderRadius: '4px',
            padding: '5px 8px',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          {sCopy.uploadGlb}
          <input
            type="file"
            accept=".glb,.gltf"
            onChange={handleUploadRealGlb}
            style={{ display: 'none' }}
          />
        </label>

        <span
          className="caelus-mono-num"
          data-testid="studio-glb-provenance"
          style={{ color: '#94A3B8', padding: '0 6px', fontSize: '12px' }}
          title={pipelineNote || tierLabels[glbTier]}
        >
          {`${vessel.name} · ${glbSha256 ? `SHA256 ${glbSha256.slice(0, 8)}` : tierLabels[glbTier]}`}
        </span>
      </div>
    </div>
  );
};
