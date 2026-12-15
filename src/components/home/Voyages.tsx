import React, { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  MAX_DECISION_CHARS,
  loadVoyages,
  nextVoyageStatus,
  persistVoyages,
  type Voyage,
  type VoyageEvent,
  type VoyageStatus,
} from '../../voyage/voyageStore';
import { SourceStamp } from './SourceStamp';

/**
 * Seferlerim: kaydedilen rotalar ana ekranda bir şerit olarak görünür.
 * Bir sefere dokununca plandan rapora tek bir zaman çizelgesi açılır.
 */
interface VoyagesCopy {
  save: string;
  saved: string;
  stripLabel: string;
  status: Record<VoyageStatus, string>;
  event: (e: VoyageEvent) => string;
  dialogTitle: string;
  timeline: string;
  load: string;
  advance: (next: VoyageStatus) => string;
  remove: string;
  close: string;
  more: (n: number) => string;
  decisionLabel: string;
  decisionPlaceholder: string;
  decisionAdd: string;
}

const TR: VoyagesCopy = {
  save: 'Seferi kaydet',
  saved: 'Sefer kayıtlı',
  stripLabel: 'Seferlerim',
  status: { plan: 'Planda', monitor: 'İzleniyor', report: 'Raporlandı' },
  event: (e) =>
    e.kind === 'created'
      ? 'Sefer kaydedildi'
      : e.kind === 'launched'
        ? 'Rota açıldı'
        : e.kind === 'shared'
          ? 'Bağlantı paylaşıldı'
          : e.kind === 'decision'
            ? `Karar: ${e.text ?? ''}`
            : `Durum: ${e.status ? TR.status[e.status] : ''}`,
  dialogTitle: 'Sefer',
  timeline: 'Zaman çizelgesi',
  load: 'Rotayı yükle',
  advance: (next) => (next === 'monitor' ? 'İzlemeye al' : 'Raporlandı olarak işaretle'),
  remove: 'Seferi kaldır',
  close: 'Kapat',
  more: (n) => `+${n} sefer daha`,
  decisionLabel: 'Karar ya da not ekle',
  decisionPlaceholder: 'Örnek: Rüzgâr 6 kuvvetin üstündeyse 2 saat bekle',
  decisionAdd: 'Ekle',
};

const EN: VoyagesCopy = {
  save: 'Save voyage',
  saved: 'Voyage saved',
  stripLabel: 'My voyages',
  status: { plan: 'Planned', monitor: 'Monitoring', report: 'Reported' },
  event: (e) =>
    e.kind === 'created'
      ? 'Voyage saved'
      : e.kind === 'launched'
        ? 'Route opened'
        : e.kind === 'shared'
          ? 'Link shared'
          : e.kind === 'decision'
            ? `Decision: ${e.text ?? ''}`
            : `Status: ${e.status ? EN.status[e.status] : ''}`,
  dialogTitle: 'Voyage',
  timeline: 'Timeline',
  load: 'Load route',
  advance: (next) => (next === 'monitor' ? 'Start monitoring' : 'Mark as reported'),
  remove: 'Remove voyage',
  close: 'Close',
  more: (n) => `+${n} more`,
  decisionLabel: 'Add a decision or note',
  decisionPlaceholder: 'Example: wait 2 hours if wind is above force 6',
  decisionAdd: 'Add',
};

const EL: VoyagesCopy = {
  save: 'Αποθήκευση ταξιδιού',
  saved: 'Το ταξίδι αποθηκεύτηκε',
  stripLabel: 'Τα ταξίδια μου',
  status: { plan: 'Σχεδιασμένο', monitor: 'Σε παρακολούθηση', report: 'Αναφέρθηκε' },
  event: (e) =>
    e.kind === 'created'
      ? 'Το ταξίδι αποθηκεύτηκε'
      : e.kind === 'launched'
        ? 'Η διαδρομή άνοιξε'
        : e.kind === 'shared'
          ? 'Ο σύνδεσμος κοινοποιήθηκε'
          : e.kind === 'decision'
            ? `Απόφαση: ${e.text ?? ''}`
            : `Κατάσταση: ${e.status ? EL.status[e.status] : ''}`,
  dialogTitle: 'Ταξίδι',
  timeline: 'Χρονολόγιο',
  load: 'Φόρτωση διαδρομής',
  advance: (next) => (next === 'monitor' ? 'Έναρξη παρακολούθησης' : 'Σήμανση ως αναφερθέν'),
  remove: 'Διαγραφή ταξιδιού',
  close: 'Κλείσιμο',
  more: (n) => `+${n} ακόμη`,
  decisionLabel: 'Προσθέστε απόφαση ή σημείωση',
  decisionPlaceholder: 'Παράδειγμα: αναμονή 2 ωρών αν ο άνεμος ξεπεράσει τα 6 μποφόρ',
  decisionAdd: 'Προσθήκη',
};

