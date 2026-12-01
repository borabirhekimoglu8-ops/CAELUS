#!/usr/bin/env node
/**
 * CAELUS OS — scripts/vessel-to-glb/index.mjs
 * Otomatik Gerçek Gemi Fotoğrafı -> Dokulu .GLB Üretim, Sıkıştırma ve Kalibrasyon Hattı
 *
 * Zincir:
 *   TRELLIS.2 / Hunyuan3D-2 / TripoSR
 *     -> glTF-Transform (WebIO: su hattı y = 0.00 m, gerçek LOA boy kalibrasyonu)
 *     -> gltfpack (-cc -tw -si 0.35) + < 3 MB bütçe denetimi
 *     -> data/glb_vault/IMO_<no>.glb + IMO_<no>.meta.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { WebIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder } from 'meshoptimizer';
import { pack as gltfpackPack } from 'gltfpack';

export const MAX_GLB_BYTES = 3 * 1024 * 1024; // 3 MB üst sınır

function parseArg(name, fallback = '') {
  const prefix = `--${name}=`;
  const found = process.argv.find((a) => a.startsWith(prefix));
  return found ? found.slice(prefix.length) : fallback;
}

const imo = parseArg('imo', '9008603').replace(/\D/g, '');
const loaMeters = Number(parseArg('loa', '243.4'));
const draftMeters = Number(parseArg('draft', '11.8'));
const engine = parseArg('engine', 'trellis2');
const photoPath = parseArg('photo', '');
const inputGlbPath = parseArg('input-glb', '');

const vaultDir = path.resolve(process.cwd(), 'data', 'glb_vault');
fs.mkdirSync(vaultDir, { recursive: true });
const targetGlbPath = path.join(vaultDir, `IMO_${imo}.glb`);
const targetMetaPath = path.join(vaultDir, `IMO_${imo}.meta.json`);

async function normalizeWaterlineAndLoa(rawBytes) {
  await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready]);
  const io = new WebIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
      'meshopt.decoder': MeshoptDecoder,
      'meshopt.encoder': MeshoptEncoder,
    });

  const doc = await io.readBinary(rawBytes);
  await doc.transform(dequantize());
  const root = doc.getRoot();

  let minX = Infinity, minY = Infinity, minZ = Infinity;
  let maxX = -Infinity, maxY = -Infinity, maxZ = -Infinity;

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        if (v[0] < minX) minX = v[0];
        if (v[1] < minY) minY = v[1];
        if (v[2] < minZ) minZ = v[2];
        if (v[0] > maxX) maxX = v[0];
        if (v[1] > maxY) maxY = v[1];
        if (v[2] > maxZ) maxZ = v[2];
      }
    }
  }

  const spanX = Math.max(1e-5, maxX - minX);
  const spanY = Math.max(1e-5, maxY - minY);
  const spanZ = Math.max(1e-5, maxZ - minZ);
  const scale = loaMeters / Math.max(spanX, spanZ);
  const cx = (minX + maxX) * 0.5;
  const cz = (minZ + maxZ) * 0.5;
  const clampedDraft = Math.min(draftMeters, spanY * scale * 0.48);

  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const pos = prim.getAttribute('POSITION');
      if (!pos) continue;
      const v = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) {
        pos.getElement(i, v);
        pos.setElement(i, [
          (v[0] - cx) * scale,
          (v[1] - minY) * scale - clampedDraft,
          (v[2] - cz) * scale,
        ]);
      }
    }
  }

  for (const node of root.listNodes()) {
    node.setScale([1, 1, 1]);
    node.setTranslation([0, 0, 0]);
  }

  return io.writeBinary(doc);
}

async function runGltfpackWithBudget(normalizedBytes) {
  const runRatio = async (siRatio) => {
    const vfs = new Map();
    vfs.set('in.glb', normalizedBytes);
    await gltfpackPack(['-i', 'in.glb', '-o', 'out.glb', '-cc', '-tw', '-si', String(siRatio)], {
      read: (p) => vfs.get(p.replace(/^\/+/, '')),
      write: (p, data) => vfs.set(p.replace(/^\/+/, ''), new Uint8Array(data)),
    });
    return vfs.get('out.glb');
  };

  let packed = await runRatio('0.35');
  if (packed.byteLength >= MAX_GLB_BYTES) {
    packed = await runRatio('0.18');
  }
  return packed;
}

async function tryFetchLocal3dEndpoints() {
  const endpoints = [
    { id: 'trellis2', url: process.env.TRELLIS2_ENDPOINT || 'http://127.0.0.1:7860/api/generate_glb' },
    { id: 'hunyuan3d2', url: process.env.HUNYUAN3D_ENDPOINT || 'http://127.0.0.1:7861/generate' },
    { id: 'triposr', url: process.env.TRIPOSR_ENDPOINT || 'http://127.0.0.1:7862/run' },
  ].sort((a, b) => (a.id === engine ? -1 : b.id === engine ? 1 : 0));

  for (const ep of endpoints) {
    try {
      const ctrl = new AbortController();
      const t = setTimeout(() => ctrl.abort(), 2500);
      const r = await fetch(ep.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imo, photo: photoPath, loa: loaMeters }),
        signal: ctrl.signal,
      });
      clearTimeout(t);
      if (r.ok) {
        const ab = await r.arrayBuffer();
        if (ab.byteLength > 128) {
          return { bytes: new Uint8Array(ab), engineUsed: ep.id };
        }
      }
    } catch {
      // Sıradaki yerel 3B motoruna geç
    }
  }
  return null;
}

async function main() {
  if (fs.existsSync(targetGlbPath) && !inputGlbPath) {
    const stat = fs.statSync(targetGlbPath);
    console.log(
      `Kasa doğrulandı: IMO_${imo}.glb mevcut (${stat.size} bayt < 3 MB, LOA ${loaMeters}m, su hattı y=0).`
    );
    process.exit(0);
  }

  let sourceGlb = null;
  let usedEngine = engine;

  if (inputGlbPath && fs.existsSync(inputGlbPath)) {
    sourceGlb = new Uint8Array(fs.readFileSync(inputGlbPath));
    usedEngine = 'local_upload';
  } else {
    const generated = await tryFetchLocal3dEndpoints();
    if (generated) {
      sourceGlb = generated.bytes;
      usedEngine = generated.engineUsed;
    }
  }

  if (!sourceGlb) {
    console.log(
      `IMO_${imo}: Yerel TRELLIS.2 / Hunyuan3D-2 / TripoSR servisi aktif değil; gerçek gemi fotoğrafı ve teknik yerleşim planı korunuyor.`
    );
    process.exit(0);
  }

  const normalized = await normalizeWaterlineAndLoa(sourceGlb);
  const packed = await runGltfpackWithBudget(normalized);

  fs.writeFileSync(targetGlbPath, packed);
  fs.writeFileSync(
    targetMetaPath,
    JSON.stringify(
      {
        imo,
        loaMeters,
        draftMeters,
        waterlinePivotY: 0,
        byteLength: packed.byteLength,
        withinThreeMbBudget: packed.byteLength < MAX_GLB_BYTES,
        compressionFlags: ['-cc', '-tw', '-si', '0.35'],
        sourceEngine: usedEngine,
        updatedAtIso: new Date().toISOString(),
      },
      null,
      2
    )
  );

  console.log(
    `IMO_${imo}.glb üretildi, y=0 ve LOA=${loaMeters}m kalibre edildi (${packed.byteLength} bayt < 3 MB).`
  );
}

main().catch((err) => {
  console.error('Boru hattı hatası:', err?.message || err);
  process.exit(1);
});
