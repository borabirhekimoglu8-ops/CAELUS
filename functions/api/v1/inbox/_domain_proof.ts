/**
 * DNS TXT proof of sender-domain ownership for the company inbox.
 *
 * A company lists the domains its operations mail comes from. A listed domain only counts
 * once the company publishes `caelus-verify=<token>` as a TXT record on the domain itself or
 * on `_caelus-verify.<domain>`. The record is read through Cloudflare's public DNS-over-HTTPS
 * JSON endpoint: free, keyless, no account.
 */
import { CAELUS_EDGE_UA } from '../_live_maritime_edge';

export const DOH_JSON_ENDPOINT = 'https://cloudflare-dns.com/dns-query';
export const DOMAIN_PROOF_TXT_PREFIX = 'caelus-verify=';
export const DOMAIN_PROOF_SUBDOMAIN_LABEL = '_caelus-verify';
/** A verified domain is re-read at most this often when mail arrives from it. */
export const DOMAIN_PROOF_RECHECK_MS = 7 * 24 * 60 * 60 * 1000;

const DNS_TYPE_TXT = 16;

export function newDomainProofToken(): string {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function domainProofTxtValue(token: string): string {
  return `${DOMAIN_PROOF_TXT_PREFIX}${token}`;
}

/** Joins the quoted character-strings of one DoH TXT answer (`"part1" "part2"` -> `part1part2`). */
export function decodeDohTxtData(data: string): string {
  const parts = data.match(/"((?:[^"\\]|\\.)*)"/g);
  if (!parts) return data.trim();
  return parts.map((p) => p.slice(1, -1).replace(/\\(.)/g, '$1')).join('');
}

export interface DomainProofCheck {
  /** true: the token was found. false: DNS answered and the token is not there. null: could not ask DNS. */
  verified: boolean | null;
  detail: string;
  checkedNames: string[];
  sourceUrl: string;
}

async function lookupTxt(
  name: string,
  fetchFn: typeof fetch,
  signal: AbortSignal
): Promise<{ ok: true; records: string[] } | { ok: false; detail: string }> {
  const url = `${DOH_JSON_ENDPOINT}?name=${encodeURIComponent(name)}&type=TXT`;
  const resp = await fetchFn(url, {
    method: 'GET',
    signal,
    headers: { Accept: 'application/dns-json', 'User-Agent': CAELUS_EDGE_UA },
  });
  if (!resp.ok) return { ok: false, detail: `DOH_HTTP_${resp.status}` };
  const data = (await resp.json()) as { Status?: number; Answer?: Array<{ type?: number; data?: string }> };
  // 0 = NOERROR, 3 = NXDOMAIN (name does not exist: a definite "no record").
  if (data.Status !== 0 && data.Status !== 3) return { ok: false, detail: `DOH_RCODE_${data.Status ?? 'MISSING'}` };
  const records = (data.Answer ?? [])
    .filter((a) => a.type === DNS_TYPE_TXT && typeof a.data === 'string')
    .map((a) => decodeDohTxtData(String(a.data)));
  return { ok: true, records };
}

export async function checkDomainProof(params: {
  domain: string;
  token: string;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
}): Promise<DomainProofCheck> {
  const fetchFn = params.fetchFn ?? fetch;
  const domain = params.domain.trim().toLowerCase();
  const expected = domainProofTxtValue(params.token.trim());
  const names = [domain, `${DOMAIN_PROOF_SUBDOMAIN_LABEL}.${domain}`];
  const sourceUrl = `${DOH_JSON_ENDPOINT}?name=${encodeURIComponent(domain)}&type=TXT`;
  if (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(domain) || !params.token.trim()) {
    return { verified: false, detail: 'INVALID_DOMAIN_OR_TOKEN', checkedNames: [], sourceUrl };
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), params.timeoutMs ?? 6000);
  let answered = 0;
  let lastError = '';
  try {
    for (const name of names) {
      try {
        const res = await lookupTxt(name, fetchFn, ctrl.signal);
        if (!res.ok) {
          lastError = res.detail;
          continue;
        }
        answered += 1;
        if (res.records.some((r) => r.trim() === expected)) {
          return { verified: true, detail: `DNS_TXT_VERIFIED:${name}`, checkedNames: names, sourceUrl };
        }
      } catch {
        lastError = 'DOH_NETWORK_ERROR';
      }
    }
  } finally {
    clearTimeout(timer);
  }
  if (answered === names.length) {
    return { verified: false, detail: 'TOKEN_NOT_FOUND_IN_DNS_TXT', checkedNames: names, sourceUrl };
  }
  return { verified: null, detail: lastError || 'DOH_UNAVAILABLE', checkedNames: names, sourceUrl };
}
