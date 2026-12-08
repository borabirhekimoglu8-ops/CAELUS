//! Empty-Start Fleet & Photo-to-GLB/OpenUSD Daemon Endpoints (`127.0.0.1:8787/api/fleet/*`).
//!
//! Exposes:
//! - `GET /api/fleet/companies` & `POST /api/fleet/companies`
//! - `POST /api/fleet/forge-glb` (`multipart/form-data` photo + JSON dimensions OR JSON request)
//! - `GET /api/fleet/vessels` & `POST /api/fleet/vessels`
//! - `GET /api/fleet/models/{asset}` (`{IMO}.glb` or `{IMO}.usda`)

use crate::AppState;
use axum::{
    body::Bytes,
    extract::{Path as AxumPath, State},
    http::{header, HeaderMap, HeaderValue, StatusCode},
    response::{IntoResponse, Response},
    Json,
};
use caelus_glb_forge::glb_usd_export::{
    pack_openusd_usdz_package, OPENUSD_PRIMARY_FORMAT_ID, OPENUSD_STREAM_CONTAINER_ID,
};
use caelus_glb_forge::hardware_dispatch::detect_hardware_capabilities;
use caelus_glb_forge::silhouette_matting::HomographyQuad;
use caelus_glb_forge::{forge_vessel_glb_and_usd, ForgeVesselRequest};
use caelus_hybrid_db::spark_rapids_lakehouse::{
    read_corridor_summary_parquet, LakehouseExecutionBackend,
};
use caelus_spark_gate::{is_native_ada_spark_linked, spark_verify_imo};
use caelus_vault::fleet_vault::{CompanyProfile, GlbSourceMode, HullArchetype, VesselFleetRecord};
use caelus_vault::verified_sha256;
use serde::Deserialize;
use serde_json::json;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::Arc;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CreateCompanyInput {
    pub company_id: String,
    pub legal_name: String,
    pub short_code: Option<String>,
    pub brand_color_hex: String,
    pub accent_color_hex: Option<String>,
    pub home_port_un_locode: String,
    pub logo_asset_sha256: Option<String>,
    pub agency_license_no: Option<String>,
    pub created_at_iso: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ForgeGlbJsonBody {
    pub imo_number: u32,
    pub company_id: Option<String>,
    pub hull_archetype: String,
    pub loa_mm: i64,
    pub beam_mm: i64,
    pub draft_mm: i64,
    pub ukc_mm: Option<i64>,
    pub flip_bow_z: Option<bool>,
    pub brand_color_hex: Option<String>,
    pub accent_color_hex: Option<String>,
    pub export_open_usd: Option<bool>,
    pub homography_quad: Option<HomographyQuad>,
    pub photo_hex: Option<String>,
    pub custom_cad_glb_hex: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RegisterVesselInput {
    pub vessel_id: Option<String>,
    pub company_id: String,
    pub vessel_name: String,
    pub imo_number: u32,
    pub mmsi: Option<u32>,
    pub flag_iso3166: Option<String>,
    pub class_society: Option<String>,
    pub hull_archetype: String,
    pub loa_mm: i64,
    pub beam_mm: i64,
    pub draft_mm: i64,
    pub service_speed_ckn: u32,
    pub pax_capacity: u32,
    pub car_capacity: u32,
    pub commercial_secret: Option<bool>,
    pub flip_bow_z: Option<bool>,
    pub export_open_usd: Option<bool>,
    pub photo_hex: Option<String>,
    pub custom_cad_glb_hex: Option<String>,
}

fn json_err(status: StatusCode, code: impl Into<String>) -> Response {
    (status, Json(json!({ "error": code.into() }))).into_response()
}

fn base64_encode(bytes: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(bytes.len().div_ceil(3) * 4);
    for chunk in bytes.chunks(3) {
        let b0 = chunk[0];
        let b1 = chunk.get(1).copied().unwrap_or(0);
        let b2 = chunk.get(2).copied().unwrap_or(0);
        let n = (u32::from(b0) << 16) | (u32::from(b1) << 8) | u32::from(b2);
        out.push(TABLE[((n >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((n >> 12) & 0x3F) as usize] as char);
        out.push(if chunk.len() > 1 {
            TABLE[((n >> 6) & 0x3F) as usize] as char
        } else {
            '='
        });
        out.push(if chunk.len() > 2 {
            TABLE[(n & 0x3F) as usize] as char
        } else {
            '='
        });
    }
    out
}

fn find_subslice(haystack: &[u8], needle: &[u8]) -> Option<usize> {
    if needle.is_empty() || haystack.len() < needle.len() {
        return None;
    }
    haystack.windows(needle.len()).position(|w| w == needle)
}

/// Zero-dependency RFC 7578 `multipart/form-data` extractor for `photo` binary part + `metadata`/`dimensions` JSON part.
fn parse_multipart_forge_payload(
    content_type: &str,
    raw_body: &[u8],
) -> Result<(Option<Vec<u8>>, ForgeGlbJsonBody), String> {
    let boundary = content_type
        .split(';')
        .map(str::trim)
        .find_map(|p| p.strip_prefix("boundary="))
        .map(|b| b.trim_matches('"'))
        .ok_or_else(|| "MULTIPART_MISSING_BOUNDARY".to_string())?;
    let delim = format!("--{boundary}").into_bytes();

    let mut photo_part: Option<Vec<u8>> = None;
    let mut json_part: Option<ForgeGlbJsonBody> = None;

    let mut cursor = 0usize;
    while let Some(rel_start) = find_subslice(&raw_body[cursor..], &delim) {
        let part_start = cursor + rel_start + delim.len();
        if part_start + 2 > raw_body.len() {
            break;
        }
        if &raw_body[part_start..part_start + 2] == b"--" {
            break;
        }
        let body_after_crlf = if raw_body[part_start..].starts_with(b"\r\n") {
            part_start + 2
        } else {
            part_start
        };
        let Some(hdr_end_rel) = find_subslice(&raw_body[body_after_crlf..], b"\r\n\r\n") else {
            break;
        };
        let hdr_bytes = &raw_body[body_after_crlf..body_after_crlf + hdr_end_rel];
        let hdr_text = String::from_utf8_lossy(hdr_bytes);
        let content_start = body_after_crlf + hdr_end_rel + 4;
        let Some(next_delim_rel) = find_subslice(&raw_body[content_start..], &delim) else {
            break;
        };
        let mut content_end = content_start + next_delim_rel;
        if content_end >= 2 && &raw_body[content_end - 2..content_end] == b"\r\n" {
            content_end -= 2;
        }
        let slice = &raw_body[content_start..content_end];
        let hdr_lower = hdr_text.to_ascii_lowercase();
        if hdr_lower.contains("name=\"metadata\"") || hdr_lower.contains("name=\"dimensions\"") {
            let parsed: ForgeGlbJsonBody =
                serde_json::from_slice(slice).map_err(|e| format!("MULTIPART_JSON_ERR:{e}"))?;
            json_part = Some(parsed);
        } else if hdr_lower.contains("name=\"photo\"") || hdr_lower.contains("image/") {
            photo_part = Some(slice.to_vec());
        }
        cursor = content_start + next_delim_rel;
    }

    let meta = json_part.ok_or_else(|| "MULTIPART_MISSING_DIMENSIONS_JSON".to_string())?;
    Ok((photo_part, meta))
}

pub async fn list_companies_handler(State(state): State<Arc<AppState>>) -> Response {
    let Ok(vault) = state.fleet_vault.lock() else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "FLEET_VAULT_LOCK_ERR");
    };
    match vault.list_companies() {
        Ok(companies) => (
            StatusCode::OK,
            Json(json!({
                "count": companies.len(),
                "companies": companies
            })),
        )
            .into_response(),
        Err(e) => json_err(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
    }
}

pub async fn create_company_handler(
    State(state): State<Arc<AppState>>,
    Json(input): Json<CreateCompanyInput>,
) -> Response {
    let now_iso = input
        .created_at_iso
        .unwrap_or_else(|| chrono::Utc::now().to_rfc3339());
    let profile = CompanyProfile {
        company_id: input.company_id,
        legal_name: input.legal_name,
        short_code: input.short_code,
        brand_color_hex: input.brand_color_hex,
        accent_color_hex: input.accent_color_hex,
        home_port_un_locode: input.home_port_un_locode,
        logo_asset_sha256: input.logo_asset_sha256,
        agency_license_no: input.agency_license_no,
        created_at_iso: now_iso,
    };
    let res = {
        let Ok(vault) = state.fleet_vault.lock() else {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, "FLEET_VAULT_LOCK_ERR");
        };
        vault.upsert_company(profile)
    };
    match res {
        Ok(saved) => {
            let _ = state.events_tx.send(
                json!({
                    "type": "FLEET_COMPANY_UPSERTED",
                    "companyId": saved.company_id,
                })
                .to_string(),
            );
            (StatusCode::CREATED, Json(json!(saved))).into_response()
        }
        Err(e) => json_err(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
    }
}

pub async fn forge_glb_handler(
    State(state): State<Arc<AppState>>,
    headers: HeaderMap,
    body: Bytes,
) -> Response {
    let ct = headers
        .get(header::CONTENT_TYPE)
        .and_then(|v| v.to_str().ok())
        .unwrap_or("application/json");

    let (multipart_photo, meta) = if ct.to_ascii_lowercase().starts_with("multipart/form-data") {
        match parse_multipart_forge_payload(ct, &body) {
            Ok(pair) => pair,
            Err(e) => return json_err(StatusCode::BAD_REQUEST, e),
        }
    } else {
        match serde_json::from_slice::<ForgeGlbJsonBody>(&body) {
            Ok(m) => (None, m),
            Err(e) => return json_err(StatusCode::BAD_REQUEST, format!("FORGE_JSON_ERR:{e}")),
        }
    };

    let arch = match HullArchetype::parse_schema_str(&meta.hull_archetype) {
        Ok(a) => a,
        Err(e) => return json_err(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
    };

    let photo_bytes = match multipart_photo {
        Some(p) => Some(p),
        None => match meta.photo_hex {
            Some(ref h) if !h.is_empty() => match hex::decode(h) {
                Ok(b) => Some(b),
                Err(_) => return json_err(StatusCode::BAD_REQUEST, "INVALID_PHOTO_HEX"),
            },
            _ => None,
        },
    };
    let custom_cad_glb_bytes = match meta.custom_cad_glb_hex {
        Some(ref h) if !h.is_empty() => match hex::decode(h) {
            Ok(b) => Some(b),
            Err(_) => return json_err(StatusCode::BAD_REQUEST, "INVALID_CAD_GLB_HEX"),
        },
        _ => None,
    };

    // Resolve brand colors from company profile if companyId exists in USER_VAULT
    let company_id = meta
        .company_id
        .unwrap_or_else(|| "unassigned-operator".to_string());
    let (brand_hex, accent_hex) = {
        let from_vault = state
            .fleet_vault
            .lock()
            .ok()
            .and_then(|v| v.get_company(&company_id).ok().flatten());
        let b = meta
            .brand_color_hex
            .or_else(|| from_vault.as_ref().map(|c| c.brand_color_hex.clone()))
            .unwrap_or_else(|| "#0A3D62".to_string());
        let a = meta
            .accent_color_hex
            .or_else(|| from_vault.and_then(|c| c.accent_color_hex));
        (b, a)
    };

    let req = ForgeVesselRequest {
        imo_number: meta.imo_number,
        company_id,
        hull_archetype: arch,
        loa_mm: meta.loa_mm,
        beam_mm: meta.beam_mm,
        draft_mm: meta.draft_mm,
        ukc_mm: meta.ukc_mm.unwrap_or(1_500),
        flip_bow_z: meta.flip_bow_z.unwrap_or(false),
        brand_color_hex: brand_hex,
        accent_color_hex: accent_hex,
        export_open_usd: meta.export_open_usd.unwrap_or(true),
        override_hardware_tier: None,
        homography_quad: meta.homography_quad,
        photo_bytes,
        custom_cad_glb_bytes,
        observed_at_iso: chrono::Utc::now().to_rfc3339(),
    };

    let forged = match forge_vessel_glb_and_usd(&req) {
        Ok(f) => f,
        Err(e) => return json_err(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
    };

    let mut resp_headers = HeaderMap::new();
    let exec_tier_str = if forged.glb_source_mode == GlbSourceMode::PhotoForgedTensorrt {
        "NVIDIA_TENSORRT_FP16"
    } else {
        "CPU_NATIVE_INT8"
    };
    resp_headers.insert(
        "x-caelus-execution-tier",
        HeaderValue::from_static(exec_tier_str),
    );
    let source_mode_str = match forged.glb_source_mode {
        GlbSourceMode::PhotoForgedTensorrt => "PHOTO_FORGED_TENSORRT",
        GlbSourceMode::PhotoForgedCpu => "PHOTO_FORGED_CPU",
        GlbSourceMode::ParametricPure => "PARAMETRIC_PURE",
        GlbSourceMode::CustomCadUpload => "CUSTOM_CAD_UPLOAD",
    };
    resp_headers.insert(
        "x-caelus-glb-source-mode",
        HeaderValue::from_static(source_mode_str),
    );
    if forged.open_usd_usda.is_some() {
        let usd_url = format!("/api/fleet/models/{:07}.usda", req.imo_number);
        if let Ok(hv) = HeaderValue::from_str(&usd_url) {
            resp_headers.insert("x-caelus-openusd-url", hv);
        }
    }
    if let Some(ref usd_sha) = forged.open_usd_sha256 {
        if let Ok(hv) = HeaderValue::from_str(usd_sha) {
            resp_headers.insert("x-caelus-openusd-sha256", hv);
        }
    }
    let spark_ok = spark_verify_imo(req.imo_number);
    resp_headers.insert(
        "x-caelus-ada-spark-verified",
        HeaderValue::from_static(if spark_ok { "true" } else { "false" }),
    );
    resp_headers.insert(
        "x-caelus-ada-spark-native",
        HeaderValue::from_static(if is_native_ada_spark_linked() {
            "true"
        } else {
            "false"
        }),
    );
    if let Ok(hv) = HeaderValue::from_str(&forged.telemetry.lod0_triangles.to_string()) {
        resp_headers.insert("x-caelus-triangles", hv);
    }
    if let Ok(hv) = HeaderValue::from_str(&forged.glb_sha256) {
        resp_headers.insert("x-caelus-sha256", hv);
    }
    if let Ok(hv) = HeaderValue::from_str(&forged.telemetry.total_ms.to_string()) {
        resp_headers.insert("x-caelus-forge-ms", hv);
    }
    if let Ok(hv) = HeaderValue::from_str(&forged.glb_sha256) {
        resp_headers.insert("x-caelus-glb-sha256", hv);
    }
    if let Ok(prov_str) = serde_json::to_string(&forged.provenance) {
        if let Ok(hv) = HeaderValue::from_str(&prov_str) {
            resp_headers.insert("x-caelus-provenance", hv);
        }
    }

    let wants_binary = headers
        .get(header::ACCEPT)
        .and_then(|v| v.to_str().ok())
        .is_some_and(|a| a.contains("model/gltf-binary"));
    if wants_binary {
        resp_headers.insert(
            header::CONTENT_TYPE,
            HeaderValue::from_static("model/gltf-binary"),
        );
        return (StatusCode::OK, resp_headers, forged.glb_bytes).into_response();
    }

    (
        StatusCode::OK,
        resp_headers,
        Json(json!({
            "imoNumber": req.imo_number,
            "glbBase64": base64_encode(&forged.glb_bytes),
            "glbSha256": forged.glb_sha256,
            "glbSizeBytes": forged.glb_bytes.len(),
            "glbSourceMode": forged.glb_source_mode,
            "openUsdUsda": forged.open_usd_usda,
            "openUsdUsdzBase64": forged.open_usd_usdz.as_deref().map(base64_encode),
            "openUsdSha256": forged.open_usd_sha256,
            "openUsdPrimaryFormat": OPENUSD_PRIMARY_FORMAT_ID,
            "openUsdContainerFormat": OPENUSD_STREAM_CONTAINER_ID,
            "provenance": forged.provenance,
            "telemetry": forged.telemetry,
        })),
    )
        .into_response()
}

pub async fn list_vessels_handler(State(state): State<Arc<AppState>>) -> Response {
    let Ok(vault) = state.fleet_vault.lock() else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "FLEET_VAULT_LOCK_ERR");
    };
    match vault.list_verified_vessels() {
        Ok(vessels) => (
            StatusCode::OK,
            Json(json!({
                "count": vessels.len(),
                "vessels": vessels
            })),
        )
            .into_response(),
        Err(e) => json_err(StatusCode::CONFLICT, e.to_string()),
    }
}

pub async fn register_vessel_handler(
    State(state): State<Arc<AppState>>,
    Json(input): Json<RegisterVesselInput>,
) -> Response {
    let arch = match HullArchetype::parse_schema_str(&input.hull_archetype) {
        Ok(a) => a,
        Err(e) => return json_err(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
    };

    let company = {
        let Ok(vault) = state.fleet_vault.lock() else {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, "FLEET_VAULT_LOCK_ERR");
        };
        match vault.get_company(&input.company_id) {
            Ok(Some(c)) => c,
            Ok(None) => {
                return json_err(
                    StatusCode::UNPROCESSABLE_ENTITY,
                    format!("FLEET_VAULT_COMPANY_NOT_FOUND:{}", input.company_id),
                )
            }
            Err(e) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, e.to_string()),
        }
    };

    let photo_bytes = match input.photo_hex {
        Some(ref h) if !h.is_empty() => match hex::decode(h) {
            Ok(b) => Some(b),
            Err(_) => return json_err(StatusCode::BAD_REQUEST, "INVALID_PHOTO_HEX"),
        },
        _ => None,
    };
    let custom_cad_glb_bytes = match input.custom_cad_glb_hex {
        Some(ref h) if !h.is_empty() => match hex::decode(h) {
            Ok(b) => Some(b),
            Err(_) => return json_err(StatusCode::BAD_REQUEST, "INVALID_CAD_GLB_HEX"),
        },
        _ => None,
    };

    let now_iso = chrono::Utc::now().to_rfc3339();
    let forge_req = ForgeVesselRequest {
        imo_number: input.imo_number,
        company_id: input.company_id.clone(),
        hull_archetype: arch,
        loa_mm: input.loa_mm,
        beam_mm: input.beam_mm,
        draft_mm: input.draft_mm,
        ukc_mm: 1_500,
        flip_bow_z: input.flip_bow_z.unwrap_or(false),
        brand_color_hex: company.brand_color_hex,
        accent_color_hex: company.accent_color_hex,
        export_open_usd: input.export_open_usd.unwrap_or(true),
        override_hardware_tier: None,
        homography_quad: None,
        photo_bytes,
        custom_cad_glb_bytes,
        observed_at_iso: now_iso,
    };
    let forged = match forge_vessel_glb_and_usd(&forge_req) {
        Ok(f) => f,
        Err(e) => return json_err(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
    };

    let vessel_record = VesselFleetRecord {
        vessel_id: input
            .vessel_id
            .unwrap_or_else(|| format!("ves-{}", input.imo_number)),
        company_id: input.company_id,
        vessel_name: input.vessel_name,
        imo_number: input.imo_number,
        mmsi: input.mmsi,
        flag_iso3166: input.flag_iso3166,
        class_society: input.class_society,
        hull_archetype: arch,
        loa_mm: input.loa_mm,
        beam_mm: input.beam_mm,
        draft_mm: input.draft_mm,
        service_speed_ckn: input.service_speed_ckn,
        pax_capacity: input.pax_capacity,
        car_capacity: input.car_capacity,
        photo_asset_sha256: forged.photo_sha256,
        glb_source_mode: forged.glb_source_mode,
        glb_sha256: forged.glb_sha256,
        open_usd_sha256: forged.open_usd_sha256,
        ed25519_signature_hex: None,
        glb_triangle_count: forged.telemetry.lod0_triangles,
        glb_size_bytes: forged.glb_bytes.len() as u32,
        commercial_secret: input.commercial_secret.unwrap_or(false),
        provenance: forged.provenance.into(),
    };

    let sealed_res = {
        let Ok(vault) = state.fleet_vault.lock() else {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, "FLEET_VAULT_LOCK_ERR");
        };
        vault.seal_and_register_vessel(
            vessel_record,
            &forged.glb_bytes,
            forged.open_usd_usda.as_deref().map(str::as_bytes),
        )
    };

    match sealed_res {
        Ok(sealed) => {
            let _ = state.events_tx.send(
                json!({
                    "type": "FLEET_VESSEL_SEALED",
                    "imoNumber": sealed.imo_number,
                    "glbSha256": sealed.glb_sha256,
                    "openUsdSha256": sealed.open_usd_sha256,
                })
                .to_string(),
            );
            (StatusCode::CREATED, Json(json!(sealed))).into_response()
        }
        Err(e) => json_err(StatusCode::UNPROCESSABLE_ENTITY, e.to_string()),
    }
}

pub async fn get_vessel_model_asset_handler(
    State(state): State<Arc<AppState>>,
    AxumPath(asset): AxumPath<String>,
) -> Response {
    let Ok(vault) = state.fleet_vault.lock() else {
        return json_err(StatusCode::INTERNAL_SERVER_ERROR, "FLEET_VAULT_LOCK_ERR");
    };
    if let Some(imo_s) = asset.strip_suffix(".glb") {
        let Ok(imo) = imo_s.parse::<u32>() else {
            return json_err(StatusCode::BAD_REQUEST, "INVALID_IMO_ASSET");
        };
        return match vault.read_sealed_glb(imo) {
            Ok(bytes) => (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "model/gltf-binary")],
                bytes,
            )
                .into_response(),
            Err(e) => json_err(StatusCode::NOT_FOUND, e.to_string()),
        };
    }
    if let Some(imo_s) = asset.strip_suffix(".usda") {
        let Ok(imo) = imo_s.parse::<u32>() else {
            return json_err(StatusCode::BAD_REQUEST, "INVALID_IMO_ASSET");
        };
        return match vault.read_sealed_usda(imo) {
            Ok(bytes) => (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "text/plain; charset=utf-8")],
                bytes,
            )
                .into_response(),
            Err(e) => json_err(StatusCode::NOT_FOUND, e.to_string()),
        };
    }
    if let Some(imo_s) = asset
        .strip_suffix(".usdz")
        .or_else(|| asset.strip_suffix(".usdc"))
    {
        let Ok(imo) = imo_s.parse::<u32>() else {
            return json_err(StatusCode::BAD_REQUEST, "INVALID_IMO_ASSET");
        };
        if let Ok(sealed_usdz) = vault.read_sealed_usdz(imo) {
            return (
                StatusCode::OK,
                [
                    (header::CONTENT_TYPE, "model/vnd.usdz+zip"),
                    (
                        header::HeaderName::from_static("x-caelus-usd-container"),
                        OPENUSD_STREAM_CONTAINER_ID,
                    ),
                ],
                sealed_usdz,
            )
                .into_response();
        }
        let glb_opt = vault.read_sealed_glb(imo).ok();
        return match vault.read_sealed_usda(imo) {
            Ok(usda_bytes) => {
                let usda_str = String::from_utf8_lossy(&usda_bytes);
                let usdz_bytes = match glb_opt {
                    Some(ref glb) => {
                        pack_openusd_usdz_package(&usda_str, &[("geometry/hull.glb", glb)])
                    }
                    None => pack_openusd_usdz_package(&usda_str, &[]),
                };
                (
                    StatusCode::OK,
                    [
                        (header::CONTENT_TYPE, "model/vnd.usdz+zip"),
                        (
                            header::HeaderName::from_static("x-caelus-usd-container"),
                            OPENUSD_STREAM_CONTAINER_ID,
                        ),
                    ],
                    usdz_bytes,
                )
                    .into_response()
            }
            Err(e) => json_err(StatusCode::NOT_FOUND, e.to_string()),
        };
    }
    json_err(StatusCode::BAD_REQUEST, "UNSUPPORTED_MODEL_EXTENSION")
}

