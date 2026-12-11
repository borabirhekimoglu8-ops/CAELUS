import React, { useEffect, useMemo, useState } from 'react';
import { X, Anchor, Box, Camera, NotebookPen, FileBadge } from 'lucide-react';
import type { StudioFleetShip } from './studioFleet';
import { loadStudioShipLog, type StudioShipLogEntry, type StudioShipLogKind } from './studioShipLogs';
import type { SealedFleetVesselRecord } from '../../data/fleetVaultStore';
import type { CaelusLocale } from '../../i18n';
import { DecodeText } from './DecodeText';

const LOG_COPY: Record<
  CaelusLocale,
  {
    title: string;
    close: string;
    all: string;
    kinds: Record<StudioShipLogKind, string>;
    events: Record<StudioShipLogEntry['event'], string>;
    empty: string;
    loading: string;
    sig: string;
    count: (n: number) => string;
  }
> = {
  tr: {
    title: 'Gemi kayıtları',
    close: 'Kapat',
    all: 'Tümü',
    kinds: { fleet: 'Filo', model: 'Model', photo: 'Fotoğraf', deck: 'Seyir defteri', certificate: 'Sertifika' },
    events: { sealed: 'Filoya eklendi ve mühürlendi', model: '3B model kaydedildi', photo: 'Gemi fotoğrafı yüklendi', 'photo-other': 'Öbür yüz fotoğrafı yüklendi', deck: 'Seyir defterine yazıldı', certificate: 'Sertifika kaydedildi', registered: 'Şirket filosuna girildi' },
    empty: 'Bu gemi için henüz kayıt yok. Seyir defterine yazılanlar, fotoğraflar ve model kayıtları burada görünür.',
    loading: 'Kayıtlar okunuyor',
    sig: 'İmza',
    count: (n) => `${n} kayıt`,
  },
  en: {
    title: 'Ship logs',
    close: 'Close',
    all: 'All',
    kinds: { fleet: 'Fleet', model: 'Model', photo: 'Photo', deck: 'Deck log', certificate: 'Certificate' },
    events: { sealed: 'Added to the fleet and sealed', model: '3D model saved', photo: 'Ship photo uploaded', 'photo-other': 'Other-side photo uploaded', deck: 'Deck log entry', certificate: 'Certificate recorded', registered: 'Entered in the company fleet' },
    empty: 'No records for this ship yet. Deck log entries, photos and model records appear here.',
    loading: 'Reading logs',
    sig: 'Sig',
    count: (n) => `${n} ${n === 1 ? 'record' : 'records'}`,
  },
  el: {
    title: 'Αρχεία πλοίου',
    close: 'Κλείσιμο',
    all: 'Όλα',
    kinds: { fleet: 'Στόλος', model: 'Μοντέλο', photo: 'Φωτογραφία', deck: 'Ημερολόγιο', certificate: 'Πιστοποιητικό' },
    events: { sealed: 'Προστέθηκε στον στόλο και σφραγίστηκε', model: 'Αποθηκεύτηκε 3D μοντέλο', photo: 'Ανέβηκε φωτογραφία πλοίου', 'photo-other': 'Ανέβηκε φωτογραφία άλλης πλευράς', deck: 'Εγγραφή ημερολογίου', certificate: 'Καταχωρήθηκε πιστοποιητικό', registered: 'Καταχωρήθηκε στον στόλο της εταιρείας' },
    empty: 'Δεν υπάρχουν ακόμη εγγραφές για αυτό το πλοίο.',
    loading: 'Ανάγνωση αρχείων',
    sig: 'Υπογρ.',
    count: (n) => `${n} εγγραφές`,
  },
  fr: {
    title: 'Journal du navire',
    close: 'Fermer',
    all: 'Tout',
    kinds: { fleet: 'Flotte', model: 'Modèle', photo: 'Photo', deck: 'Journal de bord', certificate: 'Certificat' },
    events: { sealed: 'Ajouté à la flotte et scellé', model: 'Modèle 3D enregistré', photo: 'Photo du navire téléversée', 'photo-other': 'Photo de l’autre flanc téléversée', deck: 'Entrée au journal de bord', certificate: 'Certificat enregistré', registered: 'Inscrit dans la flotte de la compagnie' },
    empty: 'Aucun enregistrement pour ce navire pour l’instant.',
    loading: 'Lecture du journal',
    sig: 'Sig',
    count: (n) => `${n} entrée${n > 1 ? 's' : ''}`,
  },
};

