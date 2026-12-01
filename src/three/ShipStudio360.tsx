import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Water } from 'three/examples/jsm/objects/Water.js';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { MeshoptDecoder } from 'meshoptimizer';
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

interface ShipStudio360Props {
  vessel: VerifiedImoVessel | null;
  onOpenVesselSelector: () => void;
}

function createProceduralOceanNormalTexture(): THREE.DataTexture {
  const size = 256;
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const u = (x / size) * Math.PI * 2;
      const v = (y / size) * Math.PI * 2;
      const nx =
        Math.sin(u * 3 + v * 2) * 0.35 +
        Math.cos(u * 7 - v * 5) * 0.22 +
        Math.sin(u * 13 + v * 11) * 0.12;
      const ny =
        Math.cos(v * 4 - u * 2) * 0.35 +
        Math.sin(v * 8 + u * 6) * 0.22 +
        Math.cos(v * 15 - u * 9) * 0.12;
      const nz = Math.sqrt(Math.max(0.15, 1.0 - nx * nx - ny * ny));
      const idx = (y * size + x) * 4;
      data[idx] = Math.round((nx * 0.5 + 0.5) * 255);
      data[idx + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[idx + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[idx + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.needsUpdate = true;
  return tex;
}

const TIER_LABELS: Record<GlbProvenanceTier, string> = {
  TIER1_OFFLINE_PARAMETRIC: 'Kademe 1 · Çevrimdışı Parametrik 3B',
  TIER2_AI_RECONSTRUCTED: 'Kademe 2 · Yapay Zekâ 3B Model',
  LOCAL_UPLOAD: 'Yerel Yüklü 3B Model',
  VAULT_CACHED: 'Yerel Kasa · Mühürlü 3B',
};

/**
 * 360° Gemi Stüdyo İnceleme ve Hibrit 3B GLB Motoru:
 * - Kademe 1 (Çevrimdışı Varsayılan): `src/naval/photoToGlbEngine.ts` + `@gltf-transform/core` +
 *   `meshoptimizer` ile doğrulanmış IMO fotoğrafından ve gemi ölçülerinden anında ikili `.glb`
 *   üretir, SHA-256 ile mühürleyip yerel kasada saklar ve Three.js PBR/PMREM stüdyoda döndürür.
 * - Kademe 2 (İsteğe Bağlı): Yerel AI 3B servisleri (7860/7861/7862) açıksa kesintisiz yükseltir.
 * - Araç kapasitesi `0` olan gemilerde rampa eğimi telemetrisi tamamen gizlenir.
 */
export const ShipStudio360: React.FC<ShipStudio360Props> = ({
  vessel,
  onOpenVesselSelector,
}) => {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const hullNodeRef = useRef<THREE.Group | null>(null);
  const overlayGroupRef = useRef<THREE.Group | null>(null);

  const [glbBytes, setGlbBytes] = useState<Uint8Array | null>(null);
  const [glbImo, setGlbImo] = useState<string>('');
  const [mountedGlbImo, setMountedGlbImo] = useState<string>('');
  const [glbSha256, setGlbSha256] = useState<string>('');
  const [glbTier, setGlbTier] = useState<GlbProvenanceTier>('TIER1_OFFLINE_PARAMETRIC');
  const [studioTab, setStudioTab] = useState<'3d' | 'ga'>('3d');
  const [oceanShaderMode, setOceanShaderMode] = useState<boolean>(false);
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
  // Seçilen IMO gemisi değiştiğinde yerel kasayı kontrol et veya Kademe-1 çevrimdışı GLB üret
  useEffect(() => {
    let active = true;
    setPipelineNote('');
    setMountedGlbImo('');
    if (!vessel) {
      setGlbBytes(null);
      setGlbImo('');
      setGlbSha256('');
      return;
    }

    setGlbBytes(null);
    setGlbImo('');
    setBuildingPipeline(true);
    setPipelineNote(`IMO ${vessel.imo} 3B modeli yerel kasadan çözümleniyor...`);

    resolveOrSynthesizeVesselGlb(vessel)
      .then((res) => {
        if (!active) return;
        setGlbBytes(res.glbBytes);
        setGlbImo(vessel.imo);
        setGlbSha256(res.sha256);
        setGlbTier(res.tier);
        setStudioTab('3d');
        setPipelineNote(
          `${TIER_LABELS[res.tier]} · ${(res.byteLength / 1024).toFixed(1)} KB · SHA-256: ${res.sha256.slice(0, 12)}`
        );
      })
      .catch(() => {
        if (!active) return;
        setGlbBytes(null);
        setGlbImo('');
        setStudioTab('ga');
        setPipelineNote('3B model üretilemedi; doğrulanmış gemi fotoğrafı ve teknik plan gösteriliyor.');
      })
      .finally(() => {
        if (active) setBuildingPipeline(false);
      });

    return () => {
      active = false;
    };
  }, [vesselImoKey]);

  // Tekil WebGL bütçeli Three.js PBR / PMREM 360° stüdyo kurulumu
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
    let pmremGen: THREE.PMREMGenerator | null = null;
    let controls: OrbitControls | null = null;

    const releaseBudget = webglBudgetGuard.acquire('ship-studio-360', () => {
      cancelled = true;
      cancelAnimationFrame(animFrame);
      hullNodeRef.current = null;
      overlayGroupRef.current = null;
      if (controls) controls.dispose();
      if (pmremGen) pmremGen.dispose();
      sharedWebGLRenderer.release('ship-studio-360');
      renderer = null;
    });

    try {
      const width = Math.max(320, container.clientWidth);
      const height = Math.max(260, container.clientHeight);

      renderer = sharedWebGLRenderer.acquire(container, 'ship-studio-360');
      renderer.domElement.dataset.caelusPreserveTone = 'true';
      renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
      renderer.setSize(width, height);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = oceanShaderMode ? 0.92 : 1.08;

      const isDarkThemeActive = (): boolean =>
        typeof document !== 'undefined' &&
        document.documentElement.dataset.themeMode === 'mono-dark';

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(
        oceanShaderMode ? '#CFE2F3' : isDarkThemeActive() ? '#0E1014' : '#F1F5F9'
      );

      let studioFloorMat: THREE.MeshStandardMaterial | null = null;
      const studioRingMats: THREE.MeshBasicMaterial[] = [];
      let studioWlPlaneMat: THREE.MeshBasicMaterial | null = null;
      let studioWlRingMat: THREE.MeshBasicMaterial | null = null;

      const applyStudioThemeColors = (dark: boolean) => {
        if (oceanShaderMode) return;
        const bgHex = dark ? '#0E1014' : '#F1F5F9';
        scene.background = new THREE.Color(bgHex);
        if (scene.fog instanceof THREE.Fog) {
          scene.fog.color.set(bgHex);
        }
        if (studioFloorMat) {
          studioFloorMat.color.set(dark ? '#171A21' : '#E2E8F0');
        }
        for (const rm of studioRingMats) {
          rm.color.set(dark ? '#52525B' : '#94A3B8');
        }
        if (studioWlPlaneMat) {
          studioWlPlaneMat.color.set(dark ? '#D4D4D8' : '#93C5FD');
          studioWlPlaneMat.opacity = dark ? 0.08 : 0.14;
        }
        if (studioWlRingMat) {
          studioWlRingMat.color.set(dark ? '#A1A1AA' : '#1E3A8A');
        }
      };

      const camera = new THREE.PerspectiveCamera(
        40,
        width / height,
        Math.max(0.2, effLoa * 0.005),
        Math.max(3000, effLoa * 28)
      );
      const dist = Math.max(28, effLoa * 1.38);
      camera.position.set(dist * 0.82, dist * 0.34, dist * 0.82);

      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.06;
      controls.maxPolarAngle = Math.PI * 0.62;
      controls.minDistance = Math.max(8, effLoa * 0.32);
      controls.maxDistance = Math.max(120, effLoa * 5.2);
      controls.target.set(0, Math.max(1.5, effDraft * 0.45), 0);

      pmremGen = new THREE.PMREMGenerator(renderer);
      pmremGen.compileEquirectangularShader();

      let waterObj: Water | null = null;

      if (oceanShaderMode) {
        const sky = new Sky();
        sky.scale.setScalar(Math.max(4000, effLoa * 30));
        scene.add(sky);

        const sun = new THREE.Vector3();
        const phi = THREE.MathUtils.degToRad(88 - 22);
        const theta = THREE.MathUtils.degToRad(148);
        sun.setFromSphericalCoords(1, phi, theta);

        const skyUniforms = sky.material.uniforms;
        skyUniforms['turbidity'].value = 4.2;
        skyUniforms['rayleigh'].value = 1.6;
        skyUniforms['mieCoefficient'].value = 0.005;
        skyUniforms['mieDirectionalG'].value = 0.78;
        skyUniforms['sunPosition'].value.copy(sun);

        const envScene = new THREE.Scene();
        envScene.add(sky.clone());
        scene.environment = pmremGen.fromScene(envScene).texture;

        const waterSize = Math.max(3600, effLoa * 24);
        const waterGeo = new THREE.PlaneGeometry(waterSize, waterSize);
        waterObj = new Water(waterGeo, {
          textureWidth: 512,
          textureHeight: 512,
          waterNormals: createProceduralOceanNormalTexture(),
          sunDirection: sun.clone().normalize(),
          sunColor: 0xffffff,
          waterColor: 0x1e3a8a,
          distortionScale: 2.2,
          fog: false,
        });
        waterObj.rotation.x = -Math.PI / 2;
        waterObj.position.y = 0;
        scene.add(waterObj);
      } else {
        // Crisp Swiss Institutional Naval Dry-Dock Studio (PMREM + light/dark monochrome adaptive)
        const darkInitial = isDarkThemeActive();
        const roomEnv = new RoomEnvironment();
        scene.environment = pmremGen.fromScene(roomEnv, 0.04).texture;
        scene.fog = new THREE.Fog(darkInitial ? '#0E1014' : '#F1F5F9', effLoa * 4.2, effLoa * 12.0);

        const keelFloorY = -Math.max(effDraft + 0.8, 3.0);
        const floorRadius = Math.max(110, effLoa * 3.0);
        const floorGeo = new THREE.CircleGeometry(floorRadius, 96);
        studioFloorMat = new THREE.MeshStandardMaterial({
          color: new THREE.Color(darkInitial ? '#171A21' : '#E2E8F0'),
          roughness: 0.9,
          metalness: 0.04,
        });
        const floorMesh = new THREE.Mesh(floorGeo, studioFloorMat);
        floorMesh.rotation.x = -Math.PI / 2;
        floorMesh.position.y = keelFloorY;
        scene.add(floorMesh);

        // Subtle architectural turntable rings on dry-dock floor
        const ringHalf = Math.max(0.1, effLoa * 0.0028);
        for (const r of [effLoa * 0.56, effLoa * 0.92, effLoa * 1.38]) {
          const ringGeo = new THREE.RingGeometry(r - ringHalf, r + ringHalf, 96);
          const ringMat = new THREE.MeshBasicMaterial({
            color: darkInitial ? '#52525B' : '#94A3B8',
            transparent: true,
            opacity: 0.48,
            side: THREE.DoubleSide,
          });
          studioRingMats.push(ringMat);
          const ring = new THREE.Mesh(ringGeo, ringMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.y = keelFloorY + 0.03;
          scene.add(ring);
        }

        // Translucent y = 0.00 m waterline reference plane so anti-fouling hull & bulbous bow stay clearly visible
        const wlPlaneGeo = new THREE.CircleGeometry(effLoa * 0.72, 72);
        studioWlPlaneMat = new THREE.MeshBasicMaterial({
          color: darkInitial ? '#D4D4D8' : '#93C5FD',
          transparent: true,
          opacity: darkInitial ? 0.08 : 0.14,
          depthWrite: false,
          side: THREE.DoubleSide,
        });
        const wlPlane = new THREE.Mesh(wlPlaneGeo, studioWlPlaneMat);
        wlPlane.rotation.x = -Math.PI / 2;
        wlPlane.position.y = 0;
        scene.add(wlPlane);

        const wlRingGeo = new THREE.RingGeometry(effLoa * 0.715, effLoa * 0.722, 96);
        studioWlRingMat = new THREE.MeshBasicMaterial({
          color: darkInitial ? '#A1A1AA' : '#1E3A8A',
          transparent: true,
          opacity: 0.28,
          side: THREE.DoubleSide,
        });
        const wlRing = new THREE.Mesh(wlRingGeo, studioWlRingMat);
        wlRing.rotation.x = -Math.PI / 2;
        wlRing.position.y = 0.01;
        scene.add(wlRing);

        const hemiLight = new THREE.HemisphereLight('#FFFFFF', '#CBD5E1', 1.15);
        scene.add(hemiLight);

        const keyLight = new THREE.DirectionalLight('#FFFFFF', 2.15);
        keyLight.position.set(effLoa * 1.1, effLoa * 0.9, effLoa * 0.85);
        scene.add(keyLight);

        const fillLight = new THREE.DirectionalLight('#BFDBFE', 0.9);
        fillLight.position.set(-effLoa, effLoa * 0.5, -effLoa * 0.9);
        scene.add(fillLight);

        const underBounceLight = new THREE.DirectionalLight('#F8FAFC', 0.65);
        underBounceLight.position.set(effLoa * 0.6, -effLoa * 0.45, effLoa * 0.75);
        scene.add(underBounceLight);
      }

      const hullPivot = new THREE.Group();
      scene.add(hullPivot);
      hullNodeRef.current = hullPivot;

      const overlays = new THREE.Group();
      scene.add(overlays);
      overlayGroupRef.current = overlays;

      const copyBuf = glbBytes.slice().buffer;
      const vesselImoNow = vessel.imo;
      Promise.resolve(MeshoptDecoder.ready)
        .then(() => {
          if (cancelled) return;
          const loader = new GLTFLoader();
          loader.setMeshoptDecoder(MeshoptDecoder as any);
          loader.parse(
            copyBuf,
            '',
            (gltf) => {
              if (cancelled) return;
              // glTF 2.0 does not serialize Three.js `visible=false`; keep high-detail LOD0 only
              let hasLod0 = false;
              gltf.scene.traverse((obj) => {
                if (obj.name === 'LOD0') hasLod0 = true;
              });
              if (hasLod0) {
                gltf.scene.traverse((obj) => {
                  if (obj.name === 'LOD2' || obj.name.includes('LOD2')) {
                    obj.visible = false;
                  }
                });
              }

              hullPivot.add(gltf.scene);
              if (stabilityResult) {
                applyStabilityAttitudeToHull(hullPivot, stabilityResult, effDraft);
              }

              // Auto-frame camera cleanly on iconic 3/4 bow-starboard naval architecture hero angle
              const box = new THREE.Box3().setFromObject(hullPivot);
              if (!box.isEmpty()) {
                const center = box.getCenter(new THREE.Vector3());
                const size = box.getSize(new THREE.Vector3());
                const maxDim = Math.max(size.x, size.y, size.z, effLoa * 0.5);
                const fitDist = Math.max(22, maxDim * 1.12);
                camera.position.set(
                  center.x + fitDist * 0.72,
                  Math.max(center.y + fitDist * 0.28, size.y * 0.58),
                  center.z + fitDist * 0.68
                );
                controls?.target.set(center.x, center.y * 0.55, center.z);
                controls?.update();
              }
              setMountedGlbImo(vesselImoNow);
            },
            () => {
              // Hatalı modelde sessiz geçiş
            }
          );
        })
        .catch(() => {
          // Meshopt decoder fallback
        });

      const onResize = () => {
        if (!renderer || !container) return;
        const nw = Math.max(320, container.clientWidth);
        const nh = Math.max(260, container.clientHeight);
        camera.aspect = nw / nh;
        camera.updateProjectionMatrix();
        renderer.setSize(nw, nh);
      };
      window.addEventListener('resize', onResize);

      const renderLoop = () => {
        animFrame = requestAnimationFrame(renderLoop);
        if (waterObj) {
          waterObj.material.uniforms['time'].value += 1.0 / 60.0;
        }
        controls?.update();
        if (renderer) {
          renderer.render(scene, camera);
        }
      };
      renderLoop();

      const onThemeChange = (ev: Event) => {
        const mode = (ev as CustomEvent<string>).detail;
        applyStudioThemeColors(mode === 'mono-dark');
      };
      window.addEventListener('caelus-theme-change', onThemeChange);

      return () => {
        cancelled = true;
        window.removeEventListener('resize', onResize);
        window.removeEventListener('caelus-theme-change', onThemeChange);
        if (renderer?.domElement) {
          delete renderer.domElement.dataset.caelusPreserveTone;
        }
        releaseBudget();
      };
    } catch {
      releaseBudget();
      return;
    }
  }, [vesselImoKey, glbBytes, glbImo, oceanShaderMode, studioTab, effLoa, effDraft]);

  // Canlı Stabilite/Trim, SOLAS V/22 Görüş Konisi ve (sadece carCapacity > 0 ise) Ro-Ro Rampa Güncellemesi
  useEffect(() => {
    if (hullNodeRef.current && vessel && stabilityResult) {
      applyStabilityAttitudeToHull(hullNodeRef.current, stabilityResult, effDraft);
    }
    const overlayRoot = overlayGroupRef.current;
    if (!overlayRoot) return;
    overlayRoot.clear();

    if (showSolasCone && visibilityInput && visibilityResult) {
      overlayRoot.add(buildBridgeVisibilityThreeGroup(visibilityInput, visibilityResult));
    }
    if (hasVehicleCapacity && showBerthRamp && rampInput && rampResult) {
      overlayRoot.add(buildBerthRampThreeGroup(rampInput, rampResult));
    }
  }, [
    vessel,
    effDraft,
    hasVehicleCapacity,
    stabilityResult,
    showSolasCone,
    visibilityInput,
    visibilityResult,
    showBerthRamp,
    rampInput,
    rampResult,
  ]);

  const handleUploadRealGlb = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !vessel) return;
    setBuildingPipeline(true);
    setPipelineNote('3B gemi modeli su hattı (y = 0) ve gerçek tam boya ölçekleniyor...');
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
      setPipelineNote(
        `Yerel model kasaya mühürlendi (${normalized.measuredLengthMeters} m LOA, SHA-256: ${hash.slice(0, 12)}).`
      );
    } catch {
      setPipelineNote('Seçilen dosya geçerli bir 3B gemi modeli olarak okunamadı.');
    } finally {
      setBuildingPipeline(false);
    }
  };

  const handleRunHybridUpgrade = async () => {
    if (!vessel) return;
    setBuildingPipeline(true);
    setPipelineNote('Hibrit 3B üretim ve sıkıştırma boru hattı çalıştırılıyor...');
    try {
      const outcome = await runHybridGlbBuildOrAiUpgrade(vessel);
      setGlbBytes(outcome.result.glbBytes);
      setGlbImo(vessel.imo);
      setGlbSha256(outcome.result.sha256);
      setGlbTier(outcome.result.tier);
      setStudioTab('3d');
      setPipelineNote(outcome.message);
    } catch {
      setPipelineNote('Hibrit 3B boru hattında beklenmeyen hata oluştu.');
    } finally {
      setBuildingPipeline(false);
    }
  };

  const handleExportGlb = async () => {
    if (!vessel) return;
    try {
      await exportGlbDownload(vessel.imo);
    } catch {
      // Fallback direct blob download if stored in compressed-only slot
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
          background: '#F8FAFC',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: '24px',
        }}
      >
        <div
          style={{
            maxWidth: '480px',
            textAlign: 'center',
            background: '#FFFFFF',
            border: '1px solid #E2E8F0',
            borderRadius: '8px',
            padding: '28px',
            boxShadow: '0 8px 24px rgba(15, 23, 42, 0.06)',
          }}
        >
          <div style={{ color: '#0F172A', fontSize: '18px', fontWeight: 700, marginBottom: '8px' }}>
            360° Gemi İnceleme Stüdyosu
          </div>
          <p style={{ color: '#475569', fontSize: '13px', lineHeight: 1.6, marginBottom: '18px' }}>
            Varsayılan veya sahte gemi gösterilmez. Gerçek IMO fotoğrafı, teknik yerleşim planı ve
            çevrimdışı 3B gemi modelini incelemek için sağ üstten IMO sicilli bir gemi seçin.
          </p>
          <button
            type="button"
            onClick={onOpenVesselSelector}
            style={{
              background: '#1E3A8A',
              color: '#FFFFFF',
              border: '1px solid #1E3A8A',
              borderRadius: '6px',
              padding: '10px 18px',
              fontSize: '13px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            IMO Sicilli Gemi Seçin
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      data-testid="ship-studio-360-stage"
      style={{
        position: 'relative',
        width: '100%',
        height: '100%',
        background: '#F8FAFC',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
        color: '#0F172A',
      }}
    >
      {/* Sol Üst: Mühendislik Simülatörü (carCapacity === 0 ise rampa telemetrisi tamamen gizli) */}
      <div
        style={{
          position: 'absolute',
          top: '14px',
          left: '16px',
          zIndex: 12,
          maxWidth: '360px',
          background: '#FFFFFF',
          border: '1px solid #CBD5E1',
          borderRadius: '8px',
          padding: '10px 12px',
          fontSize: '11.5px',
          color: '#0F172A',
          boxShadow: '0 6px 18px rgba(15, 23, 42, 0.08)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '10px' }}>
          <span style={{ color: '#0F172A', fontWeight: 700 }}>
            {hasVehicleCapacity
              ? 'Stabilite, Görüş Hattı ve Ro-Ro Rampa'
              : 'Stabilite ve SOLAS Görüş Hattı'}
          </span>
          <button
            type="button"
            data-testid="studio-engineering-sim-toggle"
            onClick={() => setSimPanelOpen((v) => !v)}
            style={{
              background: simPanelOpen ? '#1E3A8A' : '#F8FAFC',
              color: simPanelOpen ? '#FFFFFF' : '#1E3A8A',
              border: '1px solid #1E3A8A',
              borderRadius: '5px',
              padding: '3px 8px',
              fontSize: '11px',
              fontWeight: 600,
              cursor: 'pointer',
            }}
          >
            {simPanelOpen ? 'Daralt' : 'Kalibre Et'}
          </button>
        </div>

        {stabilityResult && visibilityResult && (
          <div
            className="caelus-mono-num"
            style={{ marginTop: '6px', display: 'flex', flexWrap: 'wrap', gap: '10px', fontSize: '11px', color: '#475569' }}
          >
            <span>
              GM:{' '}
              <strong style={{ color: '#0F172A' }}>
                {hasRealDims ? `${stabilityResult.gmEffectiveMeters} m` : '—'}
              </strong>
            </span>
            <span>
              Meyil:{' '}
              <strong style={{ color: '#0F172A' }}>
                {hasRealDims ? `${stabilityResult.heelAngleDeg}°` : '—'}
              </strong>
            </span>
            <span>
              Kör Nokta:{' '}
              <strong style={{ color: '#0F172A' }}>
                {hasRealDims ? `${visibilityResult.blindZoneAheadOfBowMeters} m` : '—'}
              </strong>
            </span>
            {hasVehicleCapacity && rampResult && (
              <span data-testid="studio-ramp-telemetry">
                Rampa: <strong style={{ color: '#1E3A8A' }}>{rampResult.rampSlopeAngleDeg}°</strong>
              </span>
            )}
          </div>
        )}

        {simPanelOpen && stabilityResult && visibilityResult && (
          <div style={{ marginTop: '10px', display: 'flex', flexDirection: 'column', gap: '8px' }}>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span>Baş Yük ({foreLoadTons} t)</span>
              <input
                type="range"
                min={0}
                max={200}
                value={foreLoadTons}
                onChange={(e) => setForeLoadTons(Number(e.target.value))}
              />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span>Kıç Yük ({aftLoadTons} t)</span>
              <input
                type="range"
                min={0}
                max={200}
                value={aftLoadTons}
                onChange={(e) => setAftLoadTons(Number(e.target.value))}
              />
            </label>
            <label style={{ display: 'flex', justifyContent: 'space-between', gap: '8px' }}>
              <span>İskele / Sancak Dengesi ({starboardBiasTons} t)</span>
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
                <span>Gelgit Yüksekliği ({tideHeightMeters} m)</span>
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
                style={{
                  flex: 1,
                  padding: '5px 6px',
                  borderRadius: '5px',
                  border: '1px solid #1E3A8A',
                  background: showSolasCone ? '#1E3A8A' : '#FFFFFF',
                  color: showSolasCone ? '#FFFFFF' : '#1E3A8A',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                SOLAS Görüş Konisi
              </button>
              {hasVehicleCapacity && (
                <button
                  type="button"
                  onClick={() => setShowBerthRamp((v) => !v)}
                  style={{
                    flex: 1,
                    padding: '5px 6px',
                    borderRadius: '5px',
                    border: '1px solid #1E3A8A',
                    background: showBerthRamp ? '#1E3A8A' : '#FFFFFF',
                    color: showBerthRamp ? '#FFFFFF' : '#1E3A8A',
                    fontSize: '10.5px',
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  3B Ro-Ro Rampa
                </button>
              )}
              <button
                type="button"
                data-testid="ship360-blueprint-btn"
                onClick={() => {
                  if (typeof window !== 'undefined') window.print();
                }}
                style={{
                  flex: 1,
                  padding: '5px 6px',
                  borderRadius: '5px',
                  border: '1px solid #CBD5E1',
                  background: '#F8FAFC',
                  color: '#0F172A',
                  fontSize: '10.5px',
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                CAD A4
              </button>
            </div>
            <div style={{ fontSize: '10.5px', color: '#475569', lineHeight: 1.45 }}>
              <div className="caelus-mono-num" style={{ color: '#0F172A', fontWeight: 600, marginBottom: '2px' }}>
                LOA {formatVesselMetric(vessel, vessel.loaMeters, 1, 'm')} × BEAM {formatVesselMetric(vessel, vessel.beamMeters, 1, 'm')} × DRAFT {formatVesselMetric(vessel, vessel.draftMeters, 2, 'm')} (y=0)
              </div>
              <div>{stabilityResult.summaryTr}</div>
              <div>{visibilityResult.summaryTr}</div>
              {hasVehicleCapacity && rampResult && <div>{rampResult.summaryTr}</div>}
            </div>
          </div>
        )}
      </div>

      {/* Ana Sahne: Aktif 3B WebGL Canvas veya Teknik Fotoğraf + GA Planı */}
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

      {/* Alt Orta Kurumsal Stüdyo Kontrol Şeridi */}
      <div
        className="no-print"
        style={{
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
          background: '#FFFFFF',
          border: '1px solid #CBD5E1',
          borderRadius: '8px',
          padding: '6px 10px',
          fontSize: '11.5px',
          boxShadow: '0 8px 24px rgba(15, 23, 42, 0.12)',
        }}
      >
        <button
          type="button"
          data-testid="studio-tab-3d"
          onClick={() => setStudioTab('3d')}
          disabled={!glbBytes}
          style={{
            background: studioTab === '3d' ? '#1E3A8A' : '#F8FAFC',
            color: studioTab === '3d' ? '#FFFFFF' : '#0F172A',
            border: '1px solid #CBD5E1',
            borderRadius: '5px',
            padding: '5px 10px',
            cursor: glbBytes ? 'pointer' : 'not-allowed',
            fontWeight: 600,
          }}
        >
          360° 3B Model
        </button>
        <button
          type="button"
          data-testid="studio-tab-ga"
          onClick={() => setStudioTab('ga')}
          style={{
            background: studioTab === 'ga' ? '#1E3A8A' : '#F8FAFC',
            color: studioTab === 'ga' ? '#FFFFFF' : '#0F172A',
            border: '1px solid #CBD5E1',
            borderRadius: '5px',
            padding: '5px 10px',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          Fotoğraf ve GA Planı
        </button>

        {studioTab === '3d' && glbBytes && (
          <>
            <button
              type="button"
              onClick={() => setOceanShaderMode(false)}
              style={{
                background: !oceanShaderMode ? '#0F172A' : '#FFFFFF',
                color: !oceanShaderMode ? '#FFFFFF' : '#475569',
                border: '1px solid #CBD5E1',
                borderRadius: '5px',
                padding: '5px 9px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Stüdyo
            </button>
            <button
              type="button"
              onClick={() => setOceanShaderMode(true)}
              style={{
                background: oceanShaderMode ? '#0F172A' : '#FFFFFF',
                color: oceanShaderMode ? '#FFFFFF' : '#475569',
                border: '1px solid #CBD5E1',
                borderRadius: '5px',
                padding: '5px 9px',
                cursor: 'pointer',
                fontWeight: 600,
              }}
            >
              Açık Deniz
            </button>
          </>
        )}

        <button
          type="button"
          data-testid="studio-hybrid-upgrade-btn"
          onClick={handleRunHybridUpgrade}
          disabled={buildingPipeline}
          style={{
            background: '#EFF6FF',
            color: '#1E3A8A',
            border: '1px solid #BFDBFE',
            borderRadius: '5px',
            padding: '5px 9px',
            cursor: buildingPipeline ? 'wait' : 'pointer',
            fontWeight: 600,
          }}
        >
          {buildingPipeline ? 'Üretiliyor...' : '3B Yenile / AI Yükselt'}
        </button>

        {glbBytes && (
          <button
            type="button"
            onClick={handleExportGlb}
            style={{
              background: '#F8FAFC',
              color: '#0F172A',
              border: '1px solid #CBD5E1',
              borderRadius: '5px',
              padding: '5px 9px',
              cursor: 'pointer',
              fontWeight: 600,
            }}
          >
            .GLB İndir
          </button>
        )}

        <label
          style={{
            background: '#F8FAFC',
            color: '#0F172A',
            border: '1px solid #CBD5E1',
            borderRadius: '5px',
            padding: '5px 9px',
            cursor: 'pointer',
            fontWeight: 600,
          }}
        >
          .GLB Yükle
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
          style={{ color: '#475569', padding: '0 6px', fontSize: '11px' }}
          title={pipelineNote || TIER_LABELS[glbTier]}
        >
          {vessel.name} · {glbSha256 ? `SHA256 ${glbSha256.slice(0, 8)}` : TIER_LABELS[glbTier]}
        </span>
      </div>
    </div>
  );
};
