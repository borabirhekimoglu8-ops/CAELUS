#![forbid(unsafe_code)]
#![cfg_attr(
    not(test),
    deny(clippy::unwrap_used, clippy::expect_used, clippy::panic)
)]
#![deny(dead_code, unused_imports)]

//! `caelus_assistant` — Neuro-Symbolic Assistant Reasoning Engine & Z3 Formal Governance
//! (Section C Items 56–74).

pub mod core_brain;
pub mod governance;
pub mod v7_autonomous_mind;
pub mod voice_ocr_correspondence;
pub mod watchdogs;

pub use core_brain::{
    collect_live_maritime_research_citations, lookup_vessel_sanctions_from_real_feed,
    probe_core_brain_status, CaelusCoreOrchestrator, CoreAgentDescriptor, CoreAgentStepTrace,
    CoreBrainStatusReport, CoreDispatchRequest, CoreDispatchRunReport, CoreMetricsReport,
    CoreModelTier, LiveResearchCitationItem, LiveResearchQueryResult, SanctionLookupSummary,
    CAELUS_CORE_NAME_EL, CAELUS_CORE_NAME_EN, CAELUS_CORE_NAME_FR, CAELUS_CORE_NAME_TR,
    HARD_MAX_STEPS_CAP, HARD_MAX_TOKENS_CAP,
};

pub use governance::{
    cross_check_red_blue_high_risk, evaluate_governed_action, run_deterministic_counterfactual,
    translate_unsat_core_minimal_fixes, ActorRole, CitationBoundGeneration, CitedAssistantClaim,
    CounterfactualComparisonReport, CrossCheckPosture, GovernanceError, MinimalParameterFix,
    ProofCarryingActionEnvelope, RedBlueCrossCheckReport,
};
pub use voice_ocr_correspondence::{
    analyze_and_draft_diplomatic_correspondence, generate_official_correspondence,
    ingest_multiformat_manifest_on_device, inject_ocr_manifest_on_device,
    load_operational_memory_encrypted, process_local_voice_command,
    save_operational_memory_encrypted, CorrespondenceLetterKind, CorrespondenceLocale,
    CorrespondenceParams, ExtractedOcrManifest, InboundCorrespondenceAnalysisRequest,
    LocalVoiceCommandInput, LocalVoiceCommandResult, MultiFormatManifestInput,
    OfficialCorrespondenceDocument, ZeroCloudOperationalMemory,
};
pub use watchdogs::{
    build_zero_noise_executive_digest, compute_predictive_offline_prefetch,
    detect_and_record_dark_ship_and_spoofing, evaluate_regulatory_and_certificate_watchdog,
    evaluate_sanctions_and_flag_hopping, evaluate_statutory_lcb_and_crew_watchdog,
    evaluate_weather_cancellation_threshold, query_port_facility_matrix,
    select_network_aware_route, AnomalyDetectionFinding, CertificateWatchdogAlert,
    CrewSafeManningSpec, DataRouteSelected, ExecutiveDigestItem, PredictivePrefetchManifest,
    RegulatoryWatchdogReport, SanctionsFlagHoppingReport, StatutoryCertificateRecord,
    WeatherOperationalDecision, WeatherThresholdVerdict, ZeroNoiseExecutiveDigest,
};

#[cfg(test)]
mod tests {
    use super::*;
    use caelus_core::units::canonical_caelus_uid;
    use caelus_core::z3_formal::{MaritimeActionProposal, Z3FormalVerdict};
    use caelus_hybrid_db::arrow_bridge::SpatialIntentActionType;
    use caelus_hybrid_db::duckdb_engine::{QueryGuardrails, WeatherGridCellInput};
    use caelus_hybrid_db::kuzu_ontology::{
        BerthPierNode, CoastalFacilityNode, CountryNode, PortAuthorityNode, VesselOntologyNode,
    };
    use caelus_hybrid_db::trajectory_delta::TrajectoryPoint4D;
    use caelus_hybrid_db::{HybridDbPaths, HybridMaritimeKernel};
    use std::fs;
    use uuid::Uuid;

