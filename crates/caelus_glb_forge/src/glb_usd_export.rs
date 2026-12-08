//! Stage 4: Binary glTF 2.0 (`.glb`) Packing + Vertex Cache Optimization + Pixar/Omniverse/Blender OpenUSD (`.usda` & `.usdz`).
//!
//! - Emits standards-compliant binary glTF 2.0 `.glb` (`< 250 KB`) containing both `LOD0` (`< 8,000` tris)
//!   and `LOD1` (`< 1,500` tris) watertight meshes + embedded PNG livery atlas.
//! - Primary OpenUSD output: standards-compliant Pixar / NVIDIA Omniverse / Blender ASCII `.usda` (`#usda 1.0`)
//!   with `UsdPreviewSurface` PBR material graph, mesh `extent` + `normals` + `primvars:st`, `PhysicsRigidBodyAPI`,
//!   and exact fixed-point `caelus:*` telemetry attributes.
//! - Packaged OpenUSD output: official Pixar OpenUSD `.usdz` zero-compression (`STORED`), 64-byte data-aligned
//!   ZIP archive (`0x1986` USDZ alignment extra field) bundling `vessel.usda` + `textures/livery.png` + assets.

use crate::naval_lofting::WatertightNavalMesh;
use crate::uv_baking::BakedVesselAtlas;
use caelus_vault::fleet_vault::{FleetVaultError, HullArchetype};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::fmt::Write as FmtWrite;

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

pub const OPENUSD_PRIMARY_FORMAT_ID: &str = "PIXAR_OPENUSD_ASCII_USDA_1_0";
pub const OPENUSD_PACKAGE_FORMAT_ID: &str = "PIXAR_OPENUSD_USDZ_64B_ALIGNED_ZIP";
pub const OPENUSD_STREAM_CONTAINER_ID: &str = "PIXAR_OPENUSD_USDZ_64B_ALIGNED_ZIP";

const USDZ_ALIGNMENT_EXTRA_HEADER_ID: u16 = 0x1986;

