import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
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
} from 'lucide-react';
import type {
  AdaSparkFormalGateReport,
  ExecutionTier,
  HullArchetype,
} from '../../contracts/fleetStudioIpc';
import { hullArchetypeToVesselCategory } from '../../contracts/fleetStudioIpc';
import { vesselClassIdFromHullCategory, vesselClassKeyFromId } from '../../contracts/ipcArrowContract';
import type { ProvenanceEnvelope } from '../../../contracts/neon_carbon_bridge';
import {
  clampDpr,
  createSafeSilhouetteFallbackGroup,
  disposeObject3DRecursive,
  neonGlbManager,
  OnDemandRenderController,
  seatVesselAtWaterline,
} from '../../three/neonGlbManager';
import { sharedWebGLRenderer } from '../../three/sharedWebGLRenderer';
import {
  createCompanyHologram,
  createStudioSea,
  createStudioSky,
  type CompanyHologram,
} from '../../three/studioHarbourScene';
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
  hullArchetype: HullArchetype;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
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
}

/**
 * Computes camera position for studio quick-view buttons (`Iso`, `Port`, `Starboard`, `Bow`).
 */
export function computeStudioCameraPresetPosition(
  preset: StudioCameraPreset,
  loaMeters: number,
  draftMeters: number
): { pos: [number, number, number]; target: [number, number, number] } {
  const L = Math.max(20, loaMeters);
  const d = Math.max(28, L * 1.45);
  const ty = Math.max(1.0, draftMeters * 0.35);
  switch (preset) {
    case 'port':
      return { pos: [0, d * 0.22, -d], target: [0, ty, 0] };
    case 'starboard':
      return { pos: [0, d * 0.22, d], target: [0, ty, 0] };
    case 'bow':
      return { pos: [d, d * 0.24, 0], target: [0, ty, 0] };
    case 'iso':
    default:
      return { pos: [d * 0.78, d * 0.36, d * 0.74], target: [0, ty, 0] };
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
  imo,
  vesselName,
  companyName,
  companyShortCode,
  companyLogoDataUrl,
  hullArchetype,
  loaMeters,
  beamMeters,
  draftMeters,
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
}) => {
  const { tf, tDiag, fmtMaritimeNum, t, locale } = useI18n();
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
  const effLoaRef = useRef<number>(72);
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
  const [cutawayEnabled, setCutawayEnabled] = useState<boolean>(false);
  const [wireframeEnabled, setWireframeEnabled] = useState<boolean>(false);
  const [deckLightsBoost, setDeckLightsBoost] = useState<boolean>(false);
  const [measureVisible, setMeasureVisible] = useState<boolean>(true);
  const [usdaModalOpen, setUsdaModalOpen] = useState<boolean>(false);
  const [provenanceOpen, setProvenanceOpen] = useState<boolean>(false);
  const [bridgePanelOpen, setBridgePanelOpen] = useState<boolean>(false);
  const [selectedGpuEngine, setSelectedGpuEngine] = useState<Photo3DEngineId>('trellis2');
  const [bridgeStatusMsg, setBridgeStatusMsg] = useState<string | null>(null);
  const [bridgeBusy, setBridgeBusy] = useState<boolean>(false);
  const glbBridgeInputRef = useRef<HTMLInputElement | null>(null);
  const rapids = useRapidsLakehouseStore();

  const effLoa = Math.max(12, Number.isFinite(loaMeters) ? loaMeters : 72);
  const effBeam = Math.max(4, Number.isFinite(beamMeters) ? beamMeters : 16);
  const effDraft = Math.max(0.8, Number.isFinite(draftMeters) ? draftMeters : 3.2);
  effLoaRef.current = effLoa;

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
    return `${tr ? 'Deniz' : 'Sea'}: ${parts.join(' · ') || (tr ? 'bilinmiyor' : 'unknown')} · ${where} (Open-Meteo)${mot}`;
  })();

  // Camera quick-preset switch without rebuilding WebGL context
  const applyCameraPreset = (preset: StudioCameraPreset) => {
    setActivePreset(preset);
    const cam = cameraRef.current;
    const ctrl = controlsRef.current;
    if (!cam || !ctrl) return;
    const { pos, target } = computeStudioCameraPresetPosition(preset, effLoa, effDraft);
    cam.position.set(pos[0], pos[1], pos[2]);
    ctrl.target.set(target[0], target[1], target[2]);
    ctrl.update();
    renderCtrlRef.current.markDirty();
  };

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
    let envRT: THREE.WebGLRenderTarget | null = null;
    const scene = new THREE.Scene();

    const cleanup = () => {
      cancelAnimationFrame(rafId);
      cameraRef.current = null;
      controlsRef.current = null;
      hullPivotRef.current = null;
      stageGroupRef.current = null;
      dirLightRef.current = null;
      sceneRef.current = null;
      rendererRef.current = null;
      loadedGlbKeyRef.current = null;
      controls?.dispose();
      envRT?.dispose();
      disposeObject3DRecursive(scene);
      scene.clear();
      sharedWebGLRenderer.release('fleet-studio-3d-room');
      renderer = null;
    };

    const releaseBudget = webglBudgetGuard.acquire('fleet-studio-3d-room', cleanup);

    try {
      const width = Math.max(320, container.clientWidth);
      const height = Math.max(280, container.clientHeight);
      renderer = sharedWebGLRenderer.acquire(container, 'fleet-studio-3d-room');
      rendererRef.current = renderer;
      renderer.setPixelRatio(clampDpr());
      renderer.setSize(width, height, false);
      renderer.shadowMap.enabled = true;
      renderer.shadowMap.type = THREE.PCFSoftShadowMap;
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = 1.06;

      // Night-harbour stage: gradient sky dome, live reflective sea, horizon haze.
      scene.background = new THREE.Color('#02060C');
      scene.fog = new THREE.Fog('#0C2735', 420, 1500);
      sceneRef.current = scene;
      const sky = createStudioSky(1700);
      scene.add(sky);

      const pmrem = new THREE.PMREMGenerator(renderer);
      const roomEnv = new RoomEnvironment();
      envRT = pmrem.fromScene(roomEnv, 0.04);
      scene.environment = envRT.texture;
      roomEnv.dispose();
      pmrem.dispose();

      // Soft studio hemisphere + key directional shadow light
      const hemi = new THREE.HemisphereLight('#E2E8F0', '#0F172A', 1.15);
      scene.add(hemi);

      const dirLight = new THREE.DirectionalLight('#FFF1DE', 1.35);
      dirLight.position.set(65, 80, 48);
      dirLight.castShadow = true;
      dirLight.shadow.mapSize.set(1024, 1024);
      dirLight.shadow.camera.left = -60;
      dirLight.shadow.camera.right = 60;
      dirLight.shadow.camera.top = 60;
      dirLight.shadow.camera.bottom = -60;
      scene.add(dirLight);
      dirLightRef.current = dirLight;

      const sea = createStudioSea(3200, new THREE.Vector3(-40, 60, -70));
      scene.add(sea);
      const seaUniforms = (sea.material as THREE.ShaderMaterial).uniforms;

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

      const onResize = () => {
        if (!renderer || !container) return;
        const nw = Math.max(320, container.clientWidth);
        const nh = Math.max(280, container.clientHeight);
        cam.aspect = nw / nh;
        cam.updateProjectionMatrix();
        renderer.setPixelRatio(clampDpr());
        renderer.setSize(nw, nh, false);
        renderCtrlRef.current.markDirty();
      };
      window.addEventListener('resize', onResize);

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
        const tween = camTweenRef.current;
        if (tween) {
          const k = Math.min(1, (nowMs - tween.startMs) / tween.durMs);
          const e = 1 - Math.pow(1 - k, 3);
          cam.position.lerpVectors(tween.from, tween.to, e);
          if (k >= 1) camTweenRef.current = null;
        }
        controls?.update();
        sky.position.copy(cam.position);
        if (!reducedMotion) seaUniforms.time.value = nowMs / 1000 * 0.45;
        const twin = twinLiveRef.current;
        const pivot = hullPivotRef.current;
        if (twin && pivot && !reducedMotion) {
          const tSec = nowMs / 1000;
          // One revolution every 2.5 s, the usual rate of a marine X-band scanner (24 rpm).
          if (twin.radar) twin.radar.rotation.y = (tSec * 2 * Math.PI) / 2.5;
          // The hull moves only with a measured sea state; without one it stays level.
          const motion = seaMotionRef.current;
          const att = motion ? waveMotionAttitude(motion, tSec) : { rollRad: 0, pitchRad: 0, heaveMeters: 0 };
          pivot.rotation.x = att.rollRad;
          pivot.rotation.z = att.pitchRad;
          pivot.position.y = att.heaveMeters;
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
    if (!scene || (!label && !companyLogoDataUrl)) return;
    let disposed = false;
    let holo: CompanyHologram | null = null;
    void createCompanyHologram({
      logoDataUrl: companyLogoDataUrl || null,
      label: label || companyShortCode || '',
      brandColorHex,
    }).then((h) => {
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
  }, [companyName, companyShortCode, companyLogoDataUrl, brandColorHex]);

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

      // Subtle Waterline Grid + Shadow Catcher at Keel/UKC Depth
      const gridSpan = Math.max(120, effLoa * 2.2);
      const grid = new THREE.GridHelper(gridSpan, 32, '#38BDF8', '#1E3A5F');
      grid.position.y = -effDraft;
      stageGroup.add(grid);

      const shadowFloorGeo = new THREE.PlaneGeometry(gridSpan, gridSpan);
      const shadowFloorMat = new THREE.ShadowMaterial({ opacity: 0.12 });
      const shadowFloor = new THREE.Mesh(shadowFloorGeo, shadowFloorMat);
      shadowFloor.rotation.x = -Math.PI / 2;
      shadowFloor.position.y = -effDraft + 0.02;
      shadowFloor.receiveShadow = true;
      stageGroup.add(shadowFloor);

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

      cam.far = Math.max(2400, effLoa * 28);
      cam.updateProjectionMatrix();
      ctrl.minDistance = Math.max(12, effLoa * 0.38);
      ctrl.maxDistance = Math.max(140, effLoa * 5.2);
      const nextCam = computeStudioCameraPresetPosition(activePreset, effLoa, effDraft);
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
        .then((entry) => {
          if (cancelled) return;
          disposeObject3DRecursive(hullPivot);
          hullPivot.clear();
          twinLiveRef.current = null;
          const instance = neonGlbManager.instantiateCachedScene(entry);
          instance.traverse((obj) => {
            if (obj.name === 'LOD1' || obj.name === 'LOD2' || obj.name.includes('LOD2')) {
              obj.visible = false;
            }
            if ((obj as THREE.Mesh).isMesh) {
              const mesh = obj as THREE.Mesh;
              mesh.castShadow = true;
              mesh.receiveShadow = true;
              const maxAniso = Math.min(16, renderer.capabilities.getMaxAnisotropy?.() ?? 8);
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
          hullPivot.add(instance);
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
    sourceTier: formalGate.ed25519Status === 'VERIFIED' ? 'USER_VAULT' : 'OFFICIAL_REGISTRY',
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

  return (
    <section
      data-testid="fleet-studio-3d-room"
      className="caelus-fleet-studio-room"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        minHeight: '520px',
        background: '#091121',
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {/* WebGL Deep Maritime Obsidian Canvas Host */}
      <div
        ref={mountRef}
        data-testid="fleet-studio-webgl-canvas-host"
        style={{
          position: 'absolute',
          inset: 0,
          width: '100%',
          height: '100%',
          background: '#091121',
        }}
      />

      {/* Empty-State / Subtle Waterline Technical Blueprint Grid Backdrop when no GLB forged yet */}
      {!glbBuffer && (
        <div
          data-testid="fleet-studio-room-empty"
          style={{
            position: 'absolute',
            inset: 0,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '12px',
            padding: '32px',
            background: 'radial-gradient(ellipse 75% 70% at 50% 45%, #0F1D36 0%, #091121 100%)',
            zIndex: 2,
            textAlign: 'center',
          }}
        >
          <svg
            width="280"
            height="110"
            viewBox="0 0 280 110"
            aria-hidden="true"
            style={{ opacity: 0.72 }}
          >
            <line x1="12" y1="78" x2="268" y2="78" stroke="#38BDF8" strokeWidth="1" strokeDasharray="4 4" />
            <line x1="12" y1="96" x2="268" y2="96" stroke="#334155" strokeWidth="1" />
            <path
              d="M 38 78 L 52 90 L 218 90 L 244 72 L 230 62 L 194 62 L 182 40 L 82 40 L 68 62 L 42 62 Z"
              fill="rgba(15, 25, 45, 0.85)"
              stroke={brandColorHex || '#38BDF8'}
              strokeWidth="1.5"
            />
            <line x1="42" y1="70" x2="236" y2="70" stroke={brandColorHex || '#38BDF8'} strokeWidth="2.5" />
          </svg>
          <div style={{ fontSize: '13px', fontWeight: 700, color: '#F1F5F9' }}>
            {tf('fleet-studio-title')}
          </div>
          <div style={{ maxWidth: '420px', fontSize: '12px', color: '#94A3B8', lineHeight: 1.5 }}>
            {tf('studio-room-empty-hint')}
          </div>
        </div>
      )}

      {/* Top-Left Minimal Floating Pill: IMO + LOA × Beam × Draft + SHA-256 (short) */}
      <div
        data-testid="studio-top-left-telemetry-pill"
        className="caelus-frosted-panel"
        style={{
          position: 'absolute',
          top: '12px',
          left: '12px',
          maxWidth: 'calc(100% - 392px)',
          zIndex: 10,
          padding: '7px 11px',
          display: 'flex',
          flexDirection: 'column',
          gap: '4px',
        }}
      >
        <div className="fleet-metrics" data-testid="studio-metrics-readout">
          {[
            { k: dimLabels[0], v: fmtMaritimeNum(effLoa, 1) },
            { k: dimLabels[1], v: fmtMaritimeNum(effBeam, 1) },
            { k: dimLabels[2], v: fmtMaritimeNum(effDraft, 2) },
            { k: dimLabels[3], v: fmtMaritimeNum(formalGate.effectiveUkcMeters, 2) },
          ].map((m) => (
            <div key={m.k} className="fleet-metric">
              <span className="fleet-metric-v caelus-telemetry-num">
                {m.v}
                <small>{t('ui.unitMeter')}</small>
              </span>
              <span className="fleet-metric-k">{m.k}</span>
            </div>
          ))}
        </div>
        <div
          data-testid="studio-sea-state-line"
          className="caelus-telemetry-num"
          title={seaLine}
          style={{ fontSize: '10.5px', lineHeight: 1.45, color: seaSample ? '#9CD8F0' : '#8CA2B3', width: 0, minWidth: '100%', whiteSpace: 'normal' }}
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
      </div>

      {/* Top-Right Governance Stack: Ada SPARK + Z3/Lean 4 Safety Gate + RAPIDS Parquet Lakehouse */}
      <div
        style={{
          position: 'absolute',
          top: '12px',
          right: '12px',
          zIndex: 12,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '6px',
        }}
      >
        {/* Formally Verified Safety Badge (Ada SPARK + Z3 / Lean 4 + KANIT ProvenancePopover) */}
        <div
          data-testid="studio-ada-spark-badge"
          data-gate-status={formalGate.status}
          className="caelus-frosted-panel"
          style={{
            padding: '6px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: '8px',
            borderColor:
              formalGate.status === 'CLEARED'
                ? 'var(--caelus-status-cleared-fg)'
                : 'var(--caelus-status-halt-fg)',
          }}
        >
          {formalGate.status === 'CLEARED' ? (
            <ShieldCheck size={14} color="#34D399" />
          ) : (
            <ShieldAlert size={14} color="#F87171" />
          )}
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <span
              style={{
                fontSize: '11px',
                fontWeight: 700,
                color: formalGate.status === 'CLEARED' ? '#34D399' : '#F87171',
              }}
            >
              {formalGate.status === 'CLEARED'
                ? tf('studio-badge-ada-spark-ok')
                : tf('studio-badge-ada-spark-halt')}
            </span>
            <span className="caelus-telemetry-num" style={{ fontSize: '10px', color: '#94A3B8' }}>
              {tf('studio-formal-gate-label')} ·{' '}
              {formalGate.ed25519Status === 'VERIFIED'
                ? tf('studio-ed25519-verified')
                : tf('studio-ed25519-pending')}
            </span>
          </div>
          <button
            type="button"
            data-testid="studio-ada-spark-proof-btn"
            className="caelus-btn-ghost"
            onClick={() => setProvenanceOpen((v) => !v)}
            style={{ padding: '2px 8px', fontSize: '10px' }}
          >
            {tf('btn-provenance')}
          </button>
        </div>

        {formalGate.status === 'FAIL_CLOSED_HALT' && formalGate.diagnostics.length > 0 && (
          <div
            data-testid="studio-ada-spark-diagnostic-line"
            className="caelus-frosted-panel"
            style={{
              maxWidth: '340px',
              padding: '5px 9px',
              borderColor: 'var(--caelus-status-halt-fg)',
              color: '#F87171',
              fontSize: '10px',
              lineHeight: 1.35,
              textAlign: 'right',
            }}
          >
            {tDiag(formalGate.diagnostics[0])}
          </div>
        )}

        {/* Apache Spark + NVIDIA RAPIDS Lakehouse Parquet Sync Indicator (M07, M33, M45) */}
        <div
          data-testid="studio-rapids-lakehouse-badge"
          data-rapids-synced={rapids.synced ? 'true' : 'false'}
          className="caelus-frosted-panel"
          style={{
            padding: '5px 10px',
            display: 'flex',
            alignItems: 'center',
            gap: '7px',
            borderColor: rapids.synced ? 'rgba(52, 211, 153, 0.45)' : 'var(--caelus-border-subtle)',
          }}
        >
          <Database size={13} color={rapids.synced ? '#34D399' : '#94A3B8'} />
          <div style={{ display: 'flex', flexDirection: 'column', gap: '1px' }}>
            <span
              style={{
                fontSize: '10.5px',
                fontWeight: 700,
                color: rapids.synced ? '#34D399' : '#CBD5E1',
              }}
            >
              {rapids.synced
                ? tf('studio-badge-rapids-synced')
                : tf('studio-badge-rapids-pending')}
            </span>
            {rapids.summary && (
              <span className="caelus-telemetry-num" style={{ fontSize: '9.5px', color: '#94A3B8' }}>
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
            className="caelus-btn-ghost"
            onClick={() => {
              void rapidsLakehouseStore.syncFromCarbonDaemon();
            }}
            title={tf('studio-badge-rapids-sync-btn')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '3px',
              padding: '2px 7px',
              fontSize: '10px',
            }}
          >
            <RefreshCw size={10} className={rapids.syncing ? 'caelus-spin' : undefined} />
            <span>{tf('studio-badge-rapids-sync-btn')}</span>
          </button>
          <button
            type="button"
            data-testid="studio-rapids-upload-btn"
            className="caelus-btn-ghost"
            onClick={() => parquetInputRef.current?.click()}
            title={tf('btn-upload')}
            aria-label={tf('btn-upload')}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              padding: '2px 6px',
              fontSize: '10px',
            }}
          >
            <Upload size={10} />
          </button>
        </div>

        {/* Clickable Provenance Popover (SHA-256 + Ed25519 + Ada SPARK/Z3/Lean4) */}
        {provenanceOpen && (
          <div style={{ marginTop: '4px' }}>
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

      {/* Bottom-Center Compact Studio Toolbar: [Iso | Port | Starboard | Bow] | [Flip Bow +Z] | [.GLB] | [.usdc] */}
      <div
        data-testid="studio-bottom-toolbar"
        className="caelus-frosted-panel"
        style={{
          position: 'absolute',
          bottom: '12px',
          left: '12px',
          maxWidth: 'calc(100% - 268px)',
          zIndex: 10,
          padding: '5px 8px',
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '5px',
        }}
      >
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
            className={activePreset === camBtn.id ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
            onClick={() => applyCameraPreset(camBtn.id)}
            style={{ padding: '4px 8px', fontSize: '11px' }}
          >
            {camBtn.label}
          </button>
        ))}

        <span style={{ width: '1px', height: '18px', background: 'var(--caelus-border-subtle)', margin: '0 2px' }} />

        <button
          type="button"
          data-testid="studio-btn-cutaway-anatomy"
          aria-pressed={cutawayEnabled}
          className={cutawayEnabled ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={() => setCutawayEnabled((v) => !v)}
          style={{ padding: '4px 9px', fontSize: '11px', borderRadius: '0px' }}
        >
          {sCopy.cutawayBtn}
        </button>

        <button
          type="button"
          data-testid="studio-btn-wireframe"
          aria-pressed={wireframeEnabled}
          className={wireframeEnabled ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={() => setWireframeEnabled((v) => !v)}
          style={{ padding: '4px 8px', fontSize: '11px', borderRadius: '0px' }}
        >
          {sCopy.wireframeBtn}
        </button>

        <button
          type="button"
          data-testid="studio-btn-deck-lights"
          aria-pressed={deckLightsBoost}
          className={deckLightsBoost ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={() => setDeckLightsBoost((v) => !v)}
          style={{ padding: '4px 8px', fontSize: '11px', borderRadius: '0px' }}
        >
          {sCopy.deckLightsBtn}
        </button>

        <button
          type="button"
          data-testid="studio-btn-measure"
          aria-pressed={measureVisible}
          className={measureVisible ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={() => setMeasureVisible((v) => !v)}
          style={{ padding: '4px 8px', fontSize: '11px', borderRadius: '0px' }}
        >
          {sCopy.measureBtn}
        </button>

        <span style={{ width: '1px', height: '18px', background: 'var(--caelus-border-subtle)', margin: '0 2px' }} />

        <button
          type="button"
          data-testid="fleet-btn-flip-bow"
          aria-pressed={flipBowZ}
          className={flipBowZ ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={onToggleFlipBow}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            fontSize: '11px',
          }}
        >
          <FlipHorizontal2 size={12} />
          <span>{tf('fleet-btn-flip-bow')}</span>
        </button>

        <button
          type="button"
          data-testid="studio-btn-export-glb"
          className="caelus-btn-ghost"
          disabled={!glbBuffer}
          onClick={onExportGlb}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            fontSize: '11px',
          }}
        >
          <Download size={12} />
          <span>{tf('studio-btn-export-glb')}</span>
        </button>

        <button
          type="button"
          data-testid="studio-btn-export-usd"
          className="caelus-btn-ghost"
          disabled={!hasOpenUsd}
          onClick={onExportOpenUsd}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            fontSize: '11px',
            borderRadius: '0px',
          }}
        >
          <FileBox size={12} />
          <span>{sCopy.downloadUsdzBtn}</span>
        </button>

        <button
          type="button"
          data-testid="studio-btn-inspect-usda"
          className="caelus-btn-ghost"
          disabled={!hasOpenUsd}
          onClick={() => setUsdaModalOpen(true)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            fontSize: '11px',
            borderRadius: '0px',
          }}
        >
          <FileBox size={12} />
          <span>{sCopy.inspectUsdaBtn}</span>
        </button>

        {onOpenOnGlobe && glbBuffer && (
          <button
            type="button"
            data-testid="studio-btn-open-globe"
            className="caelus-btn-ghost"
            onClick={onOpenOnGlobe}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: '4px',
              padding: '4px 9px',
              fontSize: '11px',
            }}
          >
            <Compass size={12} />
            <span>{tf('studio-btn-open-globe')}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="studio-btn-photo-glb-bridge"
          aria-pressed={bridgePanelOpen}
          className={bridgePanelOpen ? 'caelus-btn-primary' : 'caelus-btn-ghost'}
          onClick={() => setBridgePanelOpen((v) => !v)}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: '4px',
            padding: '4px 9px',
            fontSize: '11px',
          }}
        >
          <Upload size={12} />
          <span>{t('ui.gpuGlbBadge')}</span>
        </button>
      </div>

      {/* İsteğe Bağlı Manuel Yerel GPU (TRELLIS.2 / Hunyuan3D-2 / TripoSR) & Tarayıcı GLB Su Hattı y=0 Köprüsü */}
      {bridgePanelOpen && (
        <div
          data-testid="studio-photo-glb-bridge-panel"
          className="caelus-frosted-panel"
          style={{
            position: 'absolute',
            bottom: '56px',
            left: '12px',
            width: '320px',
            maxWidth: 'calc(100% - 24px)',
            zIndex: 14,
            padding: '10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '7px',
            fontSize: '11px',
          }}
        >
          <div style={{ fontWeight: 700, color: '#F1F5F9' }}>
            {t('ui.gpuProvidersLabel')}
          </div>
          <select
            data-testid="studio-gpu-engine-select"
            value={selectedGpuEngine}
            onChange={(e) => setSelectedGpuEngine(e.target.value as Photo3DEngineId)}
            className="caelus-input"
            style={{ padding: '4px 7px', fontSize: '11px' }}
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
              className="caelus-btn-primary"
              style={{ flex: 1, padding: '4px 8px', fontSize: '10.5px' }}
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
              className="caelus-btn-ghost"
              style={{ flex: 1, padding: '4px 8px', fontSize: '10.5px' }}
            >
              {t('ui.glbWaterlineBtn')}
            </button>
          </div>
          {bridgeStatusMsg && (
            <div data-testid="studio-glb-bridge-status" className="caelus-telemetry-num" style={{ fontSize: '10px', color: '#7DD3FC' }}>
              {bridgeStatusMsg}
            </div>
          )}
        </div>
      )}

      {cutawayEnabled && (
        <div
          data-testid="studio-cutaway-active-banner"
          className="caelus-telemetry-num"
          style={{
            position: 'absolute',
            top: '12px',
            left: '12px',
            zIndex: 11,
            background: 'rgba(0, 0, 0, 0.92)',
            border: '1px solid #D97706',
            color: '#FDE68A',
            padding: '5px 10px',
            fontSize: '10.5px',
            fontWeight: 700,
          }}
        >
          {sCopy.cutawayLegend}
        </div>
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
                  fontSize: '10px',
                  padding: '2px 7px',
                  border: '1px solid #34D399',
                  color: ed25519Verified || formalGate.ed25519Status === 'VERIFIED' ? '#34D399' : '#94A3B8',
                }}
              >
                {ed25519Verified || formalGate.ed25519Status === 'VERIFIED'
                  ? sCopy.ed25519Verified
                  : sCopy.ed25519Pending}
              </span>
            </div>
            <div style={{ display: 'flex', gap: '6px' }}>
              {onExportUsda && (
                <button
                  type="button"
                  data-testid="studio-btn-download-usda-file"
                  className="caelus-btn-primary"
                  onClick={onExportUsda}
                  style={{ padding: '4px 10px', fontSize: '11px', borderRadius: '0px' }}
                >
                  {sCopy.usdaDownloadBtn}
                </button>
              )}
              <button
                type="button"
                data-testid="studio-btn-close-usda-modal"
                className="caelus-btn-ghost"
                onClick={() => setUsdaModalOpen(false)}
                style={{ padding: '4px 10px', fontSize: '11px', borderRadius: '0px' }}
              >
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
              fontSize: '11px',
              lineHeight: 1.45,
              whiteSpace: 'pre-wrap',
            }}
          >
            {openUsdUsdaText || '#usda 1.0'}
          </pre>
        </div>
      )}

      {/* Bottom-Right Engineering Budget Badge (Tabular Nums + Active Execution Tier) */}
      <div
        data-testid="studio-engineering-budget-badge"
        className="caelus-frosted-panel"
        style={{
          position: 'absolute',
          bottom: '12px',
          right: '12px',
          zIndex: 10,
          padding: '6px 10px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'flex-end',
          gap: '2px',
        }}
      >
        <span
          data-testid="studio-execution-tier-pill"
          style={{
            fontSize: '10.5px',
            fontWeight: 700,
            color: executionTier === 'NVIDIA_TENSORRT_FP16' ? '#34D399' : '#38BDF8',
          }}
        >
          {executionTier === 'NVIDIA_TENSORRT_FP16'
            ? tf('studio-tier-tensorrt')
            : tf('studio-tier-cpu')}
        </span>
        <span className="caelus-telemetry-num" style={{ fontSize: '11px', color: '#F1F5F9' }}>
          {forging
            ? tf('studio-forging-progress', {
                tier: executionTier === 'NVIDIA_TENSORRT_FP16' ? 'TensorRT' : 'CPU INT8',
              })
            : glbBuffer
              ? `${fmtMaritimeNum(triangleCount, 0)} tris · ${fmtMaritimeNum(sizeKb, 0)} KB · ${fmtMaritimeNum(generationMs, 0)} ms ${executionTier === 'NVIDIA_TENSORRT_FP16' ? 'TensorRT' : 'CPU'}`
              : `${vesselName || tf('status-no-data')} · ${flipBowZ ? tf('studio-bow-flipped') : tf('studio-bow-standard')}`}
        </span>
      </div>
    </section>
  );
};
