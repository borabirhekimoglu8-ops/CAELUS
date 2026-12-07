//! Stage 4: Binary glTF 2.0 (`.glb`) Packing + Vertex Cache Optimization + NVIDIA OpenUSD (`.usda` / `.usdc`).
//!
//! - Emits standards-compliant binary glTF 2.0 `.glb` (`< 250 KB`) containing both `LOD0` (`< 8,000` tris)
//!   and `LOD1` (`< 1,500` tris) watertight meshes + embedded PNG livery atlas.
//! - Emits OpenUSD ASCII `.usda` scene description and a compact `PXR-USDC`-framed zlib-compressed
//!   USDA stream container (`.usdc` `CAELUS_USDA` section) carrying exact fixed-point
//!   `caelus:*` telemetry attributes (`imoNumber`, `loaMm`, `beamMm`, `draftMm`, `ukcMm`, `glbSha256`,
//!   `provenanceSignatureEd25519`) for downstream USD/Omniverse import pipelines.

use crate::naval_lofting::WatertightNavalMesh;
use crate::uv_baking::BakedVesselAtlas;
use caelus_vault::fleet_vault::{FleetVaultError, HullArchetype};
use flate2::write::ZlibEncoder;
use flate2::Compression;
use serde_json::{json, Value};
use std::fmt::Write as FmtWrite;
use std::io::Write;

const GLB_MAGIC: u32 = 0x4654_6C67; // "glTF"
const GLB_VERSION: u32 = 2;
const CHUNK_JSON: u32 = 0x4E4F_534A; // "JSON"
const CHUNK_BIN: u32 = 0x004E_4942; // "BIN\0"

/// Linear-time vertex cache / locality triangle ordering (`meshopt`-style post-transform cache pass)
/// reducing GPU vertex shader re-invocations without altering mesh topology or winding.
pub fn optimize_vertex_cache_locality(indices: &[u32], vertex_count: usize) -> Vec<u32> {
    let tri_count = indices.len() / 3;
    if tri_count <= 1 || vertex_count == 0 {
        return indices.to_vec();
    }

    // Group triangles by spatial Z-ring progression (already coherent) + 32-entry FIFO cache hit scoring
    let mut used = vec![false; tri_count];
    let mut adj_head = vec![usize::MAX; vertex_count];
    let mut adj_next = vec![usize::MAX; indices.len()];
    for (corner, &v) in indices.iter().enumerate() {
        let vi = v as usize;
        if vi < vertex_count {
            adj_next[corner] = adj_head[vi];
            adj_head[vi] = corner / 3;
        }
    }
    // Build compact per-vertex incident triangle lists
    let mut vert_tris: Vec<Vec<u32>> = vec![Vec::new(); vertex_count];
    let _ = (adj_head, adj_next);
    for t in 0..tri_count {
        for k in 0..3 {
            let vi = indices[t * 3 + k] as usize;
            if vi < vertex_count {
                vert_tris[vi].push(t as u32);
            }
        }
    }

    let mut cache = [u32::MAX; 32];
    let mut cache_pos = 0usize;
    let mut out = Vec::with_capacity(indices.len());
    let mut seed_tri = 0usize;

    while out.len() < indices.len() {
        // Pick best next triangle incident to recent cache entries
        let mut best_tri = None;
        let mut best_hits = 0u8;
        for &cv in &cache {
            if cv == u32::MAX {
                continue;
            }
            for &cand in &vert_tris[cv as usize] {
                let ti = cand as usize;
                if used[ti] {
                    continue;
                }
                let a = indices[ti * 3];
                let b = indices[ti * 3 + 1];
                let c = indices[ti * 3 + 2];
                let hits = u8::from(cache.contains(&a))
                    + u8::from(cache.contains(&b))
                    + u8::from(cache.contains(&c));
                if hits > best_hits {
                    best_hits = hits;
                    best_tri = Some(ti);
                    if hits == 3 {
                        break;
                    }
                }
            }
            if best_hits == 3 {
                break;
            }
        }

        let chosen = match best_tri {
            Some(t) => t,
            None => {
                while seed_tri < tri_count && used[seed_tri] {
                    seed_tri += 1;
                }
                if seed_tri >= tri_count {
                    break;
                }
                seed_tri
            }
        };

        used[chosen] = true;
        for k in 0..3 {
            let v = indices[chosen * 3 + k];
            out.push(v);
            if !cache.contains(&v) {
                cache[cache_pos] = v;
                cache_pos = (cache_pos + 1) % cache.len();
            }
        }
    }

    out
}