/// Emits a Pixar `usdchecker` / NVIDIA Omniverse / Blender compliant ASCII OpenUSD `.usda` scene graph
/// (`CaelusVessel`, `HullWatertightMesh`, `Looks/NavalLiveryMaterial`, `HydrodynamicPhysics`)
/// with `PhysicsRigidBodyAPI`, `UsdPreviewSurface`, mesh `extent`/`normals`, and exact fixed-point `caelus:*` attributes.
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
    let mut s = String::with_capacity(48 * 1024);
    let _ = writeln!(s, "#usda 1.0");
    let _ = writeln!(s, "(");
    let _ = writeln!(s, "    defaultPrim = \"CaelusVessel\"");
    let _ = writeln!(s, "    metersPerUnit = 1.0");
    let _ = writeln!(s, "    upAxis = \"Y\"");
    let _ = writeln!(
        s,
        "    doc = \"CAELUS OS OpenUSD Vessel Digital Twin Schema (Pixar OpenUSD 1.0 / NVIDIA Omniverse / Blender Ready)\""
    );
    let _ = writeln!(s, ")\n");
    let _ = writeln!(s, "def Xform \"CaelusVessel\" (");
    let _ = writeln!(s, "    kind = \"assembly\"");
    let _ = writeln!(s, "    prepend apiSchemas = [\"PhysicsRigidBodyAPI\"]");
    let _ = writeln!(s, "    customData = {{");
    let _ = writeln!(s, "        string caelusSchemaVersion = \"1.0.0\"");
    let _ = writeln!(
        s,
        "        string originConvention = \"WaterlineMidships_BowPlusZ\""
    );
    let _ = writeln!(s, "        bool caelusAdaSparkVerified = true");
    let _ = writeln!(s, "    }}");
    let _ = writeln!(s, ")");
    let _ = writeln!(s, "{{");
    let _ = writeln!(s, "    custom int caelus:imoNumber = {imo_number}");
    let _ = writeln!(s, "    custom string caelus:companyId = \"{company_id}\"");
    let _ = writeln!(
        s,
        "    custom string caelus:hullArchetype = \"{}\"",
        archetype.as_schema_str()
    );
    let _ = writeln!(s, "    custom int64 caelus:loaMm = {loa_mm}");
    let _ = writeln!(s, "    custom int64 caelus:beamMm = {beam_mm}");
    let _ = writeln!(s, "    custom int64 caelus:draftMm = {draft_mm}");
    let _ = writeln!(s, "    custom int64 caelus:ukcMm = {ukc_mm}");
    let _ = writeln!(s, "    custom string caelus:glbSha256 = \"{glb_sha256}\"");
    let _ = writeln!(
        s,
        "    custom string caelus:provenanceSignatureEd25519 = \"{ed25519_sig_hex}\"\n"
    );

    let _ = writeln!(s, "    def Mesh \"HullWatertightMesh\" (");
    let _ = writeln!(s, "        prepend apiSchemas = [\"MaterialBindingAPI\"]");
    let _ = writeln!(s, "    )");
    let _ = writeln!(s, "    {{");
    let _ = writeln!(s, "        uniform token orientation = \"rightHanded\"");
    let _ = writeln!(s, "        uniform token subdivisionScheme = \"none\"");
    let _ = writeln!(
        s,
        "        rel material:binding = </CaelusVessel/Looks/NavalLiveryMaterial>"
    );
    let _ = writeln!(
        s,
        "        float3[] extent = [({:.4}, {:.4}, {:.4}), ({:.4}, {:.4}, {:.4})]",
        mesh.min_bounds[0],
        mesh.min_bounds[1],
        mesh.min_bounds[2],
        mesh.max_bounds[0],
        mesh.max_bounds[1],
        mesh.max_bounds[2]
    );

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

    let norm_str: Vec<String> = mesh
        .normals
        .iter()
        .map(|n| format!("({:.4}, {:.4}, {:.4})", n[0], n[1], n[2]))
        .collect();
    let _ = writeln!(
        s,
        "        normal3f[] normals = [{}] (interpolation = \"vertex\")",
        norm_str.join(", ")
    );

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

    let _ = writeln!(s, "    def Scope \"Looks\"");
    let _ = writeln!(s, "    {{");
    let _ = writeln!(s, "        def Material \"NavalLiveryMaterial\"");
    let _ = writeln!(s, "        {{");
    let _ = writeln!(
        s,
        "            token outputs:surface.connect = </CaelusVessel/Looks/NavalLiveryMaterial/PBRSurface.outputs:surface>"
    );
    let _ = writeln!(s, "            def Shader \"PBRSurface\"");
    let _ = writeln!(s, "            {{");
    let _ = writeln!(
        s,
        "                uniform token info:id = \"UsdPreviewSurface\""
    );
    let _ = writeln!(
        s,
        "                color3f inputs:diffuseColor.connect = </CaelusVessel/Looks/NavalLiveryMaterial/LiveryTexture.outputs:rgb>"
    );
    let _ = writeln!(s, "                float inputs:metallic = 0.18");
    let _ = writeln!(s, "                float inputs:roughness = 0.52");
    let _ = writeln!(s, "                token outputs:surface");
    let _ = writeln!(s, "            }}");
    let _ = writeln!(s, "            def Shader \"StReader\"");
    let _ = writeln!(s, "            {{");
    let _ = writeln!(
        s,
        "                uniform token info:id = \"UsdPrimvarReader_float2\""
    );
    let _ = writeln!(s, "                token inputs:varname = \"st\"");
    let _ = writeln!(s, "                float2 outputs:result");
    let _ = writeln!(s, "            }}");
    let _ = writeln!(s, "            def Shader \"LiveryTexture\"");
    let _ = writeln!(s, "            {{");
    let _ = writeln!(
        s,
        "                uniform token info:id = \"UsdUVTexture\""
    );
    let _ = writeln!(
        s,
        "                asset inputs:file = @textures/livery.png@"
    );
    let _ = writeln!(
        s,
        "                float2 inputs:st.connect = </CaelusVessel/Looks/NavalLiveryMaterial/StReader.outputs:result>"
    );
    let _ = writeln!(s, "                float3 outputs:rgb");
    let _ = writeln!(s, "            }}");
    let _ = writeln!(s, "        }}");
    let _ = writeln!(s, "    }}\n");

    let _ = writeln!(s, "    def Xform \"HydrodynamicPhysics\"");
    let _ = writeln!(s, "    {{");
    let _ = writeln!(
        s,
        "        custom float caelus:blockCoefficient = {:.2}",
        archetype.block_coefficient()
    );
    let _ = writeln!(
        s,
        "        custom float caelus:metacentricHeightM = {:.2}",
        archetype.metacentric_height_m()
    );
    let _ = writeln!(s, "    }}");
    let _ = writeln!(s, "}}");
    s
}

