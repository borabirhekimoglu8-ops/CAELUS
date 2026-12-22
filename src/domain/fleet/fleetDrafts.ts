/**
 * Prompt 27 (Part B.2 / 24.2): the self-preparing fleet. From the company's own records the app
 * prepares drafts for members to review:
 *  - certificate renewal: a certificate entered for a fleet ship ends within RENEWAL_WINDOW_DAYS
 *    (or has ended); approving it adds a task on that ship;
 *  - agency request: the ship's own AIS message names a destination that is a UN/LOCODE;
 *    approving it fills the port-call marketplace request form, which the member still sends.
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
  return `agency:${c.ship_id}:${c.payload.port_unlocode}`;
}

export function prepareFleetDrafts(input: {
  ships: readonly DraftShip[];
  certificates: readonly ShipCertificate[];
  sightings: readonly AisSighting[];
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
    if (!latest) continue;
    const port = unlocodeFromAisDestination(latest.destination, input.knownPorts);
    if (!port || !latest.destination) continue;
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
