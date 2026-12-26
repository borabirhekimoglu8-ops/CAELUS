import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { FleetDraftsPanel, type FleetDraftsApi } from '../../src/components/fleet/FleetDraftsPanel';
import type { FleetDraft, FleetDraftCandidate } from '../../src/contracts/fleetDrafts';
import { subscribeAgencyPrefill } from '../../src/domain/marketplace/agencyRequestPrefill';

afterEach(() => cleanup());

function toDraft(c: FleetDraftCandidate, i: number): FleetDraft {
  return {
    id: `drf_${i}000`,
    ship_id: c.ship_id,
    ship_name: 'EGE KARA',
    ship_imo: '9074729',
    kind: c.kind,
    payload: c.payload as Record<string, unknown>,
    status: 'pending',
    created_at: '2026-12-21T10:00:00Z',
    decided_by_name: null,
    decided_at: null,
    task_id: null,
  };
}

function memoryApi(): FleetDraftsApi & { store: FleetDraft[]; decide: ReturnType<typeof vi.fn> } {
  const store: FleetDraft[] = [];
  const api = {
    store,
    list: async () => store,
    submit: async (drafts: FleetDraftCandidate[]) => {
      drafts.forEach((d, i) => store.push(toDraft(d, i + 1)));
      return { drafts: [...store], added: drafts.length };
    },
    decide: vi.fn(async (id: string, decision: 'approve' | 'dismiss') => {
      const d = store.find((x) => x.id === id)!;
      Object.assign(d, { status: decision === 'approve' ? 'approved' : 'dismissed', decided_by_name: 'Owner One', decided_at: '2026-12-21T11:00:00Z' });
      return [...store];
    }),
    ships: async () => [{ id: 'shp_aaaa', imo: '9074729', mmsi: '271000777', status: 'active' }],
    certificates: () => [
      { id: 'c1', imo: '9074729', kind: 'other', customTitle: 'Gas-free certificate', number: null, issuedBy: null, issuedOn: null, expiresOn: '2026-12-30', createdAtUtc: '2026-01-01T00:00:00Z' },
    ],
    sightings: async () => [{ mmsi: '271000777', destination: 'GRPIR', reportedAtUtc: '2026-12-21T09:00:00Z', source: 'openwaters' }],
    portCalls: async () => [],
    knownPorts: async () => new Set(['GRPIR', 'TRIST']),
  };
  return api;
}

describe('FleetDraftsPanel (Prompt 27 B.2 / 24.2)', () => {
  it('prepares drafts on open for a fleet manager, and approving a renewal sends the task title', async () => {
    const api = memoryApi();
    render(
      <I18nProvider initialLocale="en">
        <FleetDraftsPanel api={api} role="fleet_manager" todayUtc="2026-12-21" />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fleet-drafts-note').textContent).toBe('2 new drafts added.'));
    expect(screen.getByTestId('fleet-draft-drf_1000').textContent).toContain('EGE KARA: renew Gas-free certificate');
    expect(screen.getByTestId('fleet-draft-drf_1000').textContent).toContain('ends in 9 days, on 2026-12-30');
    expect(screen.getByTestId('fleet-draft-drf_2000').textContent).toContain('agency request for GRPIR');

    fireEvent.click(screen.getByTestId('fleet-draft-approve-drf_1000'));
    await waitFor(() => expect(screen.getByTestId('fleet-draft-decided-drf_1000')).toBeInTheDocument());
    expect(api.decide).toHaveBeenCalledWith('drf_1000', 'approve', 'Renew Gas-free certificate (ends 2026-12-30)');
  });

  it('approving an agency request fills the marketplace form and sends nothing itself', async () => {
    const api = memoryApi();
    const seen: unknown[] = [];
    const stop = subscribeAgencyPrefill((p) => seen.push(p));
    render(
      <I18nProvider initialLocale="en">
        <FleetDraftsPanel api={api} role="owner" todayUtc="2026-12-21" />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fleet-draft-drf_2000')).toBeInTheDocument());
    fireEvent.click(screen.getByTestId('fleet-draft-approve-drf_2000'));
    await waitFor(() => expect(screen.getByTestId('fleet-drafts-note').textContent).toContain('publish it yourself'));
    expect(seen).toEqual([{ unlocode: 'GRPIR', shipImo: '9074729' }]);
    expect(api.decide).toHaveBeenCalledWith('drf_2000', 'approve', undefined);
    stop();
  });

  it('approving a route proposal opens that route on the map', async () => {
    const api = { ...memoryApi(), certificates: () => [], portCalls: async () => [{ mmsi: '271000777', unlocode: 'TRIST', arrivedUtc: '2026-12-20T06:00:00Z' }] };
    render(
      <I18nProvider initialLocale="en">
        <FleetDraftsPanel api={api} role="owner" todayUtc="2026-12-21" />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fleet-draft-drf_1000')).toBeInTheDocument());
    expect(screen.getByTestId('fleet-draft-drf_1000').textContent).toContain('EGE KARA: route TRIST - GRPIR');
    expect(screen.getByTestId('fleet-draft-drf_1000').textContent).toContain('port calls CAELUS recorded from AIS');
    fireEvent.click(screen.getByTestId('fleet-draft-approve-drf_1000'));
    await waitFor(() => expect(window.location.hash).toBe('#/passage?origin=TRIST&dest=GRPIR'));
    window.location.hash = '';
  });

  it('a viewer sees the list but cannot prepare or decide', async () => {
    const api = memoryApi();
    api.store.push(toDraft({ kind: 'cert_renewal', ship_id: 'shp_aaaa', payload: { certificate_kind: 'smc', certificate_title: null, expires_on: '2026-12-10' } }, 9));
    const submit = vi.spyOn(api, 'submit');
    render(
      <I18nProvider initialLocale="en">
        <FleetDraftsPanel api={api} role="viewer" todayUtc="2026-12-21" />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('fleet-drafts-read-only')).toBeInTheDocument());
    expect(screen.getByTestId('fleet-draft-drf_9000').textContent).toContain('ended on 2026-12-10, 11 days ago');
    expect(screen.queryByTestId('fleet-draft-approve-drf_9000')).toBeNull();
    expect(screen.queryByTestId('fleet-drafts-prepare')).toBeNull();
    expect(submit).not.toHaveBeenCalled();
  });
});