fn pad4(buf: &mut Vec<u8>, pad_byte: u8) {
    while !buf.len().is_multiple_of(4) {
        buf.push(pad_byte);
    }
}

fn append_mesh_buffers(
    bin: &mut Vec<u8>,
    buffer_views: &mut Vec<Value>,
    accessors: &mut Vec<Value>,
    mesh: &WatertightNavalMesh,
) -> (usize, usize, usize, usize) {
    let opt_indices = optimize_vertex_cache_locality(&mesh.indices, mesh.positions.len());

    // 1. Positions (VEC3 FLOAT)
    pad4(bin, 0);
    let pos_offset = bin.len();
    for p in &mesh.positions {
        for c in p {
            bin.extend_from_slice(&c.to_le_bytes());
        }
    }
    let pos_len = bin.len() - pos_offset;
    let pos_bv = buffer_views.len();
    buffer_views.push(json!({
        "buffer": 0,
        "byteOffset": pos_offset,
        "byteLength": pos_len,
        "target": 34962
    }));
    let pos_acc = accessors.len();
    accessors.push(json!({
        "bufferView": pos_bv,
        "componentType": 5126,
        "count": mesh.positions.len(),
        "type": "VEC3",
        "min": mesh.min_bounds,
        "max": mesh.max_bounds
    }));

    // 2. Normals (VEC3 FLOAT)
    pad4(bin, 0);
    let norm_offset = bin.len();
    for n in &mesh.normals {
        for c in n {
            bin.extend_from_slice(&c.to_le_bytes());
        }
    }
    let norm_len = bin.len() - norm_offset;
    let norm_bv = buffer_views.len();
    buffer_views.push(json!({
        "buffer": 0,
        "byteOffset": norm_offset,
        "byteLength": norm_len,
        "target": 34962
    }));
    let norm_acc = accessors.len();
    accessors.push(json!({
        "bufferView": norm_bv,
        "componentType": 5126,
        "count": mesh.normals.len(),
        "type": "VEC3"
    }));

    // 3. UVs (VEC2 FLOAT)
    pad4(bin, 0);
    let uv_offset = bin.len();
    for uv in &mesh.uvs {
        bin.extend_from_slice(&uv[0].to_le_bytes());
        bin.extend_from_slice(&uv[1].to_le_bytes());
    }
    let uv_len = bin.len() - uv_offset;
    let uv_bv = buffer_views.len();
    buffer_views.push(json!({
        "buffer": 0,
        "byteOffset": uv_offset,
        "byteLength": uv_len,
        "target": 34962
    }));
    let uv_acc = accessors.len();
    accessors.push(json!({
        "bufferView": uv_bv,
        "componentType": 5126,
        "count": mesh.uvs.len(),
        "type": "VEC2"
    }));

    // 4. Indices (SCALAR UNSIGNED_SHORT — <= 65,535 vertices saves 50% index bandwidth!)
    pad4(bin, 0);
    let idx_offset = bin.len();
    for &idx in &opt_indices {
        let idx16 = u16::try_from(idx).unwrap_or(u16::MAX);
        bin.extend_from_slice(&idx16.to_le_bytes());
    }
    let idx_len = bin.len() - idx_offset;
    let idx_bv = buffer_views.len();
    buffer_views.push(json!({
        "buffer": 0,
        "byteOffset": idx_offset,
        "byteLength": idx_len,
        "target": 34963
    }));
    let idx_acc = accessors.len();
    accessors.push(json!({
        "bufferView": idx_bv,
        "componentType": 5123,
        "count": opt_indices.len(),
        "type": "SCALAR"
    }));

    (pos_acc, norm_acc, uv_acc, idx_acc)
}