const FR: VoyagesCopy = {
  save: 'Enregistrer le voyage',
  saved: 'Voyage enregistré',
  stripLabel: 'Mes voyages',
  status: { plan: 'Prévu', monitor: 'En suivi', report: 'Clôturé' },
  event: (e) =>
    e.kind === 'created'
      ? 'Voyage enregistré'
      : e.kind === 'launched'
        ? 'Route ouverte'
        : e.kind === 'shared'
          ? 'Lien partagé'
          : e.kind === 'decision'
            ? `Décision : ${e.text ?? ''}`
            : `Statut : ${e.status ? FR.status[e.status] : ''}`,
  dialogTitle: 'Voyage',
  timeline: 'Historique',
  load: 'Charger la route',
  advance: (next) => (next === 'monitor' ? 'Commencer le suivi' : 'Marquer comme clôturé'),
  remove: 'Supprimer le voyage',
  close: 'Fermer',
  more: (n) => `+${n} de plus`,
  decisionLabel: 'Ajouter une décision ou une note',
  decisionPlaceholder: 'Exemple : attendre 2 heures si le vent dépasse force 6',
  decisionAdd: 'Ajouter',
};

export function voyagesCopy(locale: string): VoyagesCopy {
  if (locale === 'tr') return TR;
  if (locale === 'el') return EL;
  if (locale === 'fr') return FR;
  return EN;
}

