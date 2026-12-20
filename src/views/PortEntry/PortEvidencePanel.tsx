import React, { useEffect, useState } from "react";
import type {
  DerivedPortViews,
  EvaluatedPortEntity,
  EvidenceKind,
  LocalizedTextRecord,
} from "../../domain/entities/evidenceChain";
import { splitAgentsByVerification } from "../../domain/entities/evidenceChain";

interface EntitiesApiResponse {
  ok: boolean;
  unlocode: string;
  port_name: string;
  country_iso2: string;
  fetched_at: string;
  counts: {
    total_entities: number;
    verified_total: number;
    verified_agents: number;
    verified_authorities: number;
    stale_faded: number;
    lineup_calls: number;
  };
  local_language_queries: LocalizedTextRecord[];
  entities: EvaluatedPortEntity[];
  derived: DerivedPortViews;
}

type ViewTab = "agents" | "authorities" | "customers" | "competitors";

const KIND_LABELS: Record<"tr" | "en", Record<EvidenceKind, string>> = {
  tr: {
    registry: "Sicil",
    map: "Harita",
    activity: "Faaliyet",
    document: "Belge",
    association: "Birlik",
    claimed: "Doğrulanan Profil",
    radio_licence: "Telsiz Lisansı",
  },
  en: {
    registry: "Registry",
    map: "Map",
    activity: "Activity",
    document: "Document",
    association: "Association",
    claimed: "Claimed",
    radio_licence: "Radio licence",
  },
};

const COPY = {
  tr: {
    title: "Kanıt Zincirli Kurumlar ve Türetilmiş Görünümler",
    loading: "Bağımsız kaynaklar ve kanıt zinciri sorgulanıyor...",
    unavailable: "Kanıt zinciri verisine şu an ulaşılamadı.",
    verified: "DOĞRULANMIŞ",
    unverified: "DOĞRULANMAMIŞ",
    stale: "ESKİMİŞ",
    ruleHint:
      "Doğrulama kuralı: en az 2 bağımsız kanıt türü, biri faaliyet/belge, en yeni <= 180 gün. Yalnızca harita kanıtı asla doğrulanmaz.",
    tabAgents: "Acenteler",
    tabAuthorities: "Otoriteler",
    tabCustomers: "Müşteriler & Radar",
    tabCompetitors: "Rakipler",
    openChain: "Kanıt zincirini aç",
    hideChain: "Kanıt zincirini gizle",
    companyProvided: "Şirket tarafından sağlandı",
    marketShare: "Hat payı",
    calls90d: "90g uğrak",
    salesRadarTitle: "Satış Radarı (7 gün içinde acentesiz varışlar)",
    salesRadarNone: "Acentesiz yakın varış tespit edilmedi.",
    customersNone:
      "Son 90 günde liman programından çıkarılan operatör kaydı yok.",
    competitorsNone: "Türetilmiş rakip kaydı henüz oluşmadı.",
    authoritiesNone: "Bu liman için otorite kaydı bulunamadı.",
    whenNotify: "Ne zaman",
    formSystem: "Form / Sistem",
    localQueries: "Yerel dil sorguları",
    sourceLink: "Kaynak",
    claimBtn: "Profili Sahiplen (DNS / Meta)",
    claimDomainPh: "Kurumsal alan adı (ör. acente.com.tr)",
    claimStart: "Doğrulama kodu üret",
    claimMethodDns: "DNS TXT",
    claimMethodMeta: "HTML Meta",
    ratingGateNote:
      "Puanlama yalnızca belgelerinizde veya liman listesinde o acente ile gerçek gemi uğrağı varsa açılır.",
    noVerifiedAgents:
      "Bu limanda iki bağımsız kaynakla doğrulanmış acente henüz yok.",
    unverifiedAgentsHeading: "Doğrulanmamış adaylar",
    unverifiedAgentsNote:
      "Bunların iki bağımsız kaynağı yok ya da son kanıtı 180 günden eski. Doğrulanmış sayılmazlar.",
  },
  en: {
    title: "Evidence-Chained Entities & Derived Views",
    loading: "Querying independent sources and building evidence chains...",
    unavailable: "Evidence chain service is currently unavailable.",
    verified: "VERIFIED",
    unverified: "UNVERIFIED",
    stale: "STALE",
    ruleHint:
      "Verification rule: >= 2 independent evidence kinds, at least one activity or document, newest <= 180 days. Map-only is never verified.",
    tabAgents: "Agents",
    tabAuthorities: "Authorities",
    tabCustomers: "Customers & Radar",
    tabCompetitors: "Competitors",
    openChain: "Show evidence chain",
    hideChain: "Hide evidence chain",
    companyProvided: "provided by the company",
    marketShare: "Line-up share",
    calls90d: "90d calls",
    salesRadarTitle: "Sales Radar (arrivals within 7 days, no agent known)",
    salesRadarNone: "No upcoming unrepresented arrivals flagged.",
    customersNone:
      "No operator calls recorded in the last 90 days for this port.",
    competitorsNone: "No derived competitors available yet.",
    authoritiesNone: "No authority records available for this port.",
    whenNotify: "When",
    formSystem: "Form / System",
    localQueries: "Local-language queries",
    sourceLink: "Source",
    claimBtn: "Claim profile (DNS / Meta)",
    claimDomainPh: "Company domain (e.g. agency.com)",
    claimStart: "Generate verification token",
    claimMethodDns: "DNS TXT",
    claimMethodMeta: "HTML Meta",
    ratingGateNote:
      "Ratings are gated on a real port call with this agent in your uploaded documents or line-up evidence.",
    noVerifiedAgents:
      "No agent at this port is confirmed by two independent sources yet.",
    unverifiedAgentsHeading: "Unverified candidates",
    unverifiedAgentsNote:
      "These lack two independent sources or their newest evidence is older than 180 days. They do not count as verified.",
  },
} as const;

