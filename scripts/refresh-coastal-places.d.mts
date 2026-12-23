export interface CoastalPack {
  readonly index: { readonly release: string; readonly places: number; readonly cells: readonly string[] } & Readonly<Record<string, unknown>>;
  readonly files: Readonly<Record<string, string>>;
}
export const COAST_PACK_URL: string;
export function writeCoastalPlaces(dir: string, pack: CoastalPack): void;
export function refuseCoastPack(pack: unknown, current: { readonly release: string; readonly places: number }): string | null;
export function refreshCoastalPlaces(root: string, fetchFn?: (url: string, init?: RequestInit) => Promise<Response>): Promise<string>;
