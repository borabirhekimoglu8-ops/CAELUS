import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import {
  singleWebGLContext,
  type WebGLLeaseHandle,
} from '../core/webgl/SingleWebGLContext';
import { sharedWebGLRenderer } from '../three/sharedWebGLRenderer';
import { attachWebGLContextLossGuard, type ContextLossGuardHandle } from '../core/webgl/ContextLossGuard';
import { gpuBudgetGuard } from '../core/webgl/GpuBudgetGuard';
import { buildStudioEnvironmentMode, type StudioEnvironmentBuild } from './OceanShaderToggle';
import { parseGlbBinaryToThreeGroup } from './GlbVaultLoader';
import { applyCrossSectionPlaneToHull, computeVesselCrossSection } from './VesselCrossSection';
import type { CrossSectionPlaneSpec, Seakeeping6DofOutput } from '../contracts/physics';
import { apply6DofWaveMotionToHull } from './Seakeeping6DofMsi';

export interface StudioSceneOptions {
  container: HTMLElement;
  imo: string;
  glbBytes: Uint8Array;
  loaMeters: number;
  beamMeters: number;
  draftMeters: number;
  airDraftMeters: number;
  oceanMode?: boolean;
}

export interface ManagedStudioScene {
  setOceanMode: (ocean: boolean) => void;
  setCrossSection: (spec: CrossSectionPlaneSpec) => void;
  setSeakeepingWaveOutput: (wave: Seakeeping6DofOutput | null) => void;
  getDrawCalls: () => number;
  destroy: () => void;
}

/**
 * Tekil WebGL Bütçeli (`SingleWebGLContext`) 360° Dijital İkiz Stüdyo Sahnesi:
 * Mat koyu lacivert-gri mühendislik zemini, okyanus yüzeyi geçişi, 6-DOF dalga hareketi
 * ve 3B X-Ray kesit düzlemini `< 120 drawCalls` bütçesiyle yönetir.
 */
export async function createStudio3DScene(
  opts: StudioSceneOptions
): Promise<ManagedStudioScene> {
  let renderer: THREE.WebGLRenderer | null = null;
  let pmremGen: THREE.PMREMGenerator | null = null;
  let controls: OrbitControls | null = null;
  let lossGuard: ContextLossGuardHandle | null = null;
  let animFrame = 0;

  const lease: WebGLLeaseHandle = singleWebGLContext.handover('studio-3d-scene', () => {
    cancelAnimationFrame(animFrame);
    lossGuard?.detach();
    controls?.dispose();
    pmremGen?.dispose();
    sharedWebGLRenderer.release('studio-3d-scene');
    renderer = null;
  });

  const width = Math.max(320, opts.container.clientWidth);
  const height = Math.max(240, opts.container.clientHeight);

  renderer = sharedWebGLRenderer.acquire(opts.container, 'studio-3d-scene');
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
  renderer.setSize(width, height);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = opts.oceanMode ? 0.86 : 1.12;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#000000');

  const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 2500);
  const dist = Math.max(28, opts.loaMeters * 1.45);
  camera.position.set(dist * 0.85, dist * 0.36, dist * 0.85);

  controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.492;

  pmremGen = new THREE.PMREMGenerator(renderer);
  pmremGen.compileEquirectangularShader();

  let envBuild: StudioEnvironmentBuild = buildStudioEnvironmentMode({
    scene,
    pmremGen,
    loaMeters: opts.loaMeters,
    oceanMode: Boolean(opts.oceanMode),
  });
  scene.add(envBuild.envGroup);

  const hullGroup = new THREE.Group();
  scene.add(hullGroup);

  const sectionOverlayGroup = new THREE.Group();
  scene.add(sectionOverlayGroup);

  const loaded = await parseGlbBinaryToThreeGroup(opts.imo, opts.glbBytes);
  hullGroup.add(loaded.scene);

  lossGuard = attachWebGLContextLossGuard(renderer.domElement, {
    ownerId: 'studio-3d-scene',
    maxRecoveryTimeoutMs: 2000,
    onRestoreScene: () => {
      if (renderer) {
        renderer.render(scene, camera);
      }
    },
  });

  let activeSeakeeping: Seakeeping6DofOutput | null = null;
  const tStart = performance.now();

  const loop = (nowMs: number) => {
    animFrame = requestAnimationFrame(loop);
    const elapsedSec = (nowMs - tStart) / 1000;
    envBuild.tick(1 / 60);
    if (activeSeakeeping) {
      apply6DofWaveMotionToHull(hullGroup, activeSeakeeping, elapsedSec);
    }
    controls?.update();
    if (renderer) {
      renderer.render(scene, camera);
      gpuBudgetGuard.recordFrame({
        fps: 60,
        drawCalls: renderer.info.render.calls,
      });
    }
  };
  animFrame = requestAnimationFrame(loop);

  return {
    setOceanMode: (ocean: boolean) => {
      if (!pmremGen || !renderer) return;
      scene.remove(envBuild.envGroup);
      envBuild = buildStudioEnvironmentMode({
        scene,
        pmremGen,
        loaMeters: opts.loaMeters,
        oceanMode: ocean,
      });
      renderer.toneMappingExposure = ocean ? 0.86 : 1.12;
      scene.add(envBuild.envGroup);
    },
    setCrossSection: (spec: CrossSectionPlaneSpec) => {
      const tel = computeVesselCrossSection(spec, {
        loaMeters: opts.loaMeters,
        beamMeters: opts.beamMeters,
        airDraftMeters: opts.airDraftMeters,
        draftMeters: opts.draftMeters,
      });
      applyCrossSectionPlaneToHull(hullGroup, renderer, tel);
      sectionOverlayGroup.clear();
      if (tel.sectionFrameGroup) {
        sectionOverlayGroup.add(tel.sectionFrameGroup);
      }
    },
    setSeakeepingWaveOutput: (wave: Seakeeping6DofOutput | null) => {
      activeSeakeeping = wave;
    },
    getDrawCalls: () => renderer?.info.render.calls ?? 0,
    destroy: () => {
      lease.release();
    },
  };
}
