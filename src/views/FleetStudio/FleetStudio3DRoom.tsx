import React, { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  Download,
  FlipHorizontal2,
  ShieldCheck,
  ShieldAlert,
  Database,
  RefreshCw,
  FileBox,
  Compass,
  Upload,
  Box,
} from 'lucide-react';
import { readBrowserFeatureFlags } from '../../domain/flags/featureFlags';
import { AR_TABLE_COPY } from '../../domain/ar/arTable';

const ArTableViewerLazy = lazy(() => import('../../components/ar/ArTableViewer').then((m) => ({ default: m.ArTableViewer })));
import type {
  AdaSparkFormalGateReport,
  ExecutionTier,
  HullArchetype,
} from '../../contracts/fleetStudioIpc';
import { hullArchetypeToVesselCategory } from '../../contracts/fleetStudioIpc';
import { vesselClassIdFromHullCategory, vesselClassKeyFromId } from '../../contracts/ipcArrowContract';
import type { ProvenanceEnvelope } from '../../../contracts/neon_carbon_bridge';
import {
  createSafeSilhouetteFallbackGroup,
  disposeObject3DRecursive,
  neonGlbManager,
  OnDemandRenderController,
  seatVesselAtWaterline,
} from '../../three/neonGlbManager';
import { clampDpr } from '../../webgl/dprCap';
import { createFrameGovernor, detectGpuClass, subscribeQuality } from '../../webgl/renderQuality';
import { compileShadersWhileAlive } from '../../three/compileShaders';
import { scheduleIdleSlice, yieldToMainFrame } from '../../webgl/frameSlice';
import { sharedWebGLRenderer } from '../../three/sharedWebGLRenderer';
import type { CompanyHologram } from '../../three/studioHarbourScene';
import {
  createLogoBackdropTexture,
  createOceanStudioBackdropTexture,
  createStageSea,
  createStageSeaFade,
  STAGE_VOID_HEX,
} from '../../three/studioBackdrop';
import { OceanSceneSvgStage } from '../../components/ocean/OceanSceneSvgStage';
import type { SealedFleetVesselRecord } from '../../data/fleetVaultStore';
import type { StudioFleetShip } from './studioFleet';
import { StudioFleetStrip } from './StudioFleetStrip';
import { StudioShipLogDrawer } from './StudioShipLogDrawer';
import { DecodeText } from './DecodeText';
import './fleetStudioStage.css';
import {
  checkVaultOrRunPhotoPipeline,
  PHOTO_TO_3D_ENGINES,
  processAndStoreShipGlbPipeline,
  type Photo3DEngineId,
} from '../../three/photoToGlbBridge';
import { webglBudgetGuard } from '../../webgl/webglBudgetGuard';
import {
  createColregsNavigationLights,
  type ColregsNavLightsHandle,
} from '../../three/vesselMotionAndLights';
import { ProvenancePopover } from '../../components/ui/ProvenancePopover';
import { computeWaveMotion, waveMotionAttitude, type WaveMotion } from '../../domain/seaState/seaState';
import type { TwinSeaContext } from '../../data/voyageClient';
import { useRapidsLakehouseStore, rapidsLakehouseStore } from '../../data/rapidsLakehouseStore';
import {
  formatShip3dTimestampUtc,
  type StudioShip3dProvenanceState,
} from '../../data/ship3dQueueClient';
import { useI18n, type CaelusLocale } from '../../i18n';
import {
  applyCutawayAndWireframeState,
  ensureCutawayAnatomyNodes,
} from '../../three/cutawayAnatomy';

const STUDIO_V6_COPY: Record<
  CaelusLocale,
  {
    cutawayBtn: string;
    wireframeBtn: string;
    deckLightsBtn: string;
    measureBtn: string;
    downloadUsdzBtn: string;
    inspectUsdaBtn: string;
    usdaModalTitle: string;
    usdaDownloadBtn: string;
    closeBtn: string;
    cutawayLegend: string;
    ed25519Verified: string;
    ed25519Pending: string;
  }
> = {
  tr: {
    cutawayBtn: 'İç Kesit (Makine/Ambar)',
    wireframeBtn: 'Tel Kafes',
    deckLightsBtn: 'Güverte Işığı',
    measureBtn: 'Ölçüm',
    downloadUsdzBtn: '.USDZ (OpenUSD) İndir',
    inspectUsdaBtn: '.USDA Kaynak İncele',
    usdaModalTitle: 'OpenUSD (#usda 1.0) Sahne Kaynağı',
    usdaDownloadBtn: '.USDA İndir',
    closeBtn: 'Kapat',
    cutawayLegend: 'İç Kesit Aktif: hull_outer (saydam) · engine_room_cutaway · cargo_holds_or_tanks · propulsion_rudder',
    ed25519Verified: 'Ed25519 İmzalı & Doğrulandı',
    ed25519Pending: 'Ed25519 Mühür Bekliyor',
  },
  en: {
    cutawayBtn: 'Cutaway Anatomy',
    wireframeBtn: 'Wireframe',
    deckLightsBtn: 'Deck Lights',
    measureBtn: 'Measure',
    downloadUsdzBtn: 'Download .USDZ (OpenUSD)',
    inspectUsdaBtn: 'Inspect .USDA Source',
    usdaModalTitle: 'OpenUSD (#usda 1.0) Scene Source',
    usdaDownloadBtn: 'Download .USDA',
    closeBtn: 'Close',
    cutawayLegend: 'Cutaway Active: hull_outer (translucent) · engine_room_cutaway · cargo_holds_or_tanks · propulsion_rudder',
    ed25519Verified: 'Ed25519 Signed & Verified',
    ed25519Pending: 'Ed25519 Seal Pending',
  },
  el: {
    cutawayBtn: 'Εσωτερική Τομή',
    wireframeBtn: 'Πλέγμα',
    deckLightsBtn: 'Φώτα Καταστρώματος',
    measureBtn: 'Μέτρηση',
    downloadUsdzBtn: 'Λήψη .USDZ (OpenUSD)',
    inspectUsdaBtn: 'Προβολή .USDA',
    usdaModalTitle: 'Πηγή Σκηνής OpenUSD (#usda 1.0)',
    usdaDownloadBtn: 'Λήψη .USDA',
    closeBtn: 'Κλείσιμο',
    cutawayLegend: 'Ενεργή Τομή: hull_outer · engine_room_cutaway · cargo_holds_or_tanks · propulsion_rudder',
    ed25519Verified: 'Επαληθευμένο Ed25519',
    ed25519Pending: 'Αναμονή Ed25519',
  },
  fr: {
    cutawayBtn: 'Coupe Anatomie 3D',
    wireframeBtn: 'Filaire',
    deckLightsBtn: 'Feux Pont',
    measureBtn: 'Mesure',
    downloadUsdzBtn: 'Télécharger .USDZ (OpenUSD)',
    inspectUsdaBtn: 'Inspecter .USDA',
    usdaModalTitle: 'Source OpenUSD (#usda 1.0)',
    usdaDownloadBtn: 'Télécharger .USDA',
    closeBtn: 'Fermer',
    cutawayLegend: 'Coupe Active : hull_outer · engine_room_cutaway · cargo_holds_or_tanks · propulsion_rudder',
    ed25519Verified: 'Signé & Vérifié Ed25519',
    ed25519Pending: 'Signature Ed25519 en attente',
  },
};

/** Cache the PMREM RoomEnvironment per shared renderer so re-entering Fleet Studio costs 0 ms. */
const cachedRoomEnvByRenderer = new WeakMap<THREE.WebGLRenderer, THREE.WebGLRenderTarget>();

/** Radius of the reflective sea plinth for a ship of the given length (m). */
export function stageSeaRadius(loaMeters: number): number {
  return Math.max(48, Math.max(12, loaMeters) * 1.25);
}

const STAGE_V7_COPY: Record<CaelusLocale, { noShip: string; hologram: string }> = {
  tr: { noShip: 'Gemi seçilmedi', hologram: 'Hologram' },
  en: { noShip: 'No ship selected', hologram: 'Hologram' },
  el: { noShip: 'Δεν επιλέχθηκε πλοίο', hologram: 'Ολόγραμμα' },
  fr: { noShip: 'Aucun navire', hologram: 'Hologramme' },
};

export type StudioCameraPreset = 'iso' | 'port' | 'starboard' | 'bow';

