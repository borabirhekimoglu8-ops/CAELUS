import { afterEach, describe, expect, it } from 'vitest';
import { createSimClock } from '../../src/core/provenance';
import {
  CanvasHeuristicSegmentationProvider,
  clearGlbVault,
  deleteGlb,
  encodeRgbaToPngBytes,
  exportGlbDownload,
  extractVesselSilhouette,
  getGlb,
  GLTF_BINARY_MAGIC,
  GLTF_BINARY_VERSION,
  listGlbEntries,
  NavalGlbVerificationError,
  registerNavalSegmentationProvider,
  saveGlb,
  synthesizeVesselGlbFromPhoto,
  verifyNavalGlbBinary,
  type INavalSegmentationProvider,
  type NavalHullClass,
  type RawRgbaImage,
} from '../../src/naval';
import { createConfiguredWebIO } from '../../src/three/glbVault';

/**
 * Generates a realistic deterministic side-profile RGBA vessel photograph:
 * - Sky gradient (top rows)
 * - Multi-deck white superstructure with dark panoramic forward bridge glass band
 * - Navy-blue hull freeboard with raked bow stem on the right (+X)
 * - High-contrast bright white mid-hull operator lettering ("HELLENIC SEAWAYS" strokes)
 * - Aegean sea below waterline (`y >= 74`)
 */
function buildSyntheticSideVesselPhoto(): RawRgbaImage {
  const width = 160;
  const height = 96;
  const rgba = new Uint8Array(width * height * 4);

  const waterlineRow = 73;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;

      // Default sky or sea background
      if (y > waterlineRow) {
        // Aegean sea blue-teal
        rgba[idx] = 20;
        rgba[idx + 1] = 84;
        rgba[idx + 2] = 132;
        rgba[idx + 3] = 255;
        continue;
      } else {
        // Clear sky light azure
        rgba[idx] = 188;
        rgba[idx + 1] = 216;
        rgba[idx + 2] = 242;
        rgba[idx + 3] = 255;
      }

      // Vessel longitudinal bounds with raked bow on right (x=14..146)
      const hullBottom = waterlineRow;
      const hullTop = 53;
      const bowOverhang = Math.round(((hullBottom - y) / Math.max(1, hullBottom - hullTop)) * 12);
      const xStern = 14;
      const xBowHull = 132 + Math.max(0, Math.min(14, bowOverhang));

      // Lower hull paint (navy blue)
      if (y >= hullTop && y <= hullBottom && x >= xStern && x <= xBowHull) {
        rgba[idx] = 22;
        rgba[idx + 1] = 52;
        rgba[idx + 2] = 104;
        rgba[idx + 3] = 255;

        // Simulated bright white hull livery lettering in mid-hull rows
        if (y >= 60 && y <= 65 && x >= 44 && x <= 104 && x % 3 !== 0) {
          rgba[idx] = 250;
          rgba[idx + 1] = 250;
          rgba[idx + 2] = 252;
        }
        continue;
      }

      // Upper white superstructure + elevated bridge (rows 28..52)
      const sNorm = (x - xStern) / 120;
      const tierTop =
        sNorm >= 0.64 && sNorm <= 0.8
          ? 27 // Elevated wheelhouse / radar deck
          : sNorm >= 0.12 && sNorm <= 0.86
            ? 34 // Passenger saloon deck
            : 999;

      if (y >= tierTop && y < hullTop && x >= 22 && x <= 124) {
        // Dark panoramic bridge glass band near y=30..33 at forward bridge
        if (sNorm >= 0.66 && sNorm <= 0.8 && y >= 30 && y <= 33) {
          rgba[idx] = 18;
          rgba[idx + 1] = 32;
          rgba[idx + 2] = 48;
        } else {
          rgba[idx] = 240;
          rgba[idx + 1] = 244;
          rgba[idx + 2] = 248;
        }
        rgba[idx + 3] = 255;
      }
    }
  }

  return { width, height, rgba };
}