function safeStorage(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

/** Seferleri okur ve her değişikliği hemen tarayıcıya yazar. */
export function useVoyages(): [Voyage[], (fn: (list: Voyage[]) => Voyage[]) => void] {
  const [list, setList] = useState<Voyage[]>(() => loadVoyages(safeStorage()));
  const apply = useCallback((fn: (prev: Voyage[]) => Voyage[]) => {
    setList((prev) => {
      const next = fn(prev);
      if (next !== prev) persistVoyages(safeStorage(), next);
      return next;
    });
  }, []);
  return [list, apply];
}

const STATUS_DOT: Record<VoyageStatus, string> = { plan: '#8A94A3', monitor: '#E5CE9F', report: '#FFFFFF' };
const STRIP_MAX = 4;

export const VoyagesStrip: React.FC<{
  locale: string;
  voyages: Voyage[];
  portName: (code: string) => string;
  onOpen: (id: string) => void;
}> = ({ locale, voyages, portName, onOpen }) => {
  if (voyages.length === 0) return null;
  const copy = voyagesCopy(locale);
  const shown = voyages.slice(0, STRIP_MAX);
  return (
    <div
      data-testid="home-voyages-strip"
      style={{ marginTop: '12px', display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '6px 8px', fontSize: '12px', color: '#B4BCC6' }}
    >
      <span style={{ fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#D8DDE4' }}>{copy.stripLabel}</span>
      {shown.map((v) => (
        <button
          key={v.id}
          type="button"
          data-testid={`home-voyage-${v.id}`}
          className="caelus-btn-ghost"
          onClick={() => onOpen(v.id)}
          style={{ height: '32px', padding: '0 10px', fontSize: '12px', background: '#000000', display: 'inline-flex', alignItems: 'center', gap: '8px' }}
        >
          <span aria-hidden="true" style={{ width: '7px', height: '7px', borderRadius: '50%', background: STATUS_DOT[v.status] }} />
          <span>{`${portName(v.originCode)} → ${portName(v.destCode)}`}</span>
          <span style={{ color: '#8A94A3' }}>{copy.status[v.status]}</span>
        </button>
      ))}
      {voyages.length > STRIP_MAX ? <span>{copy.more(voyages.length - STRIP_MAX)}</span> : null}
    </div>
  );
};

export const VoyageDialog: React.FC<{
  locale: string;
  voyage: Voyage;
  portName: (code: string) => string;
  onLoad: () => void;
  onAdvance: (next: VoyageStatus) => void;
  onRemove: () => void;
  onClose: () => void;
  onAddDecision: (text: string) => void;
}> = ({ locale, voyage, portName, onLoad, onAdvance, onRemove, onClose, onAddDecision }) => {
  const copy = voyagesCopy(locale);
  const [draft, setDraft] = useState('');
  const closeRef = useRef<HTMLButtonElement>(null);
  const next = nextVoyageStatus(voyage.status);
  const fmt = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime())
      ? iso
      : d.toLocaleString(locale === 'tr' ? 'tr-TR' : 'en-GB', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });
  };

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      data-testid="voyage-dialog-backdrop"
      onClick={onClose}
      style={{ position: 'fixed', inset: 0, zIndex: 80, background: 'rgba(0, 0, 0, 0.7)', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '16px' }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="voyage-dialog-title"
        data-testid="voyage-dialog"
        onClick={(e) => e.stopPropagation()}
        style={{ width: 'min(560px, 100%)', maxHeight: '90vh', overflowY: 'auto', background: '#0A0D12', border: '1px solid #333842', color: '#FFFFFF', padding: '24px' }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: '12px' }}>
          <div>
            <div style={{ fontSize: '12px', fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase', color: '#E5CE9F' }}>
              {`${copy.dialogTitle} · ${copy.status[voyage.status]}`}
            </div>
            <h2 id="voyage-dialog-title" style={{ margin: '6px 0 0', fontSize: '22px', fontWeight: 600 }}>
              {`${portName(voyage.originCode)} → ${portName(voyage.destCode)}`}
            </h2>
          </div>
          <button
            ref={closeRef}
            type="button"
            data-testid="voyage-dialog-close"
            onClick={onClose}
            aria-label={copy.close}
            className="caelus-btn-ghost"
            style={{ width: '36px', height: '36px', padding: 0, display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }}
          >
            <X size={16} />
          </button>
        </div>

        <div style={{ marginTop: '18px', fontSize: '13px', fontWeight: 700, color: '#D8DDE4' }}>{copy.timeline}</div>
        <ol data-testid="voyage-timeline" style={{ listStyle: 'none', margin: '8px 0 0', padding: 0, display: 'grid', gap: '8px' }}>
          {voyage.events.map((e, i) => (
            <li key={`${e.at}-${i}`} style={{ borderLeft: '2px solid #333842', paddingLeft: '12px', display: 'flex', gap: '12px', fontSize: '14px' }}>
              <span className="caelus-telemetry-num" style={{ color: '#8A94A3', minWidth: '112px' }}>{fmt(e.at)}</span>
              <span>
                {copy.event(e)}
                {e.kind === 'decision' && e.evidence ? <SourceStamp locale={locale} evidence={e.evidence} /> : null}
              </span>
            </li>
          ))}
        </ol>

        <form
          data-testid="voyage-decision-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!draft.trim()) return;
            onAddDecision(draft);
            setDraft('');
          }}
          style={{ marginTop: '16px', display: 'grid', gap: '6px' }}
        >
          <label htmlFor="voyage-decision-input" style={{ fontSize: '13px', fontWeight: 700, color: '#D8DDE4' }}>
            {copy.decisionLabel}
          </label>
          <div style={{ display: 'flex', gap: '8px' }}>
            <input
              id="voyage-decision-input"
              data-testid="voyage-decision-input"
              value={draft}
              maxLength={MAX_DECISION_CHARS}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={copy.decisionPlaceholder}
              className="caelus-input"
              style={{ flex: 1, height: '40px', padding: '0 12px', fontSize: '14px', background: '#000000', color: '#FFFFFF', border: '1px solid #333842' }}
            />
            <button type="submit" data-testid="voyage-decision-add" className="caelus-btn-ghost" disabled={!draft.trim()} style={{ height: '40px', padding: '0 16px', fontSize: '13px' }}>
              {copy.decisionAdd}
            </button>
          </div>
        </form>

        <div style={{ marginTop: '20px', display: 'flex', flexWrap: 'wrap', gap: '8px' }}>
          <button type="button" data-testid="voyage-load-btn" className="caelus-btn-primary" onClick={onLoad} style={{ height: '40px', padding: '0 16px', fontSize: '13px' }}>
            {copy.load}
          </button>
          {next ? (
            <button type="button" data-testid="voyage-advance-btn" className="caelus-btn-ghost" onClick={() => onAdvance(next)} style={{ height: '40px', padding: '0 16px', fontSize: '13px' }}>
              {copy.advance(next)}
            </button>
          ) : null}
          <button type="button" data-testid="voyage-remove-btn" className="caelus-btn-ghost" onClick={onRemove} style={{ height: '40px', padding: '0 16px', fontSize: '13px', marginLeft: 'auto' }}>
            {copy.remove}
          </button>
        </div>
      </div>
    </div>
  );
};