function attachCompanyLogoDecals(
  root: THREE.Object3D,
  opts: {
    companyName: string;
    companyShortCode: string;
    brandColorHex: string;
    companyLogoDataUrl: string | null;
    onTextureReady?: () => void;
  }
): void {
  const label = (opts.companyName || '').trim();
  const code = (opts.companyShortCode || label.slice(0, 4) || 'CAELUS').toUpperCase().slice(0, 6);
  if (!label && !opts.companyLogoDataUrl) return;
  if (typeof document === 'undefined') return;

  const existing = root.getObjectByName('CAELUS_COMPANY_LOGO_DECALS');
  if (existing) root.remove(existing);

  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) return;
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  // Determine longitudinal axis (length) vs beam axis
  const zIsLength = size.z >= size.x;
  const shipLen = zIsLength ? size.z : size.x;
  const shipBeam = zIsLength ? size.x : size.z;
  const shipHeight = size.y;

  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const brand = /^#[0-9a-fA-F]{6}$/.test(opts.brandColorHex) ? opts.brandColorHex : '#0F172A';

  const drawBanner = (img?: HTMLImageElement) => {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    // Sharp 0px naval livery plaque
    ctx.fillStyle = 'rgba(5, 8, 15, 0.88)';
    ctx.fillRect(0, 12, 512, 104);
    ctx.fillStyle = brand;
    ctx.fillRect(0, 12, 512, 8);
    ctx.fillRect(0, 108, 512, 8);

    // Left Emblem Box
    ctx.fillStyle = brand;
    ctx.fillRect(14, 26, 76, 76);
    ctx.strokeStyle = '#FFFFFF';
    ctx.lineWidth = 3;
    ctx.strokeRect(14, 26, 76, 76);

    if (img) {
      ctx.drawImage(img, 18, 30, 68, 68);
    } else {
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 28px monospace';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(code.slice(0, 4), 52, 65);
    }

    // Operator Legal Name
    ctx.fillStyle = '#FFFFFF';
    ctx.font = 'bold 28px sans-serif';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    const displayText = (label || code).toUpperCase().slice(0, 24);
    ctx.fillText(displayText, 106, 65);
  };

  drawBanner();
  const texture = new THREE.CanvasTexture(canvas);
  texture.needsUpdate = true;

  if (opts.companyLogoDataUrl) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      drawBanner(img);
      texture.needsUpdate = true;
      opts.onTextureReady?.();
    };
    img.src = opts.companyLogoDataUrl;
  }

  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -2,
  });

  const decalGroup = new THREE.Group();
  decalGroup.name = 'CAELUS_COMPANY_LOGO_DECALS';

  const plaqueLen = Math.max(2.5, shipLen * 0.34);
  const plaqueH = Math.max(0.8, plaqueLen * 0.25);
  const geo = new THREE.PlaneGeometry(plaqueLen, plaqueH);

  const hullY = box.min.y + shipHeight * 0.36;
  const sideOffset = shipBeam * 0.5 + Math.max(0.18, shipBeam * 0.025);

  // Starboard (+side) and Port (-side) hull livery plaques
  const starboard = new THREE.Mesh(geo, mat);
  const port = new THREE.Mesh(geo, mat);

  if (zIsLength) {
    starboard.position.set(center.x + sideOffset, hullY, center.z);
    starboard.rotation.y = Math.PI / 2;
    port.position.set(center.x - sideOffset, hullY, center.z);
    port.rotation.y = -Math.PI / 2;
  } else {
    starboard.position.set(center.x, hullY, center.z + sideOffset);
    port.position.set(center.x, hullY, center.z - sideOffset);
    port.rotation.y = Math.PI;
  }

  decalGroup.add(starboard, port);

  // Upper Superstructure / Funnel Emblem
  const funnelSize = Math.max(1.2, shipBeam * 0.24);
  const funnelGeo = new THREE.PlaneGeometry(funnelSize * 1.8, funnelSize * 0.45);
  const funnelY = box.min.y + shipHeight * 0.82;
  const funnelSide = shipBeam * 0.32;
  const f1 = new THREE.Mesh(funnelGeo, mat);
  const f2 = new THREE.Mesh(funnelGeo, mat);
  if (zIsLength) {
    f1.position.set(center.x + funnelSide, funnelY, center.z - shipLen * 0.12);
    f1.rotation.y = Math.PI / 2;
    f2.position.set(center.x - funnelSide, funnelY, center.z - shipLen * 0.12);
    f2.rotation.y = -Math.PI / 2;
  } else {
    f1.position.set(center.x - shipLen * 0.12, funnelY, center.z + funnelSide);
    f2.position.set(center.x - shipLen * 0.12, funnelY, center.z - funnelSide);
    f2.rotation.y = Math.PI;
  }
  decalGroup.add(f1, f2);

  root.add(decalGroup);
}

interface FleetStudio3DRoomProps {
  imo: string;
  vesselName: string;
  companyName?: string;
  companyShortCode?: string;
  companyLogoDataUrl?: string | null;
  /** Camera yaw off the beam the photo was taken at (+ bow quarter, − stern quarter); the studio opens there. */
  photoYawDeg?: number;
  hullArchetype: HullArchetype;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  /** True only when all three dimensions came from a verified official registry. */
  officialDimsVerified?: boolean;
  /** False when no port gave a depth: the under-keel figure is then unknown. */
  berthDepthKnown?: boolean;
  brandColorHex: string;
  flipBowZ: boolean;
  glbBuffer: ArrayBuffer | null;
  glbSha256: string;
  triangleCount: number;
  sizeBytes: number;
  generationMs: number;
  executionTier: ExecutionTier;
  formalGate: AdaSparkFormalGateReport;
  hasOpenUsd: boolean;
  openUsdUsdaText?: string;
  ed25519Verified?: boolean;
  forging: boolean;
  /** Live sea state driving the twin's roll, pitch and heave; null keeps the hull level. */
  seaContext?: TwinSeaContext | null;
  onToggleFlipBow: () => void;
  onExportGlb: () => void;
  onExportOpenUsd: () => void;
  onExportUsda?: () => void;
  onOpenOnGlobe?: () => void;
  /** Ships of the active company, shown as photo cards across the top of the stage. */
  fleetShips?: readonly StudioFleetShip[];
  /** Sealed vault records, used to read each ship's log. */
  vaultRecords?: readonly SealedFleetVesselRecord[];
  /** Puts a ship from the strip on the stage. */
  onOpenFleetShip?: (ship: StudioFleetShip) => void;
  /** Active 3D model provenance (`blender-base` / `pixal3d` / in-browser) and build timestamp. */
  ship3dProvenance?: StudioShip3dProvenanceState | null;
  /** Task 11 PR 5 (`ocean_intro`): deep-ocean studio backdrop & ship rising from depth. */
  oceanIntroEnabled?: boolean;
}

/**
 * Computes camera position for studio quick-view buttons (`Iso`, `Port`, `Starboard`, `Bow`).
 */
export function computeStudioCameraPresetPosition(
  preset: StudioCameraPreset,
  loaMeters: number,
  draftMeters: number,
  /** Side the ship's photo was taken from (+1 starboard, −1 port): the three-quarter view looks at it. */
  photoSide: 1 | -1 = 1,
  /** Yaw off the beam the photo was taken at (+ bow quarter, − stern quarter); 0 keeps the studio angle. */
  photoYawDeg = 0
): { pos: [number, number, number]; target: [number, number, number] } {
  const L = Math.max(20, loaMeters);
  const d = Math.max(34, L * 2.05);
  const ty = Math.max(1.0, draftMeters * 0.35);
  if (preset === 'iso' && Math.abs(photoYawDeg) >= 7) {
    // Stand where the photographer stood, so the first view matches the photo.
    const a = (Math.sign(photoYawDeg) * Math.min(70, Math.max(15, Math.abs(photoYawDeg))) * Math.PI) / 180;
    const r = d * 1.1;
    return { pos: [r * Math.sin(a), d * 0.17, r * Math.cos(a) * photoSide], target: [0, ty + L * 0.16, 0] };
  }
  switch (preset) {
    case 'port':
      return { pos: [0, d * 0.22, -d], target: [0, ty, 0] };
    case 'starboard':
      return { pos: [0, d * 0.22, d], target: [0, ty, 0] };
    case 'bow':
      return { pos: [d, d * 0.24, 0], target: [0, ty, 0] };
    case 'iso':
    default:
      // Low three-quarter view: the ship sits in the lower half and the company mark rises behind it.
      return { pos: [d * 0.8, d * 0.17, d * 0.76 * photoSide], target: [0, ty + L * 0.16, 0] };
  }
}

/**
 * Architectural White (`#FDFDFE`) Interactive 3D `.GLB` / NVIDIA OpenUSD Studio Preview Room:
 *   - Soft hemisphere + directional lighting, subtle waterline grid (`#E2E8F0`), shadow catcher
 *   - Translucent Waterline (`Z = 0` / `y = 0`) + UKC Clearance safety reference plane
 *   - Crisp hairline 3D dimension callouts (`LOA`, `Beam`, `Draft`)
 *   - Live Ada SPARK (GNATprove) + Z3/Lean 4 safety badge with `KANIT` (`ProvenancePopover`)
 *   - Apache Spark + NVIDIA RAPIDS Lakehouse Parquet summary indicator (`M07`, `M33`, `M45`)
 *   - Strictly single WebGL context (`sharedWebGLRenderer` + `webglBudgetGuard`), DPR <= 2.0
 */