describe('CARBON VISIONARY — Offline Automatic Photo-to-.glb (glTF 2.0) Vessel Synthesis & IndexedDB Vault', () => {
  const clock = createSimClock('2026-07-15T14:30:00.000Z');

  afterEach(async () => {
    registerNavalSegmentationProvider(new CanvasHeuristicSegmentationProvider());
    await clearGlbVault();
  });

  it('1. Stage 1 Silhouette Extractor separates sky/sea, extracts 32-pt profile & bow rake, and suppresses hull livery text', async () => {
    const rawPhoto = buildSyntheticSideVesselPhoto();

    const withRawLivery = await extractVesselSilhouette(rawPhoto, { cleanHullLivery: false });
    const withCleanLivery = await extractVesselSilhouette(rawPhoto, { cleanHullLivery: true });

    expect(withCleanLivery.superstructureProfile).toHaveLength(32);
    expect(withCleanLivery.waterlinePx).toBeGreaterThanOrEqual(70);
    expect(withCleanLivery.waterlinePx).toBeLessThanOrEqual(76);
    expect(withCleanLivery.bowRakeAngleDeg).toBeGreaterThan(15);
    expect(withCleanLivery.bridgePositionRatio).toBeGreaterThan(0.5);
    expect(withCleanLivery.bridgePositionRatio).toBeLessThan(0.88);
    expect(withCleanLivery.dominantHullColorHex).toMatch(/^#[0-9a-f]{6}$/);
    expect(withCleanLivery.dominantSuperstructureColorHex).toMatch(/^#[0-9a-f]{6}$/);

    // Verify cleanHullLivery suppressed bright white lettering pixels in the lower hull strip
    const countBrightPixelsInLowerHull = (img: RawRgbaImage): number => {
      let bright = 0;
      const yStart = Math.floor(img.height * 0.68);
      for (let y = yStart; y < img.height; y++) {
        for (let x = 0; x < img.width; x++) {
          const i = (y * img.width + x) * 4;
          if (img.rgba[i] > 220 && img.rgba[i + 1] > 220 && img.rgba[i + 2] > 220) {
            bright++;
          }
        }
      }
      return bright;
    };

    expect(countBrightPixelsInLowerHull(withRawLivery.cleanedSideCrop)).toBeGreaterThan(80);
    expect(countBrightPixelsInLowerHull(withCleanLivery.cleanedSideCrop)).toBe(0);
  });

  it('2. Synthesizes real binary glTF 2.0 (.glb) across HSC_CATAMARAN, RO_PAX, and MONOHULL_FERRY with 0x46546C67 magic, LOD2 < 1500 tris, and 0.00 m IMO error', async () => {
    const rawPhoto = buildSyntheticSideVesselPhoto();
    // Also verify PNG binary input decoding offline
    const pngInputBytes = encodeRgbaToPngBytes(rawPhoto);

    const cases: ReadonlyArray<{
      imo: string;
      name: string;
      vesselClass: NavalHullClass;
      loa: number;
      beam: number;
      draft: number;
      expectedRamp: boolean;
    }> = [
      {
        imo: '8607933',
        name: 'HSC AEGEAN CAT',
        vesselClass: 'HSC_CATAMARAN',
        loa: 38.8,
        beam: 9.4,
        draft: 2.05,
        expectedRamp: false,
      },
      {
        imo: '9123457',
        name: 'MV SAMOS STAR ROPAX',
        vesselClass: 'RO_PAX',
        loa: 114.0,
        beam: 18.6,
        draft: 4.65,
        expectedRamp: true,
      },
      {
        imo: '9234563',
        name: 'MV CHIOS EXPRESS',
        vesselClass: 'MONOHULL_FERRY',
        loa: 52.5,
        beam: 11.2,
        draft: 2.85,
        expectedRamp: false,
      },
    ];

    const webIo = await createConfiguredWebIO();

    for (const tc of cases) {
      const env = await synthesizeVesselGlbFromPhoto({
        imo: tc.imo,
        vesselName: tc.name,
        vesselClass: tc.vesselClass,
        loaMeters: tc.loa,
        beamMeters: tc.beam,
        draftMeters: tc.draft,
        photo: pngInputBytes,
        cleanHullLivery: true,
        clock,
      });

      expect(env.origin).toBe('COMPUTED_DETERMINISTIC');
      expect(env.status).toBe('FRESH');

      const { glbBuffer, verification } = env.value;
      const dv = new DataView(glbBuffer);

      // Binary glTF 2.0 header invariants
      expect(dv.getUint32(0, true)).toBe(GLTF_BINARY_MAGIC); // 0x46546C67 ('glTF')
      expect(dv.getUint32(4, true)).toBe(GLTF_BINARY_VERSION); // version 2
      expect(dv.getUint32(8, true)).toBe(glbBuffer.byteLength);

      expect(verification.valid).toBe(true);
      expect(verification.vertexCount).toBeGreaterThan(200);
      expect(verification.lod0Triangles).toBeGreaterThan(verification.lod2Triangles);
      expect(verification.lod2Triangles).toBeGreaterThan(50);
      expect(verification.lod2Triangles).toBeLessThan(1500);

      // Exact IMO dimensional lock (0.00 m error, waterline y = 0)
      expect(verification.measuredLoaMeters).toBe(Number(tc.loa.toFixed(2)));
      expect(verification.measuredBeamMeters).toBe(Number(tc.beam.toFixed(2)));
      expect(verification.measuredDraftMeters).toBe(Number(tc.draft.toFixed(2)));
      expect(verification.dimensionalErrorMeters).toBe(0);
      expect(verification.waterlineY).toBe(0);

      // EXT_caelus_naval provenance metadata
      expect(verification.extCaelusNaval.imo).toBe(tc.imo);
      expect(verification.extCaelusNaval.hasRoRoRamp).toBe(tc.expectedRamp);
      expect(verification.extCaelusNaval.generatedAtIso).toBe('2026-07-15T14:30:00.000Z');
      expect(verification.extCaelusNaval.sourcePhotoSha256).toMatch(/^[0-9a-f]{64}$/);

      // Parse binary GLB via Khronos @gltf-transform/core WebIO to confirm standard compliance + embedded PNG texture
      const doc = await webIo.readBinary(new Uint8Array(glbBuffer));
      const root = doc.getRoot();
      expect(root.listMeshes().length).toBeGreaterThanOrEqual(2);
      expect(root.listTextures().length).toBe(1);
      expect(root.listTextures()[0].getMimeType()).toBe('image/png');
    }
  });

  it('3. Fail-Closed GLB Verifier rejects corrupted magic bytes, and GlbVaultStore + INavalSegmentationProvider roundtrip cleanly', async () => {
    const rawPhoto = buildSyntheticSideVesselPhoto();

    // Custom local ONNX-compatible segmentation provider hook
    const customProvider: INavalSegmentationProvider = {
      providerId: 'mock-local-onnx-daemon-test',
      async segmentVesselMask(img) {
        return new CanvasHeuristicSegmentationProvider().segmentVesselMask(img);
      },
    };
    registerNavalSegmentationProvider(customProvider);

    const synth = await synthesizeVesselGlbFromPhoto({
      imo: '8607933',
      vesselName: 'VAULT TWIN',
      vesselClass: 'HSC_CATAMARAN',
      loaMeters: 38.8,
      beamMeters: 9.4,
      draftMeters: 2.05,
      photo: rawPhoto,
      clock,
    });
    expect(synth.value.silhouette.segmentationProviderId).toBe('mock-local-onnx-daemon-test');

    // Corrupt magic bytes -> fail-closed throw
    const badBuf = synth.value.glbBuffer.slice(0);
    new DataView(badBuf).setUint32(0, 0xdeadbeef, true);
    expect(() => verifyNavalGlbBinary(badBuf)).toThrowError(NavalGlbVerificationError);

    // Save -> Get -> List -> Export Download -> Delete in caelus_glb_vault_v1
    const savedMeta = await saveGlb({
      imo: '8607933',
      glbData: synth.value.glbBuffer,
      clock,
    });
    expect(savedMeta.origin).toBe('USER_VAULT');
    expect(savedMeta.value.byteLength).toBe(synth.value.glbBuffer.byteLength);

    const loaded = await getGlb('8607933');
    expect(loaded).not.toBeNull();
    expect(loaded!.verification.glbSha256).toBe(synth.value.verification.glbSha256);

    const all = await listGlbEntries();
    expect(all).toHaveLength(1);
    expect(all[0].value.imo).toBe('8607933');

    const dl = await exportGlbDownload('8607933');
    expect(dl.filename).toBe('IMO_8607933.glb');
    expect(dl.blob.type).toBe('model/gltf-binary');
    expect(dl.byteLength).toBe(synth.value.glbBuffer.byteLength);

    const deleted = await deleteGlb('8607933');
    expect(deleted).toBe(true);
    expect(await getGlb('8607933')).toBeNull();
  });
});