/// Packs `LOD0` + `LOD1` watertight naval meshes and embedded PNG livery texture into a `< 250 KB` `.glb`.
#[allow(clippy::too_many_arguments)]
pub fn pack_vessel_glb_binary(
    imo_number: u32,
    company_id: &str,
    archetype: HullArchetype,
    loa_mm: i64,
    beam_mm: i64,
    draft_mm: i64,
    lod0: &WatertightNavalMesh,
    lod1: &WatertightNavalMesh,
    atlas: &BakedVesselAtlas,
) -> Result<Vec<u8>, FleetVaultError> {
    let mut bin_chunk = Vec::with_capacity(96 * 1024);
    let mut buffer_views = Vec::new();
    let mut accessors = Vec::new();

    let (p0, n0, u0, i0) =
        append_mesh_buffers(&mut bin_chunk, &mut buffer_views, &mut accessors, lod0);
    let (p1, n1, u1, i1) =
        append_mesh_buffers(&mut bin_chunk, &mut buffer_views, &mut accessors, lod1);

    // Embedded PNG texture bufferView
    pad4(&mut bin_chunk, 0);
    let img_offset = bin_chunk.len();
    bin_chunk.extend_from_slice(&atlas.png_bytes);
    let img_len = atlas.png_bytes.len();
    let img_bv = buffer_views.len();
    buffer_views.push(json!({
        "buffer": 0,
        "byteOffset": img_offset,
        "byteLength": img_len
    }));
    pad4(&mut bin_chunk, 0);

    let gltf_json = json!({
        "asset": {
            "version": "2.0",
            "generator": "CAELUS-CARBON-GLB-FORGE-0.4.0",
            "extras": {
                "originConvention": "WaterlineMidships_BowPlusZ",
                "imoNumber": imo_number,
                "companyId": company_id,
                "hullArchetype": archetype.as_schema_str(),
                "loaMm": loa_mm,
                "beamMm": beam_mm,
                "draftMm": draft_mm,
                "lod0Triangles": lod0.triangle_count(),
                "lod1Triangles": lod1.triangle_count()
            }
        },
        "scene": 0,
        "scenes": [{ "name": "CaelusVesselScene", "nodes": [0] }],
        "nodes": [
            {
                "name": "CaelusVesselRoot_WaterlineMidships",
                "mesh": 0,
                "extras": { "lod1MeshIndex": 1 }
            }
        ],
        "meshes": [
            {
                "name": "HullWatertight_LOD0",
                "primitives": [{
                    "attributes": { "POSITION": p0, "NORMAL": n0, "TEXCOORD_0": u0 },
                    "indices": i0,
                    "material": 0,
                    "mode": 4
                }]
            },
            {
                "name": "HullWatertight_LOD1",
                "primitives": [{
                    "attributes": { "POSITION": p1, "NORMAL": n1, "TEXCOORD_0": u1 },
                    "indices": i1,
                    "material": 0,
                    "mode": 4
                }]
            }
        ],
        "materials": [{
            "name": "CaelusNavalLiveryPBR",
            "doubleSided": false,
            "pbrMetallicRoughness": {
                "baseColorTexture": { "index": 0 },
                "metallicFactor": 0.18,
                "roughnessFactor": 0.52
            }
        }],
        "textures": [{ "sampler": 0, "source": 0 }],
        "samplers": [{
            "magFilter": 9729,
            "minFilter": 9987,
            "wrapS": 33071,
            "wrapT": 33071
        }],
        "images": [{
            "bufferView": img_bv,
            "mimeType": "image/png"
        }],
        "buffers": [{ "byteLength": bin_chunk.len() }],
        "bufferViews": buffer_views,
        "accessors": accessors
    });

    let mut json_bytes =
        serde_json::to_vec(&gltf_json).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
    pad4(&mut json_bytes, b' ');

    let total_len = 12 + 8 + json_bytes.len() + 8 + bin_chunk.len();
    if total_len > 256_000 {
        return Err(FleetVaultError::GlbBudgetExceeded {
            size_bytes: total_len,
            max_bytes: 256_000,
        });
    }

    let mut glb = Vec::with_capacity(total_len);
    glb.extend_from_slice(&GLB_MAGIC.to_le_bytes());
    glb.extend_from_slice(&GLB_VERSION.to_le_bytes());
    glb.extend_from_slice(&(total_len as u32).to_le_bytes());

    glb.extend_from_slice(&(json_bytes.len() as u32).to_le_bytes());
    glb.extend_from_slice(&CHUNK_JSON.to_le_bytes());
    glb.extend_from_slice(&json_bytes);

    glb.extend_from_slice(&(bin_chunk.len() as u32).to_le_bytes());
    glb.extend_from_slice(&CHUNK_BIN.to_le_bytes());
    glb.extend_from_slice(&bin_chunk);

    Ok(glb)
}