const isJsdom = () =>
  typeof navigator !== "undefined" && /jsdom/i.test(navigator.userAgent || "");

export const PortEvidencePanel: React.FC<{
  unlocode: string;
  portName: string | null;
  lat: number | null;
  lon: number | null;
  shipType?: string | null;
  grossTonnage?: number | null;
  flagIso2?: string | null;
  lang: "tr" | "en";
}> = ({
  unlocode,
  portName,
  lat,
  lon,
  shipType,
  grossTonnage,
  flagIso2,
  lang,
}) => {
  const c = COPY[lang];
  const kindLabels = KIND_LABELS[lang];
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<EntitiesApiResponse | null>(null);
  const [tab, setTab] = useState<ViewTab>("agents");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [claimTargetId, setClaimTargetId] = useState<string | null>(null);
  const [claimDomain, setClaimDomain] = useState("");
  const [claimMethod, setClaimMethod] = useState<"dns_txt" | "meta_tag">(
    "dns_txt",
  );
  const [claimInstructions, setClaimInstructions] = useState<string | null>(
    null,
  );

  useEffect(() => {
    if (isJsdom() || !unlocode) return;
    let alive = true;
    setLoading(true);
    const params = new URLSearchParams({ unlocode });
    if (portName) params.set("portName", portName);
    if (typeof lat === "number" && typeof lon === "number") {
      params.set("lat", String(lat));
      params.set("lon", String(lon));
    }
    if (shipType) params.set("shipType", shipType);
    if (typeof grossTonnage === "number")
      params.set("gt", String(grossTonnage));
    if (flagIso2) params.set("flag", flagIso2);

    void fetch(`/api/v1/entities?${params.toString()}`, {
      headers: { Accept: "application/json" },
    })
      .then((r) => (r.ok ? (r.json() as Promise<EntitiesApiResponse>) : null))
      .then((d) => {
        if (alive) setData(d);
      })
      .catch(() => {
        if (alive) setData(null);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [unlocode, portName, lat, lon, shipType, grossTonnage, flagIso2]);

  const initiateClaim = async (entityId: string) => {
    if (!claimDomain.trim()) return;
    try {
      const resp = await fetch("/api/v1/entities/claim", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "initiate",
          entity_id: entityId,
          company_id: "self-claim",
          domain: claimDomain.trim(),
          method: claimMethod,
        }),
      });
      const j = (await resp.json()) as {
        instructions?: string;
        error?: string;
      };
      setClaimInstructions(j.instructions ?? j.error ?? null);
    } catch {
      setClaimInstructions(c.unavailable);
    }
  };

  return (
    <section
      data-testid="port-evidence-chain-panel"
      style={{
        border: "1px solid #1E3447",
        padding: "10px",
        display: "flex",
        flexDirection: "column",
        gap: 8,
        fontSize: 12,
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "baseline",
          gap: 8,
        }}
      >
        <h4
          style={{
            margin: 0,
            fontSize: 12.5,
            fontWeight: 700,
            color: "#E9F0F5",
          }}
        >
          {c.title}
        </h4>
        {data && (
          <span
            style={{ color: "#9fe8c4", fontVariantNumeric: "tabular-nums" }}
          >
            {`${data.counts.verified_total}/${data.counts.total_entities} ${c.verified}`}
          </span>
        )}
      </div>

      <p style={{ margin: 0, color: "#8CA2B3", fontSize: 11.5 }}>
        {c.ruleHint}
      </p>

      {loading && <span style={{ color: "#8CA2B3" }}>{c.loading}</span>}
      {!loading && !data && (
        <span style={{ color: "#8CA2B3" }}>{c.unavailable}</span>
      )}

      {data && (
        <>
          <div
            style={{ display: "flex", flexWrap: "wrap", gap: 4 }}
            role="tablist"
          >
            {(
              [
                [
                  "agents",
                  `${c.tabAgents} (${data.derived.rankedAgents.length})`,
                ],
                [
                  "authorities",
                  `${c.tabAuthorities} (${data.derived.authoritiesForShip.length})`,
                ],
                [
                  "customers",
                  `${c.tabCustomers} (${data.derived.customers.length})`,
                ],
                [
                  "competitors",
                  `${c.tabCompetitors} (${data.derived.competitors.forAgents.length})`,
                ],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                style={{
                  background: tab === key ? "#E9F0F5" : "transparent",
                  color: tab === key ? "#000000" : "#B6C6D2",
                  border: "1px solid #2A4358",
                  borderRadius: "0px",
                  padding: "4px 8px",
                  fontSize: 11.5,
                  fontWeight: 600,
                  cursor: "pointer",
                }}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "agents" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {(() => {
                type AgentRow = (typeof data.derived.rankedAgents)[number];
                const renderAgentCard = (row: AgentRow) => {
                  const ent = row.entity;
                  const expanded = expandedId === ent.id;
                  return (
                    <article
                      key={ent.id}
                      data-testid="evidence-entity-card"
                      data-verified={ent.verdict.verified ? "true" : "false"}
                      style={{
                        borderLeft: `2px solid ${
                          ent.verdict.verified
                            ? "#4ADE9A"
                            : ent.verdict.faded
                              ? "#475569"
                              : "#38BDF8"
                        }`,
                        opacity: ent.verdict.faded ? 0.58 : 1,
                        padding: "5px 0 5px 8px",
                        display: "flex",
                        flexDirection: "column",
                        gap: 3,
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          gap: 6,
                        }}
                      >
                        <strong style={{ color: "#E9F0F5" }}>{ent.name}</strong>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: ent.verdict.verified
                              ? "#9fe8c4"
                              : ent.verdict.faded
                                ? "#94A3B8"
                                : "#F5D58A",
                          }}
                        >
                          {ent.verdict.verified
                            ? c.verified
                            : ent.verdict.faded && ent.verdict.decayLabel
                              ? `${c.stale} · ${ent.verdict.decayLabel}`
                              : c.unverified}
                        </span>
                      </div>

                      <div
                        style={{ display: "flex", flexWrap: "wrap", gap: 4 }}
                      >
                        {ent.verdict.distinctKinds.map((kind) => (
                          <span
                            key={kind}
                            style={{
                              border: "1px solid #2A4358",
                              padding: "1px 5px",
                              fontSize: 11,
                              color: "#CBD5E1",
                            }}
                          >
                            {kindLabels[kind]}
                          </span>
                        ))}
                        {row.marketSharePct !== null && (
                          <span style={{ color: "#9CD8F0", fontSize: 11 }}>
                            {`${c.marketShare}: ${row.marketSharePct}% (${row.lineupCalls90d} ${c.calls90d})`}
                          </span>
                        )}
                        {ent.claimed_edits && (
                          <span style={{ color: "#FDE68A", fontSize: 11 }}>
                            {c.companyProvided}
                          </span>
                        )}
                      </div>

                      <div style={{ display: "flex", gap: 10 }}>
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedId(expanded ? null : ent.id)
                          }
                          style={{
                            all: "unset",
                            cursor: "pointer",
                            color: "#4DD0E1",
                            fontSize: 11.5,
                          }}
                        >
                          {`${expanded ? c.hideChain : c.openChain} (${ent.evidence.length})`}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setClaimTargetId(
                              claimTargetId === ent.id ? null : ent.id,
                            );
                            setClaimInstructions(null);
                          }}
                          style={{
                            all: "unset",
                            cursor: "pointer",
                            color: "#94A3B8",
                            fontSize: 11.5,
                          }}
                        >
                          {c.claimBtn}
                        </button>
                      </div>

                      {expanded && (
                        <ul
                          style={{
                            margin: "4px 0 0",
                            paddingLeft: 14,
                            display: "flex",
                            flexDirection: "column",
                            gap: 3,
                          }}
                        >
                          {ent.evidence.map((ev) => (
                            <li key={ev.id} style={{ color: "#CBD5E1" }}>
                              <span>{`[${kindLabels[ev.kind]}] ${ev.observed_utc.slice(0, 10)} · `}</span>
                              <a
                                href={ev.source_url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: "#9CD8F0" }}
                              >
                                {c.sourceLink}
                              </a>
                              {ev.detail.localized && (
                                <span style={{ color: "#8CA2B3" }}>
                                  {` · "${ev.detail.localized.originalText}" (${ev.detail.localized.englishTranslation})`}
                                </span>
                              )}
                            </li>
                          ))}
                        </ul>
                      )}

                      {claimTargetId === ent.id && (
                        <div
                          style={{
                            display: "flex",
                            flexDirection: "column",
                            gap: 4,
                            marginTop: 4,
                          }}
                        >
                          <div style={{ display: "flex", gap: 4 }}>
                            <input
                              type="text"
                              value={claimDomain}
                              onChange={(e) => setClaimDomain(e.target.value)}
                              placeholder={c.claimDomainPh}
                              style={{
                                flex: 1,
                                background: "#0B1620",
                                color: "#E9F0F5",
                                border: "1px solid #2A4358",
                                padding: "3px 6px",
                                fontSize: 11.5,
                              }}
                            />
                            <select
                              aria-label={c.claimBtn}
                              value={claimMethod}
                              onChange={(e) =>
                                setClaimMethod(
                                  e.target.value as "dns_txt" | "meta_tag",
                                )
                              }
                              style={{
                                background: "#0B1620",
                                color: "#E9F0F5",
                                border: "1px solid #2A4358",
                                padding: "3px 6px",
                                fontSize: 11.5,
                              }}
                            >
                              <option value="dns_txt">
                                {c.claimMethodDns}
                              </option>
                              <option value="meta_tag">
                                {c.claimMethodMeta}
                              </option>
                            </select>
                            <button
                              type="button"
                              onClick={() => void initiateClaim(ent.id)}
                              style={{
                                background: "#E9F0F5",
                                color: "#000000",
                                border: "1px solid #E9F0F5",
                                borderRadius: "0px",
                                padding: "3px 8px",
                                fontSize: 11.5,
                                cursor: "pointer",
                              }}
                            >
                              {c.claimStart}
                            </button>
                          </div>
                          {claimInstructions && (
                            <code
                              style={{
                                color: "#FDE68A",
                                fontSize: 11,
                                wordBreak: "break-all",
                              }}
                            >
                              {claimInstructions}
                            </code>
                          )}
                        </div>
                      )}
                    </article>
                  );
                };
                // Prompt 22.1: agents without two independent sources stay apart from verified ones.
                const { verified: verifiedRows, unverified: otherRows } =
                  splitAgentsByVerification(data.derived.rankedAgents);
                return (
                  <>
                    <div
                      data-testid="evidence-verified-agents"
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                      }}
                    >
                      {verifiedRows.length === 0 ? (
                        <span style={{ color: "#8CA2B3", fontSize: 11.5 }}>
                          {c.noVerifiedAgents}
                        </span>
                      ) : (
                        verifiedRows.slice(0, 15).map(renderAgentCard)
                      )}
                    </div>
                    {otherRows.length > 0 && (
                      <section
                        data-testid="evidence-unverified-agents"
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 6,
                          marginTop: 8,
                        }}
                      >
                        <h4
                          style={{
                            margin: 0,
                            color: "#8CA2B3",
                            fontSize: 11.5,
                            fontWeight: 600,
                          }}
                        >
                          {`${c.unverifiedAgentsHeading} (${otherRows.length})`}
                        </h4>
                        <p
                          style={{ margin: 0, color: "#8CA2B3", fontSize: 11 }}
                        >
                          {c.unverifiedAgentsNote}
                        </p>
                        {otherRows.slice(0, 15).map(renderAgentCard)}
                      </section>
                    )}
                  </>
                );
              })()}
              <p style={{ margin: 0, color: "#8CA2B3", fontSize: 11 }}>
                {c.ratingGateNote}
              </p>
            </div>
          )}

          {tab === "authorities" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              {data.derived.authoritiesForShip.length === 0 ? (
                <span style={{ color: "#8CA2B3" }}>{c.authoritiesNone}</span>
              ) : (
                data.derived.authoritiesForShip.slice(0, 12).map((auth) => (
                  <article
                    key={auth.authorityName}
                    style={{
                      borderLeft: `2px solid ${auth.verified ? "#4ADE9A" : "#38BDF8"}`,
                      paddingLeft: 8,
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                    }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 6,
                      }}
                    >
                      <strong style={{ color: "#E9F0F5" }}>
                        {auth.authorityName}
                      </strong>
                      <span
                        style={{
                          color: auth.verified ? "#9fe8c4" : "#F5D58A",
                          fontSize: 11,
                        }}
                      >
                        {auth.verified ? c.verified : c.unverified}
                      </span>
                    </div>
                    <span
                      style={{ color: "#CBD5E1" }}
                    >{`${c.whenNotify}: ${auth.whenToNotify}`}</span>
                    <span
                      style={{ color: "#8CA2B3" }}
                    >{`${c.formSystem}: ${auth.formOrSystem}`}</span>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                      {auth.evidenceKinds.map((k) => (
                        <span
                          key={k}
                          style={{
                            border: "1px solid #2A4358",
                            padding: "1px 5px",
                            fontSize: 11,
                          }}
                        >
                          {kindLabels[k]}
                        </span>
                      ))}
                      {auth.evidenceLinks.slice(0, 2).map((u) => (
                        <a
                          key={u}
                          href={u}
                          target="_blank"
                          rel="noreferrer"
                          style={{ color: "#9CD8F0", fontSize: 11 }}
                        >
                          {c.sourceLink}
                        </a>
                      ))}
                    </div>
                  </article>
                ))
              )}
            </div>
          )}

          {tab === "customers" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <div
                style={{
                  border: "1px solid #3B2F14",
                  padding: 6,
                  display: "flex",
                  flexDirection: "column",
                  gap: 4,
                }}
              >
                <strong style={{ color: "#FDE68A" }}>
                  {c.salesRadarTitle}
                </strong>
                {data.derived.salesRadar.length === 0 ? (
                  <span style={{ color: "#8CA2B3" }}>{c.salesRadarNone}</span>
                ) : (
                  data.derived.salesRadar.slice(0, 8).map((alert) => (
                    <span
                      key={`${alert.vesselName}-${alert.etaUtc}`}
                      style={{ color: "#F5D58A" }}
                    >
                      {alert.message}
                    </span>
                  ))
                )}
              </div>
              {data.derived.customers.length === 0 ? (
                <span style={{ color: "#8CA2B3" }}>{c.customersNone}</span>
              ) : (
                data.derived.customers.slice(0, 12).map((cust) => (
                  <div
                    key={cust.operatorName}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      borderBottom: "1px solid #15293A",
                      paddingBottom: 3,
                    }}
                  >
                    <span style={{ color: "#E9F0F5" }}>
                      {cust.operatorName}
                    </span>
                    <span style={{ color: "#8CA2B3" }}>
                      {`${cust.calls90d} ${c.calls90d}${cust.nextExpectedArrivalUtc ? ` · ETA ${cust.nextExpectedArrivalUtc.slice(0, 10)}` : ""}`}
                    </span>
                  </div>
                ))
              )}
            </div>
          )}

          {tab === "competitors" && (
            <div style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              {data.derived.competitors.forAgents.length === 0 &&
              data.derived.competitors.forFerries.length === 0 &&
              data.derived.competitors.forOwners.length === 0 ? (
                <span style={{ color: "#8CA2B3" }}>{c.competitorsNone}</span>
              ) : (
                [
                  ...data.derived.competitors.forAgents.slice(0, 8),
                  ...data.derived.competitors.forFerries.slice(0, 5),
                  ...data.derived.competitors.forOwners.slice(0, 5),
                ].map((comp) => (
                  <div
                    key={`${comp.perspective}-${comp.name}`}
                    style={{
                      display: "flex",
                      justifyContent: "space-between",
                      borderBottom: "1px solid #15293A",
                      paddingBottom: 3,
                    }}
                  >
                    <span
                      style={{ color: "#E9F0F5" }}
                    >{`[${comp.perspective}] ${comp.name}`}</span>
                    <span
                      style={{ color: "#8CA2B3" }}
                    >{`${comp.basis} · ${comp.sharedPortOrRoute}`}</span>
                  </div>
                ))
              )}
            </div>
          )}

          {data.local_language_queries.length > 0 && (
            <div style={{ color: "#8CA2B3", fontSize: 11 }}>
              {`${c.localQueries}: ${data.local_language_queries.map((q) => `${q.originalText} (${q.englishTranslation})`).join(" · ")}`}
            </div>
          )}
        </>
      )}
    </section>
  );
};
