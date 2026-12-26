/**
 * Prompt 27 (Part B.2 / 24.2): the self-preparing fleet. From the company's own records the app
 * prepares drafts for members to review:
 *  - certificate renewal: a certificate entered for a fleet ship ends within RENEWAL_WINDOW_DAYS
 *    (or has ended); approving it adds a task on that ship;
 *  - agency request: the ship's own AIS message names a destination that is a UN/LOCODE;
 *    approving it fills the port-call marketplace request form, which the member still sends;
 *  - route proposal: the ship's next leg from the port of its last recorded call, to the port its
 *    AIS message names or, without one, to where its own records show it usually went from there;
 *    approving it opens that route on the map.
 * Nothing goes out of the review list until a member with the fleet_manager role or above presses
 * approve. Drafts are worded by fixed templates from these fields only; no model writes them.
 */
import type { FleetDraftCandidate } from '../../contracts/fleetDrafts';
import { daysBetween, isIsoDate, latestOfKind, type ShipCertificate } from '../portEntry/certificateTracker';

export const RENEWAL_WINDOW_DAYS = 30;
/** A decided draft blocks a new one with the same key for this long. */
export const DRAFT_COOLDOWN_DAYS = 14;

export interface DraftShip {
  readonly id: string;
  readonly imo: string;
  readonly mmsi: string | null;
  readonly status?: string | null;
}

export interface AisSighting {
  readonly mmsi: string;
  readonly destination: string | null;
  readonly reportedAtUtc: string;
  readonly source: string;
}

/** One call of a ship at a port, as the AIS recorder saw it (ais_port_calls). */
export interface PortCall {
  readonly mmsi: string;
  readonly unlocode: string;
  readonly arrivedUtc: string;
}

/** An older last call says too little about where the ship is now. */
export const LAST_CALL_MAX_AGE_DAYS = 14;
/** Without an AIS destination, the ship must have sailed the leg this often, and more often than not. */
export const MIN_TIMES_SAILED = 2;

const UNLOCODE_RE = /^[A-Z]{2}[A-Z0-9]{3}$/;

/**
 * Reads a UN/LOCODE from an AIS destination ("TRIST", "TR IST", "TR-IST", "TRIST>GRPIR" takes the
 * port after the arrow). The code must be in the UN/LOCODE port list: crews also type five-letter
 * place names ("TUZLA", "MILOS"), and those give null, like any other free text. No port is guessed.
 */
export function unlocodeFromAisDestination(raw: string | null | undefined, knownPorts: ReadonlySet<string>): string | null {
  if (!raw) return null;
  const upper = raw.toUpperCase().trim();
  const target = upper.includes('>') ? upper.split('>').pop() ?? '' : upper;
  const compact = target.replace(/[\s\-_.]/g, '');
  return UNLOCODE_RE.test(compact) && knownPorts.has(compact) ? compact : null;
}

export function draftDedupeKey(c: FleetDraftCandidate): string {
  if (c.kind === 'cert_renewal') {
    return `cert:${c.ship_id}:${c.payload.certificate_kind}:${c.payload.expires_on}`;
  }
  if (c.kind === 'route_proposal') {
    return `route:${c.ship_id}:${c.payload.origin_unlocode}:${c.payload.destination_unlocode}`;
  }
  return `agency:${c.ship_id}:${c.payload.port_unlocode}`;
}

/**
 * The next leg of one ship from its own port calls, or null when they do not say enough. `aisPort`
 * is the destination its AIS message names, given only when that message is newer than the last call.
 */
export function proposeNextLeg(calls: readonly PortCall[], aisPort: string | null, todayUtc: string) {
  const ordered = [...calls].sort((a, b) => (a.arrivedUtc < b.arrivedUtc ? -1 : 1));
  const last = ordered[ordered.length - 1];
  if (!last || daysBetween(last.arrivedUtc.slice(0, 10), todayUtc) > LAST_CALL_MAX_AGE_DAYS) return null;
  const origin = last.unlocode;
  const next = new Map<string, number>();
  let legs = 0;
  for (let i = 1; i < ordered.length; i += 1) {
    const to = ordered[i].unlocode;
    if (ordered[i - 1].unlocode !== origin || to === origin) continue;
    legs += 1;
    next.set(to, (next.get(to) ?? 0) + 1);
  }
  let destination = aisPort;
  if (!destination) {
    const [port, times] = [...next.entries()].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
    if (port && times >= MIN_TIMES_SAILED && times * 2 > legs) destination = port;
  }
  if (!destination || destination === origin) return null;
  return {
    origin_unlocode: origin,
    destination_unlocode: destination,
    last_call_at: last.arrivedUtc,
    basis: aisPort ? ('ais' as const) : ('own_calls' as const),
    times_sailed: next.get(destination) ?? 0,
    legs_from_origin: legs,
  };
}

export function prepareFleetDrafts(input: {
  ships: readonly DraftShip[];
  certificates: readonly ShipCertificate[];
  sightings: readonly AisSighting[];
  /** The ships' own recorded port calls; empty when they could not be read. */
  portCalls: readonly PortCall[];
  /** UN/LOCODEs of the port list; empty when the list could not be read, which gives no agency drafts. */
  knownPorts: ReadonlySet<string>;
  todayUtc: string;
}): FleetDraftCandidate[] {
  const out: FleetDraftCandidate[] = [];
  const active = input.ships.filter((s) => s.status !== 'sold');

  for (const ship of active) {
    const certs = input.certificates.filter((c) => c.imo === ship.imo);
    const kinds = Array.from(new Set(certs.map((c) => c.kind)));
    for (const kind of kinds) {
      const cert = latestOfKind(certs, kind);
      if (!cert || !isIsoDate(cert.expiresOn)) continue;
      if (daysBetween(input.todayUtc, cert.expiresOn) > RENEWAL_WINDOW_DAYS) continue;
      out.push({
        kind: 'cert_renewal',
        ship_id: ship.id,
        payload: {
          certificate_kind: kind,
          certificate_title: cert.customTitle?.trim() ? cert.customTitle.trim().slice(0, 120) : null,
          expires_on: cert.expiresOn,
        },
      });
    }
  }

  for (const ship of active) {
    if (!ship.mmsi) continue;
    const latest = input.sightings
      .filter((s) => s.mmsi === ship.mmsi)
      .sort((a, b) => (a.reportedAtUtc < b.reportedAtUtc ? 1 : -1))[0];
    const port = latest ? unlocodeFromAisDestination(latest.destination, input.knownPorts) : null;

    const calls = input.portCalls.filter((c) => c.mmsi === ship.mmsi && input.knownPorts.has(c.unlocode));
    const sinceLastCall = latest && calls.every((c) => c.arrivedUtc < latest.reportedAtUtc);
    const leg = proposeNextLeg(calls, sinceLastCall ? port : null, input.todayUtc);
    if (leg) out.push({ kind: 'route_proposal', ship_id: ship.id, payload: leg });

    if (!latest || !port || !latest.destination) continue;
    out.push({
      kind: 'agency_request',
      ship_id: ship.id,
      payload: {
        port_unlocode: port,
        ais_destination: latest.destination.trim().slice(0, 40),
        reported_at: latest.reportedAtUtc,
        source: latest.source.slice(0, 60),
      },
    });
  }
  return out;
}
