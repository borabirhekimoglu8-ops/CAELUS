import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import {
  classifyFreshnessState,
  IpcFrameGuard,
  validateAssistantSpatialIntent,
  validatePortHierarchyNode,
  validateVesselState4D,
  vesselClassIdFromHullCategory,
  vesselClassKeyFromId,
} from '../src/contracts/ipcArrowContract';
import {
  clampDpr,
  computeHorizonDistanceNm,
  createSafeSilhouetteFallbackGroup,
  disposeObject3DRecursive,
  InstancedHullPool,
  maxTriangleBudgetForClass,
  OnDemandRenderController,
  seatVesselAtWaterline,
  selectVesselLodTier,
  Timeline4DBuffer,
  WDDM_VRAM_BUDGET_MIB,
} from '../src/three/neonGlbManager';
import {
  createKelvinWakeRibbon,
  createPhysicalSeaSurface,
  DESIGN_SEA_DEEP_HEX,
  DESIGN_SEA_SHALLOW_HEX,
} from '../src/three/physicalSeaShader';
import {
  CinematicCameraController,
  computePhysicalSolarAngle,
  computeSeaStateAttitude,
  createColregsNavigationLights,
  createDaylightShadowRig,
  createOrthographicCadCamera,
  createSilhouetteOutlineOverlay,
} from '../src/three/vesselMotionAndLights';
import {
  buildParametricPort3D,
  clampStructureToDemAndSeabed,
  createRestrictedZoneVolume3D,
} from '../src/three/portInfrastructure3D';
import {
  filterPortHierarchyByZoom,
  getOrBuildStaticLayer,
  semanticLabelTierForZoom,
  SpatialLabelCuller,
} from '../src/map/spatialLabelAndHierarchy';
import {
  buildEphemeralCorridorBufferGeoJson,
  evaluateNaturalLanguageSpatialQuery,
} from '../src/assistant/spatialIntentEngine';
import { computeMaritimeSeaRoute } from '../src/routing/maritimeSeaRouter';
import { VERIFIED_MARITIME_PORTS } from '../src/data/portsRegistry';

const REPO_ROOT = path.resolve(__dirname, '..');

