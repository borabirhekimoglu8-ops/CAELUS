/**
 * CAELUS OS — Master-26 Doğrulama Testleri (Ticari & Pazarlama Paketi: Görev 17–20, 22–26)
 *
 * 9 uygulama içi pazarlama ve ticari büyüme modülünün:
 *   - deterministik hesaplama motorları,
 *   - sıfır `console.error` ile React render bütünlüğü,
 *   - %100 sade yönetici Türkçesi (`findForbiddenJargon === []`),
 *   - taban marj kilidi, 5 kartlık hikâye geçişi ve etkileşimli kontroller
 * doğrulaması.
 */

import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import {
  B2BProposalKit,
  BuyerPersonaSimulator,
  CampaignPosterBuilder,
  DEFAULT_PASSENGER_JOURNEY,
  DeckYieldHeatmap,
  ExecutiveStoryboard,
  FlashYieldEngine,
  INITIAL_DECK_YIELD_ZONES,
  INITIAL_RETENTION_LEAKS,
  PassengerJourneyMap,
  PromoTimingCalendar,
  RetentionLeakRadar,
  SAMPLE_SUMMER_CALENDAR_SLOTS,
  analyzePassengerJourney,
  analyzePromoCalendarSlots,
  buildB2BProposalHtml,
  buildB2BShareCopy,
  buildCampaignPosterPrintHtml,
  buildCampaignPosterSvg,
  buildDefaultExecutiveStory,
  computeB2BProposalEconomics,
  computeDeckYieldSummary,
  evaluateFlashYieldRecovery,
  simulateBuyerPersonaReactions,
  summarizeRetentionLeaks,
} from '../../src/ui/marketing';
import { findForbiddenJargon } from '../../src/utils/jargonGuard';

afterEach(() => {
  cleanup();
});

