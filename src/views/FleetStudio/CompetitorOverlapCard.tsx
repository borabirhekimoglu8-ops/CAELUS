/**
 * Prompt 26.4 (22.2, 22.K2) — Competitor Overlap Score card inside Fleet Studio CompanyWorkspace.
 *
 * Strictly backed by real AIS port-call overlap joined by IMO/MMSI; shows actual recorded window
 * and marks early scores until 90 days of port calls accumulate. All visible copy localized in
 * TR, EN, EL, FR with zero banned words.
 */
import React, { useEffect, useState } from 'react';
import { useI18n } from '../../i18n';
import { companyApi, type CompetitorOverlapReply } from '../../data/companyApi';
import { pickOverlapLocale, type CompetitorOverlapLocale } from '../../domain/company/competitorOverlap';

interface OverlapCopy {
  readonly title: string;
  readonly loading: string;
  readonly unavailable: string;
  readonly earlyBadge: string;
  readonly noRecordsYet: string;
  readonly windowNotice: (days: number) => string;
  readonly fullWindowNotice: string;
  readonly emptyNoShips: string;
  readonly emptyNoOverlap: string;
  readonly sharedCellsLabel: (cells: number) => string;
  readonly callsFootnote: (calls: number) => string;
}

const COPY: Record<CompetitorOverlapLocale, OverlapCopy> = {
  tr: {
    title: 'Rakip örtüşme skoru',
    loading: 'AIS liman uğrak örtüşmesi hesaplanıyor…',
    unavailable: 'Örtüşme verisi şu an alınamadı.',
    earlyBadge: 'Erken skor',
    noRecordsYet: 'Henüz AIS liman uğrak kaydı yok (bugünden itibaren birikiyor).',
    windowNotice: (d) => `son ${d} günlük kayda göre`,
    fullWindowNotice: 'son 90 günlük kayda göre',
    emptyNoShips: 'Örtüşme hesabı için filoda en az bir kayıtlı gemi gereklidir.',
    emptyNoOverlap: 'Aynı liman ve gemi tipinde ortak hafta paylaşan rakip bulunamadı.',
    sharedCellsLabel: (n) => `${n} ortak hücre`,
    callsFootnote: (n) => `Şirket uğrakları: ${n}`,
  },
  en: {
    title: 'Competitor overlap score',
    loading: 'Computing AIS port-call overlap…',
    unavailable: 'Overlap data is currently unavailable.',
    earlyBadge: 'Early score',
    noRecordsYet: 'No AIS port-call records yet (collecting from today).',
    windowNotice: (d) => `based on the last ${d} days of records`,
    fullWindowNotice: 'based on the last 90 days of records',
    emptyNoShips: 'Add at least one registered vessel to compute competitor overlap.',
    emptyNoOverlap: 'No competitor shares a port, ship-type group and week in the recorded window.',
    sharedCellsLabel: (n) => `${n} shared ${n === 1 ? 'cell' : 'cells'}`,
    callsFootnote: (n) => `Company port calls: ${n}`,
  },
  el: {
    title: 'Επικάλυψη ανταγωνιστών',
    loading: 'Υπολογισμός επικάλυψης προσεγγίσεων AIS…',
    unavailable: 'Τα δεδομένα επικάλυψης δεν είναι διαθέσιμα τώρα.',
    earlyBadge: 'Πρώιμη ένδειξη',
    noRecordsYet: 'Δεν υπάρχουν ακόμη καταγραφές προσεγγίσεων AIS (συλλογή από σήμερα).',
    windowNotice: (d) => `με βάση τις τελευταίες ${d} ημέρες καταγραφής`,
    fullWindowNotice: 'με βάση τις τελευταίες 90 ημέρες καταγραφής',
    emptyNoShips: 'Προσθέστε τουλάχιστον ένα πλοίο για υπολογισμό επικάλυψης.',
    emptyNoOverlap: 'Δεν βρέθηκε ανταγωνιστής με κοινό λιμένα, τύπο πλοίου και εβδομάδα.',
    sharedCellsLabel: (n) => `${n} κοινά κελιά`,
    callsFootnote: (n) => `Προσεγγίσεις εταιρείας: ${n}`,
  },
  fr: {
    title: 'Chevauchement des concurrents',
    loading: 'Calcul du chevauchement des escales AIS…',
    unavailable: 'Les données de chevauchement sont indisponibles.',
    earlyBadge: 'Score précoce',
    noRecordsYet: 'Aucun relevé d’escale AIS pour le moment (collecte à partir d’aujourd’hui).',
    windowNotice: (d) => `d’après les ${d} derniers jours enregistrés`,
    fullWindowNotice: 'd’après les 90 derniers jours enregistrés',
    emptyNoShips: 'Ajoutez au moins un navire enregistré pour calculer le chevauchement.',
    emptyNoOverlap: 'Aucun concurrent ne partage de port, type de navire et semaine sur cette période.',
    sharedCellsLabel: (n) => `${n} cellules communes`,
    callsFootnote: (n) => `Escales de la compagnie : ${n}`,
  },
};

