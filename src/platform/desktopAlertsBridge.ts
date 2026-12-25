/**
 * CAELUS Desktop Background Alerts & Offline Certificate Mirror Bridge (`C2.4`).
 *
 * Strictly gated behind `isTauriRuntime()` (and `featureFlags.native_alerts` for background alert
 * polling). In standard web browsers every call is a safe, zero-network no-op.
 *
 * A1 Simulation Guard (defense in depth, mirrored in Rust `alerts.rs`):
 *   Simulated alerts (`simulated`, `isSimulation`, non-empty `shockScenario`, or `sim*`/`demo*`/
 *   `scenario*` sources) are NEVER forwarded for native OS notifications.
 */
import { readBrowserFeatureFlags } from '../domain/flags/featureFlags';
import { certificateKind, type ShipCertificate } from '../domain/portEntry/certificateTracker';
import { isTauriRuntime } from './dataAccess';

export interface DesktopAlertCandidate {
  readonly id: string;
  readonly title: string;
  readonly body?: string;
  readonly severity: string;
  readonly source?: string | null;
  readonly simulated?: boolean;
  readonly isSimulation?: boolean;
  readonly shockScenario?: string | null;
  readonly createdAtUtc?: string | null;
  readonly kind?: string | null;
}

export interface DesktopAlertsEvalSummary {
  readonly ok: boolean;
  readonly dispatchedCount: number;
  readonly suppressedSimulated: number;
  readonly suppressedDuplicate: number;
  readonly certificateReminderCount: number;
}

/**
 * A1 Simulation Guard: returns `true` for any simulated, demo, or shock-scenario alert that must
 * NEVER trigger an operating-system notification.
 */
export function isSimulatedDesktopAlert(alert: DesktopAlertCandidate): boolean {
  if (alert.simulated === true || alert.isSimulation === true) return true;
  const scenario = typeof alert.shockScenario === 'string' ? alert.shockScenario.trim() : '';
  if (scenario.length > 0 && scenario.toLowerCase() !== 'none') return true;
  const source = typeof alert.source === 'string' ? alert.source.trim().toLowerCase() : '';
  if (source.startsWith('sim') || source.startsWith('demo') || source.startsWith('scenario')) {
    return true;
  }
  return false;
}

/**
 * Filters live alert candidates through the A1 simulation guard and high/critical severity threshold.
 */
export function filterLiveDesktopAlerts(
  alerts: readonly DesktopAlertCandidate[]
): DesktopAlertCandidate[] {
  return alerts.filter((alert) => {
    if (!alert || typeof alert.id !== 'string' || alert.id.trim().length === 0) return false;
    if (isSimulatedDesktopAlert(alert)) return false;
    if (alert.kind === 'certificate_reminder') return true;
    const sev = typeof alert.severity === 'string' ? alert.severity.trim().toLowerCase() : '';
    return sev === 'high' || sev === 'critical';
  });
}

/**
 * Mirrors user-entered ship certificates to the desktop app's encrypted `LocalStore`
 * (`POST /api/v1/desktop/certificates/mirror`) so offline expiry reminders work without network.
 * Completely fail-safe: returns `false` cleanly in web browsers and never throws.
 */
