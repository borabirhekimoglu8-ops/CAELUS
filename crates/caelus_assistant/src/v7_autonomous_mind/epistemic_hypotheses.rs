//! Bayesian Competing-Hypothesis Abduction, Active Inference Expected Free Energy (EFE)
//! Specialist Agent Coordinator, and Dialectical Red-Team/Blue-Team Self-Critique.
//!
//! Whenever Global Workspace salience ignites (without any user command), the brain:
//! 1. Forms a calibrated posterior belief simplex `P(H | o)` over competing physical/security
//!    hypotheses weighted by Solomonoff/MDL description complexity priors.
//! 2. Quantifies epistemic uncertainty via Shannon entropy `H(P)`.
//! 3. Evaluates the Expected Epistemic Information Gain (mutual information `I(H; O_a)`) of
//!    each specialist agent and autonomously dispatches the highest-gain agents.
//! 4. Assimilates real specialist agent findings via a second Bayesian update and generates a
//!    self-critique falsification audit.

use super::world_perception::GenerativeSurpriseResiduals;
use serde::{Deserialize, Serialize};

/// Five general explanatory hypothesis classes spanning maritime perception anomalies.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CognitiveHypothesisKind {
    NominalTransit,
    TransientSensorOrNmeaGlitch,
    SpoofingDarkShipOrSanctionRisk,
    HullFoulingOrPropulsionDrift,
    MetoceanOrCorridorHazard,
}

impl CognitiveHypothesisKind {
    pub const ALL: [Self; 5] = [
        Self::NominalTransit,
        Self::TransientSensorOrNmeaGlitch,
        Self::SpoofingDarkShipOrSanctionRisk,
        Self::HullFoulingOrPropulsionDrift,
        Self::MetoceanOrCorridorHazard,
    ];

