import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { I18nProvider } from '../src/i18n';
import { dayToIso } from '../src/engines/classFleet/certificates';
import { localDayNumber } from '../src/engines/financeCrewSeason/dateUtil';
import { createBlankCrewRoleRecord, evaluateMember, resetVaultCrewRoster, summarizeRoster } from '../src/engines/financeCrewSeason/stcw';
import { CrewPage } from '../src/screens/horizon/CrewPage';

const today = localDayNumber(new Date());
const show = () => render(<I18nProvider initialLocale="tr"><CrewPage place={null} onBack={vi.fn()} /></I18nProvider>);
const title = () => screen.getByTestId('work-page-title').textContent;
const press = (id: string) => fireEvent.click(screen.getByTestId(id));
const write = (id: string, value: string) => fireEvent.change(screen.getByTestId(id), { target: { value } });

beforeEach(() => {
  localStorage.clear();
  resetVaultCrewRoster();
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 503 })));
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('a new post', () => {
  it('has no invented dates and no invented sea service', () => {
    const e = evaluateMember(createBlankCrewRoleRecord('oow'), today);
    expect(e.docs.map((d) => d.status.band)).toEqual(Array(7).fill('missing'));
    expect(e.nearest).toBeNull();
    expect(e.seaTime.shortfallDays).toBeNull();
    expect(summarizeRoster([e])).toMatchObject({ docs: 0, valid: 0, expired: 0, missing: 7 });
  });
});

describe('the crew page', () => {
  it('judges the week as it is drawn', () => {
    show();
    expect(title()).toBe('Herkes yeterince dinleniyor');
    expect(screen.getByTestId('crew-lead').textContent).toContain('84 saat dinlenme');
    press('crew-pattern-long15');
    expect(title()).toBe('Bu düzen kurala uymuyor');
    expect(screen.getByTestId('rest-violations').children.length).toBeGreaterThan(0);
    // The same week mended by hand: rest from 12.00 to 21.00 every day.
    write('crew-range-from', '12');
    write('crew-range-to', '21');
    press('crew-range-rest');
    expect(title()).toBe('Herkes yeterince dinleniyor');
  });

  it('carries hours past midnight into the next day', () => {
    show();
    press('crew-pattern-day8');
    write('crew-range-day', '6');
    write('crew-range-from', '22');
    write('crew-range-to', '2');
    press('crew-range-watch');
    const on = (hour: number) => document.querySelector(`[data-hour="${hour}"]`)!.hasAttribute('data-watch');
    expect([6 * 24 + 22, 6 * 24 + 23, 0, 1].every(on)).toBe(true);
    expect(on(2)).toBe(false);
  });

  it('keeps the documents of a post on the device and says what is missing', () => {
    show();
    press('crew-add-chief_officer');
    write('crew-chief_officer-coc', dayToIso(today - 3));
    expect(title()).toBe('1 mürettebat belgesinin süresi doldu');
    expect(screen.getByTestId('crew-chief_officer-coc-left').textContent).toContain('3 gün önce bitti');
    expect(screen.getByTestId('crew-post-chief_officer').textContent).toContain('6 belgenin tarihi yazılmadı');
    write('crew-chief_officer-sea', '800');
    expect(screen.getByTestId('crew-chief_officer-next').textContent).toContain('280 gün eksik');
    write('crew-chief_officer-rank', '400');
    expect(screen.getByTestId('crew-chief_officer-next').textContent).toContain('yeterli');

    cleanup();
    resetVaultCrewRoster();
    show();
    expect(title()).toBe('1 mürettebat belgesinin süresi doldu');
    fireEvent.click(screen.getByTestId('crew-post-chief_officer').querySelector('button')!);
    press('crew-chief_officer-remove');
    expect(screen.getByTestId('crew-empty')).toBeInTheDocument();
  });
});