export const FleetStudio3DRoom: React.FC<FleetStudio3DRoomProps> = ({
  photoYawDeg = 0,
  imo,
  vesselName,
  companyName,
  companyShortCode,
  companyLogoDataUrl,
  hullArchetype,
  loaMeters,
  beamMeters,
  draftMeters,
  officialDimsVerified = false,
  berthDepthKnown = true,
  brandColorHex,
  flipBowZ,
  glbBuffer,
  glbSha256,
  triangleCount,
  sizeBytes,
  generationMs,
  executionTier,
  formalGate,
  hasOpenUsd,
  openUsdUsdaText = '',
  ed25519Verified = false,
  forging,
  seaContext = null,
  onToggleFlipBow,
  onExportGlb,
  onExportOpenUsd,
  onExportUsda,
  onOpenOnGlobe,
  fleetShips = [],
  vaultRecords = [],
  onOpenFleetShip,
  ship3dProvenance = null,
  oceanIntroEnabled = true,
}) => {
  const { tf, tDiag, fmtMaritimeNum, t, locale } = useI18n();
  const stageCopy = STAGE_V7_COPY[locale] ?? STAGE_V7_COPY.en;
  const [logShipImo, setLogShipImo] = useState<string | null>(null);
  const [hologramOn, setHologramOn] = useState<boolean>(false);
  const [stageSize, setStageSize] = useState<{ w: number; h: number }>({ w: 1280, h: 720 });
  const logShip = logShipImo ? fleetShips.find((s) => s.imo === logShipImo) ?? null : null;
  const logVaultRecord = logShip ? vaultRecords.find((r) => r.imo === logShip.imo) ?? null : null;
  const sCopy = STUDIO_V6_COPY[locale] ?? STUDIO_V6_COPY.en;
  const dimLabels =
    locale === 'tr'
      ? ['Boy', 'Genişlik', 'Su çekimi', 'Rıhtım payı']
      : locale === 'el'
        ? ['Μήκος', 'Πλάτος', 'Βύθισμα', 'UKC']
        : locale === 'fr'
          ? ['Longueur', 'Largeur', 'Tirant d’eau', 'UKC']
          : ['Length', 'Beam', 'Draft', 'Under keel'];
  const mountRef = useRef<HTMLDivElement | null>(null);
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null);
  const controlsRef = useRef<OrbitControls | null>(null);
  const hullPivotRef = useRef<THREE.Group | null>(null);
  const sceneRef = useRef<THREE.Scene | null>(null);
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null);
  const stageGroupRef = useRef<THREE.Group | null>(null);
  const dirLightRef = useRef<THREE.DirectionalLight | null>(null);
  const loadedGlbKeyRef = useRef<string | null>(null);
  const renderCtrlRef = useRef<OnDemandRenderController>(new OnDemandRenderController(550));
  const parquetInputRef = useRef<HTMLInputElement | null>(null);
  const hologramRef = useRef<CompanyHologram | null>(null);
  const camTweenRef = useRef<{ from: THREE.Vector3; to: THREE.Vector3; startMs: number; durMs: number } | null>(null);
  const hullRiseTweenRef = useRef<{ fromY: number; startMs: number; durMs: number } | null>(null);
  const oceanIntroEnabledRef = useRef<boolean>(oceanIntroEnabled);
  oceanIntroEnabledRef.current = oceanIntroEnabled;
  const effLoaRef = useRef<number>(72);
  const seaGroupRef = useRef<THREE.Group | null>(null);
  // Live parts of a digital twin: the radar scanner turns, the hull rides the swell and the
  // COLREGS navigation lights follow the deck-lights switch.
  const twinLiveRef = useRef<{
    radar: THREE.Object3D | null;
    lights: ColregsNavLightsHandle | null;
    loa: number;
    beam: number;
  } | null>(null);
  const deckLightsRef = useRef<boolean>(false);
  // Wave-driven motion from the measured sea state (see src/domain/seaState/seaState.ts).
  const seaMotionRef = useRef<WaveMotion | null>(null);

  const [activePreset, setActivePreset] = useState<StudioCameraPreset>('iso');
  const activePresetRef = useRef<StudioCameraPreset>('iso');
  activePresetRef.current = activePreset;
  // The side a photo model wears the ship's own livery on (the side the photo was taken from).
  const photoSideRef = useRef<1 | -1>(1);
  const photoYawRef = useRef(0);
  // latest photo yaw from the props, read when a model loads (the model and its yaw arrive together)
  const photoYawPropRef = useRef(photoYawDeg);
  photoYawPropRef.current = photoYawDeg;
  const [cutawayEnabled, setCutawayEnabled] = useState<boolean>(false);
  const [wireframeEnabled, setWireframeEnabled] = useState<boolean>(false);
  const [deckLightsBoost, setDeckLightsBoost] = useState<boolean>(false);
  const [measureVisible, setMeasureVisible] = useState<boolean>(true);
  const [usdaModalOpen, setUsdaModalOpen] = useState<boolean>(false);
  // Prompt 27 (Part B.7, 24.9): the ship's GLB on a table with WebXR (behind `ar_table`).
  const arTableOn = useMemo(() => readBrowserFeatureFlags().ar_table, []);
  const [arOpen, setArOpen] = useState<boolean>(false);
  const arCopy = AR_TABLE_COPY[locale] ?? AR_TABLE_COPY.en;
  const [provenanceOpen, setProvenanceOpen] = useState<boolean>(false);
  const [bridgePanelOpen, setBridgePanelOpen] = useState<boolean>(false);
  const [selectedGpuEngine, setSelectedGpuEngine] = useState<Photo3DEngineId>('trellis2');
  const [bridgeStatusMsg, setBridgeStatusMsg] = useState<string | null>(null);
  const [bridgeBusy, setBridgeBusy] = useState<boolean>(false);
  const glbBridgeInputRef = useRef<HTMLInputElement | null>(null);
  const rapids = useRapidsLakehouseStore();

  const effLoa = Math.max(12, loaMeters > 0 ? loaMeters : 72);
  const effBeam = Math.max(4, beamMeters > 0 ? beamMeters : 16);
  const effDraft = Math.max(0.8, draftMeters > 0 ? draftMeters : 3.2);
  effLoaRef.current = effLoa;
  const sizeKnown = loaMeters > 0 && beamMeters > 0 && draftMeters > 0;

  const seaSample = seaContext?.sample ?? null;
  const seaMotion = useMemo<WaveMotion | null>(() => {
    if (!seaSample || seaSample.waveHeightM == null || seaSample.wavePeriodS == null || seaSample.waveFromDeg == null) return null;
    return computeWaveMotion({
      waveHeightM: seaSample.waveHeightM,
      wavePeriodS: seaSample.wavePeriodS,
      waveFromDeg: seaSample.waveFromDeg,
      headingDeg: seaContext?.headingDeg ?? null,
      loaMeters: effLoa,
      beamMeters: effBeam,
      speedKn: seaContext?.speedKn ?? null,
    });
  }, [seaSample, seaContext?.headingDeg, seaContext?.speedKn, effLoa, effBeam]);
  seaMotionRef.current = seaMotion;
  useEffect(() => {
    renderCtrlRef.current.markDirty();
  }, [seaMotion]);
  const seaLine = (() => {
    const tr = locale === 'tr';
    const nf = (v: number, d = 1) => v.toLocaleString(tr ? 'tr-TR' : 'en-GB', { maximumFractionDigits: d });
    if (!seaSample) return tr ? 'Deniz: veri yok (konum bilinmiyor; 5. adımda liman seçin)' : 'Sea: no data (position unknown; pick a port in step 5)';
    const where = seaContext?.where === 'ship' ? (tr ? 'gemi konumu' : 'ship position') : `${tr ? 'liman' : 'port'} ${seaContext?.placeLabel ?? ''}`;
    const parts = [
      seaSample.waveHeightM != null ? `Hs ${nf(seaSample.waveHeightM)} m` : null,
      seaSample.wavePeriodS != null ? `${nf(seaSample.wavePeriodS)} s` : null,
      seaSample.waveFromDeg != null ? `${seaSample.waveFromDeg}°` : null,
      seaSample.windKn != null ? `${nf(seaSample.windKn, 0)} kn` : null,
    ].filter(Boolean);
    const mot = seaMotion
      ? `\n${tr ? 'yalpa' : 'roll'} ±${nf((seaMotion.rollAmpRad * 180) / Math.PI)}° ${tr ? 'baş-kıç' : 'pitch'} ±${nf((seaMotion.pitchAmpRad * 180) / Math.PI)}°${seaMotion.headingKnown ? '' : tr ? ' (rota bilinmiyor, dalga 45°)' : ' (heading unknown, waves at 45°)'}`
      : '';
    return `${tr ? 'Deniz' : 'Sea'}: ${parts.join(' · ') || (tr ? 'bilinmiyor' : 'unknown')} · ${where} (Open-Meteo.com CC BY 4.0 · ECMWF / NOAA)${mot}`;
  })();

  // Camera quick-preset switch without rebuilding WebGL context
  const applyCameraPreset = (preset: StudioCameraPreset) => {
    setActivePreset(preset);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const { pos, target } = computeStudioCameraPresetPosition(preset, effLoa, effDraft, photoSideRef.current, photoYawRef.current);
    cam.position.set(pos[0], pos[1], pos[2]);
    ctrl.target.set(target[0], target[1], target[2]);
    ctrl.update();
    renderCtrlRef.current.markDirty();
  };

  // Keep the reflective plinth sized to the ship on stage.
  useEffect(() => {
    const g = seaGroupRef.current;
    if (!g) return;
    const r = stageSeaRadius(effLoa);
    g.scale.set(r, 1, r);
    renderCtrlRef.current.markDirty();
  }, [effLoa]);

  // Sync bow flip (+Z 180° yaw) smoothly in-place
  useEffect(() => {
    if (hullPivotRef.current) {
      hullPivotRef.current.rotation.y = flipBowZ ? Math.PI : 0;
      renderCtrlRef.current.markDirty();
    }
  }, [flipBowZ]);

  // Sync 3D Cutaway Anatomy, Wireframe, Deck Lights & Measurement overlays without rebuilding WebGL context
  useEffect(() => {
    if (hullPivotRef.current) {
      applyCutawayAndWireframeState(hullPivotRef.current, {
        cutawayEnabled,
        wireframeEnabled,
      });
    }
    if (dirLightRef.current) {
      dirLightRef.current.intensity = deckLightsBoost ? 2.25 : 1.35;
    }
    deckLightsRef.current = deckLightsBoost;
    twinLiveRef.current?.lights?.setNightActive(deckLightsBoost);
    if (stageGroupRef.current) {
      stageGroupRef.current.visible = measureVisible;
    }
    renderCtrlRef.current.markDirty();
  }, [cutawayEnabled, wireframeEnabled, deckLightsBoost, measureVisible]);

  // Single WebGL Architectural White Cyclorama Studio Scene (mounted once per room)
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isJsdom =
      typeof navigator !== 'undefined' && /jsdom/i.test(navigator.userAgent || '');
    if (isJsdom) return;

    let rafId = 0;
    let renderer: THREE.WebGLRenderer | null = null;
    let controls: OrbitControls | null = null;
    let updateSeaTime: ((elapsedSec: number) => void) | null = null;
    let disposed = false;
    let cancelSeaSlice: (() => void) | null = null;
    let cancelEnvSlice: (() => void) | null = null;
    let unsubQuality: (() => void) | null = null;
    const scene = new THREE.Scene();

    const cleanup = () => {
      disposed = true;
      cancelSeaSlice?.();
      cancelEnvSlice?.();
      unsubQuality?.();
      cancelAnimationFrame(rafId);
      cameraRef.current = null;
      controlsRef.current = null;
      hullPivotRef.current = null;
      stageGroupRef.current = null;
      dirLightRef.current = null;
      sceneRef.current = null;
      seaGroupRef.current = null;
      rendererRef.current = null;
      loadedGlbKeyRef.current = null;
      controls?.dispose();
      // Keep cached RoomEnvironment render target alive across mounts for this shared renderer
      scene.environment = null;
      disposeObject3DRecursive(scene);
      scene.clear();
      sharedWebGLRenderer.release('fleet-studio-3d-room');
      renderer = null;
    };

    const releaseBudget = webglBudgetGuard.acquire('fleet-studio-3d-room', cleanup);

    try {
      const isIntegrated = detectGpuClass() === 'integrated';
      const width = Math.max(320, container.clientWidth);
      const height = Math.max(280, container.clientHeight);
      renderer = sharedWebGLRenderer.acquire(container, 'fleet-studio-3d-room');
      rendererRef.current = renderer;
      renderer.setPixelRatio(clampDpr());
      renderer.setSize(width, height, false);
      // Keep shadows disabled until a hull is loaded so the empty launch stage compiles fast
      renderer.shadowMap.enabled = false;
      renderer.shadowMap.type = isIntegrated ? THREE.BasicShadowMap : THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;

      // Launch stage: void field (the company mark is painted into it by the backdrop effect) and a
      // reflective sea disc that fades into the void.
      scene.background = new THREE.Color(STAGE_VOID_HEX);
      sceneRef.current = scene;
      setStageSize({ w: width, h: height });

      // Reuse cached PMREM immediately on discrete GPUs; integrated GPUs use crisp multi-point
      // studio lighting instead of 6-face PMREM cubemap compilation (avoids ~290 ms ANGLE stall
      // and keeps PBR hull shader compilation fast).
      const existingEnv = !isIntegrated ? cachedRoomEnvByRenderer.get(renderer) : undefined;
      if (existingEnv) {
        scene.environment = existingEnv.texture;
      }

      // Soft studio hemisphere + key directional light (+ fill/rim on integrated GPU)
      const hemi = new THREE.HemisphereLight('#E2E8F0', '#0F172A', isIntegrated ? 1.48 : 1.15);
      scene.add(hemi);

      const dirLight = new THREE.DirectionalLight('#FFF1DE', isIntegrated ? 1.45 : 1.35);
      dirLight.position.set(65, 80, 48);
      dirLight.castShadow = !isIntegrated;
      if (!isIntegrated) {
        dirLight.shadow.mapSize.set(1024, 1024);
        dirLight.shadow.camera.left = -60;
        dirLight.shadow.camera.right = 60;
        dirLight.shadow.camera.top = 60;
        dirLight.shadow.camera.bottom = -60;
      }
      scene.add(dirLight);
      dirLightRef.current = dirLight;

      if (isIntegrated) {
        const fillLight = new THREE.DirectionalLight('#CBD5E1', 0.72);
        fillLight.position.set(-55, 48, -42);
        scene.add(fillLight);
        const rimLight = new THREE.DirectionalLight('#93C5FD', 0.36);
        rimLight.position.set(0, 35, -75);
        scene.add(rimLight);
      }

      const stageGroup = new THREE.Group();
      stageGroup.name = 'STUDIO_STAGE_OVERLAYS';
      scene.add(stageGroup);
      stageGroupRef.current = stageGroup;

      const cam = new THREE.PerspectiveCamera(36, width / height, 0.25, 2400);
      const initCam = computeStudioCameraPresetPosition('iso', 72, 3.2);
      cam.position.set(initCam.pos[0], initCam.pos[1], initCam.pos[2]);
      cameraRef.current = cam;

      controls = new OrbitControls(cam, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.07;
      controls.maxPolarAngle = Math.PI * 0.88;
      controls.minDistance = 28;
      controls.maxDistance = 375;
      controls.target.set(initCam.target[0], initCam.target[1], initCam.target[2]);
      controls.addEventListener('change', () => renderCtrlRef.current.markDirty());
      controls.addEventListener('start', () => {
        camTweenRef.current = null;
      });
      controlsRef.current = controls;

      const hullPivot = new THREE.Group();
      hullPivot.name = 'STUDIO_VESSEL_PIVOT';
      hullPivot.rotation.y = flipBowZ ? Math.PI : 0;
      scene.add(hullPivot);
      hullPivotRef.current = hullPivot;

      // Slice 2: mount studio sea disc on the next idle frame so initial open stays < 150 ms
      cancelSeaSlice = scheduleIdleSlice(() => {
        if (disposed || sceneRef.current !== scene) return;
        void createStageSea(1, new THREE.Vector3(-40, 60, -70)).then((seaHandle) => {
          if (disposed || sceneRef.current !== scene) {
            disposeObject3DRecursive(seaHandle.mesh);
            return;
          }
          const seaGroup = new THREE.Group();
          seaGroup.name = 'STUDIO_STAGE_SEA_GROUP';
          seaGroup.add(seaHandle.mesh);
          seaGroup.add(createStageSeaFade(0.42, 1.002));
          const seaR = stageSeaRadius(effLoaRef.current);
          seaGroup.scale.set(seaR, 1, seaR);
          scene.add(seaGroup);
          seaGroupRef.current = seaGroup;
          updateSeaTime = seaHandle.updateTime;
          renderCtrlRef.current.markDirty();
        });

        // Slice 3 (discrete GPUs only): build & cache PMREM RoomEnvironment in a separate idle slice
        if (!isIntegrated && !existingEnv && renderer) {
          const activeRenderer = renderer;
          cancelEnvSlice = scheduleIdleSlice(() => {
            if (disposed || sceneRef.current !== scene || rendererRef.current !== activeRenderer) return;
            void import('three/examples/jsm/environments/RoomEnvironment.js').then(({ RoomEnvironment }) => {
              if (disposed || sceneRef.current !== scene || rendererRef.current !== activeRenderer) return;
              const cached = cachedRoomEnvByRenderer.get(activeRenderer);
              if (cached) {
                scene.environment = cached.texture;
                renderCtrlRef.current.markDirty();
                return;
              }
              const pmrem = new THREE.PMREMGenerator(activeRenderer);
              const roomEnv = new RoomEnvironment();
              const envRT = pmrem.fromScene(roomEnv, 0.04);
              cachedRoomEnvByRenderer.set(activeRenderer, envRT);
              scene.environment = envRT.texture;
              roomEnv.dispose();
              pmrem.dispose();
              renderCtrlRef.current.markDirty();
            });
          }, 180);
        }
      }, 80);

      const onResize = () => {
        if (!renderer || !container) return;
        const nw = Math.max(320, container.clientWidth);
        const nh = Math.max(280, container.clientHeight);
        cam.aspect = nw / nh;
        cam.updateProjectionMatrix();
        renderer.setPixelRatio(clampDpr());
        renderer.setSize(nw, nh, false);
        setStageSize({ w: nw, h: nh });
        renderCtrlRef.current.markDirty();
      };
      window.addEventListener('resize', onResize);

      // Existing adaptive frame governor from src/webgl/renderQuality.ts
      const frameGovernor = createFrameGovernor();
      unsubQuality = subscribeQuality(() => {
        if (!renderer || !container) return;
        renderer.setPixelRatio(clampDpr());
        renderer.setSize(Math.max(320, container.clientWidth), Math.max(280, container.clientHeight), false);
        renderCtrlRef.current.markDirty();
      });

      // The sea and the hologram move, so the stage renders continuously (30 fps) unless the user
      // asked the system for reduced motion; then it renders on demand as before.
      const reducedMotion =
        typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      renderCtrlRef.current.setContinuous(!reducedMotion);
      renderCtrlRef.current.markDirty();

      let lastFrameMs = 0;
      const loop = (nowMs: number) => {
        rafId = requestAnimationFrame(loop);
        if (!renderCtrlRef.current.shouldRender(nowMs)) return;
        if (!reducedMotion && nowMs - lastFrameMs < 32) return;
        lastFrameMs = nowMs;
        if (typeof document !== 'undefined' && document.hidden) return;
        frameGovernor.frame(nowMs);
        const tween = camTweenRef.current;
        if (tween) {
          const k = Math.min(1, (nowMs - tween.startMs) / tween.durMs);
          const e = 1 - Math.pow(1 - k, 3);
          cam.position.lerpVectors(tween.from, tween.to, e);
          if (k >= 1) camTweenRef.current = null;
        }
        controls?.update();
        if (!reducedMotion && updateSeaTime) updateSeaTime(nowMs / 1000);
        const twin = twinLiveRef.current;
        const pivot = hullPivotRef.current;
        let riseOffsetY = 0;
        const rise = hullRiseTweenRef.current;
        if (rise && !reducedMotion) {
          const rk = Math.min(1, (nowMs - rise.startMs) / rise.durMs);
          const re = 1 - Math.pow(1 - rk, 3);
          riseOffsetY = rise.fromY * (1 - re);
          if (rk >= 1) hullRiseTweenRef.current = null;
        }
        if (twin && pivot && !reducedMotion) {
          const tSec = nowMs / 1000;
          // One revolution every 2.5 s, the usual rate of a marine X-band scanner (24 rpm).
          if (twin.radar) twin.radar.rotation.y = (tSec * 2 * Math.PI) / 2.5;
          // The hull moves only with a measured sea state; without one it stays level.
          const motion = seaMotionRef.current;
          const att = motion ? waveMotionAttitude(motion, tSec) : { rollRad: 0, pitchRad: 0, heaveMeters: 0 };
          pivot.rotation.x = att.rollRad;
          pivot.rotation.z = att.pitchRad;
          pivot.position.y = att.heaveMeters + riseOffsetY;
        } else if (pivot && riseOffsetY !== 0) {
          pivot.position.y = riseOffsetY;
        } else if (pivot && (pivot.rotation.x !== 0 || pivot.rotation.z !== 0 || pivot.position.y !== 0)) {
          pivot.rotation.x = 0;
          pivot.rotation.z = 0;
          pivot.position.y = 0;
        }
        hologramRef.current?.update(nowMs / 1000, cam, controls?.target ?? new THREE.Vector3(), effLoaRef.current, !reducedMotion);
        renderer?.render(scene, cam);
      };
      rafId = requestAnimationFrame(loop);

      return () => {
        window.removeEventListener('resize', onResize);
        releaseBudget();
      };
    } catch {
      releaseBudget();
      return;
    }
  }, []);

  // Holographic company logo behind the vessel once a company is selected.
  useEffect(() => {
    const scene = sceneRef.current;
    const label = (companyName || '').trim();
    if (!scene || !hologramOn || (!label && !companyLogoDataUrl)) return;
    let disposed = false;
    let holo: CompanyHologram | null = null;
    void import('../../three/studioHarbourScene')
      .then(({ createCompanyHologram }) =>
        createCompanyHologram({
          logoDataUrl: companyLogoDataUrl || null,
          label: label || companyShortCode || '',
          brandColorHex,
        })
      )
      .then((h) => {
      if (!h) return;
      if (disposed || sceneRef.current !== scene) {
        h.dispose();
        return;
      }
      holo = h;
      scene.add(h.group);
      hologramRef.current = h;
      renderCtrlRef.current.markDirty();
    });
    return () => {
      disposed = true;
      if (holo) {
        scene.remove(holo.group);
        holo.dispose();
        if (hologramRef.current === holo) hologramRef.current = null;
      }
      renderCtrlRef.current.markDirty();
    };
  }, [companyName, companyShortCode, companyLogoDataUrl, brandColorHex, hologramOn]);

  // The company mark as the stage backdrop, repainted at the canvas' aspect so it is never stretched.
  useEffect(() => {
    const scene = sceneRef.current;
    if (!scene) return;
    let disposed = false;
    let tex: THREE.Texture | null = null;
    const timer = window.setTimeout(() => {
      const hasCompanyIdentity = Boolean(companyLogoDataUrl || (companyName || companyShortCode || '').trim());
      if (oceanIntroEnabled && !hasCompanyIdentity) {
        const oceanTex = createOceanStudioBackdropTexture(stageSize.w, stageSize.h);
        if (oceanTex && !disposed && sceneRef.current === scene) {
          const prev = scene.background;
          scene.background = oceanTex;
          tex = oceanTex;
          if (prev instanceof THREE.Texture) prev.dispose();
          renderCtrlRef.current.markDirty();
          return;
        }
      }
      void createLogoBackdropTexture({
        logoDataUrl: companyLogoDataUrl || null,
        label: (companyName || companyShortCode || '').trim(),
        brandColorHex,
        width: stageSize.w,
        height: stageSize.h,
      }).then((nextTex) => {
        if (!nextTex) return;
        if (disposed || sceneRef.current !== scene) {
          nextTex.dispose();
          return;
        }
        const prev = scene.background;
        scene.background = nextTex;
        tex = nextTex;
        if (prev instanceof THREE.Texture) prev.dispose();
        renderCtrlRef.current.markDirty();
      });
    }, 120);
    return () => {
      disposed = true;
      window.clearTimeout(timer);
      if (tex && scene.background === tex) {
        scene.background = new THREE.Color(STAGE_VOID_HEX);
        tex.dispose();
      }
    };
  }, [companyName, companyShortCode, companyLogoDataUrl, brandColorHex, stageSize.w, stageSize.h, oceanIntroEnabled]);

  // Debounced stage overlay & vessel mesh synchronization without destroying renderer/PMREM
  useEffect(() => {
    const renderer = rendererRef.current;
    const stageGroup = stageGroupRef.current;
    const hullPivot = hullPivotRef.current;
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    const dirLight = dirLightRef.current;
    if (!renderer || !stageGroup || !hullPivot || !cam || !ctrl || !glbBuffer) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;

      if (dirLight) {
        dirLight.position.set(effLoa * 0.9, effLoa * 1.1, effLoa * 0.65);
        const sSpan = Math.max(40, effLoa * 0.85);
        dirLight.shadow.camera.left = -sSpan;
        dirLight.shadow.camera.right = sSpan;
        dirLight.shadow.camera.top = sSpan;
        dirLight.shadow.camera.bottom = -sSpan;
        dirLight.shadow.camera.updateProjectionMatrix();
      }

      disposeObject3DRecursive(stageGroup);
      stageGroup.clear();

      // Subtle Waterline Grid (+ Shadow Catcher on discrete GPU) at Keel/UKC Depth
      const isIntegratedStage = detectGpuClass() === 'integrated';
      const gridSpan = Math.max(120, effLoa * 2.2);
      const grid = new THREE.GridHelper(gridSpan, 32, '#38BDF8', '#1E3A5F');
      grid.position.y = -effDraft;
      stageGroup.add(grid);

      if (!isIntegratedStage) {
        const shadowFloorGeo = new THREE.PlaneGeometry(gridSpan, gridSpan);
        const shadowFloorMat = new THREE.ShadowMaterial({ opacity: 0.12 });
        const shadowFloor = new THREE.Mesh(shadowFloorGeo, shadowFloorMat);
        shadowFloor.rotation.x = -Math.PI / 2;
        shadowFloor.position.y = -effDraft + 0.02;
        shadowFloor.receiveShadow = true;
        stageGroup.add(shadowFloor);
      }

      // Translucent Waterline (Z = 0 / y = 0.00 m) Reference Plane
      const wlGeo = new THREE.CircleGeometry(Math.max(24, effLoa * 0.72), 72);
      const wlMat = new THREE.MeshBasicMaterial({
        color: '#0369A1',
        transparent: true,
        opacity: 0.08,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const wlPlane = new THREE.Mesh(wlGeo, wlMat);
      wlPlane.rotation.x = -Math.PI / 2;
      wlPlane.position.y = 0;
      wlPlane.name = 'WATERLINE_Z0_PLANE';
      stageGroup.add(wlPlane);

      // Translucent UKC Clearance Safety Plane (keel - requiredUkc)
      const ukcGeo = new THREE.PlaneGeometry(effLoa * 1.25, effBeam * 2.4);
      const ukcMat = new THREE.MeshBasicMaterial({
        color: formalGate.status === 'CLEARED' ? '#047857' : '#B91C1C',
        transparent: true,
        opacity: 0.07,
        depthWrite: false,
        side: THREE.DoubleSide,
      });
      const ukcPlane = new THREE.Mesh(ukcGeo, ukcMat);
      ukcPlane.rotation.x = -Math.PI / 2;
      ukcPlane.position.y = -(effDraft + formalGate.requiredUkcMeters);
      ukcPlane.name = 'UKC_CLEARANCE_PLANE';
      stageGroup.add(ukcPlane);

      // Crisp 3D Hairline Dimension Callout Lines (LOA, Beam, Draft)
      const dimMat = new THREE.LineBasicMaterial({ color: '#312E81' });
      const loaY = -effDraft - 0.35;
      const loaZ = effBeam * 0.68;
      stageGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(-effLoa * 0.5, loaY, loaZ),
            new THREE.Vector3(effLoa * 0.5, loaY, loaZ),
          ]),
          dimMat
        )
      );

      const beamX = effLoa * 0.58;
      stageGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(beamX, 0.05, -effBeam * 0.5),
            new THREE.Vector3(beamX, 0.05, effBeam * 0.5),
          ]),
          dimMat
        )
      );

      stageGroup.add(
        new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([
            new THREE.Vector3(effLoa * 0.54, 0, effBeam * 0.56),
            new THREE.Vector3(effLoa * 0.54, -effDraft, effBeam * 0.56),
          ]),
          dimMat
        )
      );

      // Subtle Brand Color Hull Waterline Decal Band
      const stripeGeo = new THREE.RingGeometry(effLoa * 0.56, effLoa * 0.575, 64);
      const stripeMat = new THREE.MeshBasicMaterial({
        color: brandColorHex || '#312E81',
        transparent: true,
        opacity: 0.45,
        side: THREE.DoubleSide,
      });
      const brandRing = new THREE.Mesh(stripeGeo, stripeMat);
      brandRing.rotation.x = -Math.PI / 2;
      brandRing.position.y = 0.01;
      stageGroup.add(brandRing);
      // Let stage overlay primitives compile & paint on their own frame before the hull shader batch
      renderCtrlRef.current.markDirty();

      cam.far = Math.max(2400, effLoa * 28);
      cam.updateProjectionMatrix();
      ctrl.minDistance = Math.max(12, effLoa * 0.38);
      ctrl.maxDistance = Math.max(140, effLoa * 5.2);
      const nextCam = computeStudioCameraPresetPosition(activePreset, effLoa, effDraft, photoSideRef.current, photoYawRef.current);
      // Frame the whole vessel at its real length (the first frame was set up for a 72 m default):
      // one slow arrival sweep from a wide, high angle onto the preset (skipped for reduced motion).
      const camTo = new THREE.Vector3(nextCam.pos[0], nextCam.pos[1], nextCam.pos[2]);
      const prefersReduced =
        typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (prefersReduced) {
        cam.position.copy(camTo);
      } else {
        const camFrom = camTo.clone().multiplyScalar(1.9).applyAxisAngle(new THREE.Vector3(0, 1, 0), -0.6);
        camFrom.y = camTo.y * 2.4;
        cam.position.copy(camFrom);
        camTweenRef.current = { from: camFrom, to: camTo, startMs: performance.now(), durMs: 2200 };
      }
      ctrl.target.set(nextCam.target[0], nextCam.target[1], nextCam.target[2]);
      ctrl.update();

      const hullCat = hullArchetypeToVesselCategory(hullArchetype);
      const classId = vesselClassIdFromHullCategory(hullCat);
      const classKey = vesselClassKeyFromId(classId);
      const lruKey = `studio:${imo || 'draft'}:${glbSha256.slice(0, 12)}`;
      const fullMeshKey = `${lruKey}:${classKey}:${brandColorHex}:${companyName || ''}:${companyLogoDataUrl ? companyLogoDataUrl.slice(0, 32) : ''}`;

      if (loadedGlbKeyRef.current === fullMeshKey && hullPivot.children.length > 0) {
        hullPivot.children.forEach((child) => {
          seatVesselAtWaterline(child, effLoa, effDraft);
        });
        renderCtrlRef.current.markDirty();
        return;
      }

      neonGlbManager
        .decodeAndCacheGlbBuffer(
          lruKey,
          classKey,
          classId,
          `/assets/models/${classKey}.glb`,
          glbBuffer.slice(0),
          renderer
        )
        .then(async (entry) => {
          if (cancelled) return;
          const isIntegratedGpu = detectGpuClass() === 'integrated';
          disposeObject3DRecursive(hullPivot);
          hullPivot.clear();
          twinLiveRef.current = null;
          const instance = neonGlbManager.instantiateCachedScene(entry);
          await yieldToMainFrame();
          if (cancelled) return;
          const maxAniso = Math.min(
            isIntegratedGpu ? 4 : 16,
            renderer.capabilities.getMaxAnisotropy?.() ?? 4
          );
          instance.traverse((obj) => {
            if (obj.name === 'LOD1' || obj.name === 'LOD2' || obj.name.includes('LOD2')) {
              obj.visible = false;
            }
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = !isIntegratedGpu;
              mesh.receiveShadow = !isIntegratedGpu;
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              for (const m of mats) {
                const sm = m as THREE.MeshStandardMaterial | null;
                if (!sm) continue;
                if (sm.map) {
                  sm.map.anisotropy = maxAniso;
                  sm.map.minFilter = THREE.LinearMipmapLinearFilter;
                  sm.map.magFilter = THREE.LinearFilter;
                  sm.map.needsUpdate = true;
                }
                if (sm.normalMap) {
                  sm.normalMap.anisotropy = maxAniso;
                }
                if (sm.roughnessMap) {
                  sm.roughnessMap.anisotropy = maxAniso;
                }
              }
              if (
                !obj.name.startsWith('TWIN_') &&
                (obj.name.includes('FUNNEL') || obj.name.includes('HULL')) &&
                mesh.material &&
                !Array.isArray(mesh.material) &&
                (mesh.material as THREE.MeshStandardMaterial).color &&
                !(mesh.material as THREE.MeshStandardMaterial).map
              ) {
                const clonedMat = (mesh.material as THREE.MeshStandardMaterial).clone();
                if (obj.name.includes('FUNNEL')) {
                  clonedMat.color.set(brandColorHex || '#312E81');
                }
                mesh.material = clonedMat;
              }
            }
          });
          seatVesselAtWaterline(instance, effLoa, effDraft);
          await yieldToMainFrame();
          if (cancelled) return;
          ensureCutawayAnatomyNodes(instance, effLoa, effBeam, effDraft);
          // A model built from the ship's own photo already wears its real livery; the operator's logo
          // is shown as the hologram behind it instead of a plaque over the photo.
          let isPhotoModel = false;
          let radarNode: THREE.Object3D | null = null;
          let isTwin = false;
          instance.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.Material | undefined;
            if (m && !Array.isArray(m) && (m.name === 'vessel-photo' || m.name.startsWith('twin-'))) isPhotoModel = true;
            if (o.name === 'TWIN_RADAR_SCANNER') radarNode = o;
            if (o.name === 'TWIN_HULL') isTwin = true;
          });
          if (!isPhotoModel) attachCompanyLogoDecals(instance, {
            companyName: companyName || '',
            companyShortCode: companyShortCode || '',
            brandColorHex: brandColorHex || '#0F172A',
            companyLogoDataUrl: companyLogoDataUrl || null,
            onTextureReady: () => renderCtrlRef.current.markDirty(),
          });
          applyCutawayAndWireframeState(instance, {
            cutawayEnabled,
            wireframeEnabled,
          });
          await yieldToMainFrame();
          if (cancelled) return;
          hullPivot.add(instance);
          // Task 11 PR 5: Ship rises smoothly out of ocean depth in sync with cinematic camera entry
          const prefersReducedRise =
            typeof window.matchMedia === 'function' &&
            window.matchMedia('(prefers-reduced-motion: reduce)').matches;
          if (oceanIntroEnabledRef.current && !prefersReducedRise) {
            const riseDepth = -Math.max(effDraft * 3.2, effLoa * 0.14);
            hullPivot.position.y = riseDepth;
            hullRiseTweenRef.current = {
              fromY: riseDepth,
              startMs: performance.now(),
              durMs: 1350,
            };
          } else {
            hullRiseTweenRef.current = null;
            hullPivot.position.y = 0;
          }
          if (!isIntegratedGpu) {
            renderer.shadowMap.enabled = true;
          }
          // Pre-compile new hull material programs asynchronously (KHR_parallel_shader_compile)
          if (sceneRef.current && typeof renderer.compile === 'function') {
            try {
              // Not compileAsync: it throws from a timer if the view goes away while compiling.
              await compileShadersWhileAlive(renderer, sceneRef.current, cam, () => cancelled || rendererRef.current !== renderer);
            } catch {
              // fallback to standard on-demand compile
            }
          }
          if (cancelled) return;
          // Open on the side the photo was taken from, where the model wears the ship's real livery;
          // the other side only has the measured colours unless a photo of it was added.
          hullPivot.updateMatrixWorld(true);
          const liveryBox = new THREE.Box3();
          instance.traverse((o) => {
            const m = (o as THREE.Mesh).material as THREE.Material | undefined;
            if ((o as THREE.Mesh).isMesh && m && !Array.isArray(m) && m.name.startsWith('twin-livery')) liveryBox.expandByObject(o);
          });
          if (!liveryBox.isEmpty()) {
            const liveryZ = liveryBox.getCenter(new THREE.Vector3()).z;
            const side: 1 | -1 = liveryZ < 0 ? -1 : 1;
            const yawDeg = photoYawPropRef.current;
            if (side !== photoSideRef.current || yawDeg !== photoYawRef.current) {
              photoSideRef.current = side;
              photoYawRef.current = yawDeg;
              const stageCam = cameraRef.current;
              if (stageCam && activePresetRef.current === 'iso') {
                const iso = computeStudioCameraPresetPosition('iso', effLoa, effDraft, side, yawDeg);
                const to = new THREE.Vector3(iso.pos[0], iso.pos[1], iso.pos[2]);
                camTweenRef.current = { from: stageCam.position.clone(), to, startMs: performance.now(), durMs: 1400 };
              }
            }
          }
          if (isTwin) {
            const top = new THREE.Box3().setFromObject(instance).max.y;
            const lights = createColregsNavigationLights(effLoa, effBeam, Math.max(6, top));
            lights.setNightActive(deckLightsRef.current);
            hullPivot.add(lights.group);
            twinLiveRef.current = { radar: radarNode, lights, loa: effLoa, beam: effBeam };
          }
          loadedGlbKeyRef.current = fullMeshKey;
          renderCtrlRef.current.markDirty();
          neonGlbManager.updateTelemetry(
            { activeLodCounts: { tier0: 1, tier1: 0, tier2: 0 } },
            renderer
          );
        })
        .catch(() => {
          if (cancelled) return;
          disposeObject3DRecursive(hullPivot);
          twinLiveRef.current = null;
          hullPivot.clear();
          const fallback = createSafeSilhouetteFallbackGroup(
            classKey,
            effLoa,
            effBeam,
            effDraft,
            locale === 'tr' ? 'YEDEK SİLUET' : 'FALLBACK SILHOUETTE'
          );
          ensureCutawayAnatomyNodes(fallback, effLoa, effBeam, effDraft);
          applyCutawayAndWireframeState(fallback, {
            cutawayEnabled,
            wireframeEnabled,
          });
          hullPivot.add(fallback);
          loadedGlbKeyRef.current = null;
          renderCtrlRef.current.markDirty();
        });
    }, 250);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    glbBuffer,
    glbSha256,
    imo,
    hullArchetype,
    effLoa,
    effBeam,
    effDraft,
    brandColorHex,
    companyName,
    companyShortCode,
    companyLogoDataUrl,
    formalGate.status,
    formalGate.requiredUkcMeters,
  ]);

  const provenanceEnvelope: ProvenanceEnvelope = {
    sourceUri: `caelus://fleet-studio/ada-spark/IMO_${imo || 'DRAFT'}`,
    sourceTier: formalGate.ed25519Status === 'VERIFIED' || !officialDimsVerified ? 'USER_VAULT' : 'OFFICIAL_REGISTRY',
    observedAtIso: formalGate.evaluatedAtIso,
    ttlSeconds: 3600,
    sha256Hex: formalGate.sha256Hex,
    schemaVersion: 'AdaSPARK-GNATprove+Z3+Lean4-v2',
  };

  const lineageSteps = [
    ...formalGate.clauses.map(
      (c) => `[${c.engine}] ${c.passed ? 'PASS' : 'HALT'} — ${c.label}: ${c.measured} (${c.limit})`
    ),
    ...formalGate.diagnostics.map((d) => `[DIAG] ${tDiag(d)}`),
    formalGate.ed25519SignatureHex
      ? `Ed25519 Seal: ${formalGate.ed25519SignatureHex.slice(0, 28)}…`
      : tf('studio-ed25519-pending'),
  ];

  const handleParquetFileUpload = async (file: File | null | undefined) => {
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    rapidsLakehouseStore.ingestLocalParquetBytes(file.name, bytes);
  };

  const handleBridgeLocalGlbImport = async (file: File | null | undefined) => {
    if (!file) return;
    setBridgeBusy(true);
    setBridgeStatusMsg(null);
    try {
      const raw = new Uint8Array(await file.arrayBuffer());
      const out = await processAndStoreShipGlbPipeline({
        imo: imo || '0000000',
        rawGlbBytes: raw,
        loaMeters: effLoa,
        draftMeters: effDraft,
        sourceEngine: selectedGpuEngine,
      });
      setBridgeStatusMsg(
        `IMO ${imo || 'DRAFT'} • ${(out.finalGlbBytes.byteLength / 1024).toFixed(1)} KB • y=0.00 m`
      );
    } catch {
      setBridgeStatusMsg(locale === 'tr' ? 'GLB işleme hatası' : 'GLB processing error');
    } finally {
      setBridgeBusy(false);
    }
  };

  const handleBridgeManualGpuRun = async () => {
    setBridgeBusy(true);
    setBridgeStatusMsg(null);
    try {
      const res = await checkVaultOrRunPhotoPipeline({
        imo: imo || '0000000',
        photoUrl: imo ? `/assets/ships/IMO_${imo}.webp` : '',
        loaMeters: effLoa,
        beamMeters: effBeam,
        draftMeters: effDraft,
        preferredEngine: selectedGpuEngine,
        skipVaultLookup: true,
        allowManualLocalGpuProbe: true,
      });
      setBridgeStatusMsg(
        res.status === 'generated_and_stored'
          ? `${res.engineUsed} OK (${((res.glbBytes?.byteLength ?? 0) / 1024).toFixed(1)} KB)`
          : locale === 'tr'
            ? `${selectedGpuEngine.toUpperCase()} yerel GPU servisi yanıt vermedi`
            : `${selectedGpuEngine.toUpperCase()} local GPU service did not respond`
      );
    } finally {
      setBridgeBusy(false);
    }
  };

  const sizeKb = Math.max(0, Math.round(sizeBytes / 1024));

  const govTone = formalGate.status === 'CLEARED' ? '#34D399' : '#F87171';
  const headName = vesselName || (imo ? `IMO ${imo}` : stageCopy.noShip);
  const openFleetShip = (ship: StudioFleetShip) => {
    setLogShipImo((cur) => (cur === ship.imo && ship.imo === imo ? null : ship.imo));
    if (ship.imo !== imo) onOpenFleetShip?.(ship);
  };

  return (
    <section
      data-testid="fleet-studio-3d-room"
      className="caelus-fleet-studio-room fs-room"
      style={{ ['--fs-brand' as string]: brandColorHex || '#38BDF8' } as React.CSSProperties}
    >
      {/* WebGL stage: company mark or deep ocean as backdrop, reflective sea, the ship */}
      <div ref={mountRef} data-testid="fleet-studio-webgl-canvas-host" className="fs-canvas" />
      {oceanIntroEnabled && (
        <div
          aria-hidden="true"
          style={{
            position: 'absolute',
            inset: 0,
            pointerEvents: 'none',
            zIndex: 1,
          }}
        >
          <OceanSceneSvgStage
            showEmblem={false}
            studioOverlay={true}
            testId="studio-ocean-backdrop"
          />
        </div>
      )}

      <div className={`fs-hud${logShip ? ' has-log' : ''}`}>
        {/* Row 1 — fleet strip: one card per ship, with its own photo */}
        <StudioFleetStrip
          ships={fleetShips}
          activeImo={imo}
          openLogImo={logShipImo}
          locale={locale}
          onOpenShip={openFleetShip}
        />

        {/* Row 2 — headline: company, ship name, dimensions */}
        <div className="fs-head">
          <div data-testid="studio-top-left-telemetry-pill" className="fs-title">
            {companyName && <DecodeText className="fs-title-company" text={companyName} testId="studio-head-company" />}
            <DecodeText as="h2" className="fs-title-name" text={headName} testId="studio-head-ship" />
            <div className="fs-readout">
              <div className="fleet-metrics" data-testid="studio-metrics-readout">
                {[
                  { k: dimLabels[0], v: loaMeters > 0 ? fmtMaritimeNum(loaMeters, 1) : null },
                  { k: dimLabels[1], v: beamMeters > 0 ? fmtMaritimeNum(beamMeters, 1) : null },
                  { k: dimLabels[2], v: draftMeters > 0 ? fmtMaritimeNum(draftMeters, 2) : null },
                  { k: dimLabels[3], v: draftMeters > 0 && berthDepthKnown ? fmtMaritimeNum(formalGate.effectiveUkcMeters, 2) : null },
                ].map((m) => (
                  <div key={m.k} className="fleet-metric">
                    <span className="fleet-metric-v caelus-telemetry-num">
                      {m.v ?? '—'}
                      {m.v !== null && <small>{t('ui.unitMeter')}</small>}
                    </span>
                    <span className="fleet-metric-k">{m.k}</span>
                  </div>
                ))}
              </div>
              <div
                data-testid="studio-sea-state-line"
                className="caelus-telemetry-num fs-sea-line"
                title={seaLine}
                style={{ color: seaSample ? '#9CD8F0' : 'var(--fs-ink-3)' }}
              >
                {seaLine.split('\n').map((l) => (
                  <div key={l}>{l}</div>
                ))}
              </div>
              <div className="fleet-metrics-id caelus-telemetry-num">
                <span>
                  {t('ui.labelImo')} {imo || '—'}
                </span>
                <span data-testid="studio-sha256-short">
                  {t('ui.labelSha')} {glbSha256 ? glbSha256.slice(0, 12) : '—'}
                </span>
              </div>
              {ship3dProvenance && (
                <div
                  data-testid="studio-ship3d-provenance"
                  data-provenance={ship3dProvenance.provenance}
                  className="caelus-telemetry-num"
                  style={{
                    marginTop: '6px',
                    padding: '4px 8px',
                    borderRadius: '0px',
                    border: `1px solid ${
                      ship3dProvenance.provenance === 'pixal3d'
                        ? '#34D399'
                        : ship3dProvenance.provenance === 'blender-base'
                          ? '#38BDF8'
                          : 'rgba(148, 163, 184, 0.35)'
                    }`,
                    background: 'rgba(5, 8, 15, 0.86)',
                    color: '#E2E8F0',
                    fontSize: '11px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    alignItems: 'center',
                    gap: '6px',
                  }}
                >
                  <strong
                    data-testid="studio-ship3d-provenance-label"
                    style={{
                      color:
                        ship3dProvenance.provenance === 'pixal3d'
                          ? '#34D399'
                          : ship3dProvenance.provenance === 'blender-base'
                            ? '#38BDF8'
                            : '#CBD5E1',
                    }}
                  >
                    {ship3dProvenance.provenance === 'in-browser'
                      ? ship3dProvenance.engineLabel
                      : ship3dProvenance.provenance}
                  </strong>
                  {ship3dProvenance.createdUtc && (
                    <span data-testid="studio-ship3d-created-utc" style={{ color: '#94A3B8' }}>
                      {formatShip3dTimestampUtc(ship3dProvenance.createdUtc)}
                    </span>
                  )}
                  {(ship3dProvenance.blenderStatus === 'queued' || ship3dProvenance.blenderStatus === 'running') && (
                    <span style={{ color: '#38BDF8' }}>
                      {locale === 'tr' ? `Blender: ${ship3dProvenance.blenderStatus}` : `Blender: ${ship3dProvenance.blenderStatus}`}
                    </span>
                  )}
                  {(ship3dProvenance.pixal3dStatus === 'queued' || ship3dProvenance.pixal3dStatus === 'running') && (
                    <span style={{ color: '#A7F3D0' }}>
                      {locale === 'tr' ? `Pixal3D: ${ship3dProvenance.pixal3dStatus}` : `Pixal3D: ${ship3dProvenance.pixal3dStatus}`}
                    </span>
                  )}
                  {ship3dProvenance.rejectionReason && (
                    <span
                      data-testid="studio-ship3d-rejection-reason"
                      style={{ color: '#FBBF24', flexBasis: '100%' }}
                    >
                      {ship3dProvenance.rejectionReason}
                    </span>
                  )}
                </div>
              )}
            </div>
          </div>

        </div>

        {/* Row 3 — the stage itself stays clear; only state banners and the GPU bridge panel sit here */}
        <div className="fs-stage">
          {cutawayEnabled ? (
            <div data-testid="studio-cutaway-active-banner" className="fs-banner caelus-telemetry-num">
              {sCopy.cutawayLegend}
            </div>
          ) : (
            <span />
          )}

          {!glbBuffer && (
            <div data-testid="fleet-studio-room-empty" className="fs-empty">
              <span className="fs-eyebrow">{tf('fleet-studio-title')}</span>
              <span className="fs-empty-hint">{tf('studio-room-empty-hint')}</span>
            </div>
          )}

          {bridgePanelOpen ? (
            <div data-testid="studio-photo-glb-bridge-panel" className="fs-panel">
              <div style={{ fontWeight: 700, color: '#F1F5F9' }}>{t('ui.gpuProvidersLabel')}</div>
              <select
                data-testid="studio-gpu-engine-select"
                value={selectedGpuEngine}
                onChange={(e) => setSelectedGpuEngine(e.target.value as Photo3DEngineId)}
                className="caelus-input"
                style={{ padding: '4px 7px', fontSize: '12px', borderRadius: 0 }}
              >
                {PHOTO_TO_3D_ENGINES.map((eng) => (
                  <option key={eng.id} value={eng.id}>
                    {eng.titleTr}
                  </option>
                ))}
              </select>
              <div style={{ display: 'flex', gap: '6px' }}>
                <button
                  type="button"
                  data-testid="studio-gpu-run-btn"
                  disabled={bridgeBusy}
                  onClick={() => void handleBridgeManualGpuRun()}
                  className="fs-btn"
                  style={{ flex: 1 }}
                >
                  {t('ui.daemonGpuBtn')}
                </button>
                <input
                  ref={glbBridgeInputRef}
                  type="file"
                  accept=".glb"
                  data-testid="studio-glb-pack-input"
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleBridgeLocalGlbImport(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  data-testid="studio-glb-pack-btn"
                  disabled={bridgeBusy}
                  onClick={() => glbBridgeInputRef.current?.click()}
                  className="fs-btn"
                  style={{ flex: 1 }}
                >
                  {t('ui.glbWaterlineBtn')}
                </button>
              </div>
              {bridgeStatusMsg && (
                <div data-testid="studio-glb-bridge-status" className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#7DD3FC' }}>
                  {bridgeStatusMsg}
                </div>
              )}
            </div>
          ) : (
            <span />
          )}
        </div>

        {/* Rows 2–3, right — logs of the ship whose card was pressed */}
        {logShip && (
          <StudioShipLogDrawer
            ship={logShip}
            vaultRecord={logVaultRecord}
            locale={locale}
            onClose={() => setLogShipImo(null)}
          />
        )}

        {/* Row 4 — dock: camera, view, ship and export controls; governance badges and engine budget at the right */}
        <div className="fs-dock">
          <div data-testid="studio-bottom-toolbar" className="fs-toolbar">
            {(
              [
                { id: 'iso' as const, label: tf('studio-cam-iso') },
                { id: 'port' as const, label: tf('studio-cam-port') },
                { id: 'starboard' as const, label: tf('studio-cam-starboard') },
                { id: 'bow' as const, label: tf('studio-cam-bow') },
              ]
            ).map((camBtn) => (
              <button
                key={camBtn.id}
                type="button"
                data-testid={`studio-cam-${camBtn.id}`}
                aria-pressed={activePreset === camBtn.id}
                className="fs-btn"
                onClick={() => applyCameraPreset(camBtn.id)}
              >
                {camBtn.label}
              </button>
            ))}

            <span className="fs-toolbar-sep" />

            <button type="button" data-testid="studio-btn-cutaway-anatomy" aria-pressed={cutawayEnabled} className="fs-btn" onClick={() => setCutawayEnabled((v) => !v)}>
              {sCopy.cutawayBtn}
            </button>
            <button type="button" data-testid="studio-btn-wireframe" aria-pressed={wireframeEnabled} className="fs-btn" onClick={() => setWireframeEnabled((v) => !v)}>
              {sCopy.wireframeBtn}
            </button>
            <button type="button" data-testid="studio-btn-deck-lights" aria-pressed={deckLightsBoost} className="fs-btn" onClick={() => setDeckLightsBoost((v) => !v)}>
              {sCopy.deckLightsBtn}
            </button>
            <button type="button" data-testid="studio-btn-measure" aria-pressed={measureVisible} className="fs-btn" onClick={() => setMeasureVisible((v) => !v)}>
              {sCopy.measureBtn}
            </button>
            <button
              type="button"
              data-testid="studio-btn-hologram"
              aria-pressed={hologramOn}
              className="fs-btn"
              disabled={!companyName && !companyLogoDataUrl}
              onClick={() => setHologramOn((v) => !v)}
            >
              {stageCopy.hologram}
            </button>

            <span className="fs-toolbar-sep" />

            <button type="button" data-testid="fleet-btn-flip-bow" aria-pressed={flipBowZ} className="fs-btn" onClick={onToggleFlipBow}>
              <FlipHorizontal2 size={12} />
              <span>{tf('fleet-btn-flip-bow')}</span>
            </button>
            <button type="button" data-testid="studio-btn-export-glb" className="fs-btn" disabled={!glbBuffer} onClick={onExportGlb}>
              <Download size={12} />
              <span>{tf('studio-btn-export-glb')}</span>
            </button>
            <button type="button" data-testid="studio-btn-export-usd" className="fs-btn" disabled={!hasOpenUsd} onClick={onExportOpenUsd}>
              <FileBox size={12} />
              <span>{sCopy.downloadUsdzBtn}</span>
            </button>
            <button type="button" data-testid="studio-btn-inspect-usda" className="fs-btn" disabled={!hasOpenUsd} onClick={() => setUsdaModalOpen(true)}>
              <FileBox size={12} />
              <span>{sCopy.inspectUsdaBtn}</span>
            </button>
            {arTableOn && glbBuffer && (
              <button
                type="button"
                data-testid="studio-btn-ar-table"
                className="fs-btn"
                aria-label={arCopy.buttonAria}
                title={arCopy.buttonAria}
                onClick={() => setArOpen(true)}
              >
                <Box size={12} />
                <span>{arCopy.button}</span>
              </button>
            )}
            {onOpenOnGlobe && glbBuffer && (
              <button type="button" data-testid="studio-btn-open-globe" className="fs-btn" onClick={onOpenOnGlobe}>
                <Compass size={12} />
                <span>{tf('studio-btn-open-globe')}</span>
              </button>
            )}
            <button
              type="button"
              data-testid="studio-btn-photo-glb-bridge"
              aria-pressed={bridgePanelOpen}
              className="fs-btn"
              onClick={() => setBridgePanelOpen((v) => !v)}
            >
              <Upload size={12} />
              <span>{t('ui.gpuGlbBadge')}</span>
            </button>
          </div>

          <div className="fs-dock-side">
            <div className="fs-gov">
              {/* Formally verified safety badge (Ada SPARK + Z3 / Lean 4) with its provenance */}
              <div
                data-testid="studio-ada-spark-badge"
                data-gate-status={formalGate.status}
                className="fs-gov-row"
                style={{ ['--fs-gov-tone' as string]: govTone } as React.CSSProperties}
              >
                {formalGate.status === 'CLEARED' ? <ShieldCheck size={14} color="#34D399" /> : <ShieldAlert size={14} color="#F87171" />}
                <div className="fs-gov-text">
                  <span style={{ fontSize: '12px', fontWeight: 700, color: govTone }}>
                    {formalGate.status === 'CLEARED' ? tf('studio-badge-ada-spark-ok') : tf('studio-badge-ada-spark-halt')}
                  </span>
                  <span className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#94A3B8' }}>
                    {tf('studio-formal-gate-label')} ·{' '}
                    {formalGate.ed25519Status === 'VERIFIED' ? tf('studio-ed25519-verified') : tf('studio-ed25519-pending')}
                  </span>
                </div>
                <button
                  type="button"
                  data-testid="studio-ada-spark-proof-btn"
                  className="fs-btn"
                  aria-pressed={provenanceOpen}
                  onClick={() => setProvenanceOpen((v) => !v)}
                  style={{ height: '22px', padding: '0 8px' }}
                >
                  {tf('btn-provenance')}
                </button>
              </div>

              {formalGate.status === 'FAIL_CLOSED_HALT' && formalGate.diagnostics.length > 0 && (
                <div data-testid="studio-ada-spark-diagnostic-line" className="fs-gov-diag">
                  {sizeKnown ? tDiag(formalGate.diagnostics[0]) : tf('fleet-size-required-err')}
                </div>
              )}

              {/* Apache Spark + NVIDIA RAPIDS lakehouse Parquet sync (M07, M33, M45) */}
              <div
                data-testid="studio-rapids-lakehouse-badge"
                data-rapids-synced={rapids.synced ? 'true' : 'false'}
                className="fs-gov-row"
                style={{ ['--fs-gov-tone' as string]: rapids.synced ? '#34D399' : 'rgba(236,241,247,0.22)' } as React.CSSProperties}
              >
                <Database size={13} color={rapids.synced ? '#34D399' : '#94A3B8'} />
                <div className="fs-gov-text">
                  <span style={{ fontSize: '12px', fontWeight: 700, color: rapids.synced ? '#34D399' : '#CBD5E1' }}>
                    {rapids.synced ? tf('studio-badge-rapids-synced') : tf('studio-badge-rapids-pending')}
                  </span>
                  {rapids.summary && (
                    <span className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#94A3B8' }}>
                      {tf('studio-badge-rapids-detail', {
                        rows: rapids.summary.rowCount,
                        sizeKb: Math.max(1, Math.round(rapids.summary.sizeBytes / 1024)),
                      })}
                    </span>
                  )}
                </div>
                <input
                  ref={parquetInputRef}
                  type="file"
                  accept=".parquet"
                  data-testid="studio-rapids-parquet-input"
                  aria-label={tf('studio-badge-rapids-sync-btn')}
                  style={{ display: 'none' }}
                  onChange={(e) => {
                    void handleParquetFileUpload(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  data-testid="studio-rapids-sync-btn"
                  className="fs-icon-btn"
                  onClick={() => {
                    void rapidsLakehouseStore.syncFromCarbonDaemon();
                  }}
                  title={tf('studio-badge-rapids-sync-btn')}
                  aria-label={tf('studio-badge-rapids-sync-btn')}
                  style={{ width: '22px', height: '22px' }}
                >
                  <RefreshCw size={10} className={rapids.syncing ? 'caelus-spin' : undefined} />
                </button>
                <button
                  type="button"
                  data-testid="studio-rapids-upload-btn"
                  className="fs-icon-btn"
                  onClick={() => parquetInputRef.current?.click()}
                  title={tf('btn-upload')}
                  aria-label={tf('btn-upload')}
                  style={{ width: '22px', height: '22px' }}
                >
                  <Upload size={10} />
                </button>
              </div>

              {provenanceOpen && (
                <div className="fs-gov-popover">
                  <ProvenancePopover
                    provenance={provenanceEnvelope}
                    lineageSteps={lineageSteps}
                    ed25519SignatureHex={formalGate.ed25519SignatureHex}
                    formalGateStatus={formalGate.status}
                    onClose={() => setProvenanceOpen(false)}
                  />
                </div>
              )}
            </div>
            {/* Engineering budget (tabular numbers + active execution tier) */}
          <div data-testid="studio-engineering-budget-badge" className="fs-budget">
            <span
              data-testid="studio-execution-tier-pill"
              style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.14em', textTransform: 'uppercase', color: executionTier === 'NVIDIA_TENSORRT_FP16' ? '#34D399' : '#7DD3FC' }}
            >
              {executionTier === 'NVIDIA_TENSORRT_FP16' ? tf('studio-tier-tensorrt') : tf('studio-tier-cpu')}
            </span>
            <span className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#ECF1F7' }}>
              {forging
                ? tf('studio-forging-progress', {
                    tier: executionTier === 'NVIDIA_TENSORRT_FP16' ? 'TensorRT' : 'CPU INT8',
                  })
                : glbBuffer
                  ? `${fmtMaritimeNum(triangleCount, 0)} tris · ${fmtMaritimeNum(sizeKb, 0)} KB · ${fmtMaritimeNum(generationMs, 0)} ms ${executionTier === 'NVIDIA_TENSORRT_FP16' ? 'TensorRT' : 'CPU'}`
                  : `${vesselName || tf('status-no-data')} · ${flipBowZ ? tf('studio-bow-flipped') : tf('studio-bow-standard')}`}
            </span>
          </div>
          </div>
        </div>
      </div>

      {arOpen && glbBuffer && (
        <Suspense fallback={null}>
          <ArTableViewerLazy glbBuffer={glbBuffer} loaMeters={loaMeters > 0 ? loaMeters : null} vesselName={vesselName} onClose={() => setArOpen(false)} />
        </Suspense>
      )}
      {usdaModalOpen && (
        <div
          data-testid="studio-usda-inspector-modal"
          role="dialog"
          aria-label={sCopy.usdaModalTitle}
          style={{
            position: 'absolute',
            inset: '20px',
            zIndex: 30,
            background: 'var(--caelus-canvas)',
            border: '1px solid #FFFFFF',
            display: 'flex',
            flexDirection: 'column',
            padding: '14px',
            gap: '10px',
            color: '#FFFFFF',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
              <span style={{ fontSize: '13px', fontWeight: 700 }}>{sCopy.usdaModalTitle}</span>
              <span
                className="caelus-telemetry-num"
                style={{
                  fontSize: '12px',
                  padding: '2px 7px',
                  border: '1px solid #34D399',
                  color: ed25519Verified || formalGate.ed25519Status === 'VERIFIED' ? '#34D399' : '#94A3B8',
                }}
              >
                {ed25519Verified || formalGate.ed25519Status === 'VERIFIED' ? sCopy.ed25519Verified : sCopy.ed25519Pending}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {onExportUsda && (
                <button type="button" data-testid="studio-btn-download-usda-file" className="fs-btn" onClick={onExportUsda}>
                  {sCopy.usdaDownloadBtn}
                </button>
              )}
              <button type="button" data-testid="studio-btn-close-usda-modal" className="fs-btn" onClick={() => setUsdaModalOpen(false)}>
                {sCopy.closeBtn}
              </button>
            </div>
          </div>
          <pre
            data-testid="studio-usda-source-code"
            className="caelus-telemetry-num"
            style={{
              flex: 1,
              overflow: 'auto',
              margin: 0,
              padding: '12px',
              background: '#05080F',
              border: '1px solid #222222',
              color: '#E2E8F0',
              fontSize: '12px',
              lineHeight: 1.45,
              whiteSpace: 'pre-wrap',
            }}
          >
            {openUsdUsdaText || '#usda 1.0'}
          </pre>
        </div>
      )}
    </section>
  );
};