const KIND_ICON: Record<StudioShipLogKind, React.ReactNode> = {
  fleet: <Anchor size={12} />,
  model: <Box size={12} />,
  photo: <Camera size={12} />,
  deck: <NotebookPen size={12} />,
  certificate: <FileBadge size={12} />,
};

function fmtWhen(iso: string, locale: CaelusLocale): { date: string; time: string } {
  const d = new Date(iso);
  const tag = locale === 'tr' ? 'tr-TR' : locale === 'el' ? 'el-GR' : locale === 'fr' ? 'fr-FR' : 'en-GB';
  return {
    date: d.toLocaleDateString(tag, { day: '2-digit', month: 'short', year: 'numeric' }),
    time: d.toLocaleTimeString(tag, { hour: '2-digit', minute: '2-digit' }),
  };
}

/** Side panel listing everything recorded for the ship whose card was pressed. */
export const StudioShipLogDrawer: React.FC<{
  ship: StudioFleetShip;
  vaultRecord: SealedFleetVesselRecord | null;
  locale: CaelusLocale;
  onClose: () => void;
}> = ({ ship, vaultRecord, locale, onClose }) => {
  const copy = LOG_COPY[locale] ?? LOG_COPY.en;
  const [entries, setEntries] = useState<StudioShipLogEntry[] | null>(null);
  const [filter, setFilter] = useState<StudioShipLogKind | 'all'>('all');

  useEffect(() => {
    let cancelled = false;
    setEntries(null);
    setFilter('all');
    const company = ship.companyRef ?? null;
    void loadStudioShipLog(ship.imo, vaultRecord, { company, locale }).then((e) => {
      if (!cancelled) setEntries(e);
    });
    return () => {
      cancelled = true;
    };
  }, [ship.imo, ship.companyRef, vaultRecord, locale]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const kinds = useMemo(() => Array.from(new Set((entries ?? []).map((e) => e.kind))), [entries]);
  const visible = (entries ?? []).filter((e) => filter === 'all' || e.kind === filter);

  return (
    <aside className="fs-log" data-testid="studio-ship-log-drawer" aria-label={`${copy.title}: ${ship.name}`}>
      <header className="fs-log-head">
        {ship.photoUrl && (
          <span className="fs-log-photo">
            <img src={ship.photoUrl} alt={ship.name} />
          </span>
        )}
        <div className="fs-log-id">
          <span className="fs-eyebrow">{copy.title}</span>
          <DecodeText as="h3" className="fs-log-name" text={ship.name} />
          <span className="fs-log-meta">
            {`IMO ${ship.imo}`}
            {ship.flag ? ` · ${ship.flag}` : ''}
            {entries ? ` · ${copy.count(entries.length)}` : ''}
          </span>
        </div>
        <button type="button" className="fs-icon-btn" data-testid="studio-ship-log-close" aria-label={copy.close} onClick={onClose}>
          <X size={14} />
        </button>
      </header>

      {kinds.length > 1 && (
        <div className="fs-log-filters" role="tablist">
          {(['all', ...kinds] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={filter === k}
              className={`fs-chip${filter === k ? ' is-on' : ''}`}
              onClick={() => setFilter(k)}
            >
              {k === 'all' ? copy.all : copy.kinds[k]}
            </button>
          ))}
        </div>
      )}

      <ol className="fs-log-list" data-testid="studio-ship-log-list">
        {entries === null && <li className="fs-log-empty">{copy.loading}</li>}
        {entries !== null && visible.length === 0 && <li className="fs-log-empty">{copy.empty}</li>}
        {visible.map((e, i) => {
          const when = fmtWhen(e.atIso, locale);
          return (
            <li key={e.id} className={`fs-log-row fs-log-row--${e.kind}`} style={{ ['--fs-row-i' as string]: i } as React.CSSProperties} data-testid={`studio-ship-log-row-${e.kind}`}>
              <span className="fs-log-when">
                <span>{when.date}</span>
                <span>{when.time}</span>
              </span>
              <span className="fs-log-what">
                <span className="fs-log-kind">
                  {KIND_ICON[e.kind]}
                  {copy.kinds[e.kind]}
                </span>
                <span className="fs-log-event">{copy.events[e.event]}</span>
                {e.detail && <span className="fs-log-detail">{e.detail}</span>}
                {e.signature && (
                  <span className="fs-log-sig">
                    {copy.sig} {e.signature}
                  </span>
                )}
              </span>
            </li>
          );
        })}
      </ol>
    </aside>
  );
};