describe('CAELUS NEON — 3D/4D Core, .GLB Meshopt+KTX2 Pipeline, Physical Sea, 3D Ports & Contracts', () => {
  it('1. Attached NEON spec packs & strict zero-external-network CSP exist and align with design tokens', () => {
    const tokens = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'design', 'design_tokens.json'), 'utf8')
    );
    expect(tokens.vram_budget_mib).toBe(371);
    expect(tokens.dpr_cap).toBe(2.0);
    expect(tokens.palette.sea_shallow).toBe(DESIGN_SEA_SHALLOW_HEX);
    expect(tokens.palette.sea_deep).toBe(DESIGN_SEA_DEEP_HEX);
    expect(tokens.typography.drop_shadows).toBe('none');

    expect(fs.existsSync(path.join(REPO_ROOT, 'specs', 'glb_pipeline_spec.md'))).toBe(true);
    expect(fs.existsSync(path.join(REPO_ROOT, 'contracts', 'ipc_arrow_contract.json'))).toBe(true);
    expect(fs.existsSync(path.join(REPO_ROOT, 'mcp', 'mcp_config.json'))).toBe(true);
    const vscodeExt = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, '.vscode', 'extensions.json'), 'utf8')
    );
    expect(vscodeExt.recommendations).toEqual(
      expect.arrayContaining([
        'dbaeumer.vscode-eslint',
        'esbenp.prettier-vscode',
        'slevesque.shader',
        'cesium.gltf-vscode',
        'redhat.vscode-yaml',
      ])
    );

    const indexHtml = fs.readFileSync(path.join(REPO_ROOT, 'index.html'), 'utf8');
    expect(indexHtml).toContain('http-equiv="Content-Security-Policy"');
    expect(indexHtml).toContain("default-src 'self'");
    expect(indexHtml).toContain("font-src 'self'");
    expect(indexHtml).not.toMatch(/fonts\.googleapis\.com|cdn\.|unpkg\.com|jsdelivr/i);
  });

  it('2. Offline .GLB fleet (Meshopt + KTX2/BasisU), Aegean IBL (.hdr), Icon Atlas & Latin+Turkish fonts pass budgets', () => {
    const manifestPath = path.join(REPO_ROOT, 'public', 'assets', 'models', 'manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    expect(manifest.assets.length).toBeGreaterThanOrEqual(6);

    for (const asset of manifest.assets) {
      const fullPath = path.join(REPO_ROOT, 'public', asset.file.replace(/^\//, ''));
      const buf = fs.readFileSync(fullPath);
      expect(buf.subarray(0, 4).toString('ascii')).toBe('glTF');
      const headerAscii = buf.subarray(0, Math.min(buf.length, 8192)).toString('latin1');
      expect(headerAscii).toContain('EXT_meshopt_compression');
      expect(headerAscii).toContain('KHR_texture_basisu');
      expect(asset.lod0Triangles).toBeGreaterThan(500);
      expect(asset.lod0Triangles).toBeLessThanOrEqual(maxTriangleBudgetForClass(asset.classKey));
      expect(asset.lod1Triangles).toBeGreaterThan(100);
      expect(asset.waterlineY).toBe(0);
      expect(asset.bytes).toBeLessThan(3 * 1024 * 1024);
    }

    // Offline Basis transcoder
    expect(fs.existsSync(path.join(REPO_ROOT, 'public', 'libs', 'basis', 'basis_transcoder.js'))).toBe(true);
    expect(fs.existsSync(path.join(REPO_ROOT, 'public', 'libs', 'basis', 'basis_transcoder.wasm'))).toBe(true);

    // Offline pre-baked Aegean IBL (1-2 MB spec)
    const iblPath = path.join(REPO_ROOT, 'public', 'assets', 'ibl', 'aegean_daylight.hdr');
    const iblStat = fs.statSync(iblPath);
    expect(iblStat.size).toBeGreaterThan(900_000);
    expect(iblStat.size).toBeLessThan(2_200_000);
    expect(fs.readFileSync(iblPath).subarray(0, 10).toString('ascii')).toBe('#?RADIANCE');

    // Single Vector Icon Texture Atlas
    const atlasJson = JSON.parse(
      fs.readFileSync(path.join(REPO_ROOT, 'public', 'assets', 'atlas', 'maritime_icons_atlas.json'), 'utf8')
    );
    expect(atlasJson.width).toBe(512);
    expect(Object.keys(atlasJson.icons).length).toBe(16);
    expect(fs.existsSync(path.join(REPO_ROOT, 'public', 'assets', 'atlas', 'maritime_icons_atlas.png'))).toBe(true);

    // Local subsetted fonts (Latin + Turkish)
    for (const f of [
      'caelus-sans-regular.woff',
      'caelus-sans-bold.woff',
      'caelus-mono-regular.woff',
      'caelus-mono-bold.woff',
    ]) {
      const fp = path.join(REPO_ROOT, 'public', 'fonts', f);
      expect(fs.existsSync(fp)).toBe(true);
      expect(fs.statSync(fp).size).toBeGreaterThan(10_000);
    }
  });

  it('3. IPC Arrow Contract enforces deny_unknown_fields and IpcFrameGuard retains last valid frame on error', () => {
    const validVessel = {
      caelus_uid: '00112233445566778899aabbccddeeff',
      imo: 8607933,
      mmsi: 271002345,
      vessel_class_id: 0,
      valid_time_ms: 1784102400000,
      system_time_ms: 1784102410000,
      h3_res9: 617700169958293503n,
      lat: 38.42,
      lon: 26.85,
      sog_kn: 18.5,
      cog_deg: 268.0,
      heading_deg: 270.0,
      draft_m: 4.8,
      nav_status_id: 0,
      sanction_risk_tier: 0,
      freshness_state: 0,
      glb_asset_hash: '01bf506c4a355127acc0a6ac5a9b7ab2',
    };
    expect(validateVesselState4D(validVessel).ok).toBe(true);
    // Reject unknown field (deny_unknown_fields: true)
    expect(validateVesselState4D({ ...validVessel, sneaky_extra: 1 }).ok).toBe(false);

    const guard = new IpcFrameGuard(validateVesselState4D);
    const r1 = guard.ingestBatch([validVessel], 1000);
    expect(r1.accepted).toBe(true);
    expect(r1.frame.length).toBe(1);

    // Malformed batch must be rejected while preserving previous valid frame
    const r2 = guard.ingestBatch([{ ...validVessel, lat: 999 }], 2000);
    expect(r2.accepted).toBe(false);
    expect(r2.frame.length).toBe(1);
    expect(r2.frame[0].imo).toBe(8607933);
    expect(r2.rejectedCount).toBe(1);

    // Port hierarchy node & freshness coding
    const portNode = validatePortHierarchyNode({
      caelus_uid: '00112233445566778899aabbccddeeff',
      parent_uid: null,
      node_type: 'PORT_AUTHORITY',
      un_locode: 'TRIZM',
      canonical_name: 'İzmir Alsancak Port Authority',
      h3_res9: 617700169958293503n,
      max_draft_m: 12.5,
      dem_elevation_m: 2.6,
    });
    expect(portNode.ok).toBe(true);
    expect(classifyFreshnessState(1000, 2000, false)).toBe(0);
    expect(classifyFreshnessState(1000, 900_000, false)).toBe(1);
    expect(classifyFreshnessState(1000, 2000, true)).toBe(2);
    expect(vesselClassKeyFromId(vesselClassIdFromHullCategory('hsc_catamaran'))).toBe('hsc_catamaran');
    // Every hull category of the app keeps its class; anything else is unknown, never a guess.
    for (const [hull, key] of [
      ['monohull_ropax', 'ropax'], ['catamaran_hsc', 'hsc_catamaran'], ['bulk_carrier', 'cargo_general'],
      ['product_tanker', 'tanker'], ['lng_carrier', 'tanker'], ['container_ulcv', 'container'],
      ['offshore_tug', 'offshore_tug'], ['ropax', 'ropax'], ['yacht', 'unknown'], ['', 'unknown'],
    ] as const) {
      expect(vesselClassKeyFromId(vesselClassIdFromHullCategory(hull)), hull).toBe(key);
    }
    expect(vesselClassKeyFromId(vesselClassIdFromHullCategory(undefined))).toBe('unknown');
    expect(vesselClassKeyFromId(99)).toBe('unknown');
  });

  it('4. 3-Tier LOD, DPR cap, Horizon Culling, Zero-Allocation SLERP, Instancing, Fallback Silhouette & Disposal work deterministically', () => {
    expect(WDDM_VRAM_BUDGET_MIB).toBe(371);
    expect(clampDpr(3.0)).toBe(2.0);
    expect(clampDpr(1.5)).toBe(1.5);
    expect(selectVesselLodTier(1.2)).toBe(0);
    expect(selectVesselLodTier(6.5)).toBe(1);
    expect(selectVesselLodTier(18.0)).toBe(2);
    expect(computeHorizonDistanceNm(100, 25)).toBeCloseTo(28.92, 1);

    // Zero-allocation SLERP timeline interpolation across north heading wrap (355° -> 5°)
    const buf = new Timeline4DBuffer(16);
    buf.loadRoutePath(
      [
        [26.0, 38.0],
        [25.99, 38.1],
        [26.01, 38.2],
      ],
      1_700_000_000_000,
      3_600_000,
      20,
      5.2
    );
    const pMid = buf.sampleAtProgress(0.5);
    expect(pMid.lat).toBeCloseTo(38.1, 3);
    expect(pMid.headingDeg).toBeGreaterThanOrEqual(0);
    expect(pMid.headingDeg).toBeLessThan(360);

    // Safe fallback silhouette (never cube) + true waterline seating (y_offset = -draft)
    const fb = createSafeSilhouetteFallbackGroup('ropax', 140, 22, 5.6);
    expect(fb.userData.isFallbackSilhouette).toBe(true);
    seatVesselAtWaterline(fb, 140, 5.6);
    const box = new THREE.Box3().setFromObject(fb);
    expect(box.min.y).toBeCloseTo(-5.6, 1);

    // Instanced Tier 1 hull pool + explicit GPU disposal
    const pool = new InstancedHullPool(16);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute([0, 0, 0, 1, 0, 0, 0, 1, 0], 3));
    const mat = new THREE.MeshStandardMaterial();
    pool.registerClassPrototype('ropax', geo, mat);
    const updated = pool.updateClassInstances('ropax', [
      { position: [0, 0, 0], quaternion: new THREE.Quaternion(), scale: 1 },
      { position: [100, 0, 50], quaternion: new THREE.Quaternion(), scale: 1 },
    ]);
    expect(updated).toBe(2);
    expect(pool.disposeAll()).toBeGreaterThanOrEqual(2);
    expect(disposeObject3DRecursive(fb)).toBeGreaterThan(0);

    // On-demand render throttling
    const ctrl = new OnDemandRenderController(500);
    ctrl.markDirty(1000);
    expect(ctrl.shouldRender(1200)).toBe(true);
    expect(ctrl.shouldRender(1700)).toBe(true); // transitions to idle
    expect(ctrl.isIdle()).toBe(true);
    expect(ctrl.shouldRender(1800)).toBe(false);
  });

  it('5. Physical Sea, Kelvin Wake, 4D UTC Solar Angle, COLREGs Lights, DEM-Clamped 3D Ports & CAD Camera', () => {
    const middayUtc = Date.UTC(2026, 6, 15, 10, 0, 0);
    const nightUtc = Date.UTC(2026, 6, 15, 22, 30, 0);
    const daySolar = computePhysicalSolarAngle(middayUtc, 38.42, 26.85);
    const nightSolar = computePhysicalSolarAngle(nightUtc, 38.42, 26.85);
    expect(daySolar.elevationDeg).toBeGreaterThan(45);
    expect(daySolar.isColregsNight).toBe(false);
    expect(nightSolar.elevationDeg).toBeLessThan(0);
    expect(nightSolar.isColregsNight).toBe(true);

    const sea = createPhysicalSeaSurface({
      sizeMeters: 1200,
      meanDepthMeters: 18,
      sunDirection: daySolar.sunDirection,
      windSpeedKnots: 16,
    });
    sea.update(1.5, nightSolar.sunDirection, nightSolar.nightFactor, 18);
    expect(sea.material.uniforms.uNightFactor.value).toBeCloseTo(nightSolar.nightFactor, 2);
    sea.dispose();

    const wake = createKelvinWakeRibbon(145, 23);
    wake.update(2.0, 20, 0);
    expect(wake.group.visible).toBe(true);
    wake.update(2.0, 0, 0);
    expect(wake.group.visible).toBe(false);
    wake.dispose();

    const motion = computeSeaStateAttitude({
      timeSec: 12.3,
      windSpeedKnots: 22,
      waveDirectionDeg: 270,
      vesselHeadingDeg: 0,
      loaMeters: 120,
      beamMeters: 20,
    });
    expect(Math.abs(motion.rollRad)).toBeLessThan(0.08);

    const nav = createColregsNavigationLights(145, 23, 24);
    nav.setNightActive(true);
    expect(nav.group.visible).toBe(true);
    expect(nav.group.children.length).toBe(5); // Port, Stbd, Fwd Masthead, Aft Masthead (>=50m), Stern
    nav.dispose();

    const rig = createDaylightShadowRig(120);
    expect(rig.cascadeCount).toBe(2);
    const tmpScene = new THREE.Scene();
    rig.updateForSolarState(daySolar, tmpScene, 120);
    expect(tmpScene.fog).toBeInstanceOf(THREE.Fog);
    rig.dispose();

    const clamp = clampStructureToDemAndSeabed(2.6, 12.0);
    expect(clamp.deckTopY).toBe(2.6);
    expect(clamp.foundationBottomY).toBeLessThan(-12.0); // Zero floating structures

    const port3d = buildParametricPort3D({
      portName: 'İzmir',
      berthNumber: 'B-04',
      quayLengthMeters: 180,
      quayWidthMeters: 30,
      demElevationMeters: 2.6,
      seabedDepthMeters: 12,
      vesselLoaMeters: 145,
      vesselBeamMeters: 23,
      vesselDraftMeters: 5.6,
      isMoored: true,
      hasRoRoRamp: true,
    });
    expect(port3d.instancedFurnitureCount).toBeGreaterThanOrEqual(17);
    expect(port3d.furnitureDrawCalls).toBe(1);
    expect(port3d.mooringLineCount).toBe(4);
    port3d.dispose();

    const vol = createRestrictedZoneVolume3D({
      id: 'TSS_01',
      label: 'TSS',
      polygonLocalXZ: [
        [-40, -20],
        [40, -20],
        [40, -50],
        [-40, -50],
      ],
      heightMeters: 15,
      severity: 'critical',
    });
    expect(vol.group.children.length).toBe(3);
    vol.dispose();

    const outline = createSilhouetteOutlineOverlay(createSafeSilhouetteFallbackGroup('tanker', 150, 24, 8));
    expect(outline.children.length).toBeGreaterThan(0);

    const camCtrl = new CinematicCameraController();
    const ortho = createOrthographicCadCamera(16 / 9, 140);
    expect(ortho.isOrthographicCamera).toBe(true);
    const pCam = new THREE.PerspectiveCamera(40, 16 / 9, 1, 2000);
    pCam.position.set(0, 50, 100);
    const tgt = new THREE.Vector3();
    camCtrl.setTransitionGoal(new THREE.Vector3(20, 30, 40), new THREE.Vector3(0, 5, 0));
    expect(camCtrl.step(pCam, tgt, 0.05)).toBe(true);
  });

  it('6. Collision-Free Labels with Leader Lines, Semantic Zoom Tiers & Spatial Intent Engine (Items 13, 15, 16, 52, 56–61)', () => {
    const fc1 = getOrBuildStaticLayer('unit-test-static', () => ({ type: 'FeatureCollection', features: [] }));
    const fc2 = getOrBuildStaticLayer('unit-test-static', () => ({ type: 'FeatureCollection', features: [] }));
    expect(fc1).toBe(fc2);

    expect(semanticLabelTierForZoom(3.0)).toBe('COUNTRY');
    expect(semanticLabelTierForZoom(6.0)).toBe('PORT_AUTHORITY');
    expect(semanticLabelTierForZoom(9.5)).toBe('COASTAL_FACILITY');
    expect(semanticLabelTierForZoom(13.0)).toBe('BERTH_PIER');

    const nodes = [
      validatePortHierarchyNode({
        caelus_uid: '00112233445566778899aabbccddeeff',
        parent_uid: null,
        node_type: 'COUNTRY',
        un_locode: 'TR',
        canonical_name: 'Türkiye',
        h3_res9: 1n,
        max_draft_m: 20,
        dem_elevation_m: 2,
      }).data!,
      validatePortHierarchyNode({
        caelus_uid: '11112233445566778899aabbccddeeff',
        parent_uid: '00112233445566778899aabbccddeeff',
        node_type: 'BERTH_PIER',
        un_locode: 'TRIZM-B4',
        canonical_name: 'Rıhtım B-04',
        h3_res9: 2n,
        max_draft_m: 12,
        dem_elevation_m: 2.6,
      }).data!,
    ];
    expect(filterPortHierarchyByZoom(nodes, 3.0).map((n) => n.node_type)).toEqual(['COUNTRY']);
    expect(filterPortHierarchyByZoom(nodes, 13.0).map((n) => n.node_type)).toEqual(['BERTH_PIER']);

    const culler = new SpatialLabelCuller(96, 6);
    const placed = culler.placeLabels(
      [
        { id: 'v1', text: 'Vessel A', anchorX: 400, anchorY: 300, widthPx: 140, heightPx: 26, priority: 100 },
        { id: 'v2', text: 'Vessel B', anchorX: 405, anchorY: 302, widthPx: 140, heightPx: 26, priority: 90 },
      ],
      1280,
      720
    );
    expect(placed.length).toBe(2);
    expect(placed.some((p) => p.hasLeaderLine && p.leaderPathSvg !== null)).toBe(true);

    // Spatial Intent Engine (NL 4D Scrub, Ephemeral Layer, CPA Vector, Crisis Triage, Briefing)
    const origin = VERIFIED_MARITIME_PORTS[0];
    const dest = VERIFIED_MARITIME_PORTS[1];
    const route = computeMaritimeSeaRoute(origin, dest);
    const ctxLock = {
      locked: true,
      corridorCode: `${origin.unlocode}-${dest.unlocode}`,
      vesselImo: '8607933',
      vesselName: 'TEST VESSEL',
      viewport: null,
      activeUtcMs: Date.UTC(2026, 6, 15, 10, 0, 0),
      voyageProgress: 0.25,
    };

    const scrub = evaluateNaturalLanguageSpatialQuery({ query: '%75 noktasına sar', route, vessel: null, contextLock: ctxLock });
    expect(scrub.intent.action_type).toBe('SCRUB_4D');
    expect(scrub.nextVoyageProgress).toBe(0.75);
    expect(validateAssistantSpatialIntent({
      ...scrub.intent,
      cited_node_uids: [...scrub.intent.cited_node_uids],
      unsat_core_rule_ids: [...scrub.intent.unsat_core_rule_ids],
    }).ok).toBe(true);

    const eph = evaluateNaturalLanguageSpatialQuery({ query: 'geçici emniyet koridoru göster', route, vessel: null, contextLock: ctxLock });
    expect(eph.intent.action_type).toBe('EPHEMERAL_LAYER');
    expect(eph.ephemeralLayer?.geojson.features.length).toBe(1);
    expect(buildEphemeralCorridorBufferGeoJson(route).features.length).toBe(1);

    const cpa = evaluateNaturalLanguageSpatialQuery({ query: 'CPA vektörleri göster', route, vessel: null, contextLock: ctxLock });
    expect(cpa.intent.action_type).toBe('CPA_VECTOR');
    expect(cpa.activateCpaVectors).toBe(true);

    const crisis = evaluateNaturalLanguageSpatialQuery({ query: 'kriz modu aç', route, vessel: null, contextLock: ctxLock });
    expect(crisis.intent.action_type).toBe('CRISIS_TRIAGE');
    expect(crisis.toggleCrisisMode).toBe(true);

    const brief = evaluateNaturalLanguageSpatialQuery({ query: 'brifing PNG indir', route, vessel: null, contextLock: ctxLock });
    expect(brief.intent.action_type).toBe('BRIEFING');
    expect(brief.triggerBriefingExport).toBe(true);
    expect(brief.evidence.executedSqlQuery).toContain('vessel_state_4d');
    expect(brief.evidence.executedGraphQuery).toContain('PortAuthority');
    expect(brief.evidence.ruleTree.length).toBeGreaterThanOrEqual(3);
  });

  it('7. Fail-Closed Design System & Shader Cleanup Gate: zero box-shadow, purple gradient, neon glow, or legacy shaders', () => {
    // Removed legacy shader/template files must stay deleted (Item 25)
    for (const deadFile of [
      'src/studio3d/OceanShaderToggle.ts',
      'src/studio3d/StudioScene.ts',
      'src/map/MapLibreEngine.ts',
      'src/map/DeckOverlay.ts',
      'src/map/WindWaveParticles.ts',
    ]) {
      expect(fs.existsSync(path.join(REPO_ROOT, deadFile))).toBe(false);
    }

    const walkTsx = (dir: string, out: string[] = []): string[] => {
      for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, ent.name);
        if (ent.isDirectory()) walkTsx(p, out);
        else if (/\.(tsx|css)$/.test(ent.name)) out.push(p);
      }
      return out;
    };

    const uiFiles = walkTsx(path.join(REPO_ROOT, 'src'));
    for (const f of uiFiles) {
      const text = fs.readFileSync(f, 'utf8');
      expect(text, `Drop shadow in ${f}`).not.toMatch(/boxShadow:\s*['"`](?!none\b)/i);
      expect(text, `CSS box-shadow in ${f}`).not.toMatch(/box-shadow:\s+(?!none\b)/i);
      expect(text, `Purple/violet AI gradient in ${f}`).not.toMatch(/(#7c3aed|#8b5cf6|#a855f7|#9333ea|UnrealBloomPass|cyberpunk)/i);
      expect(text, `Legacy dark-only panel in ${f}`).not.toMatch(/(#030A0E|#07131C|rgba\(\s*7\s*,\s*19\s*,\s*28)/i);
    }
  });
});
