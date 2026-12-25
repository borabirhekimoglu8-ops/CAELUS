import { webcrypto } from 'node:crypto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import type { QueueSummary } from '../src/domain/seaTwin/queue';
import { buildNotaryRecord } from '../src/domain/notary/record';
import { notaryKeyId, sealRecord, type NotaryPublicKey } from '../src/domain/notary/seal';
import type { SealedNotaryFile } from '../src/domain/notary/schema';
import { NotaryPage } from '../src/screens/notary/NotaryPage';
import { NotaryVerifyPage } from '../src/screens/notary/NotaryVerifyPage';
import { WaitKillerPage } from '../src/screens/waitKiller/WaitKillerPage';
import { position, twoSidedCase } from './domain/notary/fixtures';
import { NOW, area, queue as makeQueue } from './waitKiller/fixture';

let activeKey: NotaryPublicKey;
let rotatedHistoricalKey: NotaryPublicKey;
let sealedWithActiveBytes: Uint8Array;
let sealedWithHistoricalBytes: Uint8Array;
let partedSealedFile: SealedNotaryFile;

beforeAll(async () => {
  const mkPair = async (valid_from_utc: string, valid_until_utc: string | null) => {
    const pair = (await webcrypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair;
    const hex = Buffer.from(await webcrypto.subtle.exportKey('raw', pair.publicKey)).toString('hex');
    const pub: NotaryPublicKey = {
      key_id: notaryKeyId(hex),
      public_key_hex: hex,
      valid_from_utc,
      valid_until_utc,
      compromised: false,
    };
    const sign = async (m: Uint8Array<ArrayBuffer>) =>
      new Uint8Array(await webcrypto.subtle.sign('Ed25519', pair.privateKey, m));
    return { pub, sign };
  };

  const active = await mkPair('2026-06-01T00:00:00.000Z', null);
  const historical = await mkPair('2026-01-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z');
  activeKey = active.pub;
  rotatedHistoricalKey = historical.pub;

  const built = buildNotaryRecord({
    vessel: { name: 'NORTHERN HORIZON', imo: null, mmsi: null },
    port: { name: 'Rotterdam', unlocode: 'NLRTM', time_zone: 'Europe/Amsterdam' },
    events: [],
    laytime: twoSidedCase(),
    corrects_sha256: null,
  });
  if (!built.ok) throw new Error('fixture');

  const s1 = await sealRecord(built.record, {
    sealedAtUtc: '2026-10-12T08:00:00.000Z',
    keyId: active.pub.key_id,
    sign: active.sign,
  });
  partedSealedFile = s1.file;
  sealedWithActiveBytes = new TextEncoder().encode(s1.text);

  const sOld = await sealRecord(built.record, {
    sealedAtUtc: '2026-03-15T08:00:00.000Z',
    keyId: historical.pub.key_id,
    sign: historical.sign,
  });
  sealedWithHistoricalBytes = new TextEncoder().encode(sOld.text);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeFileFromBytes(bytes: Uint8Array, name: string): File {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const f = new File([copy], name, { type: 'application/json' });
  if (typeof f.arrayBuffer !== 'function') {
    Object.defineProperty(f, 'arrayBuffer', {
      value: async () => copy.buffer.slice(copy.byteOffset, copy.byteOffset + copy.byteLength),
    });
  }
  return f;
}

describe('Phase 6 UI: Notary split timeline & public accountless browser-local seal verifier', () => {
  it('renders unified line, exact parting marker, and disagreement gap as the screen’s single gold area', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, user: null, companies: [] }), { status: 200 }),
    );
    const { container } = render(
      <I18nProvider initialLocale="en">
        <NotaryPage initialTarget={partedSealedFile} />
      </I18nProvider>,
    );

    expect(screen.getByTestId('notary-legal-limit-banner').textContent).toMatch(/not legal advice/i);
    expect(screen.getByTestId('notary-legal-limit-banner').textContent).toMatch(/arbitral award/i);
    expect(screen.getByTestId('notary-timeline-unified-line')).toBeTruthy();
    expect(screen.getByTestId('notary-timeline-part-marker')).toBeTruthy();
    expect(screen.getByTestId('notary-timeline-owner-line')).toBeTruthy();
    expect(screen.getByTestId('notary-timeline-charterer-line')).toBeTruthy();
    expect(screen.getByTestId('notary-timeline-disagreement-gap')).toBeTruthy();
    // Single gold area rule: zero gold decision buttons on NotaryPage!
    expect(container.querySelectorAll('.k7-gold-decision')).toHaveLength(0);
    expect(container.querySelectorAll('[data-testid="notary-timeline-disagreement-gap"]')).toHaveLength(1);
  });

  it('renders zero gold area when owner and charterer clocks agree everywhere', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, user: null, companies: [] }), { status: 200 }),
    );
    const agreed = buildNotaryRecord({
      vessel: { name: 'AGREED SHIP', imo: null, mmsi: null },
      port: { name: 'Piraeus', unlocode: 'GRPIR', time_zone: 'Europe/Athens' },
      events: [],
      laytime: twoSidedCase({ charterer: position() }),
      corrects_sha256: null,
    });
    if (!agreed.ok) throw new Error('fixture');

    const { container } = render(
      <I18nProvider initialLocale="en">
        <NotaryPage initialTarget={agreed.record} />
      </I18nProvider>,
    );

    expect(screen.getByTestId('notary-timeline-unified-line')).toBeTruthy();
    expect(screen.queryByTestId('notary-timeline-disagreement-gap')).toBeNull();
    expect(container.querySelectorAll('.k7-gold-gap')).toHaveLength(0);
  });

  it('verifies active and rotated historical keys 100% locally with zero file upload, and fails visibly on 1 changed byte', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('OFFLINE_NO_NETWORK'));

    render(
      <I18nProvider initialLocale="en">
        <NotaryVerifyPage keysOverride={[activeKey, rotatedHistoricalKey]} />
      </I18nProvider>,
    );

    const inputEl = screen.getByTestId('notary-verify-file-input') as HTMLInputElement;
    // Clear initial background sea-wave grid GET so we assert zero network calls during local file checks.
    for (const [url, init] of fetchSpy.mock.calls) {
      expect(String(url)).not.toContain('notary');
      expect((init as RequestInit | undefined)?.body).toBeUndefined();
    }
    fetchSpy.mockClear();

    // 1. Valid active key check
    fireEvent.change(inputEl, { target: { files: [makeFileFromBytes(sealedWithActiveBytes, 'active.json')] } });
    await waitFor(() => {
      expect(screen.getByTestId('notary-verify-verdict').getAttribute('data-status')).toBe('valid');
      expect(screen.getByTestId('notary-verify-key-id').textContent).toContain(activeKey.key_id);
      expect(screen.getByTestId('notary-verify-key-id').textContent).toMatch(/Active published notary signing key/i);
    });
    expect(screen.getByTestId('notary-verify-calculation').textContent).toMatch(/reproduced identically/i);

    // 2. Rotated historical key check (stale result from step 1 is cleared immediately on file selection)
    fireEvent.change(inputEl, { target: { files: [makeFileFromBytes(sealedWithHistoricalBytes, 'historical.json')] } });
    await waitFor(() => {
      expect(screen.getByTestId('notary-verify-verdict').getAttribute('data-status')).toBe('valid');
      expect(screen.getByTestId('notary-verify-key-id').textContent).toContain(rotatedHistoricalKey.key_id);
      expect(screen.getByTestId('notary-verify-key-id').textContent).toMatch(/Rotated historical key/i);
    });

    // 3. 1 single byte changed -> fails visibly!
    const tampered = sealedWithActiveBytes.slice();
    tampered[12] ^= 1;
    fireEvent.change(inputEl, { target: { files: [makeFileFromBytes(tampered, 'tampered.json')] } });
    await waitFor(() => {
      expect(screen.getByTestId('notary-verify-verdict').getAttribute('data-status')).toBe('broken');
    });

    // Zero network requests with file data were ever attempted!
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('Phase 7 UI: Wait Killer accuracy gate, unknown fuel honesty, red contract warning & single gold button', () => {
  it('renders honest queue-only state with zero advice and zero gold buttons when < 2 areas pass the accuracy gate', () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ ok: true, user: null, companies: [] }), { status: 200 }),
    );
    const oneAreaQueue: QueueSummary = {
      generatedAtUtc: NOW,
      minSamplesToShow: 24,
      minCompletedWaits: 10,
      areas: makeQueue(['gibraltar']).areas,
      daily: [],
    };

    const { container } = render(
      <I18nProvider initialLocale="en">
        <WaitKillerPage queueOverride={oneAreaQueue} nowUtcOverride={NOW} />
      </I18nProvider>,
    );

    expect(screen.getByTestId('wait-killer-queue-only')).toBeTruthy();
    expect(screen.getByTestId('wait-killer-honest-refusal').textContent).toMatch(/at least 2 areas/i);
    expect(screen.queryByTestId('wait-killer-advice-card')).toBeNull();
    expect(container.querySelectorAll('.k7-gold-decision')).toHaveLength(0);
  });

  it('shows unknown fuel (never class average), red virtual-arrival warning, Z3 verdict, and single gold draft button that never auto-sends', async () => {
    const fetchCalls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      fetchCalls.push(String(url));
      return new Response(JSON.stringify({ ok: true, user: null, companies: [] }), { status: 200 });
    });

    const twoAreaQueue: QueueSummary = {
      generatedAtUtc: NOW,
      minSamplesToShow: 24,
      minCompletedWaits: 10,
      areas: ['bosphorus_approaches', 'gibraltar', 'singapore_malacca', 'suez_approaches', 'rotterdam_approaches', 'houston_ship_channel'].map(
        (id) => area(id as never, id === 'gibraltar' || id === 'singapore_malacca'),
      ),
      daily: [],
    };

    const { container } = render(
      <I18nProvider initialLocale="en">
        <WaitKillerPage queueOverride={twoAreaQueue} nowUtcOverride={NOW} />
      </I18nProvider>,
    );

    // Enter ship safety limits WITHOUT fuel consumption curve -> fuel must display "unknown", never a class average!
    fireEvent.change(screen.getByTestId('wk-input-ship-name'), { target: { value: 'ATLANTIC TESTER' } });
    fireEvent.change(screen.getByTestId('wk-input-min-speed'), { target: { value: '6' } });
    fireEvent.change(screen.getByTestId('wk-input-max-speed'), { target: { value: '15' } });
    fireEvent.change(screen.getByTestId('wk-input-max-wave'), { target: { value: '3' } });
    fireEvent.change(screen.getByTestId('wk-input-max-wind'), { target: { value: '30' } });

    // Voyage charter with NO virtual-arrival clause -> triggers red contract warning + needsConsent!
    fireEvent.change(screen.getByTestId('wk-select-charter-kind'), { target: { value: 'voyage' } });
    fireEvent.change(screen.getByTestId('wk-input-confirmed-by'), { target: { value: 'Ops Lead' } });
    fireEvent.click(screen.getByTestId('wk-confirm-contract'));
    expect(screen.getByTestId('wait-killer-red-contract-warning')).toBeTruthy();

    // Enter voyage inputs & run real Z3 safety evaluation
    fireEvent.change(screen.getByTestId('wk-input-distance'), { target: { value: '120' } });
    fireEvent.change(screen.getByTestId('wk-input-speed'), { target: { value: '12' } });
    fireEvent.change(screen.getByTestId('wk-input-margin'), { target: { value: '60' } });
    fireEvent.change(screen.getByTestId('wk-select-cancelling'), { target: { value: 'none' } });
    fireEvent.change(screen.getByTestId('wk-input-route-wave'), { target: { value: '1.2' } });
    fireEvent.change(screen.getByTestId('wk-input-route-wind'), { target: { value: '14' } });

    const beforeEvalCalls = fetchCalls.length;
    fireEvent.click(screen.getByTestId('wait-killer-evaluate-btn'));

    await waitFor(
      () => {
        expect(screen.getByTestId('wait-killer-decision-sentence').textContent).toMatch(/Slow from 12\.0 kn to 8\.6 kn/i);
      },
      { timeout: 45_000 },
    );

    // Fuel burn reads "unknown", never zero or class average!
    expect(screen.getByTestId('wait-killer-burn-just_in_time').textContent).toBe('unknown');
    expect(screen.getByTestId('wait-killer-saving-risk').textContent).toMatch(/fuel unknown/i);
    expect(screen.getByTestId('wait-killer-red-contract-warning').textContent).toMatch(/Counterparty Written Consent Required/i);

    // Exactly ONE gold button on screen, and clicking it drafts a message locally without sending any network request!
    expect(container.querySelectorAll('.k7-gold-decision')).toHaveLength(1);
    fireEvent.click(screen.getByTestId('wait-killer-draft-btn'));
    expect(screen.getByTestId('wait-killer-draft-paper').textContent).toMatch(/Fuel saving: not known\./);
    expect(screen.getByTestId('wait-killer-draft-paper').textContent).toMatch(/confirm in writing/i);
    expect(fetchCalls.length).toBe(beforeEvalCalls);
  }, 60_000);
});