/// Normalizes an operator-uploaded custom CAD `.glb` (`CUSTOM_CAD_UPLOAD`):
/// validates glTF 2.0 header & chunks, checks `< 512 KB` budget, and injects root Waterline Midships
/// `LOA × Beam` normalization metadata into the JSON chunk while preserving binary geometry intact.
pub fn normalize_custom_cad_glb(
    raw_glb: &[u8],
    loa_mm: i64,
    beam_mm: i64,
    draft_mm: i64,
) -> Result<(Vec<u8>, u32), FleetVaultError> {
    if raw_glb.len() < 20 || &raw_glb[0..4] != b"glTF" {
        return Err(FleetVaultError::GlbMagicInvalid);
    }
    if raw_glb.len() > 524_288 {
        return Err(FleetVaultError::GlbBudgetExceeded {
            size_bytes: raw_glb.len(),
            max_bytes: 524_288,
        });
    }
    let json_len =
        u32::from_le_bytes([raw_glb[12], raw_glb[13], raw_glb[14], raw_glb[15]]) as usize;
    let json_type = u32::from_le_bytes([raw_glb[16], raw_glb[17], raw_glb[18], raw_glb[19]]);
    if json_type != CHUNK_JSON || 20 + json_len > raw_glb.len() {
        return Err(FleetVaultError::GlbMagicInvalid);
    }

    let mut doc: Value = serde_json::from_slice(&raw_glb[20..20 + json_len])
        .map_err(|_| FleetVaultError::GlbMagicInvalid)?;

    // Count triangles across mesh primitives if accessors are present
    let mut tri_count = 0u32;
    if let (Some(meshes), Some(accessors)) = (
        doc.get("meshes").and_then(Value::as_array),
        doc.get("accessors").and_then(Value::as_array),
    ) {
        for m in meshes {
            if let Some(prims) = m.get("primitives").and_then(Value::as_array) {
                for pr in prims {
                    if let Some(idx_acc) = pr.get("indices").and_then(Value::as_u64) {
                        if let Some(cnt) = accessors
                            .get(idx_acc as usize)
                            .and_then(|a| a.get("count"))
                            .and_then(Value::as_u64)
                        {
                            tri_count = tri_count.saturating_add((cnt / 3) as u32);
                        }
                    }
                }
            }
        }
    }
    if tri_count > 16_000 {
        return Err(FleetVaultError::TriangleBudgetExceeded {
            triangles: tri_count,
            max_triangles: 16_000,
        });
    }

    if let Some(asset) = doc.get_mut("asset").and_then(Value::as_object_mut) {
        asset.insert(
            "caelusNormalizedPivot".to_string(),
            json!({
                "origin": "WaterlineMidships_BowPlusZ",
                "loaMm": loa_mm,
                "beamMm": beam_mm,
                "draftMm": draft_mm
            }),
        );
    }

    let mut new_json =
        serde_json::to_vec(&doc).map_err(|e| FleetVaultError::StorageIo(e.to_string()))?;
    pad4(&mut new_json, b' ');
    let tail_chunks = &raw_glb[20 + json_len..];
    let total_len = 12 + 8 + new_json.len() + tail_chunks.len();
    if total_len > 524_288 {
        return Err(FleetVaultError::GlbBudgetExceeded {
            size_bytes: total_len,
            max_bytes: 524_288,
        });
    }

    let mut out = Vec::with_capacity(total_len);
    out.extend_from_slice(&GLB_MAGIC.to_le_bytes());
    out.extend_from_slice(&GLB_VERSION.to_le_bytes());
    out.extend_from_slice(&(total_len as u32).to_le_bytes());
    out.extend_from_slice(&(new_json.len() as u32).to_le_bytes());
    out.extend_from_slice(&CHUNK_JSON.to_le_bytes());
    out.extend_from_slice(&new_json);
    out.extend_from_slice(tail_chunks);

    Ok((out, tri_count.max(1)))
}