export async function mirrorCertificatesToDesktop(
  certificates: readonly ShipCertificate[],
  fetchImpl?: typeof fetch
): Promise<boolean> {
  if (!fetchImpl && !isTauriRuntime()) return false;
  const doFetch = fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return false;
  try {
    const payload = certificates.map((cert) => {
      const kindMeta = certificateKind(cert.kind);
      return {
        id: cert.id,
        imo: cert.imo,
        kind: cert.kind,
        title: cert.customTitle ?? kindMeta?.title.tr ?? cert.kind,
        customTitle: cert.customTitle,
        expiresOn: cert.expiresOn,
        noExpiry: Boolean(kindMeta?.noExpiry),
      };
    });
    const res = await doFetch('/api/v1/desktop/certificates/mirror', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ certificates: payload }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

function normalizeRemoteAlerts(raw: unknown): { alerts: DesktopAlertCandidate[]; cursorUtc: string | null } {
  if (!raw || typeof raw !== 'object') return { alerts: [], cursorUtc: null };
  const obj = raw as Record<string, unknown>;
  const list = Array.isArray(obj.alerts)
    ? obj.alerts
    : Array.isArray(obj.items)
      ? obj.items
      : [];
  const cursorUtc =
    typeof obj.next_cursor_utc === 'string'
      ? obj.next_cursor_utc
      : typeof obj.cursor_utc === 'string'
        ? obj.cursor_utc
        : typeof obj.server_utc === 'string'
          ? obj.server_utc
          : null;

  const alerts: DesktopAlertCandidate[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id : '';
    if (!id.trim()) continue;
    alerts.push({
      id,
      title: typeof rec.title === 'string' ? rec.title : '',
      body: typeof rec.body === 'string' ? rec.body : typeof rec.summary === 'string' ? rec.summary : '',
      severity: typeof rec.severity === 'string' ? rec.severity : 'info',
      source: typeof rec.source === 'string' ? rec.source : null,
      simulated: rec.simulated === true,
      isSimulation: rec.is_simulation === true || rec.isSimulation === true,
      shockScenario:
        typeof rec.shock_scenario === 'string'
          ? rec.shock_scenario
          : typeof rec.shockScenario === 'string'
            ? rec.shockScenario
            : null,
      createdAtUtc:
        typeof rec.created_at_utc === 'string'
          ? rec.created_at_utc
          : typeof rec.createdAtUtc === 'string'
            ? rec.createdAtUtc
            : null,
      kind: typeof rec.kind === 'string' ? rec.kind : null,
    });
  }
  return { alerts, cursorUtc };
}

/**
 * Polls scoped live alerts (`GET /api/v1/desktop/alerts`) and evaluates them alongside offline
 * mirrored ship certificates via `POST /api/v1/desktop/alerts/evaluate`.
 * Even when offline (`GET /api/v1/desktop/alerts` fails), local offline certificate reminders are
 * still evaluated safely on-device. Never sends simulated/shockScenario alerts.
 */
export async function pollAndEvaluateDesktopAlerts(options?: {
  readonly fetchImpl?: typeof fetch;
  readonly cursorUtc?: string | null;
  readonly todayYmd?: string;
}): Promise<DesktopAlertsEvalSummary | null> {
  if (!options?.fetchImpl && !isTauriRuntime()) return null;
  if (!readBrowserFeatureFlags().native_alerts) return null;

  const doFetch = options?.fetchImpl ?? (typeof fetch === 'function' ? fetch : null);
  if (!doFetch) return null;

  let liveAlerts: DesktopAlertCandidate[] = [];
  let nextCursor: string | null = options?.cursorUtc ?? null;

  try {
    const query = options?.cursorUtc ? `?since=${encodeURIComponent(options.cursorUtc)}` : '';
    const res = await doFetch(`/api/v1/desktop/alerts${query}`, {
      headers: { Accept: 'application/json' },
    });
    if (res.ok) {
      const parsed = normalizeRemoteAlerts(await res.json());
      liveAlerts = filterLiveDesktopAlerts(parsed.alerts);
      if (parsed.cursorUtc) nextCursor = parsed.cursorUtc;
    }
  } catch {
    // Offline or signed out: proceed with empty live alert list so offline certificate reminders still run.
  }

  try {
    const evalRes = await doFetch('/api/v1/desktop/alerts/evaluate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        alerts: liveAlerts.map((a) => ({
          id: a.id,
          title: a.title,
          body: a.body ?? '',
          severity: a.severity,
          source: a.source ?? null,
          simulated: false,
          is_simulation: false,
          shock_scenario: null,
          created_at_utc: a.createdAtUtc ?? null,
          kind: a.kind ?? null,
        })),
        ...(options?.todayYmd ? { today_ymd: options.todayYmd } : {}),
        ...(nextCursor ? { cursor_utc: nextCursor } : {}),
      }),
    });
    if (!evalRes.ok) return null;
    const raw = (await evalRes.json()) as Record<string, unknown>;
    return {
      ok: raw.ok === true,
      dispatchedCount: Array.isArray(raw.dispatched) ? raw.dispatched.length : 0,
      suppressedSimulated:
        typeof raw.suppressed_simulated === 'number' ? raw.suppressed_simulated : 0,
      suppressedDuplicate:
        typeof raw.suppressed_duplicate === 'number' ? raw.suppressed_duplicate : 0,
      certificateReminderCount: Array.isArray(raw.certificate_reminders)
        ? raw.certificate_reminders.length
        : 0,
    };
  } catch {
    return null;
  }
}

/**
 * Starts the periodic desktop background alert & offline certificate reminder poller when running
 * inside Tauri with `featureFlags.native_alerts` enabled. Returns a cleanup function.
 */
export function startDesktopAlertsPoller(options?: {
  readonly intervalMs?: number;
  readonly initialCertificates?: readonly ShipCertificate[];
}): () => void {
  if (!isTauriRuntime() || !readBrowserFeatureFlags().native_alerts) {
    return () => undefined;
  }
  const intervalMs = Math.max(60_000, options?.intervalMs ?? 5 * 60_000);
  let stopped = false;

  const tick = () => {
    if (stopped) return;
    void pollAndEvaluateDesktopAlerts();
  };

  if (options?.initialCertificates && options.initialCertificates.length > 0) {
    void mirrorCertificatesToDesktop(options.initialCertificates).finally(tick);
  } else {
    tick();
  }

  const timer = window.setInterval(tick, intervalMs);
  return () => {
    stopped = true;
    window.clearInterval(timer);
  };
}
