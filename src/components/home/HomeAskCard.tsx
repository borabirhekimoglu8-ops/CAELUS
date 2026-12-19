import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Maximize2 } from 'lucide-react';
import { useI18n } from '../../i18n';
import {
  executeDualBrainCommand,
  type AssistantActionDispatchers,
  type AssistantScreenContext,
  type DualBrainExecutionResult,
  type DualBrainHistoryTurn,
} from '../../voice/dualBrainAssistant';
import type { AssistantLocale } from '../../voice/whisperOfflineAssistant';
import { answerModeLabel } from '../../core/offlineCore';

interface HomeAskCardProps {
  context: AssistantScreenContext;
  dispatchers?: AssistantActionDispatchers;
  /** Opens the full CAELUS Core view (history, voice, briefing). */
  onOpenFull?: () => void;
}

function toAssistantLocale(locale: string): AssistantLocale {
  return locale === 'tr' || locale === 'el' || locale === 'fr' ? locale : 'en';
}

/**
 * "CAELUS'a sor" box on the home screen, beside the route form.
 * Same brain as the full CAELUS Core view; sends the open route's summary with every question
 * and shows where the answer came from.
 */
export const HomeAskCard: React.FC<HomeAskCardProps> = ({ context, dispatchers, onOpenFull }) => {
  const { tf, locale } = useI18n();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<DualBrainExecutionResult | null>(null);
  const [failed, setFailed] = useState(false);
  // Prompt 19: the live Core reply while it is being written.
  const [live, setLive] = useState<{ status: string | null; text: string } | null>(null);
  const historyRef = useRef<DualBrainHistoryTurn[]>([]);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  // "/" tuşu: başka bir alana yazılmıyorsa soru kutusuna odaklanır.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const el = document.activeElement as HTMLElement | null;
      const tag = el?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return;
      e.preventDefault();
      inputRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const route = context.route;
  const chips = useMemo(() => {
    if (route) {
      const dest = route.destination.name;
      return [
        tf('home-ask-chip-straits'),
        tf('home-ask-chip-entry', { port: dest }),
        tf('home-ask-chip-weather', { port: dest }),
      ];
    }
    return [tf('home-ask-chip-entry-generic'), tf('home-ask-chip-weather-generic'), tf('home-ask-chip-agents-generic')];
  }, [route, tf]);

  const ask = useCallback(
    async (text: string) => {
      const q = text.trim();
      if (!q || busy) return;
      setBusy(true);
      setFailed(false);
      try {
        const result = await executeDualBrainCommand({
          query: q,
          language: toAssistantLocale(locale),
          context,
          dispatchers,
          history: historyRef.current,
          stream: {
            onStatus: (status) => setLive((d) => ({ status, text: d?.text ?? '' })),
            onText: (t) => setLive((d) => ({ status: d?.status ?? null, text: t })),
          },
        });
        historyRef.current = [
          ...historyRef.current,
          { role: 'user' as const, text: q },
          { role: 'assistant' as const, text: result.answerText },
        ].slice(-8);
        setAnswer(result);
        setQuery('');
      } catch {
        setFailed(true);
      } finally {
        setLive(null);
        setBusy(false);
      }
    },
    [busy, context, dispatchers, locale]
  );

  return (
    <section className="caelus-home-ask" data-testid="home-ask" aria-labelledby="home-ask-title">
      <div className="caelus-home-ask-head">
        <h2 id="home-ask-title" className="caelus-home-ask-title">
          {tf('home-ask-title')}
        </h2>
        {onOpenFull ? (
          <button type="button" className="caelus-home-ask-open" data-testid="home-ask-open-full" onClick={onOpenFull}>
            <Maximize2 size={14} aria-hidden="true" />
            <span>{tf('home-ask-open-full')}</span>
          </button>
        ) : null}
      </div>
      <p className="caelus-home-ask-lead">
        {route
          ? tf('home-ask-lead-route', { from: route.origin.name, to: route.destination.name })
          : tf('home-ask-lead')}
      </p>

      <form
        className="caelus-home-ask-form"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(query);
        }}
      >
        <textarea
          ref={inputRef}
          data-testid="home-ask-input"
          className="caelus-home-ask-input"
          aria-keyshortcuts="/"
          rows={2}
          value={query}
          aria-label={tf('home-ask-input-label')}
          placeholder={tf('home-ask-placeholder')}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              void ask(query);
            }
          }}
        />
        <button
          type="submit"
          data-testid="home-ask-submit"
          className="caelus-btn-primary caelus-home-ask-submit"
          disabled={busy || !query.trim()}
        >
          <span>{busy ? tf('home-ask-busy') : tf('home-ask-submit')}</span>
          <ArrowRight size={15} aria-hidden="true" />
        </button>
      </form>

      <div className="caelus-home-ask-chips" role="group" aria-label={tf('home-ask-chips-label')}>
        {chips.map((c) => (
          <button
            key={c}
            type="button"
            className="caelus-home-ask-chip"
            data-testid="home-ask-chip"
            disabled={busy}
            onClick={() => void ask(c)}
          >
            {c}
          </button>
        ))}
      </div>

      <div className="caelus-home-ask-answer" aria-live="polite" data-testid="home-ask-answer">
        {failed ? <p className="caelus-home-ask-error">{tf('home-ask-failed')}</p> : null}
        {busy && live ? (
          <p className="caelus-home-ask-text" data-testid="home-ask-live">
            {live.text || live.status}
          </p>
        ) : null}
        {answer && !failed && !(busy && live) ? (
          <>
            <p className="caelus-home-ask-text">{answer.answerText}</p>
            <div className="caelus-home-ask-source" data-testid="home-ask-source">
              {answer.sources && answer.sources.length > 0 ? (
                <>
                  <span>{tf('home-ask-source')}</span>
                  {answer.sources.slice(0, 4).map((src) => (
                    <a key={src.url} href={src.url} target="_blank" rel="noopener noreferrer">
                      {src.label.length > 42 ? `${src.label.slice(0, 41)}…` : src.label}
                    </a>
                  ))}
                </>
              ) : answer.citations.length > 0 ? (
                <span>{`${tf('home-ask-source')} ${answer.citations[0]}`}</span>
              ) : (
                <span>{answer.grounded === false ? tf('home-ask-ungrounded') : tf('home-ask-from-app')}</span>
              )}
            </div>
            {answer.answerMode ? (
              <p className="caelus-home-ask-mode" data-testid="home-ask-mode" data-mode={answer.answerMode}>
                {answerModeLabel(answer.answerMode, toAssistantLocale(locale))}
              </p>
            ) : null}
            <details className="caelus-home-ask-why" data-testid="home-ask-why">
              <summary>{tf('home-ask-why')}</summary>
              <p>{tf('home-ask-why-body', { context: answer.contextSnapshotTr })}</p>
            </details>
          </>
        ) : null}
      </div>
    </section>
  );
};
