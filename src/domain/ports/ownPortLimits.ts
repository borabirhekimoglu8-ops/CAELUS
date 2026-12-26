/**
 * Depth and length limit of a port as the user knows them, for ports whose record gives neither.
 * They stay on the device, are marked as the user's own figure, and never replace a recorded one.
 */
import type { GlobalPort } from '../../contracts';

const KEY = 'caelus_port_limits_v1';

export interface OwnPortLimits {
  readonly depthMeters: number;
  /** Null when the user knows the depth only. */
  readonly lengthMeters: number | null;
}

const positive = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0;

/** Deepest berths are about 30 m and the longest ships about 400 m: a larger figure is a slip of the keys. */
export const isPortDepth = (n: unknown): n is number => positive(n) && n <= 60;
export const isPortLength = (n: unknown): n is number => positive(n) && n <= 600;

function readAll(): Record<string, OwnPortLimits> {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}');
    return kept && typeof kept === 'object' ? (kept as Record<string, OwnPortLimits>) : {};
  } catch {
    return {};
  }
}

function ownPortLimits(unlocode: string): OwnPortLimits | null {
  const own = readAll()[unlocode];
  if (!own || !isPortDepth(own.depthMeters)) return null;
  return { depthMeters: own.depthMeters, lengthMeters: isPortLength(own.lengthMeters) ? own.lengthMeters : null };
}

/** Keeps the figures of a port; `null` forgets them. */
export function keepPortLimits(unlocode: string, limits: OwnPortLimits | null): void {
  const { [unlocode]: _old, ...rest } = readAll();
  localStorage.setItem(KEY, JSON.stringify(limits ? { ...rest, [unlocode]: limits } : rest));
}

/** Whether the user may write the limits of this port: its record gives no depth, or the depth is already theirs. */
export const takesOwnLimits = (port: GlobalPort): boolean => port.maxDepthMeters === null || port.ownLimits === true;

/** The port with the user's figures where its record has none; the same object when there is nothing to change. */
export function withOwnLimits(port: GlobalPort | null): GlobalPort | null {
  if (!port || !takesOwnLimits(port)) return port;
  const own = ownPortLimits(port.unlocode);
  const maxDepthMeters = own?.depthMeters ?? null;
  const maxLoaMeters = own?.lengthMeters ?? null;
  if (port.maxDepthMeters === maxDepthMeters && port.maxLoaMeters === maxLoaMeters) return port;
  return { ...port, maxDepthMeters, maxLoaMeters, ownLimits: own !== null };
}