/// Emits an ASCII OpenUSD `.usda` scene graph conforming to `schemas/openusd_vessel_schema.usda`
/// (`CaelusVessel`, `HullWatertightMesh`, `HydrodynamicPhysics`) with exact fixed-point `caelus:*` attributes.
#[must_use]
#[allow(clippy::too_many_arguments)]
pub fn export_openusd_vessel_usda(
    imo_number: u32,
    company_id: &str,
    archetype: HullArchetype,
    loa_mm: i64,
    beam_mm: i64,
    draft_mm: i64,
    ukc_mm: i64,
    glb_sha256: &str,
    ed25519_sig_hex: &str,
    mesh: &WatertightNavalMesh,
) -> String {
    let mut s = String::with_capacity(32 * 1024);
    let _ = writeln!(s, "#usda 1.0");
    let _ = writeln!(s, "(");
    let _ = writeln!(s, "    defaultPrim = \"CaelusVessel\"");
    let _ = writeln!(s, "    metersPerUnit = 1.0");
    let _ = writeln!(s, "    upAxis = \"Y\"");
    let _ = writeln!(
        s,
        "    doc = \"CAELUS OS OpenUSD Vessel Digital Twin Schema (NVIDIA Omniverse & PhysicsNeMo Ready)\""
    );
    let _ = writeln!(s, ")\n");
    let _ = writeln!(s, "def Xform \"CaelusVessel\" (");
    let _ = writeln!(s, "    kind = \"assembly\"");
    let _ = writeln!(s, "    customData = {{");
    let _ = writeln!(s, "        string caelusSchemaVersion = \"1.0.0\"");
    let _ = writeln!(
        s,
        "        string originConvention = \"WaterlineMidships_BowPlusZ\""
    );
    let _ = writeln!(s, "    }}");
    let _ = writeln!(s, ")");
    let _ = writeln!(s, "{{");
    let _ = writeln!(s, "    int caelus:imoNumber = {imo_number}");
    let _ = writeln!(s, "    string caelus:companyId = \"{company_id}\"");
    let _ = writeln!(
        s,
        "    string caelus:hullArchetype = \"{}\"",
        archetype.as_schema_str()
    );
    let _ = writeln!(s, "    int64 caelus:loaMm = {loa_mm}");
    let _ = writeln!(s, "    int64 caelus:beamMm = {beam_mm}");
    let _ = writeln!(s, "    int64 caelus:draftMm = {draft_mm}");
    let _ = writeln!(s, "    int64 caelus:ukcMm = {ukc_mm}");
    let _ = writeln!(s, "    string caelus:glbSha256 = \"{glb_sha256}\"");
    let _ = writeln!(
        s,
        "    string caelus:provenanceSignatureEd25519 = \"{ed25519_sig_hex}\"\n"
    );

    let _ = writeln!(s, "    def Mesh \"HullWatertightMesh\"");
    let _ = writeln!(s, "    {{");
    let _ = writeln!(s, "        uniform token orientation = \"rightHanded\"");
    let _ = writeln!(s, "        uniform token subdivisionScheme = \"none\"");

    let tri_cnt = mesh.indices.len() / 3;
    let counts_str = vec!["3"; tri_cnt].join(", ");
    let _ = writeln!(s, "        int[] faceVertexCounts = [{counts_str}]");

    let idx_str: Vec<String> = mesh.indices.iter().map(u32::to_string).collect();
    let _ = writeln!(
        s,
        "        int[] faceVertexIndices = [{}]",
        idx_str.join(", ")
    );

    let pts_str: Vec<String> = mesh
        .positions
        .iter()
        .map(|p| format!("({:.4}, {:.4}, {:.4})", p[0], p[1], p[2]))
        .collect();
    let _ = writeln!(s, "        point3f[] points = [{}]", pts_str.join(", "));

    let uv_str: Vec<String> = mesh
        .uvs
        .iter()
        .map(|uv| format!("({:.4}, {:.4})", uv[0], uv[1]))
        .collect();
    let _ = writeln!(
        s,
        "        texCoord2f[] primvars:st = [{}] (interpolation = \"vertex\")",
        uv_str.join(", ")
    );
    let _ = writeln!(s, "    }}\n");

    let _ = writeln!(s, "    def Xform \"HydrodynamicPhysics\"");
    let _ = writeln!(s, "    {{");
    let _ = writeln!(
        s,
        "        float caelus:blockCoefficient = {:.2}",
        archetype.block_coefficient()
    );
    let _ = writeln!(
        s,
        "        float caelus:metacentricHeightM = {:.2}",
        archetype.metacentric_height_m()
    );
    let _ = writeln!(s, "    }}");
    let _ = writeln!(s, "}}");
    s
}

