import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
import type { FleetDraft, FleetDraftCandidate } from '../../contracts/fleetDrafts';
import { prepareFleetDrafts, type AisSighting, type DraftShip, type PortCall } from '../../domain/fleet/fleetDrafts';
import { FLEET_DRAFTS_COPY } from '../../domain/fleet/fleetDraftsCopy';
import { certificateKind, daysBetween, type ShipCertificate } from '../../domain/portEntry/certificateTracker';
import { requestAgencyPrefill } from '../../domain/marketplace/agencyRequestPrefill';
import { SCREEN_PATHS } from '../../world/menu';
import { roleAtLeast, type CompanyRole } from '../../domain/company/shipFields';

/** Everything the panel reads or writes, so tests and stories can pass their own. */
export interface FleetDraftsApi {
  readonly list: () => Promise<FleetDraft[]>;
  readonly submit: (drafts: FleetDraftCandidate[]) => Promise<{ drafts: FleetDraft[]; added: number }>;
  readonly decide: (id: string, decision: 'approve' | 'dismiss', taskTitle?: string) => Promise<FleetDraft[]>;
  readonly ships: () => Promise<DraftShip[]>;
  readonly certificates: () => ShipCertificate[];
  readonly sightings: () => Promise<AisSighting[]>;
  readonly portCalls: () => Promise<PortCall[]>;
  readonly knownPorts: () => Promise<ReadonlySet<string>>;
}

export interface FleetDraftsPanelProps {
  readonly api: FleetDraftsApi;
  readonly role: CompanyRole;
  /** Today's date (UTC, YYYY-MM-DD); defaults to the clock. */
  readonly todayUtc?: string;
}

const muted = 'var(--caelus-ink-muted, #9EB3CA)';
const warn = 'var(--caelus-status-advisory-fg, #FCD34D)';
const btn: React.CSSProperties = { padding: '4px 10px', fontSize: '12px', fontWeight: 700, borderRadius: '0px' };

