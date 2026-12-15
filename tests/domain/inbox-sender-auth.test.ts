// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  CLOUDFLARE_EMAIL_ROUTING_AUTHSERV_ID,
  parseAuthenticationResults,
  parseRawMimeEmail,
  verifySenderDomainAuth,
} from '../../src/domain/inbox/maritimeEmailExtractor';
import {
  checkDomainProof,
  decodeDohTxtData,
  domainProofTxtValue,
} from '../../functions/api/v1/inbox/_domain_proof';

const OWNED = ['anatolia-ops.test'];

function eml(headers: string[], body = 'NOR tendered 16 Dec 2026 08:15 UTC'): string {
  return [...headers, '', body].join('\r\n');
}

describe('Inbox sender authentication: only our own receiver is believed', () => {
  it('accepts mail when the topmost Authentication-Results comes from Cloudflare Email Routing and DKIM aligns', async () => {
    const parsed = await parseRawMimeEmail(
      eml([
        `Authentication-Results: ${CLOUDFLARE_EMAIL_ROUTING_AUTHSERV_ID}; dkim=pass header.d=anatolia-ops.test header.s=s1; dmarc=pass header.from=anatolia-ops.test; spf=pass smtp.mailfrom=ops@anatolia-ops.test`,
        'Received-SPF: pass (mx.cloudflare.net: domain of ops@anatolia-ops.test designates 192.0.2.10 as permitted sender) receiver=mx.cloudflare.net; client-ip=192.0.2.10; envelope-from="ops@anatolia-ops.test";',
        'From: Ops Desk <ops@anatolia-ops.test>',
        'To: anatolia@in.caelusmaritime.dev',
        'Subject: NOR',
      ])
    );
    const v = verifySenderDomainAuth(parsed, 'ops@anatolia-ops.test', OWNED);
    expect(v).toMatchObject({ verified: true, spf: 'pass', dkim: 'pass', reason: 'verified' });
    expect(v.trustedAuthservId).toBe('mx.cloudflare.net');
  });

  it('rejects a sender-added "Authentication-Results: spf=pass" that sits below the receiver header', async () => {
    const parsed = await parseRawMimeEmail(
      eml([
        // Written by Cloudflare at the top: the truth.
        'Authentication-Results: mx.cloudflare.net; dkim=none; dmarc=fail header.from=anatolia-ops.test; spf=fail smtp.mailfrom=attacker@evil.test',
        'Received-SPF: fail (mx.cloudflare.net: domain of attacker@evil.test does not designate 203.0.113.7 as permitted sender) receiver=mx.cloudflare.net;',
        // Forged by the attacker inside the message they sent.
        'Authentication-Results: mx.cloudflare.net; spf=pass smtp.mailfrom=ops@anatolia-ops.test; dkim=pass header.d=anatolia-ops.test',
        'Authentication-Results: mx.google.com; spf=pass; dkim=pass header.d=anatolia-ops.test',
        'From: Ops Desk <ops@anatolia-ops.test>',
        'Subject: Final DA',
      ])
    );
    const v = verifySenderDomainAuth(parsed, 'attacker@evil.test', OWNED);
    expect(v.verified).toBe(false);
    expect(v.spf).toBe('fail');
    expect(v.dkim).toBe('none');
    expect(v.reason).toBe('spf_dkim_verification_failed');
  });

  it('rejects when the only Authentication-Results was written by someone other than our receiver', async () => {
    const parsed = await parseRawMimeEmail(
      eml([
        'Authentication-Results: mail.evil.test; spf=pass smtp.mailfrom=ops@anatolia-ops.test; dkim=pass header.d=anatolia-ops.test',
        'Received-SPF: pass (mail.evil.test: forged) receiver=mail.evil.test;',
        'From: ops@anatolia-ops.test',
        'Subject: SOF',
      ])
    );
    const v = verifySenderDomainAuth(parsed, 'ops@anatolia-ops.test', OWNED);
    expect(v.verified).toBe(false);
    expect(v.trustedAuthservId).toBeNull();
    expect(v.reason).toBe('no_trusted_authentication_results');
  });

  it('rejects an authserv-id look-alike such as mx.cloudflare.net.evil.test', async () => {
    const parsed = await parseRawMimeEmail(
      eml([
        'Authentication-Results: mx.cloudflare.net.evil.test; spf=pass smtp.mailfrom=ops@anatolia-ops.test; dkim=pass header.d=anatolia-ops.test',
        'From: ops@anatolia-ops.test',
      ])
    );
    expect(verifySenderDomainAuth(parsed, 'ops@anatolia-ops.test', OWNED).verified).toBe(false);
  });

  it('rejects DKIM that passes for an unrelated domain (no alignment with From)', async () => {
    const parsed = await parseRawMimeEmail(
      eml([
        'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=bulk-sender.test; spf=pass smtp.mailfrom=bounce@bulk-sender.test',
        'From: Ops <ops@anatolia-ops.test>',
      ])
    );
    const v = verifySenderDomainAuth(parsed, 'bounce@bulk-sender.test', OWNED);
    expect(v.dkim).toBe('pass');
    expect(v.spf).toBe('pass');
    expect(v.verified).toBe(false);
    expect(v.reason).toBe('spf_dkim_verification_failed');
  });

  it('accepts aligned DKIM even when SPF fails after forwarding (DMARC semantics)', async () => {
    const parsed = await parseRawMimeEmail(
      eml([
        'Authentication-Results: mx.cloudflare.net; dkim=pass header.d=anatolia-ops.test; spf=softfail smtp.mailfrom=ops@anatolia-ops.test',
        'From: ops@anatolia-ops.test',
      ])
    );
    expect(verifySenderDomainAuth(parsed, 'ops@anatolia-ops.test', OWNED).verified).toBe(true);
  });

  it('judges ownership by the visible From domain, not by an owned envelope sender', async () => {
    const parsed = await parseRawMimeEmail(
      eml([
        'Authentication-Results: mx.cloudflare.net; spf=pass smtp.mailfrom=ops@anatolia-ops.test',
        'From: "Harbour Master" <master@port-authority.test>',
      ])
    );
    const v = verifySenderDomainAuth(parsed, 'ops@anatolia-ops.test', OWNED);
    expect(v.senderDomain).toBe('port-authority.test');
    expect(v.domainAllowed).toBe(false);
    expect(v.verified).toBe(false);
  });

  it('never believes header claims in a hand-uploaded .eml; accepts it only on member authority from a proven domain', async () => {
    const parsed = await parseRawMimeEmail(
      eml(['Authentication-Results: mx.cloudflare.net; spf=pass; dkim=pass header.d=anatolia-ops.test', 'From: ops@anatolia-ops.test'])
    );
    const owned = verifySenderDomainAuth(parsed, '', OWNED, { mode: 'member_upload' });
    expect(owned).toMatchObject({ verified: true, spf: 'none', dkim: 'none', reason: 'member_attested_upload' });
    const notOwned = verifySenderDomainAuth(parsed, '', ['other.test'], { mode: 'member_upload' });
    expect(notOwned.verified).toBe(false);
  });

  it('parses RFC 8601 results with comments and versioned authserv-id', () => {
    const r = parseAuthenticationResults(
      'mx.cloudflare.net 1; dkim=pass (2048-bit key) header.d=anatolia-ops.test header.s=s1; spf=pass (sender ok) smtp.mailfrom=anatolia-ops.test'
    );
    expect(r.authservId).toBe('mx.cloudflare.net');
    expect(r.results).toEqual([
      { method: 'dkim', result: 'pass', props: { 'header.d': 'anatolia-ops.test', 'header.s': 's1' } },
      { method: 'spf', result: 'pass', props: { 'smtp.mailfrom': 'anatolia-ops.test' } },
    ]);
  });
});

