import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'meshoptimizer';
import { loadImoVesselGlbFromVault, saveImoVesselGlbToVault } from '../three/glbVault';
import { isValidImoCheckDigit } from '../contracts/vessel';
import { MAX_GLB_BYTES_LIMIT } from '../contracts/glb';

export interface LoadedVaultVesselModel {
  imo: string;
  byteLength: number;
  scene: THREE.Group;
  measuredBounds: THREE.Box3;
}

/**
 * Yerel `IMO_<no>.glb` kasasından (`< 3 MB` bütçe doğrulamalı) gerçek 3B gemi modelini yükler.
 * Kasada model yoksa `null` döner (asla prosedürel blok gemi üretmez).
 */
export async function loadValidatedGlbSceneForImo(
  imo: string
): Promise<LoadedVaultVesselModel | null> {
  if (!isValidImoCheckDigit(imo)) return null;
  const bytes = await loadImoVesselGlbFromVault(imo);
  if (!bytes || bytes.byteLength === 0 || bytes.byteLength > MAX_GLB_BYTES_LIMIT) {
    return null;
  }

  return parseGlbBinaryToThreeGroup(imo, bytes);
}

export function parseGlbBinaryToThreeGroup(
  imo: string,
  bytes: Uint8Array
): Promise<LoadedVaultVesselModel> {
  if (bytes.byteLength > MAX_GLB_BYTES_LIMIT) {
    return Promise.reject(
      new Error(`IMO_${imo}.glb boyutu (${bytes.byteLength} bayt) 3 MB bütçesini aşıyor.`)
    );
  }

  const loader = new GLTFLoader();
  loader.setMeshoptDecoder(MeshoptDecoder as any);
  const copyBuffer = bytes.slice().buffer;

  return new Promise((resolve, reject) => {
    loader.parse(
      copyBuffer,
      '',
      (gltf) => {
        const bounds = new THREE.Box3().setFromObject(gltf.scene);
        resolve({
          imo,
          byteLength: bytes.byteLength,
          scene: gltf.scene,
          measuredBounds: bounds,
        });
      },
      (err) => reject(err)
    );
  });
}

export async function storeValidatedGlbInVault(
  imo: string,
  bytes: Uint8Array
): Promise<void> {
  if (!isValidImoCheckDigit(imo)) {
    throw new Error(`Geçersiz IMO numarası: ${imo}`);
  }
  if (bytes.byteLength > MAX_GLB_BYTES_LIMIT) {
    throw new Error(`3 MB tavanı aşıldı (${bytes.byteLength} bayt).`);
  }
  await saveImoVesselGlbToVault(imo, bytes);
}
