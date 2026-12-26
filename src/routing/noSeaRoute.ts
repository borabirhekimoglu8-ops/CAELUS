/**
 * No way over water was found between two places: one lies inland or up a river the coastline does
 * not follow, or a closed passage leaves no other way. There is no distance and no time then.
 */
export class NoSeaRouteError extends Error {
  constructor(from: string, to: string) {
    super(`No sea route found between ${from} and ${to}`);
    this.name = 'NoSeaRouteError';
  }
}

export function isNoSeaRoute(error: unknown): boolean {
  return error instanceof Error && error.name === 'NoSeaRouteError';
}

/** What the route screens know of the way between the two chosen ports. */
export type RouteState = 'ready' | 'calculating' | 'no-sea-route' | 'failed';
