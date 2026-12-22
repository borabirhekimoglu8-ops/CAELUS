import type { Office } from '../src/domain/agents/officeRules';

export interface AgencyOfficesPack {
  readonly index: { readonly release: string; readonly offices: number; readonly cells: readonly string[] } & Readonly<Record<string, unknown>>;
  readonly cells: Readonly<Record<string, readonly Office[]>>;
}
export const PACK_URL: string;
export function writeAgencyOffices(dir: string, pack: AgencyOfficesPack): void;
export function refusePack(pack: unknown, current: { readonly release: string; readonly offices: number }): string | null;
export function refreshAgencyOffices(root: string, fetchFn?: (url: string, init?: RequestInit) => Promise<Response>): Promise<string>;
