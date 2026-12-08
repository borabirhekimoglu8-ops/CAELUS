import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Provenance } from '../../platform/types';
import { Bar, FreshnessBadge, Note, Pill, ScreenRoot, Section } from '../primitives';
import {
  EMERGENCY_CARDS,
  EMERGENCY_DISCLAIMER_TR,
  EMERGENCY_TABLE_AS_OF_ISO,
  EMERGENCY_TABLE_RELIABILITY,
  EMERGENCY_TABLE_SOURCE_TR,
  LOCAL_NUMBER_PROMPT_TR,
  cardEvidence,
  cardProgress,
  filterCards,
  type EmergencyCard,
} from '../../engines/emergency/cards';
import { useI18n } from '../../i18n';

const PROVENANCE: Provenance = {
  kind: 'model',
  sourceTr: EMERGENCY_TABLE_SOURCE_TR,
  asOfIso: EMERGENCY_TABLE_AS_OF_ISO,
  reliability: EMERGENCY_TABLE_RELIABILITY,
};

const KEY_HINT_TR = 'İpucu: kart odaktayken 1–5 tuşları ilgili adımı işaretler.';

export const EmergencySopepSarCards: React.FC = () => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [checked, setChecked] = useState<Record<string, readonly string[]>>({});
  const [openIds, setOpenIds] = useState<readonly string[]>([EMERGENCY_CARDS[0].id]);
  const [numbers, setNumbers] = useState<Record<string, string>>({});
  const [focusRequest, setFocusRequest] = useState<{ id: string; n: number } | null>(null);
  const cardRefs = useRef<Record<string, HTMLElement | null>>({});

  const visible = useMemo(() => filterCards(EMERGENCY_CARDS, query), [query]);

  useEffect(() => {
    if (!focusRequest) return;
    const el = cardRefs.current[focusRequest.id];
    if (el) {
      el.focus();
      if (typeof el.scrollIntoView === 'function') el.scrollIntoView({ block: 'start' });
    }
  }, [focusRequest]);

  const toggleStep = (cardId: string, stepId: string) =>
    setChecked((prev) => {
      const cur = prev[cardId] ?? [];
      return {
        ...prev,
        [cardId]: cur.includes(stepId) ? cur.filter((s) => s !== stepId) : [...cur, stepId],
      };
    });

  const toggleOpen = (id: string) =>
    setOpenIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

  const goTo = (id: string) => {
    setOpenIds((prev) => (prev.includes(id) ? prev : [...prev, id]));
    setFocusRequest((prev) => ({ id, n: (prev?.n ?? 0) + 1 }));
  };

  const onCardKeyDown = (card: EmergencyCard, e: React.KeyboardEvent<HTMLElement>) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const targetEl = e.target as HTMLElement;
    if (
      targetEl.tagName === 'TEXTAREA' ||
      (targetEl.tagName === 'INPUT' && (targetEl as HTMLInputElement).type !== 'checkbox')
    ) {
      return;
    }
    if (!/^[1-9]$/.test(e.key)) return;
    const step = card.steps[Number(e.key) - 1];
    if (!step) return;
    e.preventDefault();
    toggleStep(card.id, step.id);
  };

  return (
    <ScreenRoot testId="screen-cards">
      <Section
        title={t('ui.emergencyCardsTitle')}
        subtitle="İlk 5 dakikada yapılacaklar. Adımları işaretleyin; ilerleme anında güncellenir."
      >
        <Note>{EMERGENCY_DISCLAIMER_TR}</Note>
        <div className="cx-field">
          <label className="cx-label" htmlFor="emergency-search">
            {t('ui.searchCardsLabel')}
          </label>
          <input
            id="emergency-search"
            data-testid="emergency-search"
            type="search"
            value={query}
            placeholder={t('ui.emergencySearchPh')}
            onChange={(e) => setQuery(e.target.value)}
            style={{ maxWidth: '100%' }}
          />
        </div>
        <p className="cx-note" style={{ margin: 0 }} aria-live="polite" data-testid="emergency-count">
          {visible.length} / {EMERGENCY_CARDS.length} {t('ui.cardsShownSuffix')}
        </p>
        <nav aria-label={t('ui.jumpToCardAria')} data-testid="emergency-goto">
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {visible.map((c) => {
              const p = cardProgress(c, checked[c.id] ?? []);
              return (
                <button
                  key={c.id}
                  type="button"
                  className="cx-linkbtn"
                  data-testid={`goto-${c.id}`}
                  onClick={() => goTo(c.id)}
                  aria-label={`Karta git: ${c.titleTr}`}
                >
                  {c.titleTr} ({p.done}/{p.total})
                </button>
              );
            })}
          </div>
        </nav>
        <Note>{KEY_HINT_TR}</Note>
      </Section>

      {visible.length === 0 ? (
        <Note>{t('ui.noCardsMatched')}</Note>
      ) : null}

      {visible.map((card) => {
        const ids = checked[card.id] ?? [];
        const p = cardProgress(card, ids);
        const open = openIds.includes(card.id);
        const bodyId = `card-body-${card.id}`;
        return (
          <article
            key={card.id}
            ref={(el) => {
              cardRefs.current[card.id] = el;
            }}
            tabIndex={0}
            className="cx-section cx-stack-sm"
            data-testid={`card-${card.id}`}
            aria-label={card.titleTr}
            onKeyDown={(e) => onCardKeyDown(card, e)}
            style={{ minWidth: 0, overflowWrap: 'anywhere' }}
          >
            <div className="cx-between" style={{ gap: 8, alignItems: 'flex-start' }}>
              <button
                type="button"
                className="cx-linkbtn"
                aria-expanded={open}
                aria-controls={bodyId}
                data-testid={`card-toggle-${card.id}`}
                onClick={() => toggleOpen(card.id)}
                style={{ textAlign: 'left', fontWeight: 650 }}
              >
                {open ? '▾ ' : '▸ '}
                {card.titleTr}
              </button>
              <Pill tone={p.complete ? 'ok' : 'info'}>
                <span data-testid={`card-count-${card.id}`}>
                  {p.done}/{p.total}
                </span>
              </Pill>
            </div>
            <p className="cx-sub" style={{ margin: 0 }}>
              {card.summaryTr}
            </p>
            <div aria-live="polite">
              <Bar
                pct={p.pct}
                tone={p.complete ? 'ok' : 'neutral'}
                label={`${card.titleTr}: %${p.pct} tamamlandı`}
              />
              <span className="cx-note cx-num" data-testid={`card-pct-${card.id}`}>
                %{p.pct} {t('ui.completedLower')}
              </span>
            </div>
            <FreshnessBadge provenance={PROVENANCE} evidence={cardEvidence(card, ids)} />

            {open ? (
              <div id={bodyId} className="cx-stack-sm" data-testid={`card-body-${card.id}`}>
                <h4 className="cx-h" style={{ margin: 0 }}>
                  {t('ui.first5MinutesTitle')}
                </h4>
                <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 6 }}>
                  {card.steps.map((s, i) => (
                    <li key={s.id}>
                      <label style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
                        <input
                          type="checkbox"
                          data-testid={`step-${s.id}`}
                          checked={ids.includes(s.id)}
                          onChange={() => toggleStep(card.id, s.id)}
                          style={{ marginTop: 3 }}
                        />
                        <span style={{ minWidth: 0 }}>
                          <strong className="cx-num">{i + 1}.</strong> {s.textTr}
                          {s.hintTr ? <span className="cx-note"> {s.hintTr}</span> : null}
                        </span>
                      </label>
                    </li>
                  ))}
                </ol>

                <h4 className="cx-h" style={{ margin: 0 }}>
                  {t('ui.legalBasisTitle')}
                </h4>
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {card.legalBasis.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>

                <h4 className="cx-h" style={{ margin: 0 }}>
                  {t('ui.whoToCallTitle')}
                </h4>
                <Note>
                  {t('ui.roleBasedNumbersNote')}
                </Note>
                <div className="cx-stack-sm">
                  {card.callRoles.map((r) => {
                    const fid = `num-${card.id}-${r.id}`;
                    return (
                      <div className="cx-field" key={r.id} style={{ gap: 2 }}>
                        <label className="cx-label" htmlFor={fid}>
                          {r.roleTr}
                        </label>
                        <span className="cx-note">{r.whyTr}</span>
                        <input
                          id={fid}
                          type="text"
                          inputMode="tel"
                          value={numbers[fid] ?? ''}
                          placeholder={LOCAL_NUMBER_PROMPT_TR}
                          onChange={(e) => setNumbers((prev) => ({ ...prev, [fid]: e.target.value }))}
                          style={{ maxWidth: '100%' }}
                        />
                      </div>
                    );
                  })}
                </div>

                <h4 className="cx-h" style={{ margin: 0 }}>
                  {t('ui.deckLogNoteTitle')}
                </h4>
                <div className="cx-field">
                  <label className="cx-label" htmlFor={`log-${card.id}`}>
                    {t('ui.draftNoteEditable')}
                  </label>
                  <textarea
                    id={`log-${card.id}`}
                    rows={4}
                    defaultValue={card.logNoteTr}
                    style={{ maxWidth: '100%', width: '100%', boxSizing: 'border-box' }}
                  />
                </div>
                <p className="cx-note" style={{ margin: 0 }}>
                  {t('ui.sourcesColonLabel')} {card.sourcesTr.join('; ')}
                </p>
              </div>
            ) : null}
          </article>
        );
      })}
    </ScreenRoot>
  );
};
