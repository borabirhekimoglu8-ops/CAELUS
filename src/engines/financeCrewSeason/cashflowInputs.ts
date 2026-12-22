import type { BaseContext } from '../../platform/types';
import {
  DEFAULT_CASH_ASSUMPTIONS,
  termsWithOta,
  type CashChannelInput,
  type CashflowInputs,
} from './cashflow';
import { localDayNumber } from './dateUtil';
import { routeScope } from './routeScope';

/**
 * Bağlamdan (rota + gelir + bakım hesabı) 52 haftalık nakit girdilerini kurar — saf.
 * Rota seçilmediyse (`evalBundle` yok) null döner: yakıt/liman günlük tutarları bilinmez.
 */
export function buildCashflowInputs(
  ctx: Pick<BaseContext, 'commercial' | 'maintenance' | 'evalBundle' | 'now' | 'originPort' | 'destinationPort'>,
  overrides: Partial<CashflowInputs> = {}
): CashflowInputs | null {
  const opt = ctx.evalBundle?.optimization;
  if (!opt) return null;
  const channels: CashChannelInput[] = ctx.commercial.channels.map((c) => ({
    id: c.id,
    nameTr: c.channelNameTr,
    annualNetEur: c.annualNetRevenueEur,
    annualGrossEur: c.annualGrossRevenueEur,
  }));
  const m = ctx.maintenance;
  return {
    startDayNumber: localDayNumber(ctx.now()),
    seasonProfile: routeScope(ctx).seasonProfile,
    channels,
    revenueBasis: 'net',
    termsDays: termsWithOta(30),
    fuelDailyEur: opt.dailyFuelCostEur,
    portDuesDailyEur: opt.dailyPortDuesEur,
    carbonDailyEur: opt.dailyEtsCarbonCostEur,
    operatingDaysPerYear: ctx.commercial.operatingDaysPerYear,
    maintenanceTotalEur: m.totalAnnualMaintenanceEur,
    maintenanceLumpEur: m.annualDryDockHullCoatingsEur + m.annualClassSurveyEur,
    dockWeek: 0,
    monthlyPayrollEur: DEFAULT_CASH_ASSUMPTIONS.monthlyPayrollEur,
    guarantees: [DEFAULT_CASH_ASSUMPTIONS.guarantee],
    openingCashEur: DEFAULT_CASH_ASSUMPTIONS.openingCashEur,
    bufferEur: DEFAULT_CASH_ASSUMPTIONS.bufferEur,
    ...overrides,
  };
}
