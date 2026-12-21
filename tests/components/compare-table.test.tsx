import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { I18nProvider } from '../../src/i18n';
import { CompareTable } from '../../src/components/compare/CompareTable';
import { buildShipComparisonRows, type CompareShipInput } from '../../src/domain/compare/compareModels';

const FIXED_NOW = Date.parse('2026-12-21T12:00:00Z');

afterEach(() => cleanup());

describe('CompareTable component', () => {
  it('renders honest empty state when neither side is chosen', () => {
    render(
      <I18nProvider initialLocale="tr">
        <CompareTable mode="ships" leftHeading={null} rightHeading={null} rows={buildShipComparisonRows(null, null)} nowMs={FIXED_NOW} />
      </I18nProvider>
    );
    expect(screen.getByTestId('compare-empty-state')).toBeInTheDocument();
    expect(screen.queryByTestId('compare-table')).toBeNull();
  });

  it('renders trust dots, explicit sources, and localized bilinmiyor for missing fields', () => {
    const left: CompareShipInput = {
      imo: '9074729',
      name: 'ALPHA',
      flagIso2: 'TR',
      loaMeters: 120,
      draftMeters: null,
      observedUtc: '2026-12-21T11:55:00Z',
      sourceLabel: 'wikidata',
      officialSource: true,
      sourceCount: 1,
      method: 'official-imo-identity',
    };
    const right: CompareShipInput = {
      imo: '9123456',
      name: 'BETA',
      flagIso2: null,
      loaMeters: null,
      draftMeters: 7.4,
      observedUtc: null,
      sourceLabel: 'Kullanıcı girişi',
      officialSource: false,
      sourceCount: 1,
      method: 'manual',
    };

    render(
      <I18nProvider initialLocale="tr">
        <CompareTable
          mode="ships"
          leftHeading="ALPHA (IMO 9074729)"
          rightHeading="BETA (IMO 9123456)"
          rows={buildShipComparisonRows(left, right)}
          nowMs={FIXED_NOW}
        />
      </I18nProvider>
    );

    const loaLeft = screen.getByTestId('compare-cell-loa-left');
    expect(loaLeft).toHaveTextContent('120 m');
    expect(loaLeft).toHaveTextContent('wikidata');
    expect(loaLeft.querySelector('[data-testid="trust-dot"]')).toHaveAttribute('data-trust-level', 'green');

    const draftLeft = screen.getByTestId('compare-cell-draft-left');
    expect(draftLeft).toHaveAttribute('data-unknown', 'true');
    expect(draftLeft).toHaveTextContent('bilinmiyor');
    expect(draftLeft.querySelector('[data-testid="trust-dot"]')).toHaveAttribute('data-trust-level', 'grey');

    const draftRight = screen.getByTestId('compare-cell-draft-right');
    expect(draftRight).toHaveTextContent('7.40 m');
    expect(draftRight).toHaveTextContent('Kullanıcı girişi');
    expect(draftRight.querySelector('[data-testid="trust-dot"]')).toHaveAttribute('data-trust-level', 'amber');
  });
});