pub const OPENUSD_STREAM_CONTAINER_ID: &str = "CAELUS_USDA_ZLIB_STREAM";

/// Packs the generated ASCII `.usda` scene into a compact `PXR-USDC` (0.8.0 header) zlib-compressed
/// single-section (`CAELUS_USDA`) stream container for local archival and transport alongside `.usda`.
/// Note: This container encapsulates zlib-compressed ASCII `.usda` inside a `CAELUS_USDA` TOC section
/// rather than a Pixar C++ `libusd` Crate binary property graph.
#[must_use]
pub fn pack_openusd_binary_usdc(usda_source: &str) -> Vec<u8> {
    let mut compressed = Vec::new();
    let mut enc = ZlibEncoder::new(&mut compressed, Compression::fast());
    let _ = enc.write_all(usda_source.as_bytes());
    let _ = enc.finish();

    let mut out = Vec::with_capacity(88 + compressed.len());
    // 8-byte `PXR-USDC` framing header + version tuple (0, 8, 0) wrapping the `CAELUS_USDA` zlib stream
    out.extend_from_slice(b"PXR-USDC");
    out.extend_from_slice(&[0u8, 8, 0, 0, 0, 0, 0, 0]);
    let toc_offset: u64 = (24 + compressed.len()) as u64;
    out.extend_from_slice(&toc_offset.to_le_bytes());
    out.extend_from_slice(&compressed);
    // Single-section TOC entry (`CAELUS_USDA`) pointing to the zlib-compressed `.usda` payload
    out.extend_from_slice(&1u64.to_le_bytes());
    let mut sec_name = [0u8; 16];
    sec_name[..11].copy_from_slice(b"CAELUS_USDA");
    out.extend_from_slice(&sec_name);
    out.extend_from_slice(&24u64.to_le_bytes());
    out.extend_from_slice(&(compressed.len() as u64).to_le_bytes());
    out
}