pub async fn get_vessel_photo_asset_handler(
    State(state): State<Arc<AppState>>,
    AxumPath(asset): AxumPath<String>,
) -> Response {
    let trimmed = asset
        .trim()
        .strip_prefix("IMO_")
        .unwrap_or(asset.trim())
        .strip_suffix(".webp")
        .unwrap_or(asset.trim());
    let Ok(imo) = trimmed.parse::<u32>() else {
        return json_err(StatusCode::BAD_REQUEST, "INVALID_IMO_PHOTO_ASSET");
    };
    if let Ok(vault) = state.fleet_vault.lock() {
        if let Ok(bytes) = vault.read_sealed_photo_webp(imo) {
            return (
                StatusCode::OK,
                [(header::CONTENT_TYPE, "image/webp")],
                bytes,
            )
                .into_response();
        }
    }
    let disk_path = state
        .workspace_root
        .join("public")
        .join("assets")
        .join("ships")
        .join(format!("IMO_{imo}.webp"));
    if let Ok(bytes) = fs::read(&disk_path) {
        return (
            StatusCode::OK,
            [(header::CONTENT_TYPE, "image/webp")],
            bytes,
        )
            .into_response();
    }
    json_err(StatusCode::NOT_FOUND, "VESSEL_PHOTO_NOT_FOUND")
}

