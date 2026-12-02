# CAELUS OS — `.GLB` Vessel Asset & Physical Sea Pipeline Specification

## Compression & Budgets
- Geometry: `meshopt` (`EXT_meshopt_compression`)
- Textures: `KTX2` (`KHR_texture_basisu` — UASTC for normal/metallic-roughness, ETC1S for albedo)
- Max triangles per full-LOD hull: `25,000` (Ro-Pax / HSC), `15,000` (Standard Cargo/Tanker)
- Max texture resolution: `1024x1024` per vessel atlas
- LOD Tiers:
  - Tier 0 (< 2.5 NM): Full `.GLB` mesh + modular superstructure + draft/Plimsoll marks + Contact AO
  - Tier 1 (2.5 - 12 NM): Simplified hull silhouette (instanced)
  - Tier 2 (> 12 NM): Crisp directional vector icon (single texture atlas)

## Physical Waterline & Lighting
- Vertical seating: `y_offset = -vessel.draft_m` relative to local sea plane.
- IBL: Local pre-baked 1-2 MB Aegean/Mediterranean daylight HDRI/KTX2 cubemap.
- Night mode (4D UTC): Strict COLREGs nav lights (Port Red #B91C1C, Starboard Green #047857, Masthead White #FFFFFF), zero bloom.
