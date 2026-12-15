import { useState } from 'react';
import { loadShipCertificates } from '../../data/browserCertificateStore';
import type { TwinSeaContext } from '../../data/voyageClient';
import type {
  ArrivalOptimizationResult,
  PortEntryDecisionResult,
  PortEntrySituationInput,
} from '../../domain/portEntry/portEntryPrecheck';
import type { PortEntryResponse } from './PortEntryPanel';

type Lang = 'tr' | 'en';

const COPY: Record<Lang, Record<string, string>> = {
  tr: {
    heading: 'Liman Giriş Kararı (Z3 Durum Motoru)',
    subtitle: 'Bilinmeyen veriler tahmin edilmez; gerçek Z3 çözücüyle deterministik karar ve en küçük kural çekirdeği üretilir.',
    draft: 'Su çekimi (m)',
    beam: 'Gemi genişliği (m)',
    berthLoa: 'Rıhtım maks. boy (m)',
    berthBeam: 'Rıhtım maks. genişlik (m)',
    depth: 'Liman derinliği (m)',
    tide: 'Gelgit (m, isteğe bağlı)',
    etaDate: 'Varış tarihi (YYYY-AA-GG)',
    daysInPort: 'Limanda kalış (gün)',
    hs: 'Varış dalga Hs (m)',
    wind: 'Varış rüzgarı (kn)',
    sulphur: 'Yakıt kükürt (%, isteğe bağlı)',
    runBtn: 'Z3 ile Liman Girişini Değerlendir',
    running: 'Z3 çözücü çalışıyor...',
    verdictAllowed: 'GİRİŞE UYGUN (SAT)',
    verdictNotAllowed: 'GİRİŞE UYGUN DEĞİL (UNSAT)',
    verdictUnknown: 'EKSİK VERİ (UNKNOWN_INPUT)',
    verdictRejected: 'REDDEDİLDİ (GÜVENLİ KAPANIŞ)',
    missingLabel: 'Eksik veriler',
    assumptionsLabel: 'Açık varsayımlar',
    proofLabel: 'SMT-LIB2 ispat özeti',
    optToggle: 'Varış Yakıt Optimizasyonu (Z3 Optimize)',
    distanceNm: 'Mesafe (NM)',
    minSpeed: 'Min hız (kn)',
    maxSpeed: 'Maks hız (kn)',
    serviceSpeed: 'Servis hızı (kn)',
    fuelPerNm: 'Servis yakıtı (t/NM)',
    berthOpenH: 'Rıhtım açılış (+saat)',
    berthCloseH: 'Rıhtım kapanış (+saat)',
    tideOpenH: 'Gelgit açılış (+saat, ops.)',
    tideCloseH: 'Gelgit kapanış (+saat, ops.)',
    fuelOnBoard: 'Uyumlu yakıt stoku (t)',
    optRunBtn: 'En Düşük Yakıtlı Varışı Hesapla',
    optRunning: 'Z3 Optimize çalışıyor...',
    optSpeed: 'Önerilen hız',
    optEta: 'Önerilen ETA',
    optFuel: 'Beklenen yakıt',
    optBinding: 'Bağlayıcı kısıtlar',
    optNone: 'Uygun varış planı bulunamadı',
  },
  en: {
    heading: 'Port-Entry Decision (Z3 Situation Engine)',
    subtitle: 'Unknown inputs are never guessed; real Z3 produces a deterministic verdict and minimal unsat core.',
    draft: 'Draft (m)',
    beam: 'Vessel beam (m)',
    berthLoa: 'Berth max LOA (m)',
    berthBeam: 'Berth max beam (m)',
    depth: 'Port depth (m)',
    tide: 'Tide (m, optional)',
    etaDate: 'ETA date (YYYY-MM-DD)',
    daysInPort: 'Days in port',
    hs: 'Forecast Hs at ETA (m)',
    wind: 'Forecast wind at ETA (kn)',
    sulphur: 'Fuel sulphur (%, optional)',
    runBtn: 'Check Port Entry with Z3',
    running: 'Running Z3 solver...',
    verdictAllowed: 'ALLOWED (SAT)',
    verdictNotAllowed: 'NOT ALLOWED (UNSAT)',
    verdictUnknown: 'UNKNOWN INPUT',
    verdictRejected: 'REJECTED (FAIL-CLOSED)',
    missingLabel: 'Missing facts',
    assumptionsLabel: 'Explicit assumptions',
    proofLabel: 'SMT-LIB2 proof hash',
    optToggle: 'Arrival Fuel Optimisation (Z3 Optimize)',
    distanceNm: 'Distance (NM)',
    minSpeed: 'Min speed (kn)',
    maxSpeed: 'Max speed (kn)',
    serviceSpeed: 'Service speed (kn)',
    fuelPerNm: 'Service burn (t/NM)',
    berthOpenH: 'Berth open (+h)',
    berthCloseH: 'Berth close (+h)',
    tideOpenH: 'Tide open (+h, opt.)',
    tideCloseH: 'Tide close (+h, opt.)',
    fuelOnBoard: 'Compliant fuel on board (t)',
    optRunBtn: 'Optimize Arrival (Z3)',
    optRunning: 'Running Z3 Optimize...',
    optSpeed: 'Optimal speed',
    optEta: 'Optimal ETA',
    optFuel: 'Expected fuel',
    optBinding: 'Binding constraints',
    optNone: 'No feasible arrival plan',
  },
};

