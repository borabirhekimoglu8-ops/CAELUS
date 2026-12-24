import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { parseCompetitorTariffSource } from '../src/automation/CompetitorScreenshotParser';
import { dayVariance, NO_FIGURES, readFigure } from '../src/domain/dayEnd/variance';
import { I18nProvider } from '../src/i18n';
import { DayEndPage } from '../src/screens/horizon/DayEndPage';
import { DAY_END_COPY } from '../src/screens/horizon/dayEndCopy';

const tr = DAY_END_COPY.tr;
const show = (props: Partial<Parameters<typeof DayEndPage>[0]> = {}) =>
  render(
    <I18nProvider initialLocale="tr">
      <DayEndPage place={null} corridor={null} plan={null} latestTariff={null} startAtTariff={false} onFindRoutes={() => {}} onBack={() => {}} {...props} />
    </I18nProvider>
  );
const type = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

beforeEach(() => localStorage.clear());
afterEach(cleanup);

describe('the day against its plan', () => {
  it('splits the difference into parts that add up to it', () => {
    const plan = { passengers: 1000, fareEur: 40, fuelKg: 2000, fuelEurPerTon: 800 };
    const actual = { passengers: 900, fareEur: 42, fuelKg: 2500, fuelEurPerTon: 700 };
    const day = dayVariance(plan, actual);
    const net = (f: typeof plan) => f.passengers * f.fareEur - (f.fuelKg / 1000) * f.fuelEurPerTon;
    expect(day.totalEur).toBeCloseTo(net(actual) - net(plan), 6);
    expect(day.parts.map((p) => p.field)).toEqual(['passengers', 'fareEur', 'fuelKg', 'fuelEurPerTon']);
    expect(day.partial).toBeNull();
  });

  it('gives no figure for a side that is not complete', () => {
    expect(dayVariance(NO_FIGURES, NO_FIGURES)).toEqual({ parts: [], totalEur: null, partial: null });
    const day = dayVariance({ ...NO_FIGURES, passengers: 100, fareEur: 10, fuelKg: 5 }, { ...NO_FIGURES, passengers: 110, fareEur: 10 });
    expect(day.totalEur).toBe(100);
    expect(day.partial).toBe('tickets');
  });

  it('reads figures the way people type them', () => {
    expect(['1.180', '1 180', '37,5', '37.5', '0'].map(readFigure)).toEqual([1180, 1180, 37.5, 37.5, 0]);
    expect(['', 'çok', '-5', '1.2.3', '4 €'].map(readFigure)).toEqual([null, null, null, null, null]);
  });
});

describe('the end-of-day page', () => {
  it('starts with nothing filled in, asks, then answers from what was typed', () => {
    show();
    expect(screen.getByTestId('work-page-title')).toHaveTextContent(tr.question);
    expect(screen.queryByTestId('day-parts')).toBeNull();
    for (const f of ['passengers', 'fareEur', 'fuelKg', 'fuelEurPerTon']) expect(screen.getByTestId(`day-planned-${f}`)).toHaveValue('');
    type('day-planned-passengers', '1.000');
    type('day-planned-fareEur', '40');
    type('day-actual-passengers', '900');
    type('day-actual-fareEur', '40');
    expect(screen.getByTestId('work-page-title')).toHaveTextContent('Plandan 4.000 € kötü');
    expect(screen.getByText(tr.partial.tickets)).toBeInTheDocument();
    expect(screen.getByTestId('day-parts')).toHaveTextContent('-4.000 €');
    type('day-actual-fareEur', 'kırk');
    expect(screen.getByTestId('day-actual-fareEur')).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByTestId('day-parts')).toBeNull();
  });

  it('picks jobs out of a note and says so when there is none', async () => {
    show();
    expect(screen.getByTestId('meeting-extract-btn')).toBeDisabled();
    type('meeting-input', 'Ayşe: Cumaya kadar klas teklifi hazırlanmalı.');
    fireEvent.click(screen.getByTestId('meeting-extract-btn'));
    const result = await screen.findByTestId('meeting-extraction-result');
    expect(result).toHaveTextContent('1 iş');
    type('meeting-input', 'Hava güzeldi.');
    fireEvent.click(screen.getByTestId('meeting-extract-btn'));
    await vi.waitFor(() => expect(screen.getByTestId('meeting-extraction-result')).toHaveTextContent(tr.noJobs));
  });

  it('reads a tariff, leaves out what it does not give, and shows one dropped on the app', () => {
    const { unmount } = show();
    type('tariff-input', '08:30 Tek yön 35 EUR');
    fireEvent.click(screen.getByTestId('competitor-parse-btn'));
    expect(screen.getByTestId('competitor-parse-result')).toHaveTextContent('35 €');
    expect(screen.getByTestId('competitor-parse-result')).toHaveTextContent(tr.notGiven);
    unmount();
    show({ latestTariff: parseCompetitorTariffSource({ rawText: '09:15 Tek yön 41 EUR', filename: 'x.txt', persistToWarRoom: false }), startAtTariff: true });
    expect(screen.getByTestId('competitor-parse-result')).toHaveTextContent('41 €');
  });

  it('gives no counter view without a route and a ship, and opens the route finder', () => {
    const onFindRoutes = vi.fn();
    show({ onFindRoutes });
    expect(screen.getByTestId('red-team-empty-state')).toHaveTextContent(tr.counterNeeds);
    expect(screen.queryByTestId('red-team-run-btn')).toBeNull();
    fireEvent.click(screen.getByTestId('day-find-routes'));
    expect(onFindRoutes).toHaveBeenCalledOnce();
  });
});