export interface CompetitorOverlapCardProps {
  companyId: string;
  shipCount: number;
  /** Optional injected loader for deterministic component tests. */
  loadOverlap?: (cid: string, locale: string) => Promise<CompetitorOverlapReply>;
}

export const CompetitorOverlapCard: React.FC<CompetitorOverlapCardProps> = ({
  companyId,
  shipCount,
  loadOverlap,
}) => {
  const { locale } = useI18n();
  const lang = pickOverlapLocale(locale);
  const copy = COPY[lang];
  const [state, setState] = useState<
    | { kind: 'loading' }
    | { kind: 'ok'; data: CompetitorOverlapReply }
    | { kind: 'error' }
  >({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    setState({ kind: 'loading' });
    const fetcher = loadOverlap ?? companyApi.competitorOverlap;
    fetcher(companyId, lang)
      .then((data) => {
        if (!cancelled) setState({ kind: 'ok', data });
      })
      .catch(() => {
        if (!cancelled) setState({ kind: 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [companyId, lang, loadOverlap]);

  const windowLine =
    state.kind === 'ok'
      ? state.data.windowDays === 0
        ? copy.noRecordsYet
        : state.data.early
          ? copy.windowNotice(state.data.windowDays)
          : copy.fullWindowNotice
      : '';

  return (
    <section
      data-testid="company-competitor-overlap"
      style={{
        border: '1px solid #262626',
        borderRadius: '0px',
        padding: '10px',
        background: '#05080F',
        display: 'flex',
        flexDirection: 'column',
        gap: '6px',
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '8px', flexWrap: 'wrap' }}>
        <span className="caelus-label-xs">{copy.title}</span>
        {state.kind === 'ok' && state.data.early && (
          <span
            data-testid="competitor-overlap-early"
            style={{
              fontSize: '10px',
              fontWeight: 700,
              color: '#FBBF24',
              border: '1px solid #FBBF24',
              borderRadius: '0px',
              padding: '1px 6px',
              letterSpacing: '0.04em',
            }}
          >
            {copy.earlyBadge}
          </span>
        )}
      </div>

      {state.kind === 'loading' && (
        <span style={{ fontSize: '12px', color: '#A3A3A3' }}>{copy.loading}</span>
      )}

      {state.kind === 'error' && (
        <span data-testid="competitor-overlap-error" style={{ fontSize: '12px', color: '#A3A3A3' }}>
          {copy.unavailable}
        </span>
      )}

      {state.kind === 'ok' && (
        <>
          <div
            data-testid="competitor-overlap-window"
            style={{ fontSize: '11px', color: '#A3A3A3', display: 'flex', gap: '10px', flexWrap: 'wrap' }}
          >
            <span>{windowLine}</span>
            <span>{copy.callsFootnote(state.data.totalCompanyCalls)}</span>
          </div>

          {shipCount === 0 ? (
            <span style={{ fontSize: '12px', color: '#737373' }}>{copy.emptyNoShips}</span>
          ) : state.data.competitors.length === 0 ? (
            <span data-testid="competitor-overlap-empty" style={{ fontSize: '12px', color: '#737373' }}>
              {copy.emptyNoOverlap}
            </span>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '6px' }}>
              {state.data.competitors.map((item) => (
                <div
                  key={item.companyId}
                  data-testid={`competitor-overlap-row-${item.companyId}`}
                  style={{
                    borderTop: '1px solid #1F2937',
                    paddingTop: '6px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: '2px',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '8px' }}>
                    <strong style={{ fontSize: '12px', color: '#FFFFFF' }}>{item.legalName}</strong>
                    <span className="caelus-telemetry-num" style={{ fontSize: '12px', color: '#2DD4BF', fontWeight: 700 }}>
                      {`${item.overlapPct}% · ${copy.sharedCellsLabel(item.sharedCells)}`}
                    </span>
                  </div>
                  <span style={{ fontSize: '12px', color: '#D4D4D4' }}>{item.reason}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </section>
  );
};