function parseOptNum(v: string): number | null {
  const s = v.trim();
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

const INPUT_STYLE: React.CSSProperties = {
  padding: '6px 8px',
  borderRadius: 0,
  border: '1px solid #2A4358',
  background: '#08121B',
  color: '#E9F0F5',
  fontSize: 12,
  width: '100%',
  boxSizing: 'border-box',
};

const BTN_STYLE: React.CSSProperties = {
  padding: '8px 12px',
  borderRadius: 0,
  border: '1px solid #4DD0E1',
  background: '#0B1D2C',
  color: '#E9F0F5',
  fontSize: 12,
  fontWeight: 600,
  cursor: 'pointer',
  textAlign: 'center',
};

export function PortEntrySituationCard(props: {
  imo: string;
  data: PortEntryResponse;
  lang: Lang;
  seaContext: TwinSeaContext | null;
}) {
  const { imo, data, lang, seaContext } = props;
  const c = COPY[lang];

  const [draft, setDraft] = useState('');
  const [beam, setBeam] = useState('');
  const [berthLoa, setBerthLoa] = useState('');
  const [berthBeam, setBerthBeam] = useState('');
  const [depth, setDepth] = useState('');
  const [tide, setTide] = useState('');
  const [etaDate, setEtaDate] = useState('');
  const [daysInPort, setDaysInPort] = useState('1');
  const [hsOverride, setHsOverride] = useState('');
  const [windOverride, setWindOverride] = useState('');
  const [sulphur, setSulphur] = useState('');

  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<PortEntryDecisionResult | null>(null);
  const [errMsg, setErrMsg] = useState<string | null>(null);

  // Arrival optimisation state
  const [optOpen, setOptOpen] = useState(false);
  const [distanceNm, setDistanceNm] = useState('');
  const [minSpeed, setMinSpeed] = useState('');
  const [maxSpeed, setMaxSpeed] = useState('');
  const [serviceSpeed, setServiceSpeed] = useState('');
  const [fuelPerNm, setFuelPerNm] = useState('');
  const [berthOpenH, setBerthOpenH] = useState('');
  const [berthCloseH, setBerthCloseH] = useState('');
  const [tideOpenH, setTideOpenH] = useState('');
  const [tideCloseH, setTideCloseH] = useState('');
  const [fuelOnBoard, setFuelOnBoard] = useState('');
  const [optBusy, setOptBusy] = useState(false);
  const [optResult, setOptResult] = useState<ArrivalOptimizationResult | null>(null);

  const liveHs = seaContext?.sample.waveHeightM ?? null;
  const liveWind = seaContext?.sample.windKn ?? null;

  const handleEvaluate = async () => {
    setBusy(true);
    setErrMsg(null);
    try {
      const enteredCerts = loadShipCertificates(imo).map((cert) => ({
        kind: cert.kind,
        present: true,
        expires_on: cert.expiresOn,
      }));
      const hsVal = parseOptNum(hsOverride) ?? liveHs;
      const windVal = parseOptNum(windOverride) ?? liveWind;

      const payload: PortEntrySituationInput = {
        vessel: {
          imo,
          name: data.vessel.name.value,
          loa_m: data.vessel.lengthMeters.value,
          beam_m: parseOptNum(beam),
          draft_m: parseOptNum(draft),
          ship_type: data.vessel.category.value && data.vessel.category.value !== 'unknown'
            ? data.vessel.category.value
            : null,
          gross_tonnage: data.vessel.grossTonnage.value,
          flag_iso2: data.vessel.flagIso2.value,
          fuel_sulphur_pct: parseOptNum(sulphur),
          certificates: enteredCerts,
        },
        port: {
          unlocode: data.port.unlocode,
          name: data.port.name,
          country_iso2: data.port.countryIso2,
          in_eca: data.eca.inside,
          berth_max_loa_m: parseOptNum(berthLoa),
          berth_max_beam_m: parseOptNum(berthBeam),
          depth_m: parseOptNum(depth),
          tide_m: parseOptNum(tide),
        },
        eta_date: etaDate.trim() || null,
        days_in_port: parseOptNum(daysInPort),
        forecast_at_eta: {
          hs_m: hsVal,
          wind_kn: windVal,
        },
      };

      // Step 1: Ask the Worker pre-check endpoint (never runs Z3 on the Worker).
      let effectiveInput = payload;
      try {
        const resp = await fetch('/api/v1/port-entry/decide', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...payload, skip_enrichment: true }),
        });
        if (resp.ok) {
          const workerJson = (await resp.json()) as {
            status?: string;
            needs_solver?: boolean;
            missing_facts?: string[];
            summary_en?: string;
            summary_tr?: string;
            normalized_input?: PortEntrySituationInput;
            input_sha256?: string;
          };
          if (workerJson.status === 'UNKNOWN_INPUT') {
            setResult({
              verdict: 'UNKNOWN_INPUT',
              allowed: false,
              solver_ran: false,
              solver_version: 'not_invoked',
              backend: 'ts_precheck',
              unsat_core_ids: [],
              missing_facts: workerJson.missing_facts ?? [],
              reasons: [],
              summary_en: workerJson.summary_en ?? '',
              summary_tr: workerJson.summary_tr ?? '',
              assumptions: [],
              witness_model: {},
              elapsed_micros: 0,
              smt2_proof_script: '',
              proof_sha256: '',
              input_sha256: workerJson.input_sha256,
            });
            setBusy(false);
            return;
          }
          if (workerJson.normalized_input) {
            effectiveInput = workerJson.normalized_input;
          }
        }
      } catch {
        // Offline / local mode: proceed directly to lazy Z3 solver.
      }

      // Step 2: Lazily load Z3 solver (native daemon if online, else browser Z3 WASM).
      const { solvePortEntryWithZ3 } = await import('../../domain/portEntry/z3PortEntryBrowser');
      const decision = await solvePortEntryWithZ3(effectiveInput);
      setResult(decision);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleOptimize = async () => {
    setOptBusy(true);
    setErrMsg(null);
    try {
      const dist = parseOptNum(distanceNm);
      const vMin = parseOptNum(minSpeed);
      const vMax = parseOptNum(maxSpeed);
      const vSvc = parseOptNum(serviceSpeed) ?? vMax;
      const burn = parseOptNum(fuelPerNm);
      const bOpen = parseOptNum(berthOpenH);
      const bClose = parseOptNum(berthCloseH);
      const dM = parseOptNum(depth);
      const drM = parseOptNum(draft);
      const hsVal = parseOptNum(hsOverride) ?? liveHs ?? 0;
      const windVal = parseOptNum(windOverride) ?? liveWind ?? 0;
      const fob = parseOptNum(fuelOnBoard);

      if (
        dist == null ||
        vMin == null ||
        vMax == null ||
        vSvc == null ||
        burn == null ||
        bOpen == null ||
        bClose == null ||
        dM == null ||
        drM == null ||
        fob == null
      ) {
        setErrMsg(
          lang === 'tr'
            ? 'Optimizasyon için mesafe, hız aralığı, yakıt, rıhtım penceresi, derinlik ve su çekimi girilmelidir.'
            : 'Enter distance, speed envelope, fuel rate, berth window, port depth, and vessel draft to optimize arrival.'
        );
        setOptBusy(false);
        return;
      }

      const baseMs = Date.now();
      const tOpen = parseOptNum(tideOpenH);
      const tClose = parseOptNum(tideCloseH);
      const enteredCerts = loadShipCertificates(imo)
        .filter((cert) => Boolean(cert.expiresOn))
        .map((cert) => ({
          rule_id: `CERT_${cert.kind.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`,
          expiry_ms: Date.parse(`${cert.expiresOn}T00:00:00Z`),
        }))
        .filter((cert) => Number.isFinite(cert.expiry_ms));

      const { optimizeArrivalWithZ3 } = await import('../../domain/portEntry/z3PortEntryBrowser');
      const optRes = await optimizeArrivalWithZ3({
        distance_nm: dist,
        departure_earliest_ms: baseMs,
        departure_latest_ms: baseMs,
        min_speed_kn: vMin,
        max_speed_kn: vMax,
        service_speed_kn: vSvc,
        fuel_t_per_nm_at_service_speed: burn,
        berth_window_open_ms: baseMs + Math.round(bOpen * 3_600_000),
        berth_window_close_ms: baseMs + Math.round(bClose * 3_600_000),
        tide_window_open_ms: tOpen != null ? baseMs + Math.round(tOpen * 3_600_000) : null,
        tide_window_close_ms: tClose != null ? baseMs + Math.round(tClose * 3_600_000) : null,
        port_depth_m: dM,
        tide_m: parseOptNum(tide) ?? 0,
        vessel_draft_m: drM,
        block_coeff: 0.75,
        required_min_ukc_m: 1.0,
        forecast_hs_m: hsVal,
        forecast_wind_kn: windVal,
        ship_type: data.vessel.category.value ?? 'other_cargo',
        in_eca: data.eca.inside === true,
        fuel_sulphur_pct: parseOptNum(sulphur) ?? (data.eca.inside ? 0.10 : 0.50),
        compliant_fuel_on_board_t: fob,
        days_in_port: Math.max(0, Math.floor(parseOptNum(daysInPort) ?? 0)),
        required_certificates: enteredCerts,
      });
      setOptResult(optRes);
    } catch (err) {
      setErrMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setOptBusy(false);
    }
  };

  const verdictColor =
    result?.verdict === 'ALLOWED'
      ? '#4ADE9A'
      : result?.verdict === 'NOT_ALLOWED'
        ? '#F28B82'
        : '#F5D58A';

  const verdictLabel =
    result?.verdict === 'ALLOWED'
      ? c.verdictAllowed
      : result?.verdict === 'NOT_ALLOWED'
        ? c.verdictNotAllowed
        : result?.verdict === 'UNKNOWN_INPUT'
          ? c.verdictUnknown
          : c.verdictRejected;

  return (
    <section
      data-testid="port-entry-situation-card"
      style={{
        border: '1px solid #2A4358',
        borderRadius: 0,
        padding: 10,
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        background: '#071018',
      }}
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
        <h4 style={{ margin: 0, fontSize: 12.5, fontWeight: 700, color: '#E9F0F5' }}>{c.heading}</h4>
        <span style={{ fontSize: 11.5, color: '#8CA2B3' }}>{c.subtitle}</span>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
        <input data-testid="z3-input-draft" aria-label={c.draft} placeholder={c.draft} inputMode="decimal" value={draft} onChange={(e) => setDraft(e.target.value)} style={INPUT_STYLE} />
        <input data-testid="z3-input-beam" aria-label={c.beam} placeholder={c.beam} inputMode="decimal" value={beam} onChange={(e) => setBeam(e.target.value)} style={INPUT_STYLE} />
        <input data-testid="z3-input-berth-loa" aria-label={c.berthLoa} placeholder={c.berthLoa} inputMode="decimal" value={berthLoa} onChange={(e) => setBerthLoa(e.target.value)} style={INPUT_STYLE} />
        <input data-testid="z3-input-berth-beam" aria-label={c.berthBeam} placeholder={c.berthBeam} inputMode="decimal" value={berthBeam} onChange={(e) => setBerthBeam(e.target.value)} style={INPUT_STYLE} />
        <input data-testid="z3-input-depth" aria-label={c.depth} placeholder={c.depth} inputMode="decimal" value={depth} onChange={(e) => setDepth(e.target.value)} style={INPUT_STYLE} />
        <input data-testid="z3-input-tide" aria-label={c.tide} placeholder={c.tide} inputMode="decimal" value={tide} onChange={(e) => setTide(e.target.value)} style={INPUT_STYLE} />
        <input data-testid="z3-input-eta-date" aria-label={c.etaDate} placeholder={c.etaDate} value={etaDate} onChange={(e) => setEtaDate(e.target.value)} style={INPUT_STYLE} />
        <input data-testid="z3-input-days" aria-label={c.daysInPort} placeholder={c.daysInPort} inputMode="numeric" value={daysInPort} onChange={(e) => setDaysInPort(e.target.value)} style={INPUT_STYLE} />
        <input
          data-testid="z3-input-hs"
          aria-label={c.hs}
          placeholder={liveHs != null ? `${c.hs} (${liveHs.toFixed(1)})` : c.hs}
          inputMode="decimal"
          value={hsOverride}
          onChange={(e) => setHsOverride(e.target.value)}
          style={INPUT_STYLE}
        />
        <input
          data-testid="z3-input-wind"
          aria-label={c.wind}
          placeholder={liveWind != null ? `${c.wind} (${liveWind.toFixed(1)})` : c.wind}
          inputMode="decimal"
          value={windOverride}
          onChange={(e) => setWindOverride(e.target.value)}
          style={INPUT_STYLE}
        />
        <input
          data-testid="z3-input-sulphur"
          aria-label={c.sulphur}
          placeholder={c.sulphur}
          inputMode="decimal"
          value={sulphur}
          onChange={(e) => setSulphur(e.target.value)}
          style={{ ...INPUT_STYLE, gridColumn: '1 / -1' }}
        />
      </div>

      <button
        type="button"
        data-testid="z3-port-entry-check-btn"
        disabled={busy}
        onClick={() => void handleEvaluate()}
        style={BTN_STYLE}
      >
        {busy ? c.running : c.runBtn}
      </button>

      {errMsg && <p style={{ margin: 0, fontSize: 12, color: '#F28B82' }}>{errMsg}</p>}

      {result && (
        <div
          data-testid="z3-port-entry-result"
          data-verdict={result.verdict}
          style={{
            border: `1px solid ${verdictColor}`,
            borderRadius: 0,
            padding: 8,
            display: 'flex',
            flexDirection: 'column',
            gap: 6,
            background: '#050B11',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
            <strong style={{ fontSize: 12, color: verdictColor }}>{verdictLabel}</strong>
            <span style={{ fontSize: 11, color: '#8CA2B3', fontVariantNumeric: 'tabular-nums' }}>
              {result.solver_ran
                ? `Z3 ${result.solver_version} · ${(result.elapsed_micros / 1000).toFixed(1)} ms`
                : 'precheck'}
            </span>
          </div>

          <p data-testid="z3-port-entry-summary" style={{ margin: 0, fontSize: 12, color: '#E9F0F5' }}>
            {lang === 'tr' ? result.summary_tr : result.summary_en}
          </p>

          {result.missing_facts.length > 0 && (
            <div style={{ fontSize: 11.5, color: '#F5D58A' }}>
              {`${c.missingLabel}: ${result.missing_facts.join(', ')}`}
            </div>
          )}

          {result.reasons.length > 0 && (
            <ul style={{ margin: 0, paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 4 }}>
              {result.reasons.map((r) => (
                <li key={r.rule_id} style={{ fontSize: 11.5, color: '#E9F0F5' }}>
                  <span>{lang === 'tr' ? r.detail_tr : r.detail_en}</span>
                  {r.legal_url && (
                    <>
                      {' · '}
                      <a href={r.legal_url} target="_blank" rel="noreferrer" style={{ color: '#5FA9C9' }}>
                        {r.legal_source || r.rule_id}
                      </a>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}

          {result.assumptions.length > 0 && (
            <div style={{ fontSize: 11, color: '#8CA2B3' }}>
              {`${c.assumptionsLabel}: ${result.assumptions.join('; ')}`}
            </div>
          )}

          {result.proof_sha256 && (
            <div style={{ fontSize: 10.5, color: '#5E7587', fontFamily: 'monospace' }}>
              {`${c.proofLabel}: ${result.proof_sha256.slice(0, 16)}…`}
            </div>
          )}
        </div>
      )}

      <div style={{ borderTop: '1px solid #15293A', paddingTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <button
          type="button"
          data-testid="z3-optimize-toggle-btn"
          onClick={() => setOptOpen((v) => !v)}
          style={{
            all: 'unset',
            cursor: 'pointer',
            fontSize: 12,
            fontWeight: 600,
            color: '#9CD8F0',
            display: 'flex',
            justifyContent: 'space-between',
          }}
        >
          <span>{c.optToggle}</span>
          <span>{optOpen ? '−' : '+'}</span>
        </button>

        {optOpen && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 6 }}>
              <input aria-label={c.distanceNm} placeholder={c.distanceNm} inputMode="decimal" value={distanceNm} onChange={(e) => setDistanceNm(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.fuelOnBoard} placeholder={c.fuelOnBoard} inputMode="decimal" value={fuelOnBoard} onChange={(e) => setFuelOnBoard(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.minSpeed} placeholder={c.minSpeed} inputMode="decimal" value={minSpeed} onChange={(e) => setMinSpeed(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.maxSpeed} placeholder={c.maxSpeed} inputMode="decimal" value={maxSpeed} onChange={(e) => setMaxSpeed(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.serviceSpeed} placeholder={c.serviceSpeed} inputMode="decimal" value={serviceSpeed} onChange={(e) => setServiceSpeed(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.fuelPerNm} placeholder={c.fuelPerNm} inputMode="decimal" value={fuelPerNm} onChange={(e) => setFuelPerNm(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.berthOpenH} placeholder={c.berthOpenH} inputMode="decimal" value={berthOpenH} onChange={(e) => setBerthOpenH(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.berthCloseH} placeholder={c.berthCloseH} inputMode="decimal" value={berthCloseH} onChange={(e) => setBerthCloseH(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.tideOpenH} placeholder={c.tideOpenH} inputMode="decimal" value={tideOpenH} onChange={(e) => setTideOpenH(e.target.value)} style={INPUT_STYLE} />
              <input aria-label={c.tideCloseH} placeholder={c.tideCloseH} inputMode="decimal" value={tideCloseH} onChange={(e) => setTideCloseH(e.target.value)} style={INPUT_STYLE} />
            </div>
            <button
              type="button"
              data-testid="z3-optimize-run-btn"
              disabled={optBusy}
              onClick={() => void handleOptimize()}
              style={BTN_STYLE}
            >
              {optBusy ? c.optRunning : c.optRunBtn}
            </button>
            {optResult && (
              <div
                data-testid="z3-optimize-result"
                style={{
                  border: `1px solid ${optResult.verdict === 'ALLOWED' ? '#4ADE9A' : '#F28B82'}`,
                  borderRadius: 0,
                  padding: 8,
                  fontSize: 11.5,
                  color: '#E9F0F5',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 4,
                }}
              >
                {optResult.verdict === 'ALLOWED' && optResult.optimal_speed_kn != null ? (
                  <>
                    <div>{`${c.optSpeed}: ${optResult.optimal_speed_kn.toFixed(2)} kn`}</div>
                    {optResult.optimal_eta_ms != null && (
                      <div>{`${c.optEta}: ${new Date(optResult.optimal_eta_ms).toISOString().slice(0, 16).replace('T', ' ')} UTC`}</div>
                    )}
                    {optResult.expected_fuel_t != null && (
                      <div>{`${c.optFuel}: ${optResult.expected_fuel_t.toFixed(2)} t`}</div>
                    )}
                    <div>{`${c.optBinding}: ${optResult.binding_constraints.join(', ') || '—'}`}</div>
                    <div style={{ fontSize: 10.5, color: '#8CA2B3' }}>{optResult.fuel_model_assumption}</div>
                  </>
                ) : (
                  <div style={{ color: '#F28B82' }}>
                    {`${c.optNone} (${optResult.unsat_core_ids.join(', ')})`}
                  </div>
                )}
                <div style={{ fontSize: 10.5, color: '#5E7587' }}>
                  {`Z3 ${optResult.solver_version} · ${(optResult.elapsed_micros / 1000).toFixed(1)} ms`}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
