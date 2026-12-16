/**
 * CAELUS Task 11 PR 5 (`ocean_intro`) — Critical-Alert Maritime Ship Bell (Web Audio API)
 *
 * Synthesizes a brief bronze ship-bell chime (0.62 s) for critical alerts ONLY when the
 * Settings ship-bell toggle is enabled. Zero external audio files, zero network calls.
 */

const rungAlertIds = new Set<string>();

export function isCriticalAlertSeverity(severity: string | null | undefined): boolean {
  if (!severity) return false;
  const s = severity.trim().toLowerCase();
  return s === 'critical' || s === 'high' || s === 'halt' || s === 'red';
}

export function resetShipBellDedupeForTests(): void {
  rungAlertIds.clear();
}

export interface ShipBellPlayOptions {
  readonly enabled?: boolean;
  readonly severity?: string | null;
  readonly forcePreview?: boolean;
}

/**
 * Rings a brief bronze maritime ship bell once per unique critical alert ID.
 * Returns `true` if the bell synthesis was triggered, `false` if suppressed/deduped.
 */
export function playCriticalShipBell(
  alertId = 'critical-alert',
  opts: ShipBellPlayOptions = {}
): boolean {
  const { enabled = true, severity = 'critical', forcePreview = false } = opts;
  if (!enabled && !forcePreview) return false;
  if (!forcePreview && !isCriticalAlertSeverity(severity)) return false;
  if (!forcePreview && alertId && rungAlertIds.has(alertId)) return false;
  if (!forcePreview && alertId) rungAlertIds.add(alertId);

  if (typeof window === 'undefined') return true;
  const AudioCtx =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) return true;

  try {
    const ctx = new AudioCtx();
    const now = ctx.currentTime;
    const master = ctx.createGain();
    master.gain.setValueAtTime(0.0001, now);
    master.gain.linearRampToValueAtTime(0.18, now + 0.006);
    master.gain.exponentialRampToValueAtTime(0.0001, now + 0.62);
    master.connect(ctx.destination);

    // Classic maritime bronze bell overtone partials (fundamental + minor-third hum + fifth + octave)
    const partials: ReadonlyArray<readonly [number, number, OscillatorType]> = [
      [784, 1.0, 'sine'],
      [1568, 0.48, 'sine'],
      [2352, 0.24, 'triangle'],
      [3136, 0.14, 'sine'],
    ];

    for (const [freq, amp, type] of partials) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(amp, now);
      g.gain.exponentialRampToValueAtTime(0.0001, now + 0.58);
      osc.connect(g);
      g.connect(master);
      osc.start(now);
      osc.stop(now + 0.64);
    }

    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 750);
  } catch {
    // Gracefully ignore blocked/headless autoplay policies
  }
  return true;
}