fn find_latest_parquet_summary(inbox_dir: &Path) -> Option<PathBuf> {
    let dirs = [inbox_dir.join("lakehouse"), inbox_dir.to_path_buf()];
    let mut best: Option<(std::time::SystemTime, PathBuf)> = None;
    for dir in dirs {
        let Ok(entries) = fs::read_dir(&dir) else {
            continue;
        };
        for entry in entries.flatten() {
            let path = entry.path();
            let is_pq = path
                .extension()
                .and_then(|s| s.to_str())
                .is_some_and(|e| e.eq_ignore_ascii_case("parquet"));
            if !is_pq || !path.is_file() {
                continue;
            }
            let mtime = entry
                .metadata()
                .ok()
                .and_then(|m| m.modified().ok())
                .unwrap_or(std::time::UNIX_EPOCH);
            if best.as_ref().is_none_or(|(prev, _)| mtime >= *prev) {
                best = Some((mtime, path));
            }
        }
    }
    best.map(|(_, p)| p)
}

/// Fail-closed Apache Spark + NVIDIA RAPIDS Parquet summary status (`GET /api/lakehouse/rapids-status`)
/// feeding analytical modules `M07`, `M33`, and `M45`.
pub async fn rapids_status_handler(State(state): State<Arc<AppState>>) -> Response {
    let now_iso = chrono::Utc::now().to_rfc3339();
    if let Some(pq_path) = find_latest_parquet_summary(&state.inbox_dir) {
        if let Ok(rows) = read_corridor_summary_parquet(&pq_path) {
            if !rows.is_empty() {
                let raw = fs::read(&pq_path).unwrap_or_default();
                let sha = verified_sha256(&raw).map(hex::encode).ok();
                let fname = pq_path
                    .file_name()
                    .and_then(|s| s.to_str())
                    .unwrap_or("caelus_rapids_summary.parquet")
                    .to_string();
                let ds_id = sha
                    .as_deref()
                    .map(|h| format!("rapids-{}", &h[..10.min(h.len())]))
                    .unwrap_or_else(|| "rapids-lakehouse-m07-m33-m45".to_string());
                let hw = detect_hardware_capabilities(None);
                let backend = if hw.cuda_driver_detected {
                    LakehouseExecutionBackend::ApacheSparkRapidsGpu
                } else {
                    LakehouseExecutionBackend::EmbeddedDuckDbParquetZstd
                };
                return (
                    StatusCode::OK,
                    Json(json!({
                        "ready": true,
                        "datasetId": ds_id,
                        "filename": fname,
                        "rowCount": rows.len(),
                        "sizeBytes": raw.len(),
                        "sha256Hex": sha,
                        "backend": backend,
                        "modules": ["M07", "M33", "M45"],
                        "summaryRows": rows,
                        "syncedAtIso": now_iso,
                    })),
                )
                    .into_response();
            }
        }
    }

    (
        StatusCode::OK,
        Json(json!({
            "ready": false,
            "datasetId": null,
            "filename": null,
            "rowCount": 0,
            "sizeBytes": 0,
            "sha256Hex": null,
            "backend": LakehouseExecutionBackend::EmbeddedDuckDbParquetZstd,
            "modules": ["M07", "M33", "M45"],
            "summaryRows": [],
            "syncedAtIso": now_iso,
        })),
    )
        .into_response()
}