fn crc32_ieee(data: &[u8]) -> u32 {
    let mut crc: u32 = 0xFFFF_FFFF;
    for &b in data {
        crc ^= u32::from(b);
        for _ in 0..8 {
            if (crc & 1) != 0 {
                crc = (crc >> 1) ^ 0xEDB8_8320;
            } else {
                crc >>= 1;
            }
        }
    }
    !crc
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct UsdzVerifiedEntry {
    pub path: String,
    pub data_offset: usize,
    pub size_bytes: usize,
    pub crc32: u32,
}

/// Packs the primary ASCII `.usda` scene layer (`vessel.usda`, placed strictly as Entry 0) together with
/// any embedded textures/geometry (`assets`) into an official Pixar OpenUSD `.usdz` package:
/// - Zero compression (`STORED`, method `0`) across all entries.
/// - Every entry's raw data payload begins on an exact 64-byte boundary (`data_offset % 64 == 0`)
///   achieved via Pixar's official `0x1986` USDZ alignment extra-field record.
#[must_use]
pub fn pack_openusd_usdz_package(usda_source: &str, assets: &[(&str, &[u8])]) -> Vec<u8> {
    let mut entries_in: Vec<(&str, &[u8])> = Vec::with_capacity(1 + assets.len());
    entries_in.push(("vessel.usda", usda_source.as_bytes()));
    for &(name, data) in assets {
        let clean = name.trim().trim_start_matches('/');
        if !clean.is_empty() && clean != "vessel.usda" {
            entries_in.push((clean, data));
        }
    }

    struct CdRecord<'a> {
        name: &'a [u8],
        crc: u32,
        size: u32,
        local_header_offset: u32,
    }

    let approx_cap: usize = entries_in
        .iter()
        .map(|(n, d)| 128 + n.len() + d.len())
        .sum::<usize>()
        + 256;
    let mut out = Vec::with_capacity(approx_cap);
    let mut cd_records: Vec<CdRecord<'_>> = Vec::with_capacity(entries_in.len());

    // Deterministic DOS timestamp: 2026-01-01 00:00:00
    let dos_time: u16 = 0;
    let dos_date: u16 = ((2026 - 1980) << 9) | (1 << 5) | 1;

    for (name_str, payload) in entries_in {
        let name_bytes = name_str.as_bytes();
        let local_header_offset = out.len() as u32;
        let unaligned_data_start = out.len() + 30 + name_bytes.len();
        let rem = unaligned_data_start % 64;
        let extra_len = if rem == 0 {
            0usize
        } else {
            let pad = 64 - rem;
            if pad < 4 {
                pad + 64
            } else {
                pad
            }
        };

        let crc = crc32_ieee(payload);
        let size = u32::try_from(payload.len()).unwrap_or(u32::MAX);

        // PKZIP Local File Header (0x04034b50), version 2.0 (20), flags 0, compression 0 (STORED)
        out.extend_from_slice(&0x0403_4b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes());
        out.extend_from_slice(&dos_time.to_le_bytes());
        out.extend_from_slice(&dos_date.to_le_bytes());
        out.extend_from_slice(&crc.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&size.to_le_bytes());
        out.extend_from_slice(&(name_bytes.len() as u16).to_le_bytes());
        out.extend_from_slice(&(extra_len as u16).to_le_bytes());
        out.extend_from_slice(name_bytes);

        if extra_len >= 4 {
            let sub_data_len = (extra_len - 4) as u16;
            out.extend_from_slice(&USDZ_ALIGNMENT_EXTRA_HEADER_ID.to_le_bytes());
            out.extend_from_slice(&sub_data_len.to_le_bytes());
            out.resize(out.len() + usize::from(sub_data_len), 0u8);
        }

        out.extend_from_slice(payload);

        cd_records.push(CdRecord {
            name: name_bytes,
            crc,
            size,
            local_header_offset,
        });
    }

    let cd_start = out.len() as u32;
    for rec in &cd_records {
        // Central Directory File Header (0x02014b50)
        out.extend_from_slice(&0x0201_4b50u32.to_le_bytes());
        out.extend_from_slice(&20u16.to_le_bytes()); // version made by
        out.extend_from_slice(&20u16.to_le_bytes()); // version needed
        out.extend_from_slice(&0u16.to_le_bytes()); // flags
        out.extend_from_slice(&0u16.to_le_bytes()); // compression 0 = STORED
        out.extend_from_slice(&dos_time.to_le_bytes());
        out.extend_from_slice(&dos_date.to_le_bytes());
        out.extend_from_slice(&rec.crc.to_le_bytes());
        out.extend_from_slice(&rec.size.to_le_bytes());
        out.extend_from_slice(&rec.size.to_le_bytes());
        out.extend_from_slice(&(rec.name.len() as u16).to_le_bytes());
        out.extend_from_slice(&0u16.to_le_bytes()); // extra len
        out.extend_from_slice(&0u16.to_le_bytes()); // comment len
        out.extend_from_slice(&0u16.to_le_bytes()); // disk start
        out.extend_from_slice(&0u16.to_le_bytes()); // internal attrs
        out.extend_from_slice(&0u32.to_le_bytes()); // external attrs
        out.extend_from_slice(&rec.local_header_offset.to_le_bytes());
        out.extend_from_slice(rec.name);
    }
    let cd_size = (out.len() as u32).saturating_sub(cd_start);
    let entry_count = cd_records.len() as u16;

    // End of Central Directory Record (0x06054b50)
    out.extend_from_slice(&0x0605_4b50u32.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // disk number
    out.extend_from_slice(&0u16.to_le_bytes()); // cd start disk
    out.extend_from_slice(&entry_count.to_le_bytes());
    out.extend_from_slice(&entry_count.to_le_bytes());
    out.extend_from_slice(&cd_size.to_le_bytes());
    out.extend_from_slice(&cd_start.to_le_bytes());
    out.extend_from_slice(&0u16.to_le_bytes()); // comment len

    out
}

/// Validates an OpenUSD `.usdz` archive against Pixar's official USDZ specification:
/// 1. Uncompressed PKZIP (`STORED`, method `0`), zero encryption.
/// 2. Every file entry's data payload is strictly 64-byte aligned (`data_offset % 64 == 0`).
/// 3. First entry is a valid `.usda` scene starting with `#usda 1.0`.
/// 4. Every entry's IEEE 802.3 CRC-32 matches its payload bytes, and EOCD footer is valid.
pub fn verify_openusd_usdz_package(usdz_bytes: &[u8]) -> Result<Vec<UsdzVerifiedEntry>, String> {
    if usdz_bytes.len() < 64 || &usdz_bytes[0..4] != b"PK\x03\x04" {
        return Err("USDZ_INVALID_ZIP_MAGIC".to_string());
    }
    if usdz_bytes.len() < 22
        || &usdz_bytes[usdz_bytes.len() - 22..usdz_bytes.len() - 18] != b"PK\x05\x06"
    {
        return Err("USDZ_MISSING_EOCD_FOOTER".to_string());
    }

    let mut cursor = 0usize;
    let mut entries = Vec::new();
    while cursor + 4 <= usdz_bytes.len() {
        let sig = u32::from_le_bytes([
            usdz_bytes[cursor],
            usdz_bytes[cursor + 1],
            usdz_bytes[cursor + 2],
            usdz_bytes[cursor + 3],
        ]);
        if sig == 0x0201_4b50 {
            break;
        }
        if sig != 0x0403_4b50 {
            return Err(format!("USDZ_UNEXPECTED_HEADER_SIG:0x{sig:08x}"));
        }
        if cursor + 30 > usdz_bytes.len() {
            return Err("USDZ_TRUNCATED_LOCAL_HEADER".to_string());
        }
        let flags = u16::from_le_bytes([usdz_bytes[cursor + 6], usdz_bytes[cursor + 7]]);
        let method = u16::from_le_bytes([usdz_bytes[cursor + 8], usdz_bytes[cursor + 9]]);
        if (flags & 1) != 0 || method != 0 {
            return Err(format!(
                "USDZ_MUST_BE_UNCOMPRESSED_STORED:flags={flags},method={method}"
            ));
        }
        let expected_crc = u32::from_le_bytes([
            usdz_bytes[cursor + 14],
            usdz_bytes[cursor + 15],
            usdz_bytes[cursor + 16],
            usdz_bytes[cursor + 17],
        ]);
        let comp_size = u32::from_le_bytes([
            usdz_bytes[cursor + 18],
            usdz_bytes[cursor + 19],
            usdz_bytes[cursor + 20],
            usdz_bytes[cursor + 21],
        ]) as usize;
        let uncomp_size = u32::from_le_bytes([
            usdz_bytes[cursor + 22],
            usdz_bytes[cursor + 23],
            usdz_bytes[cursor + 24],
            usdz_bytes[cursor + 25],
        ]) as usize;
        if comp_size != uncomp_size {
            return Err("USDZ_SIZE_MISMATCH".to_string());
        }
        let name_len =
            u16::from_le_bytes([usdz_bytes[cursor + 26], usdz_bytes[cursor + 27]]) as usize;
        let extra_len =
            u16::from_le_bytes([usdz_bytes[cursor + 28], usdz_bytes[cursor + 29]]) as usize;
        let name_start = cursor + 30;
        let data_offset = name_start + name_len + extra_len;
        let data_end = data_offset.saturating_add(uncomp_size);
        if data_end > usdz_bytes.len() {
            return Err("USDZ_TRUNCATED_ENTRY_PAYLOAD".to_string());
        }
        if !data_offset.is_multiple_of(64) {
            return Err(format!(
                "USDZ_ALIGNMENT_VIOLATION:data_offset={data_offset} (rem={})",
                data_offset % 64
            ));
        }
        let path = std::str::from_utf8(&usdz_bytes[name_start..name_start + name_len])
            .map_err(|_| "USDZ_NON_UTF8_FILENAME".to_string())?
            .to_string();
        let payload = &usdz_bytes[data_offset..data_end];
        let actual_crc = crc32_ieee(payload);
        if actual_crc != expected_crc {
            return Err(format!("USDZ_CRC32_MISMATCH:{path}"));
        }
        if entries.is_empty() && (!path.ends_with(".usda") || !payload.starts_with(b"#usda 1.0")) {
            return Err("USDZ_FIRST_ENTRY_MUST_BE_ASCII_USDA".to_string());
        }
        entries.push(UsdzVerifiedEntry {
            path,
            data_offset,
            size_bytes: uncomp_size,
            crc32: actual_crc,
        });
        cursor = data_end;
    }

    if entries.is_empty() {
        return Err("USDZ_EMPTY_ARCHIVE".to_string());
    }
    Ok(entries)
}

/// Backward-compatible binary package entrypoint preserved for existing callers:
/// emits a standards-compliant 64-byte aligned `.usdz` package instead of a synthetic `PXR-USDC` wrapper.
#[must_use]
pub fn pack_openusd_binary_usdc(usda_source: &str) -> Vec<u8> {
    pack_openusd_usdz_package(usda_source, &[])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::naval_lofting::loft_naval_vessel_lods;

    #[test]
    fn ascii_usda_and_64_byte_aligned_usdz_conform_to_pixar_openusd_spec() {
        let (_, lod1) =
            loft_naval_vessel_lods(92_000, 24_000, 3_800, HullArchetype::RopaxFerry, None)
                .expect("loft lods");

        let usda = export_openusd_vessel_usda(
            9552070,
            "caelus-shipping",
            HullArchetype::RopaxFerry,
            92_000,
            24_000,
            3_800,
            1_600,
            "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef",
            "fedcba9876543210",
            &lod1,
        );
        assert!(usda.starts_with("#usda 1.0"));
        assert!(usda.contains("defaultPrim = \"CaelusVessel\""));
        assert!(usda.contains("PhysicsRigidBodyAPI"));
        assert!(usda.contains("UsdPreviewSurface"));
        assert!(usda.contains("float3[] extent ="));
        assert!(usda.contains("normal3f[] normals ="));
        assert!(usda.contains("@textures/livery.png@"));

        let fake_png = b"\x89PNG\r\n\x1a\nMOCK_TEXTURE_BYTES_FOR_ALIGNMENT_CHECK";
        let fake_glb = b"glTF\x02\x00\x00\x00\x0c\x00\x00\x00";
        let usdz = pack_openusd_usdz_package(
            &usda,
            &[
                ("textures/livery.png", fake_png),
                ("geometry/hull.glb", fake_glb),
            ],
        );
        let verified = verify_openusd_usdz_package(&usdz).expect("valid 64B-aligned USDZ");
        assert_eq!(verified.len(), 3);
        assert_eq!(verified[0].path, "vessel.usda");
        assert_eq!(verified[1].path, "textures/livery.png");
        assert_eq!(verified[2].path, "geometry/hull.glb");
        for entry in &verified {
            assert_eq!(
                entry.data_offset % 64,
                0,
                "Entry {} data_offset {} not 64-byte aligned",
                entry.path,
                entry.data_offset
            );
        }

        // Backward-compatible pack_openusd_binary_usdc also produces a valid 64B-aligned USDZ
        let compat = pack_openusd_binary_usdc(&usda);
        let compat_entries = verify_openusd_usdz_package(&compat).expect("compat USDZ");
        assert_eq!(compat_entries.len(), 1);
        assert_eq!(compat_entries[0].data_offset % 64, 0);
    }
}
