import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider, type CaelusLocale } from '../../src/i18n';
import { CaelusNetworkPanel } from '../../src/components/CaelusNetworkPanel';
import { clearHeardShips } from '../../src/network/heardShipsStore';

const BANNED_UI_PATTERNS: readonly RegExp[] = [
  /\basistan\b/i,
  /\btaktik\b/i,
  /\begemen\b/i,
  /\byeni\s+nesil\b/i,
  /\bkomuta\s+alanı\b/i,
  /\boperasyon\s+resmi\b/i,
  /\bdevrimsel\b/i,
  /\bsinerji\b/i,
];

const REAL_TYPE1_SEATTLE = '!AIVDM,1,1,,B,177KQJ5000G?tO`K>RA1wUbN0TKH,0*5C';
const REAL_TYPE5_EVER_P1 =
  '!AIVDM,2,1,3,B,55?MbV02;H;s<HtKR20EHE:0@T4@Dn2222222216L961O5Gf0NSQEp6ClRp8,0*1D';
const REAL_TYPE5_EVER_P2 = '!AIVDM,2,2,3,B,88888888880,2*24';

function makeCoverageBody() {
  return {
    ok: true,
    db_bound: true,
    active_stations: 0,
    quarantined_stations: 0,
    live_vessels: 0,
    messages_last_hour: 0,
    stations: [],
    free_tier_capacity: {
      d1_daily_write_limit: 100_000,
      worker_daily_request_limit: 100_000,
      estimated_max_raw_messages_per_day_free_plan: 1_800_000,
      aggregation_window_s: 60,
    },
    contributor_programme: {
      min_avg_vessels_per_day: 10,
      min_uptime_7d_pct: 90,
    },
    fetched_at_utc: '2026-12-25T19:00:00.000Z',
  };
}

function makeMyStationsBody() {
  return {
    ok: true,
    signed_in: true,
    company_pro_unlocked: false,
    thresholds: {
      min_avg_vessels_per_day: 10,
      min_uptime_7d_pct: 90,
    },
    stations: [],
    fetched_at_utc: '2026-12-25T19:00:00.000Z',
  };
}