    #[test]
    fn full_assistant_governance_watchdogs_voice_ocr_correspondence_and_vault() -> Result<(), String>
    {
        let tmp =
            std::env::temp_dir().join(format!("caelus_assistant_test_{}", std::process::id()));
        let _ = fs::remove_dir_all(&tmp);
        let paths = HybridDbPaths::under_data_dir(&tmp);
        let mut kernel = HybridMaritimeKernel::open_and_verify(
            &paths,
            "assistant-vault-master-secret",
            QueryGuardrails::default(),
        )?;

        // Seed verified ontology hierarchy
        let c_gr = canonical_caelus_uid("country", "GR");
        kernel.kuzu.upsert_country(CountryNode {
            caelus_uid: c_gr,
            iso2: "GR".to_string(),
            canonical_name: "Greece".to_string(),
        })?;
        let pa_pir = canonical_caelus_uid("port_authority", "GRPIR");
        kernel.kuzu.upsert_port_authority(
            c_gr,
            PortAuthorityNode {
                caelus_uid: pa_pir,
                un_locode: "GRPIR".to_string(),
                canonical_name: "Piraeus Port Authority".to_string(),
                phonetic_key: String::new(),
                h3_res7: 0x871e341bfffffff,
            },
        )?;
        let fac_e2 = canonical_caelus_uid("facility", "GRPIR-GATE-E2");
        kernel.kuzu.upsert_coastal_facility(
            pa_pir,
            CoastalFacilityNode {
                caelus_uid: fac_e2,
                canonical_name: "Gate E2 Terminal".to_string(),
                phonetic_key: String::new(),
                facility_type: "ROPAX".to_string(),
                h3_res9: 0x891e341b003ffff,
                max_draft_m: 11.0,
                dem_elevation_m: 2.5,
            },
        )?;
        let berth_e2 = canonical_caelus_uid("berth", "GRPIR-E2-B1");
        kernel.kuzu.upsert_berth_pier(
            fac_e2,
            BerthPierNode {
                caelus_uid: berth_e2,
                berth_code: "E2-B1".to_string(),
                length_m: 210.0,
                max_draft_m: 9.5,
                orientation_deg: 180.0,
            },
        )?;

        // 1. On-Device OCR Manifest Injection (Item 67)
        let ocr = inject_ocr_manifest_on_device(
            &mut kernel,
            "FAL FORM 1 IMO 9552070 PAX 310 DRAFT 6.80 m ORIGIN TRIZM DEST GRPIR",
            1_796_000_000_000,
        )?;
        assert_eq!(ocr.imo, 9552070);
        assert_eq!(ocr.pax_count, 310);
        assert!((ocr.declared_draft_m - 6.80).abs() < 1e-3);
        kernel.kuzu.upsert_vessel(VesselOntologyNode {
            caelus_uid: ocr.vessel_uid,
            imo: ocr.imo,
        });

        // 2. RBAC blocks ObserverReadOnly (Item 72) & Uncited Claims blocked (Item 58)
        let ok_proposal = MaritimeActionProposal {
            proposal_id: Uuid::from_u128(3001),
            vessel_uid: ocr.vessel_uid,
            berth_uid: Some(berth_e2),
            cited_uids: vec![ocr.vessel_uid, berth_e2],
            vessel_draft_m: ocr.declared_draft_m,
            under_keel_clearance_m: 1.5,
            berth_max_draft_m: 9.5,
            manifest_pax_count: ocr.pax_count,
            vessel_pax_cert_cap: 450,
            sanction_risk_tier: 0,
            explicit_authority_override: false,
            forecast_wave_height_m: 1.4,
            vessel_class_max_sig_wave_m: 4.0,
            cert_expiry_ms: 1_850_000_000_000,
            voyage_eta_ms: 1_796_040_000_000,
            port_dag_facts: Vec::new(),
        };
        assert!(matches!(
            evaluate_governed_action(
                &mut kernel,
                ActorRole::Auditor,
                SpatialIntentActionType::Briefing,
                ok_proposal.clone(),
                1_796_000_005_000
            ),
            Err(GovernanceError::RbacDenied(_))
        ));
        assert!(ActorRole::Auditor.can_read_full_audit_ledger());
        // Shipping Agent is scoped out of tactical CrisisTriage maneuvers (Item 72)
        assert!(matches!(
            evaluate_governed_action(
                &mut kernel,
                ActorRole::Agent,
                SpatialIntentActionType::CrisisTriage,
                ok_proposal.clone(),
                1_796_000_006_000
            ),
            Err(GovernanceError::RbacDenied(_))
        ));
        // PortAuthority can authorize explicit sanctions clearance override
        assert!(ActorRole::PortAuthority.can_authorize_sanction_override());
        assert!(!ActorRole::Captain.can_authorize_sanction_override());

        let mut uncited = ok_proposal.clone();
        uncited.cited_uids.clear();
        assert_eq!(
            evaluate_governed_action(
                &mut kernel,
                ActorRole::PortCaptain,
                SpatialIntentActionType::Briefing,
                uncited,
                1_796_000_005_000
            ),
            Err(GovernanceError::UncitedClaimBlocked)
        );

        // 3. Proof-Carrying SAT Action + Arrow IPC `assistant_spatial_intent` export (Items 56 & 71)
        let env_sat = evaluate_governed_action(
            &mut kernel,
            ActorRole::PortCaptain,
            SpatialIntentActionType::Briefing,
            ok_proposal.clone(),
            1_796_000_010_000,
        )
        .map_err(|e| e.to_string())?;
        env_sat
            .verify_before_execution()
            .map_err(|e| e.to_string())?;
        let ipc_bytes = env_sat
            .to_arrow_ipc_bytes(
                Some(1_796_000_000_000),
                None,
                r#"{"status":"SAT"}"#.to_string(),
            )
            .map_err(|e| e.to_string())?;
        assert!(!ipc_bytes.is_empty());

        // 4. Unsat-Core Minimal Fix Translator on deep-draft violation (Item 57)
        let mut deep_prop = ok_proposal.clone();
        deep_prop.proposal_id = Uuid::from_u128(3002);
        deep_prop.vessel_draft_m = 8.8; // 8.8 + 1.5 = 10.3 > 9.5
        let env_unsat = evaluate_governed_action(
            &mut kernel,
            ActorRole::PortCaptain,
            SpatialIntentActionType::CrisisTriage,
            deep_prop,
            1_796_000_020_000,
        )
        .map_err(|e| e.to_string())?;
        assert_eq!(env_unsat.z3_check.verdict, Z3FormalVerdict::Unsat);
        assert!(!env_unsat.execution_permitted);
        assert_eq!(env_unsat.minimal_fixes.len(), 1);
        assert!(env_unsat.minimal_fixes[0].adjustment_delta < -0.79);

        // 5. Red-Team / Blue-Team Cross-Check catches fragile draft margin (Item 60)
        let mut borderline = ok_proposal.clone();
        borderline.vessel_draft_m = 7.85; // 7.85 + 1.5 = 9.35 <= 9.5 (Blue SAT), +0.35m Red -> 9.70 > 9.5 (Red UNSAT!)
        let rb = cross_check_red_blue_high_risk(&mut kernel, &borderline);
        assert_eq!(rb.posture, CrossCheckPosture::FragileUnderAdversarialShock);

        // 6. Dark-Ship & Spoofing Detector (Item 62) + Weather Cancellation (Item 65)
        let traj = vec![
            TrajectoryPoint4D {
                timestamp_ms: 1_796_000_000_000,
                lat_deg: 37.94,
                lon_deg: 23.64,
                sog_kn: 14.0,
                cog_deg: 90.0,
            },
            TrajectoryPoint4D {
                timestamp_ms: 1_796_000_060_000, // 1 min later, 5 deg jump (~300 NM -> >18000 kn!)
                lat_deg: 37.94,
                lon_deg: 28.64,
                sog_kn: 14.0,
                cog_deg: 90.0,
            },
        ];
        let anomalies = detect_and_record_dark_ship_and_spoofing(
            &kernel,
            ocr.vessel_uid,
            &traj,
            45.0,
            1_796_000_100_000,
        )?;
        assert_eq!(anomalies.len(), 1);
        assert_eq!(anomalies[0].anomaly_type, "SPOOFING");

        let _ = kernel
            .duckdb
            .upsert_weather_grid_cell(&WeatherGridCellInput {
                lat_deg: 37.94,
                lon_deg: 23.64,
                timestamp_ms: 1_796_000_000_000,
                wind_speed_kn: 42.0,
                wind_dir_deg: 350.0,
                wave_height_m: 3.2,
                current_kn: Some(1.1),
                system_time_ms: 1_796_000_000_000,
            })?;
        // HSC class 1 limit is 2.5m -> wave 3.2m triggers CancelVoyageHoldPort!
        let wx = evaluate_weather_cancellation_threshold(
            &kernel,
            1,
            &[(37.94, 23.64)],
            1_796_000_000_000,
        )?;
        assert_eq!(
            wx.decision,
            WeatherOperationalDecision::CancelVoyageHoldPort
        );

        // 7. Statutory Class, P&I, LÇB & Crew Safe Manning Watchdog (Item 64) + Predictive Prefetch (Item 70)
        let cert_rep = evaluate_statutory_lcb_and_crew_watchdog(
            &kernel,
            ocr.vessel_uid,
            &[
                StatutoryCertificateRecord {
                    cert_code: "CLASS_HULL_MACH".to_string(),
                    issuer: "IACS".to_string(),
                    expiry_ms: 1_850_000_000_000,
                },
                StatutoryCertificateRecord {
                    cert_code: "PI_INSURANCE".to_string(),
                    issuer: "IG_PI".to_string(),
                    expiry_ms: 1_850_000_000_000,
                },
            ],
            CrewSafeManningSpec {
                active_crew_count: 11,
                min_safe_manning_count: 14,
                require_lcb_clearance: true,
            },
            1_796_000_000_000,
            1_796_040_000_000,
        );
        assert!(!cert_rep.voyage_compliant);
        assert!(!cert_rep.lcb_clearance_valid);
        assert!(!cert_rep.crew_limits_compliant);

        let prefetch = compute_predictive_offline_prefetch(
            ocr.vessel_uid,
            "11111111111111111111111111111111",
            &[pa_pir],
            38.42,
            27.14,
            37.94,
            23.64,
            "GRPIR",
            1_796_000_000_000,
            12,
        )?;
        assert!(!prefetch.tile_zxy_keys.is_empty());
        assert_eq!(prefetch.glb_hull_hashes.len(), 1);
        assert_eq!(prefetch.sanctions_watch_uids.len(), 2);

        // 8. Local Voice Wake-Word + Correspondence (Port, Customs, Bunkering, Dispute in TR/EN/EL) + Zero-Cloud Vault + Executive Digest
        let voice = process_local_voice_command(&LocalVoiceCommandInput {
            pcm_16khz: vec![0.12; 320],
            local_wav_path: None,
            local_dsp_transcript_hint: Some("CAELUS 4D zaman kaydir".to_string()),
        });
        assert!(voice.wake_word_detected);
        assert_eq!(voice.mapped_intent, Some(SpatialIntentActionType::Scrub4D));

        for kind in [
            CorrespondenceLetterKind::PortBerthing,
            CorrespondenceLetterKind::CustomsClearance,
            CorrespondenceLetterKind::BunkeringNotice,
            CorrespondenceLetterKind::DisputeProtest,
        ] {
            for loc in [
                CorrespondenceLocale::Tr,
                CorrespondenceLocale::En,
                CorrespondenceLocale::El,
                CorrespondenceLocale::Fr,
            ] {
                let doc = generate_official_correspondence(
                    &kernel,
                    &CorrespondenceParams {
                        locale: loc,
                        letter_kind: kind,
                        vessel_name: "FAROMAR".to_string(),
                        imo: 9552070,
                        port_authority_name: "Piraeus Port Authority".to_string(),
                        un_locode: "GRPIR".to_string(),
                        berth_code: "E2-B1".to_string(),
                        vessel_draft_m: 6.8,
                        pax_count: 310,
                        eta_utc_iso: "2026-12-02T14:00:00Z".to_string(),
                        cited_uids: vec![ocr.vessel_uid, pa_pir],
                        z3_proof_sha256: env_sat.z3_check.proof_sha256.clone(),
                    },
                )?;
                assert_eq!(doc.letter_kind, kind);
                assert!(!doc.body.is_empty());
            }
        }

        let op_mem = ZeroCloudOperationalMemory {
            active_operator_role: "PORT_CAPTAIN".to_string(),
            preferred_locale: "TR".to_string(),
            pinned_entity_uids: vec![ocr.vessel_uid],
            last_verified_intent_id: Some(env_sat.intent_id),
            updated_at_ms: 1_796_000_200_000,
        };
        save_operational_memory_encrypted(&kernel, &op_mem)?;
        assert_eq!(load_operational_memory_encrypted(&kernel)?, op_mem);

        let digest = build_zero_noise_executive_digest(
            1_796_000_200_000,
            &[(
                ocr.vessel_uid,
                "INV_BERTH_DRAFT".to_string(),
                env_unsat.minimal_fixes[0].instruction_en.clone(),
            )],
            &anomalies,
            &[],
            42,
            5,
        );
        assert_eq!(digest.items.len(), 2);
        assert_eq!(digest.suppressed_nominal_events, 42);

        drop(kernel);
        let _ = fs::remove_dir_all(&tmp);
        Ok(())
    }
}