    #[must_use]
    pub const fn code(self) -> &'static str {
        match self {
            Self::NominalTransit => "NOMINAL_TRANSIT",
            Self::TransientSensorOrNmeaGlitch => "TRANSIENT_SENSOR_OR_NMEA_GLITCH",
            Self::SpoofingDarkShipOrSanctionRisk => "SPOOFING_DARK_SHIP_OR_SANCTION_RISK",
            Self::HullFoulingOrPropulsionDrift => "HULL_FOULING_OR_PROPULSION_DRIFT",
            Self::MetoceanOrCorridorHazard => "METOCEAN_OR_CORRIDOR_HAZARD",
        }
    }

    #[must_use]
    pub const fn title_tr(self) -> &'static str {
        match self {
            Self::NominalTransit => "Olağan Seyir ve Sensör Varyansı",
            Self::TransientSensorOrNmeaGlitch => "Geçici GNSS / NMEA Alıcı Sapması",
            Self::SpoofingDarkShipOrSanctionRisk => {
                "Kasıtlı Konum Aldatma (Spoofing), AIS Karartma veya Yaptırım Riski"
            }
            Self::HullFoulingOrPropulsionDrift => "Gövde Kirlenmesi veya Sevk Yakıt Verim Sapması",
            Self::MetoceanOrCorridorHazard => {
                "Ağır Deniz/Rüzgar Cephesi, Sığlaşma veya Boğaz Koridor Kısıtı"
            }
        }
    }

    /// Minimum Description Length (Solomonoff/AIXItl) complexity bits for prior regularization.
    #[must_use]
    pub const fn description_bits(self) -> u32 {
        match self {
            Self::NominalTransit => 6,
            Self::TransientSensorOrNmeaGlitch => 16,
            Self::HullFoulingOrPropulsionDrift => 20,
            Self::MetoceanOrCorridorHazard => 21,
            Self::SpoofingDarkShipOrSanctionRisk => 24,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CalibratedHypothesisBelief {
    pub kind: CognitiveHypothesisKind,
    pub code: String,
    pub title_tr: String,
    pub description_bits: u32,
    pub prior_probability: f64,
    pub posterior_probability: f64,
    pub log_likelihood: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct EpistemicAgentSelection {
    pub agent_id: String,
    pub expected_info_gain_nats: f64,
    pub pragmatic_safety_value: f64,
    pub net_efe_priority: f64,
    pub epistemic_purpose_tr: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct DialecticalSelfCritique {
    pub dominant_thesis_code: String,
    pub dominant_probability: f64,
    pub strongest_antithesis_code: String,
    pub antithesis_probability: f64,
    pub pre_dispatch_entropy_nats: f64,
    pub post_dispatch_entropy_nats: f64,
    pub entropy_reduction_nats: f64,
    pub critique_summary_tr: String,
    pub falsification_check_tr: String,
}

fn normalize_log_weights(log_w: &[f64; 5]) -> [f64; 5] {
    let mut max_lw = f64::NEG_INFINITY;
    for &v in log_w {
        if v > max_lw {
            max_lw = v;
        }
    }
    let mut probs = [0.0; 5];
    let mut sum = 0.0;
    for (slot, &lw) in probs.iter_mut().zip(log_w.iter()) {
        let e = (lw - max_lw).clamp(-60.0, 0.0).exp().max(1e-9);
        *slot = e;
        sum += e;
    }
    let inv = 1.0 / sum.max(1e-12);
    for slot in &mut probs {
        *slot *= inv;
    }
    probs
}

/// Computes Shannon entropy `H(P) = -sum_k P_k ln(P_k)` in nats over a 5-hypothesis simplex.
#[must_use]
pub fn shannon_entropy_nats(probs: &[f64; 5]) -> f64 {
    let mut h = 0.0;
    for &p in probs {
        if p > 1e-12 {
            h -= p * p.ln();
        }
    }
    h.max(0.0)
}

fn mdl_prior_distribution() -> [f64; 5] {
    let complexity_lambda = 0.085;
    let mut log_priors = [0.0; 5];
    for (idx, kind) in CognitiveHypothesisKind::ALL.iter().enumerate() {
        log_priors[idx] = -complexity_lambda * f64::from(kind.description_bits());
    }
    normalize_log_weights(&log_priors)
}

/// Abducts a calibrated 5-hypothesis Bayesian belief distribution directly from continuous
/// multi-modal prediction residuals and MDL complexity priors.
#[must_use]
pub fn abduct_competing_hypotheses(
    res: &GenerativeSurpriseResiduals,
) -> ([f64; 5], Vec<CalibratedHypothesisBelief>) {
    let priors = mdl_prior_distribution();
    let kin = (0.5 * (1.0 + res.kinematic_mahalanobis_sq).ln()).min(12.0);
    let ais = res.ais_silence_surprisal_nats;
    let sanc = res.sanction_surprisal_nats;
    let ukc = res.ukc_barrier_surprisal_nats;
    let wx = res.metocean_front_surprisal_nats;
    let fuel = res.propulsion_drag_surprisal_nats;
    let total_anom = kin + ais + sanc + ukc + wx + fuel;

    // Continuous analytical log-likelihoods ln P(residuals | H_k):
    // 0: NominalTransit — penalized quadratically by any large surprise residual
    let ll_nominal = -1.35 * total_anom;

    // 1: TransientSensorOrNmeaGlitch — explains kinematic jump well, moderately explains short AIS hiccup,
    //    poorly explains concurrent sanction hits or sustained metocean/UKC shifts
    let ll_glitch = 0.72 * kin + 0.18 * ais - 0.55 * sanc - 0.65 * (ukc + wx + fuel) - 0.85;

    // 2: SpoofingDarkShipOrSanctionRisk — strongly explains joint kinematic jump + AIS silence + sanction hit
    let synergy_spoof = if kin > 1.2 && ais > 0.4 { 1.15 } else { 0.0 }
        + if sanc > 1.0 && (kin > 0.8 || ais > 0.3) {
            1.35
        } else {
            0.0
        };
    let ll_spoof =
        0.78 * kin + 0.85 * ais + 0.92 * sanc + synergy_spoof - 0.35 * (wx + fuel) - 1.25;

    // 3: HullFoulingOrPropulsionDrift — strongly explains propulsion drag residual
    let ll_fouling = 1.45 * fuel - 0.50 * (kin + sanc) - 0.20 * ais - 1.10;

    // 4: MetoceanOrCorridorHazard — strongly explains wave/wind fronts + bathymetric UKC margin compression
    let ll_metocean = 1.25 * (ukc + wx) + 0.20 * fuel - 0.45 * sanc - 0.25 * kin - 1.05;

    let lls = [ll_nominal, ll_glitch, ll_spoof, ll_fouling, ll_metocean];
    let mut log_post = [0.0; 5];
    for i in 0..5 {
        log_post[i] = priors[i].max(1e-12).ln() + lls[i];
    }
    let post = normalize_log_weights(&log_post);

    let mut out = Vec::with_capacity(5);
    for (idx, kind) in CognitiveHypothesisKind::ALL.iter().enumerate() {
        out.push(CalibratedHypothesisBelief {
            kind: *kind,
            code: kind.code().to_string(),
            title_tr: kind.title_tr().to_string(),
            description_bits: kind.description_bits(),
            prior_probability: priors[idx],
            posterior_probability: post[idx],
            log_likelihood: lls[idx],
        });
    }
    out.sort_by(|a, b| b.posterior_probability.total_cmp(&a.posterior_probability));
    (post, out)
}

/// Conditional observation likelihood matrix `P(o_m | H_k)` (3 outcome bins x 5 hypotheses)
/// characterizing each specialist agent's diagnostic resolving power for Active Inference EFE.
fn agent_observation_likelihood_matrix(agent_id: &str) -> ([[f64; 5]; 3], f64, &'static str) {
    match agent_id {
        "caelus-traffic-agent" => (
            [
                // o0: clean continuous AIS track
                [0.90, 0.20, 0.04, 0.82, 0.72],
                // o1: isolated single-packet NMEA/GNSS discontinuity
                [0.08, 0.72, 0.18, 0.12, 0.18],
                // o2: sustained AIS blackout + impossible velocity jump near TSS
                [0.02, 0.08, 0.78, 0.06, 0.10],
            ],
            0.32,
            "AIS kinematik süreklilik, NMEA çerçeve bütünlüğü ve boğaz koridor sapmasını doğrula",
        ),
        "caelus-web-research-agent" => (
            [
                // o0: clean sanctions & calm metocean advisories
                [0.88, 0.80, 0.08, 0.76, 0.14],
                // o1: OFAC/EU/UN/OpenSanctions registry or flag-hop match
                [0.02, 0.06, 0.84, 0.04, 0.06],
                // o2: active gale/wave/VTS NAVTEX corridor restriction
                [0.10, 0.14, 0.08, 0.20, 0.80],
            ],
            0.34,
            "OpenSanctions yaptırım kaydı, VTS/NAVTEX duyuruları ve canlı deniz meteorolojisini çapraz sorgula",
        ),
        "caelus-spark-verifier" => (
            [
                // o0: all 6 formal gates PASS with comfortable margin
                [0.94, 0.74, 0.05, 0.78, 0.18],
                // o1: sanction/AIS-gap or COLREG formal gate BLOCK
                [0.02, 0.16, 0.88, 0.04, 0.14],
                // o2: berth UKC or weather-wave formal gate BLOCK
                [0.04, 0.10, 0.07, 0.18, 0.68],
            ],
            0.42,
            "Native Ada SPARK 2014 ve Lean 4 KernelGate 6 güvenlik kapısı değişmez doğrulamasını yürüt",
        ),
        "caelus-port-docs-agent" => (
            [
                [0.85, 0.78, 0.25, 0.75, 0.22],
                [0.05, 0.12, 0.62, 0.08, 0.14],
                [0.10, 0.10, 0.13, 0.17, 0.64],
            ],
            0.20,
            "UN/LOCODE rıhtım derinliği, FAL/OCR manifesto beyanı ve slot uygunluğunu denetle",
        ),
        "caelus-finance-class-agent" => (
            [
                [0.86, 0.82, 0.45, 0.12, 0.40],
                [0.08, 0.10, 0.15, 0.78, 0.25],
                [0.06, 0.08, 0.40, 0.10, 0.35],
            ],
            0.18,
            "Yakıt/direnç sapmasının TCE, FuelEU/EU ETS ve klas sörvey etkisini hesapla",
        ),
        "caelus-vessel-harvester" => (
            [
                [0.84, 0.78, 0.35, 0.55, 0.60],
                [0.10, 0.14, 0.52, 0.25, 0.20],
                [0.06, 0.08, 0.13, 0.20, 0.20],
            ],
            0.14,
            "IMO gövde kimliği, boyut ve teknik profil tutarlılığını doğrula",
        ),
        "caelus-vault-voice-agent" => (
            [
                [0.82, 0.76, 0.38, 0.72, 0.68],
                [0.10, 0.14, 0.48, 0.16, 0.18],
                [0.08, 0.10, 0.14, 0.12, 0.14],
            ],
            0.16,
            "Ed25519 + ML-KEM-768 adli denetim zarfını ve yerel kasa zincirini mühürle",
        ),
        _ => (
            [
                [0.80, 0.72, 0.30, 0.35, 0.30],
                [0.10, 0.16, 0.45, 0.25, 0.25],
                [0.10, 0.12, 0.25, 0.40, 0.45],
            ],
            0.15,
            "Doğrulanmış birincil denizcilik ve otonomi kaynak kataloğunu tara",
        ),
    }
}

/// Computes exact Mutual Information `I(H; O_a) = E_{P(o)}[ D_KL( P(H|o) || P(H) ) ]` in nats
/// for candidate specialist agent `agent_id` under current belief `belief_simplex`.
#[must_use]
pub fn expected_epistemic_info_gain_nats(agent_id: &str, belief_simplex: &[f64; 5]) -> f64 {
    let (a_mat, _, _) = agent_observation_likelihood_matrix(agent_id);
    let mut mi = 0.0;
    for row in &a_mat {
        // Marginal observation probability P(o_m) = sum_k A_{m,k} P(H_k)
        let mut p_o = 0.0;
        for k in 0..5 {
            p_o += row[k] * belief_simplex[k];
        }
        if p_o <= 1e-12 {
            continue;
        }
        // Posterior P(H_k | o_m) = A_{m,k} P(H_k) / P(o_m)
        let mut kl = 0.0;
        for k in 0..5 {
            let p_hk = belief_simplex[k].max(1e-12);
            let post_hk = (row[k] * p_hk) / p_o;
            if post_hk > 1e-12 {
                kl += post_hk * (post_hk / p_hk).ln();
            }
        }
        mi += p_o * kl.max(0.0);
    }
    mi.max(0.0)
}

/// Autonomously ranks and selects specialist agents via Active Inference Expected Free Energy
/// (`EFE_gain = Epistemic_MI + Salience * Pragmatic_Safety_Value`) without any user prompt.
#[must_use]
pub fn select_epistemic_specialist_agents(
    belief_simplex: &[f64; 5],
    salience: f64,
    workspace_ignited: bool,
    max_agents: usize,
) -> Vec<EpistemicAgentSelection> {
    if !workspace_ignited && shannon_entropy_nats(belief_simplex) < 0.35 {
        return Vec::new();
    }

    let candidate_ids = [
        "caelus-traffic-agent",
        "caelus-web-research-agent",
        "caelus-spark-verifier",
        "caelus-port-docs-agent",
        "caelus-finance-class-agent",
        "caelus-vessel-harvester",
        "caelus-vault-voice-agent",
    ];

    let non_nominal_mass = (1.0 - belief_simplex[0]).clamp(0.0, 1.0);
    let mut ranked = Vec::with_capacity(candidate_ids.len());
    for id in candidate_ids {
        let mi = expected_epistemic_info_gain_nats(id, belief_simplex);
        let (_, prag_base, purpose_tr) = agent_observation_likelihood_matrix(id);
        let pragmatic = prag_base * (0.5 * salience + 0.5 * non_nominal_mass);
        let net_priority = mi + pragmatic;
        ranked.push(EpistemicAgentSelection {
            agent_id: id.to_string(),
            expected_info_gain_nats: mi,
            pragmatic_safety_value: pragmatic,
            net_efe_priority: net_priority,
            epistemic_purpose_tr: purpose_tr.to_string(),
        });
    }

    ranked.sort_by(|a, b| b.net_efe_priority.total_cmp(&a.net_efe_priority));
    let cap = max_agents.clamp(2, 5);
    let mut chosen: Vec<EpistemicAgentSelection> = ranked.into_iter().take(cap).collect();

    // Ensure immutable formal safety verifier is always included on high-salience ignitions
    if salience > 0.45 && !chosen.iter().any(|c| c.agent_id == "caelus-spark-verifier") {
        let (_, prag_base, purpose_tr) =
            agent_observation_likelihood_matrix("caelus-spark-verifier");
        let mi = expected_epistemic_info_gain_nats("caelus-spark-verifier", belief_simplex);
        if chosen.len() >= cap {
            let _ = chosen.pop();
        }
        chosen.push(EpistemicAgentSelection {
            agent_id: "caelus-spark-verifier".to_string(),
            expected_info_gain_nats: mi,
            pragmatic_safety_value: prag_base * salience,
            net_efe_priority: mi + prag_base * salience,
            epistemic_purpose_tr: purpose_tr.to_string(),
        });
    }
    chosen
}

/// Performs a second-pass Bayesian update assimilating specialist agent verification findings
/// and generates a dialectical Red-Team vs Blue-Team self-critique.
#[must_use]
pub fn assimilate_agent_evidence_and_critique(
    prior_simplex: &[f64; 5],
    res: &GenerativeSurpriseResiduals,
    sanction_confirmed: bool,
    dual_kernel_approved: bool,
) -> (
    [f64; 5],
    Vec<CalibratedHypothesisBelief>,
    DialecticalSelfCritique,
) {
    let pre_entropy = shannon_entropy_nats(prior_simplex);

    // Compute evidence likelihood vector from specialist agent findings
    let evidence_ll = if sanction_confirmed
        || (res.position_jump_nm > 4.0 && res.ais_silence_surprisal_nats > 0.4)
    {
        [-3.2, -0.8, 1.85, -2.0, -1.2]
    } else if !dual_kernel_approved && res.ukc_barrier_surprisal_nats > 0.5 {
        [-2.8, -1.1, -0.6, -1.0, 1.75]
    } else if res.propulsion_drag_surprisal_nats > 0.6 {
        [-2.1, -0.9, -1.2, 1.65, -0.4]
    } else if res.kinematic_mahalanobis_sq > 9.0 {
        [-2.0, 1.45, 0.35, -1.4, -0.9]
    } else {
        [1.10, -0.7, -1.6, -0.8, -0.7]
    };

    let mut log_post = [0.0; 5];
    for k in 0..5 {
        log_post[k] = prior_simplex[k].max(1e-12).ln() + evidence_ll[k];
    }
    let post = normalize_log_weights(&log_post);
    let post_entropy = shannon_entropy_nats(&post);

    let mdl_priors = mdl_prior_distribution();
    let mut ranked = Vec::with_capacity(5);
    for (idx, kind) in CognitiveHypothesisKind::ALL.iter().enumerate() {
        ranked.push(CalibratedHypothesisBelief {
            kind: *kind,
            code: kind.code().to_string(),
            title_tr: kind.title_tr().to_string(),
            description_bits: kind.description_bits(),
            prior_probability: mdl_priors[idx],
            posterior_probability: post[idx],
            log_likelihood: evidence_ll[idx],
        });
    }
    ranked.sort_by(|a, b| b.posterior_probability.total_cmp(&a.posterior_probability));

    let thesis = &ranked[0];
    let antithesis = &ranked[1];

    let critique = DialecticalSelfCritique {
        dominant_thesis_code: thesis.code.clone(),
        dominant_probability: thesis.posterior_probability,
        strongest_antithesis_code: antithesis.code.clone(),
        antithesis_probability: antithesis.posterior_probability,
        pre_dispatch_entropy_nats: pre_entropy,
        post_dispatch_entropy_nats: post_entropy,
        entropy_reduction_nats: (pre_entropy - post_entropy).max(0.0),
        critique_summary_tr: format!(
            "Ana tez {} (P={:.3}) uzman ajan kanıtlarıyla güncellendi; en güçlü karşı-tez {} (P={:.3}). Belirsizlik entropisi {:.3} -> {:.3} nat düzeyine indirildi.",
            thesis.code,
            thesis.posterior_probability,
            antithesis.code,
            antithesis.posterior_probability,
            pre_entropy,
            post_entropy
        ),
        falsification_check_tr: format!(
            "Yanlışlama koşulu: Bağımsız kıyı radarı / VDES doğrulaması konumu teyit eder ve yaptırım/AIS kesintisi çözülürse {} lehine inanç yeniden dengelenir.",
            antithesis.code
        ),
    };

    (post, ranked, critique)
}