afterEach(() => {
  cleanup();
  clearHeardShips();
  delete (globalThis as { isTauri?: unknown }).isTauri;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Paket S (C1.3) — "İstasyonum" Desktop Station Panel in CaelusNetworkPanel', () => {
  it('stays completely hidden in ordinary web browser mode with 0 desktop station IPC calls', async () => {
    const requestedUrls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        requestedUrls.push(url);
        if (url.startsWith('/api/v1/network/coverage')) {
          return new Response(JSON.stringify(makeCoverageBody()), { status: 200 });
        }
        if (url.startsWith('/api/v1/network/my-stations')) {
          return new Response(JSON.stringify(makeMyStationsBody()), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      })
    );

    render(
      <I18nProvider initialLocale="tr">
        <CaelusNetworkPanel />
      </I18nProvider>
    );

    await waitFor(() => expect(screen.getByTestId('caelus-network-empty')).toBeInTheDocument());
    expect(screen.queryByTestId('my-station-panel')).toBeNull();

    // Even when switching to "İstasyonum & Katkı Programı" tab in browser, desktop panel stays hidden
    fireEvent.click(screen.getByTestId('caelus-network-tab-mystation'));
    expect(screen.getByTestId('caelus-my-station-view')).toBeInTheDocument();
    expect(screen.queryByTestId('my-station-panel')).toBeNull();
    expect(requestedUrls.some((u) => u.startsWith('/api/v1/desktop/station/'))).toBe(false);
  });

  it('shows honest empty USB serial state when no USB AIS receiver is connected', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.startsWith('/api/v1/network/coverage')) {
          return new Response(JSON.stringify(makeCoverageBody()), { status: 200 });
        }
        if (url.startsWith('/api/v1/network/my-stations')) {
          return new Response(JSON.stringify(makeMyStationsBody()), { status: 200 });
        }
        if (url === '/api/v1/desktop/station/status') {
          return new Response(
            JSON.stringify({
              ok: true,
              running: false,
              station_id: 'stn_abcdef0123456789abcdef01',
              batches_sent: 0,
              sentences_received: 0,
              last_flush_utc: null,
              last_error: null,
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/ports') {
          return new Response(JSON.stringify({ ok: true, ports: [] }), { status: 200 });
        }
        if (url === '/api/v1/desktop/station/heard') {
          return new Response(
            JSON.stringify({
              ok: true,
              station_id: 'stn_abcdef0123456789abcdef01',
              sentences: [],
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      })
    );

    render(
      <I18nProvider initialLocale="tr">
        <CaelusNetworkPanel forceDesktopStation />
      </I18nProvider>
    );

    await waitFor(() =>
      expect(screen.getByTestId('my-station-id').textContent).toBe('stn_abcdef0123456789abcdef01')
    );
    expect(screen.getByTestId('my-station-heard-empty')).toBeInTheDocument();

    fireEvent.click(screen.getByTestId('my-station-mode-serial'));
    await waitFor(() =>
      expect(screen.getByTestId('my-station-serial-empty').textContent).toContain(
        'Bağlı USB AIS alıcısı bulunamadı'
      )
    );
  });

  it('lists serial ports, starts/stops station, decodes heard AIVDM into table, and executes signed company link', async () => {
    let stationRunning = false;
    let batchesSent = 2;
    let sentencesReceived = 48;
    const desktopCalls: Array<{ url: string; method: string; credentials?: RequestCredentials }> = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString();
        const method = (init?.method ?? 'GET').toUpperCase();
        if (url.startsWith('/api/v1/desktop/station/')) {
          desktopCalls.push({ url, method, credentials: init?.credentials });
        }
        if (url.startsWith('/api/v1/network/coverage')) {
          return new Response(JSON.stringify(makeCoverageBody()), { status: 200 });
        }
        if (url.startsWith('/api/v1/network/my-stations')) {
          return new Response(JSON.stringify(makeMyStationsBody()), { status: 200 });
        }
        if (url === '/api/v1/desktop/station/status') {
          return new Response(
            JSON.stringify({
              ok: true,
              running: stationRunning,
              station_id: 'stn_00112233445566778899aabb',
              batches_sent: batchesSent,
              sentences_received: sentencesReceived,
              last_flush_utc: '2026-12-25T19:10:00.000Z',
              last_error: null,
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/ports') {
          return new Response(
            JSON.stringify({
              ok: true,
              ports: [
                { port_name: 'COM7', manufacturer: 'Digital Yacht', product: 'AISNet USB' },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/start') {
          stationRunning = true;
          batchesSent = 3;
          sentencesReceived = 65;
          return new Response(
            JSON.stringify({
              ok: true,
              running: true,
              station_id: 'stn_00112233445566778899aabb',
              batches_sent: batchesSent,
              sentences_received: sentencesReceived,
              last_flush_utc: '2026-12-25T19:12:00.000Z',
              last_error: null,
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/stop') {
          stationRunning = false;
          return new Response(
            JSON.stringify({
              ok: true,
              running: false,
              station_id: 'stn_00112233445566778899aabb',
              batches_sent: batchesSent,
              sentences_received: sentencesReceived,
              last_flush_utc: '2026-12-25T19:12:00.000Z',
              last_error: null,
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/heard') {
          const nowIso = new Date().toISOString();
          return new Response(
            JSON.stringify({
              ok: true,
              station_id: 'stn_00112233445566778899aabb',
              fetched_at_utc: nowIso,
              sentences: [
                { raw: REAL_TYPE1_SEATTLE, received_utc: nowIso },
                { raw: REAL_TYPE5_EVER_P1, received_utc: nowIso },
                { raw: REAL_TYPE5_EVER_P2, received_utc: nowIso },
              ],
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/register-payload') {
          return new Response(
            JSON.stringify({
              ok: true,
              pubkey_hex: 'c'.repeat(64),
              timestamp_utc: '2026-12-25T19:13:00.000Z',
              signature_hex: 'd'.repeat(128),
              station_id: 'stn_00112233445566778899aabb',
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/register') {
          return new Response(
            JSON.stringify({
              ok: true,
              station_id: 'stn_00112233445566778899aabb',
              linked_company: true,
              registered_utc: '2026-12-25T19:13:01.000Z',
            }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      })
    );

    render(
      <I18nProvider initialLocale="tr">
        <CaelusNetworkPanel forceDesktopStation />
      </I18nProvider>
    );

    const panel = screen.getByTestId('my-station-panel');
    expect(panel).toBeInTheDocument();
    expect(panel.style.borderRadius).toBe('0px');

    await waitFor(() =>
      expect(screen.getByTestId('my-station-id').textContent).toBe('stn_00112233445566778899aabb')
    );
    expect(screen.getByTestId('my-station-status').textContent).toBe('DURDURULDU');
    expect(screen.getByTestId('my-station-batches-sent').textContent).toBe('2');
    expect(screen.getByTestId('my-station-sentences-received').textContent).toBe('48');

    // Heard table decodes real AIVDM sentences: 477553000 (name unknown -> "bilinmiyor") + 351759000 ("EVER DIADEM")
    const heardTable = screen.getByTestId('my-station-heard-table');
    await waitFor(() =>
      expect(within(heardTable).getByTestId('my-station-heard-row-477553000')).toBeInTheDocument()
    );
    expect(within(heardTable).getByTestId('my-station-heard-row-477553000').textContent).toContain(
      'bilinmiyor'
    );
    expect(within(heardTable).getByTestId('my-station-heard-row-351759000').textContent).toContain(
      'EVER DIADEM'
    );

    // Switch to USB Serial mode -> lists COM7
    fireEvent.click(screen.getByTestId('my-station-mode-serial'));
    await waitFor(() => expect(screen.getByTestId('my-station-serial-select')).toBeInTheDocument());
    expect(screen.getByTestId('my-station-serial-select').textContent).toContain('COM7');

    // Start station -> running
    fireEvent.click(screen.getByTestId('my-station-toggle-btn'));
    await waitFor(() => expect(screen.getByTestId('my-station-status').textContent).toBe('ÇALIŞIYOR'));
    expect(screen.getByTestId('my-station-batches-sent').textContent).toBe('3');

    // Stop station -> stopped
    fireEvent.click(screen.getByTestId('my-station-toggle-btn'));
    await waitFor(() => expect(screen.getByTestId('my-station-status').textContent).toBe('DURDURULDU'));

    // Signed company link ("Şirketime Bağla (Pro)"): register-payload -> register (with credentials: include)
    fireEvent.click(screen.getByTestId('my-station-link-company-btn'));
    await waitFor(() => expect(screen.getByTestId('my-station-link-feedback')).toBeInTheDocument());
    expect(screen.getByTestId('my-station-link-feedback').textContent).toContain(
      'stn_00112233445566778899aabb'
    );

    const payloadIdx = desktopCalls.findIndex(
      (c) => c.url === '/api/v1/desktop/station/register-payload' && c.method === 'POST'
    );
    const registerIdx = desktopCalls.findIndex(
      (c) => c.url === '/api/v1/desktop/station/register' && c.method === 'POST'
    );
    expect(payloadIdx).toBeGreaterThanOrEqual(0);
    expect(registerIdx).toBeGreaterThan(payloadIdx);
    expect(desktopCalls[registerIdx].credentials).toBe('include');

    // Isolation & GPL-3.0 boundary note present
    const noteText = screen.getByTestId('my-station-isolation-note').textContent ?? '';
    expect(noteText).toContain('IACS UR E26/E27');
    expect(noteText).toContain('GPL-3.0');
    expect(noteText).toContain('AIS-catcher');
  });

  it('contains zero banned words across all 4 locales (tr, en, el, fr)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString();
        if (url.startsWith('/api/v1/network/coverage')) {
          return new Response(JSON.stringify(makeCoverageBody()), { status: 200 });
        }
        if (url.startsWith('/api/v1/network/my-stations')) {
          return new Response(JSON.stringify(makeMyStationsBody()), { status: 200 });
        }
        if (url === '/api/v1/desktop/station/status') {
          return new Response(
            JSON.stringify({
              ok: true,
              running: false,
              station_id: 'stn_999999999999999999999999',
              batches_sent: 0,
              sentences_received: 0,
              last_flush_utc: null,
              last_error: null,
            }),
            { status: 200 }
          );
        }
        if (url === '/api/v1/desktop/station/ports') {
          return new Response(JSON.stringify({ ok: true, ports: [] }), { status: 200 });
        }
        if (url === '/api/v1/desktop/station/heard') {
          return new Response(
            JSON.stringify({ ok: true, station_id: null, sentences: [] }),
            { status: 200 }
          );
        }
        return new Response(JSON.stringify({ ok: false }), { status: 404 });
      })
    );

    const locales: CaelusLocale[] = ['tr', 'en', 'el', 'fr'];
    for (const loc of locales) {
      cleanup();
      render(
        <I18nProvider initialLocale={loc}>
          <CaelusNetworkPanel forceDesktopStation />
        </I18nProvider>
      );
      await waitFor(() => expect(screen.getByTestId('my-station-panel')).toBeInTheDocument());
      const fullText = screen.getByTestId('my-station-panel').textContent ?? '';
      for (const pat of BANNED_UI_PATTERNS) {
        expect(fullText).not.toMatch(pat);
      }
    }
  });
});