describe('Sender domain ownership: DNS TXT proof over keyless DoH', () => {
  const token = '0123456789abcdef0123456789abcdef';

  function doh(answers: Record<string, string[]>, status = 0): typeof fetch {
    return (async (input: RequestInfo | URL) => {
      const name = new URL(String(input)).searchParams.get('name') ?? '';
      const data = (answers[name] ?? []).map((d) => ({ name, type: 16, TTL: 300, data: d }));
      return new Response(JSON.stringify({ Status: status, Answer: data }), { status: 200 });
    }) as typeof fetch;
  }

  it('joins split TXT character-strings', () => {
    expect(decodeDohTxtData('"caelus-verify=0123" "456789"')).toBe('caelus-verify=0123456789');
  });

  it('verifies a token on the apex or on _caelus-verify.<domain>', async () => {
    const apex = await checkDomainProof({
      domain: 'anatolia-ops.test',
      token,
      fetchFn: doh({ 'anatolia-ops.test': [`"${domainProofTxtValue(token)}"`] }),
    });
    expect(apex.verified).toBe(true);
    const sub = await checkDomainProof({
      domain: 'anatolia-ops.test',
      token,
      fetchFn: doh({ '_caelus-verify.anatolia-ops.test': [`"${domainProofTxtValue(token)}"`] }),
    });
    expect(sub.verified).toBe(true);
  });

  it('does not accept a different token, a token only as a substring, or another domain', async () => {
    const wrong = await checkDomainProof({
      domain: 'anatolia-ops.test',
      token,
      fetchFn: doh({
        'anatolia-ops.test': [`"caelus-verify=ffffffffffffffffffffffffffffffff"`, `"x${domainProofTxtValue(token)}x"`],
        'evil.test': [`"${domainProofTxtValue(token)}"`],
      }),
    });
    expect(wrong).toMatchObject({ verified: false, detail: 'TOKEN_NOT_FOUND_IN_DNS_TXT' });
  });

  it('reports "unknown" (null), not "failed", when DNS cannot be asked', async () => {
    const down = await checkDomainProof({
      domain: 'anatolia-ops.test',
      token,
      fetchFn: (async () => new Response('busy', { status: 503 })) as typeof fetch,
    });
    expect(down.verified).toBeNull();
    const servfail = await checkDomainProof({ domain: 'anatolia-ops.test', token, fetchFn: doh({}, 2) });
    expect(servfail.verified).toBeNull();
  });
});