/** Prompt 27 (Part B.2 / 24.2): review list of drafts the app prepared, behind `fleet_drafts`. */
export const FleetDraftsPanel: React.FC<FleetDraftsPanelProps> = ({ api, role, todayUtc }) => {
  const { locale } = useI18n();
  const copy = FLEET_DRAFTS_COPY[locale] ?? FLEET_DRAFTS_COPY.en;
  const lang = locale === 'tr' ? 'tr' : 'en';
  const canDecide = roleAtLeast(role, 'fleet_manager');
  const today = todayUtc ?? new Date().toISOString().slice(0, 10);
  const [drafts, setDrafts] = useState<FleetDraft[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  const [actionFailed, setActionFailed] = useState(false);
  const df = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }), [locale]);

  const prepare = useCallback(async () => {
    setBusy(true);
    setNote(null);
    try {
      const [ships, sightings, portCalls, knownPorts] = await Promise.all([
        api.ships(),
        api.sightings().catch(() => [] as AisSighting[]),
        api.portCalls().catch(() => [] as PortCall[]),
        api.knownPorts().catch(() => new Set<string>()),
      ]);
      const candidates = prepareFleetDrafts({ ships, certificates: api.certificates(), sightings, portCalls, knownPorts, todayUtc: today });
      if (candidates.length === 0) {
        setNote(copy.addedNone);
        return;
      }
      const r = await api.submit(candidates);
      setDrafts(r.drafts);
      setNote(r.added > 0 ? copy.added(r.added) : copy.addedNone);
    } catch {
      setActionFailed(true);
    } finally {
      setBusy(false);
    }
  }, [api, today, copy]);

  useEffect(() => {
    let active = true;
    api
      .list()
      .then((list) => {
        if (!active) return;
        setDrafts(list);
        if (canDecide) void prepare();
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
    // Prepare once when the panel opens; the button prepares again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, canDecide]);

  const certName = (d: FleetDraft) => {
    const kindId = String(d.payload.certificate_kind ?? '');
    const kind = certificateKind(kindId);
    const custom = typeof d.payload.certificate_title === 'string' ? d.payload.certificate_title : null;
    return (kind ? kind.title[lang] : null) ?? custom ?? kindId;
  };
  const shipName = (d: FleetDraft) => d.ship_name ?? d.ship_imo ?? d.ship_id;

  const decide = async (d: FleetDraft, decision: 'approve' | 'dismiss') => {
    setActionFailed(false);
    setNote(null);
    try {
      const title =
        decision === 'approve' && d.kind === 'cert_renewal' ? copy.certTask(certName(d), String(d.payload.expires_on ?? '')) : undefined;
      const list = await api.decide(d.id, decision, title);
      setDrafts(list);
      if (decision === 'approve' && d.kind === 'agency_request') {
        const port = String(d.payload.port_unlocode ?? '');
        requestAgencyPrefill({ unlocode: port, shipImo: d.ship_imo });
        setNote(copy.agencyApproved(port));
      } else if (decision === 'approve' && d.kind === 'route_proposal') {
        const leg = { origin: String(d.payload.origin_unlocode ?? ''), dest: String(d.payload.destination_unlocode ?? '') };
        window.location.hash = `${SCREEN_PATHS.globe}?${new URLSearchParams(leg)}`;
        setNote(copy.routeOpened);
      } else if (decision === 'approve') {
        setNote(copy.taskAdded);
      }
    } catch {
      setActionFailed(true);
    }
  };

  if (failed) {
    return (
      <p data-testid="fleet-drafts-load-failed" style={{ margin: 0, fontSize: '12px', color: warn }}>
        {copy.loadFailed}
      </p>
    );
  }
  if (!drafts) {
    return (
      <section data-testid="fleet-drafts-panel" aria-busy="true" style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
        <span className="caelus-label-xs">{copy.title}</span>
        <p style={{ margin: 0, color: muted }}>{copy.intro}</p>
      </section>
    );
  }

  const pending = drafts.filter((d) => d.status === 'pending');
  const decided = drafts.filter((d) => d.status !== 'pending').slice(0, 10);

  const describe = (d: FleetDraft) => {
    if (d.kind === 'cert_renewal') {
      const date = String(d.payload.expires_on ?? '');
      const days = daysBetween(today, date);
      return {
        title: copy.certTitle(certName(d), shipName(d)),
        body: days < 0 ? copy.certExpired(date, -days) : copy.certBody(date, days),
        basis: copy.certBasis,
      };
    }
    const time = (raw: string) => (Number.isNaN(Date.parse(raw)) ? raw : df.format(new Date(raw)));
    if (d.kind === 'route_proposal') {
      const from = String(d.payload.origin_unlocode ?? '');
      const to = String(d.payload.destination_unlocode ?? '');
      const when = time(String(d.payload.last_call_at ?? ''));
      const times = Number(d.payload.times_sailed ?? 0);
      const legs = Number(d.payload.legs_from_origin ?? 0);
      const body =
        d.payload.basis === 'own_calls'
          ? copy.routeFromCalls(from, to, when, times, legs)
          : `${copy.routeFromAis(from, to, when)}${times > 0 ? ` ${copy.routeSailed(times, legs)}` : ''}`;
      return { title: copy.routeTitle(from, to, shipName(d)), body, basis: copy.routeBasis };
    }
    const when = time(String(d.payload.reported_at ?? ''));
    return {
      title: copy.agencyTitle(String(d.payload.port_unlocode ?? ''), shipName(d)),
      body: copy.agencyBody(String(d.payload.ais_destination ?? ''), when, String(d.payload.source ?? '')),
      basis: '',
    };
  };

  return (
    <section data-testid="fleet-drafts-panel" style={{ display: 'flex', flexDirection: 'column', gap: '8px', fontSize: '12px' }}>
      <span className="caelus-label-xs">{copy.title}</span>
      <p style={{ margin: 0, color: muted }}>{copy.intro}</p>
      {!canDecide && (
        <p data-testid="fleet-drafts-read-only" style={{ margin: 0, color: muted }}>
          {copy.readOnly}
        </p>
      )}
      {canDecide && (
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px' }}>
          <button type="button" className="caelus-btn-ghost" data-testid="fleet-drafts-prepare" disabled={busy} onClick={() => void prepare()} style={btn}>
            {busy ? copy.preparing : copy.prepare}
          </button>
          {note && <span data-testid="fleet-drafts-note">{note}</span>}
        </div>
      )}
      {actionFailed && (
        <span role="alert" style={{ color: warn }}>
          {copy.actionFailed}
        </span>
      )}

      <strong style={{ color: 'var(--caelus-gold-text, #F5E7C6)' }}>{copy.pendingHeading}</strong>
      {pending.length === 0 ? (
        <p data-testid="fleet-drafts-empty" style={{ margin: 0, color: muted }}>
          {copy.empty}
        </p>
      ) : (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '8px' }}>
          {pending.map((d) => {
            const t = describe(d);
            return (
              <li
                key={d.id}
                data-testid={`fleet-draft-${d.id}`}
                style={{ border: '1px solid var(--caelus-border-subtle, #16304D)', padding: '8px 10px', display: 'flex', flexDirection: 'column', gap: '4px' }}
              >
                <strong>{t.title}</strong>
                <span>{t.body}</span>
                {t.basis && <span style={{ color: muted }}>{t.basis}</span>}
                {canDecide && (
                  <div style={{ display: 'flex', gap: '8px' }}>
                    <button type="button" className="caelus-btn-primary" data-testid={`fleet-draft-approve-${d.id}`} onClick={() => void decide(d, 'approve')} style={btn}>
                      {copy.approve}
                    </button>
                    <button type="button" className="caelus-btn-ghost" data-testid={`fleet-draft-dismiss-${d.id}`} onClick={() => void decide(d, 'dismiss')} style={btn}>
                      {copy.dismiss}
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {decided.length > 0 && (
        <>
          <strong style={{ color: muted }}>{copy.decidedHeading}</strong>
          <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: '4px', color: muted }}>
            {decided.map((d) => {
              const who = d.decided_by_name ?? copy.someone;
              const when = d.decided_at ? df.format(new Date(d.decided_at)) : '';
              return (
                <li key={d.id} data-testid={`fleet-draft-decided-${d.id}`}>
                  {`${describe(d).title} · ${d.status === 'approved' ? copy.approvedBy(who, when) : copy.dismissedBy(who, when)}`}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
};
