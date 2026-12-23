/**
 * CAELUS Ağı — Desktop / Tauri Station Bridge Specification (Task 08 <-> Task 12).
 *
 * IMPORTANT LICENCE BOUNDARY:
 *  - `AIS-catcher` is GPL-3.0 and MUST NEVER be linked, statically compiled, or bundled inside
 *    CAELUS. The Tauri desktop app launches or listens to a user-installed external `AIS-catcher`
 *    process (or any serial/UDP NMEA 0183 feed) strictly over localhost UDP (`127.0.0.1:10110`).
 *  - Station identity uses Ed25519 keys generated locally via WebCrypto / `caelus_vault` (never
 *    passwords or email).
 */

export interface DesktopStationConfig {
  udpListenAddr: string;
  endpointBaseUrl: string;
  stationKind: 'shore' | 'ship' | 'desktop';
  label: string;
  externalAisCatcherPath: string | null;
  locationOptIn: boolean;
}

export const DEFAULT_DESKTOP_STATION_CONFIG: DesktopStationConfig = {
  udpListenAddr: '127.0.0.1:10110',
  endpointBaseUrl: 'https://app.caelusmaritime.dev',
  stationKind: 'desktop',
  label: 'CAELUS Desktop Receiver',
  externalAisCatcherPath: null,
  locationOptIn: false,
};

export interface DesktopStationCommandPlan {
  /** User-installed external AIS-catcher CLI args (GPL-3.0, separate process only). */
  aisCatcherArgs: string[];
  /** CAELUS station forwarder CLI args (outbound-only HTTPS 443). */
  stationForwarderArgs: string[];
  /** IACS UR E26 / E27 isolation reminder for shipboard installs. */
  isolationNotice: string;
}

export function buildDesktopStationCommands(
  cfg: Partial<DesktopStationConfig> = {}
): DesktopStationCommandPlan {
  const merged = { ...DEFAULT_DESKTOP_STATION_CONFIG, ...cfg };
  const [host, portStr] = merged.udpListenAddr.split(':');
  const udpHost = host || '127.0.0.1';
  const udpPort = portStr || '10110';
  return {
    aisCatcherArgs: ['-u', udpHost, udpPort, '-q'],
    stationForwarderArgs: [
      'run',
      '--udp',
      `${udpHost}:${udpPort}`,
      '--endpoint',
      merged.endpointBaseUrl,
      '--batch-max',
      '500',
      '--flush-ms',
      '10000',
    ],
    isolationNotice:
      'AIS-catcher is GPL-3.0 and runs strictly as a separate user-installed process over UDP. On ships, connect ONLY to crew/Starlink internet — never to bridge navigation or OT networks (IACS UR E26/E27).',
  };
}