describe('Görev 17 & 18 — CampaignPosterBuilder & B2BProposalKit', () => {
  it('4 formatta (A4, WhatsApp, LinkedIn, Acente Kartı) geçerli SVG & Baskı HTML üretir', () => {
    for (const format of ['a4_poster', 'whatsapp_square', 'linkedin_banner', 'agency_card'] as const) {
      const input = {
        format,
        corridorTitle: 'Sığacık – Samos Hızlı Geçiş',
        originCode: 'TRSEF',
        destinationCode: 'GRSMI',
        vesselName: 'HSC AEGEAN JET',
        crossingMinutes: 72,
        departureTimes: ['08:00', '17:30'],
        oneWayFareEur: 38,
        sameDayReturnEur: 55,
        campaignHeadline: 'Yaz Sezonu Direkt Katamaran',
        callToAction: 'Online Bilet & Kapıda Vize Desteği',
        validUntilDate: '2026-09-30',
      };
      const svg = buildCampaignPosterSvg(input);
      expect(svg.startsWith('<svg')).toBe(true);
      expect(svg).toContain('TRSEF → GRSMI');
      expect(svg).toContain('38 €');
      expect(findForbiddenJargon(svg)).toEqual([]);

      const html = buildCampaignPosterPrintHtml(input);
      expect(html).toContain('<!doctype html>');
      expect(html).toContain('<svg');
    }

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<CampaignPosterBuilder />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('B2B teklif ekonomisini, PDF/HTML teklifini ve WhatsApp/e-posta metnini 0 jargonla üretir', () => {
    const input = {
      agencyName: 'Ege Güneşi Turizm',
      contactPerson: 'Selin Kaya',
      corridorLabel: 'TRSEF → GRSMI',
      vesselName: 'HSC AEGEAN JET',
      seasonLabel: 'Yaz 2026',
      operatingWeeks: 20,
      weeklyAllotmentSeats: 120,
      rackOneWayFareEur: 38,
      commissionPct: 12,
      earlySettlementBonusPct: 3,
    };
    const econ = computeB2BProposalEconomics(input);
    expect(econ.totalSeasonSeats).toBe(2400);
    expect(econ.effectiveDiscountPct).toBe(15);
    expect(econ.netRatePerSeatEur).toBe(32.3);
    expect(econ.grossTicketVolumeEur).toBe(91200);
    expect(econ.operatorNetRevenueEur + econ.agencyCommissionTotalEur).toBe(econ.grossTicketVolumeEur);

    const copy = buildB2BShareCopy(input, econ);
    expect(copy.whatsappText).toContain('Ege Güneşi Turizm');
    expect(copy.emailBody).toContain('Selin Kaya');
    expect(findForbiddenJargon(`${copy.emailSubject} ${copy.emailBody} ${copy.whatsappText}`)).toEqual([]);

    const html = buildB2BProposalHtml(input, econ);
    expect(html).toContain('tabular-nums');
    expect(html).toContain('B2B ACENTE TEKLİF KİTİ');

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<B2BProposalKit />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe('Görev 19 & 20 — PromoTimingCalendar & PassengerJourneyMap', () => {
  it('doluluğu %55 altında kalan günlere indirim önerir, yoğun tatil günlerinde fiyatı korur', () => {
    const recs = analyzePromoCalendarSlots(SAMPLE_SUMMER_CALENDAR_SLOTS, 449, 55);
    const lowDays = recs.filter((r) => r.slot.projectedLoadPct < 55);
    const highDays = recs.filter((r) => r.slot.projectedLoadPct >= 55);

    expect(lowDays.length).toBeGreaterThan(0);
    expect(highDays.length).toBeGreaterThan(0);
    expect(lowDays.every((r) => r.needsPromo && r.recommendedDiscountPct >= 8)).toBe(true);
    expect(highDays.every((r) => !r.needsPromo && r.recommendedDiscountPct === 0)).toBe(true);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<PromoTimingCalendar />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('6 aşamalı yolcu deneyiminde pasaport kuyruğu darboğazını yakalar ve iyileştirme simülasyonu çalışır', () => {
    expect(DEFAULT_PASSENGER_JOURNEY).toHaveLength(6);
    const audit = analyzePassengerJourney(DEFAULT_PASSENGER_JOURNEY);
    expect(audit.primaryBottleneck.id).toBe('passport_queue');
    expect(audit.recoverableWaitMinutes).toBeGreaterThan(30);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<PassengerJourneyMap />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe('Görev 22, 23, 24 — DeckYieldHeatmap, BuyerPersonaSimulator & FlashYieldEngine', () => {
  it('güverte ısı haritası taban ve ek ücret (upsell) gelirini doğru toplar', () => {
    const sum = computeDeckYieldSummary(INITIAL_DECK_YIELD_ZONES);
    expect(sum.totalCapacity).toBeGreaterThan(500);
    expect(sum.upsellRevenuePerSailingEur).toBeGreaterThan(1500);
    expect(sum.totalRevenuePerSailingEur).toBe(
      sum.baseRevenuePerSailingEur + sum.upsellRevenuePerSailingEur
    );

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<DeckYieldHeatmap />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('4 yolcu profilinin fiyat artışına tepkisini (satın alma düşüşü) deterministik simüle eder', () => {
    const lowFare = simulateBuyerPersonaReactions({
      proposedOneWayFareEur: 34,
      competitorFareEur: 38,
      departureHour24: 8,
      crossingMinutes: 70,
      baseDemandPoolPax: 400,
    });
    const highFare = simulateBuyerPersonaReactions({
      proposedOneWayFareEur: 52,
      competitorFareEur: 38,
      departureHour24: 8,
      crossingMinutes: 70,
      baseDemandPoolPax: 400,
    });
    expect(lowFare.personas).toHaveLength(4);
    expect(lowFare.weightedConversionPct).toBeGreaterThan(highFare.weightedConversionPct);
    expect(findForbiddenJargon(lowFare.verdictTr)).toEqual([]);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<BuyerPersonaSimulator />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('FlashYieldEngine 6–24 saat penceresinde taban marj kilidini ASLA ihlal etmez', () => {
    // Yüksek değişken maliyet + yüksek asgari marj ile kilit stres testi
    const plan = evaluateFlashYieldRecovery({
      corridorLabel: 'TRSEF → GRSMI',
      departureTimeLabel: 'Yarın 08:00',
      hoursToDeparture: 8,
      vesselCapacitySeats: 449,
      currentBookedSeats: 180,
      targetLoadPct: 70,
      rackFareEur: 32, // 0.74 * 32 = 23.68 < hardFloor (27)
      variableCostPerPaxEur: 17,
      minNetMarginPerPaxEur: 10,
    });
    expect(plan.inFlashWindow).toBe(true);
    expect(plan.triggered).toBe(true);
    expect(plan.hardFloorFareEur).toBe(27);
    expect(plan.proposedFlashFareEur).toBeGreaterThanOrEqual(plan.hardFloorFareEur);
    expect(plan.marginFloorRespected).toBe(true);
    expect(plan.netContributionPerSeatEur).toBeGreaterThanOrEqual(10);
    expect(findForbiddenJargon(plan.whatsappOfferText)).toEqual([]);

    // 6–24 saat penceresi dışında tetiklenmemeli
    const outsideWindow = evaluateFlashYieldRecovery({
      corridorLabel: 'TRSEF → GRSMI',
      departureTimeLabel: '3 Gün Sonra 08:00',
      hoursToDeparture: 48,
      vesselCapacitySeats: 449,
      currentBookedSeats: 120,
      targetLoadPct: 70,
      rackFareEur: 38,
      variableCostPerPaxEur: 12,
      minNetMarginPerPaxEur: 9,
    });
    expect(outsideWindow.inFlashWindow).toBe(false);
    expect(outsideWindow.triggered).toBe(false);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<FlashYieldEngine />);
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });
});

describe('Görev 25 & 26 — ExecutiveStoryboard & RetentionLeakRadar', () => {
  it('5 kartlık yönetici hikâyesini (Durum → Rakip → Risk → Fırsat → Tek Karar) sırayla oynatır', () => {
    const cards = buildDefaultExecutiveStory();
    expect(cards).toHaveLength(5);
    expect(cards.map((c) => c.id)).toEqual([
      'situation',
      'competitor_move',
      'hidden_risk',
      'opportunity',
      'single_decision',
    ]);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<ExecutiveStoryboard />);
    expect(screen.getAllByText(/1 \/ 5 • MEVCUT DURUM/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/yüksek kârlı baz senaryoda ilerliyor/i)).toBeTruthy();

    const nextBtn = screen.getByRole('button', { name: /Sonraki/i });
    fireEvent.click(nextBtn);
    expect(screen.getAllByText(/2 \/ 5 • RAKİP HAMLESİ/i).length).toBeGreaterThanOrEqual(2);
    expect(screen.getByText(/Rakip operatör tek yön tarifeyi/i)).toBeTruthy();

    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });

  it('RetentionLeakRadar son 30 gün acente, saat ve segment kaçaklarını özetler ve filtreler', () => {
    const summary = summarizeRetentionLeaks(INITIAL_RETENTION_LEAKS);
    expect(summary.totalMonthlyAtRiskEur).toBeGreaterThan(30000);
    expect(summary.criticalCount).toBeGreaterThanOrEqual(1);
    expect(summary.byCategoryCount.agency_shift).toBeGreaterThanOrEqual(1);
    expect(summary.byCategoryCount.price_gap_hour).toBeGreaterThanOrEqual(1);
    expect(summary.byCategoryCount.non_returning_segment).toBeGreaterThanOrEqual(1);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { container } = render(<RetentionLeakRadar />);
    expect(screen.getByText(/Ege Güneşi Turizm/i)).toBeTruthy();
    expect(findForbiddenJargon(container.textContent ?? '')).toEqual([]);
    expect(errSpy).not.toHaveBeenCalled();
    errSpy.mockRestore();
  });
});
