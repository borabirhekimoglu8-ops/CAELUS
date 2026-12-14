import React, { useState } from 'react';
import { pickLocaleText, useI18n } from '../../i18n';
import { Note, Pill, Section } from '../../ui/primitives';
import {
  INCIDENT_CATEGORIES,
  buildFirstNotice,
  evidenceChecklist,
  hoursSince,
  type IncidentCategory,
  type IncidentCover,
} from '../../engines/classFleet/incidentLog';
import {
  addIncident,
  loadIncidents,
  removeIncident,
  setIncidentEvidence,
} from '../../data/browserIncidentStore';

/**
 * P&I olay defteri: olay kaydı, kanıt listesi ve kulübe ilk bildirim taslağı.
 * Hiçbir şey gönderilmez; taslak kopyalanır ve kullanıcı kendi e-postasından yollar.
 */

interface IncidentForm {
  category: '' | IncidentCategory;
  occurredAt: string;
  place: string;
  description: string;
  peopleInvolved: string;
  actionsTaken: string;
}

const EMPTY: IncidentForm = {
  category: '',
  occurredAt: '',
  place: '',
  description: '',
  peopleInvolved: '',
  actionsTaken: '',
};

export const PiIncidentSection: React.FC<{ imo: string; cover: IncidentCover; now: Date }> = ({ imo, cover, now }) => {
  const { locale } = useI18n();
  const t2 = (tr: string, en: string) => pickLocaleText({ tr, en }, locale);
  const lang: 'tr' | 'en' = locale === 'tr' ? 'tr' : 'en';

  const [form, setForm] = useState<IncidentForm>(EMPTY);
  const [, bump] = useState(0);
  const [noticeLang, setNoticeLang] = useState<Record<string, 'tr' | 'en'>>({});
  const [copied, setCopied] = useState<string | null>(null);

  const incidents = loadIncidents(imo);
  const canAdd = form.category !== '' && form.occurredAt !== '' && form.description.trim() !== '';

  const set = <K extends keyof IncidentForm>(k: K, v: IncidentForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const add = () => {
    if (!form.category || !canAdd) return;
    addIncident({
      imo,
      category: form.category,
      occurredAt: form.occurredAt,
      place: form.place.trim(),
      description: form.description.trim(),
      peopleInvolved: form.peopleInvolved.trim(),
      actionsTaken: form.actionsTaken.trim(),
    });
    setForm(EMPTY);
    bump((n) => n + 1);
  };

  const copy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(id);
    } catch {
      setCopied(null);
    }
  };

  const textField = (k: Exclude<keyof IncidentForm, 'category'>, label: string, type: 'text' | 'datetime-local' = 'text') => (
    <div className="cx-field" key={k}>
      <label className="cx-label" htmlFor={`pi-inc-${k}`}>
        {label}
      </label>
      <input id={`pi-inc-${k}`} data-testid={`pi-inc-${k}`} type={type} value={form[k]} onChange={(e) => set(k, e.target.value)} />
    </div>
  );

  return (
    <Section
      title={t2('Olay defteri ve kulübe ilk bildirim', 'Incident log and first notice to the club')}
      subtitle={t2(
        'Olayı yazın; kanıt listesi ve kulübe gidecek ilk bildirimin taslağı hazırlanır. Taslağı siz kontrol edip gönderirsiniz.',
        'Log the incident; you get an evidence checklist and a draft first notice to the club. You check and send the draft yourself.'
      )}
    >
      <div className="cx-row" style={{ gap: 12, flexWrap: 'wrap' }} data-testid="pi-inc-form">
        <div className="cx-field">
          <label className="cx-label" htmlFor="pi-inc-category">
            {t2('Olay türü', 'Type of incident')}
          </label>
          <select
            id="pi-inc-category"
            data-testid="pi-inc-category"
            value={form.category}
            onChange={(e) => set('category', e.target.value as IncidentForm['category'])}
          >
            <option value="">{t2('Seç', 'Choose')}</option>
            {INCIDENT_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label[lang]}
              </option>
            ))}
          </select>
        </div>
        {textField('occurredAt', t2('Tarih ve yerel saat', 'Date and local time'), 'datetime-local')}
        {textField('place', t2('Yer / mevki', 'Place / position'))}
        {textField('peopleInvolved', t2('Etkilenen kişiler', 'Persons involved'))}
        {textField('actionsTaken', t2('Alınan önlemler', 'Actions taken'))}
        <div className="cx-field" style={{ flexBasis: '100%' }}>
          <label className="cx-label" htmlFor="pi-inc-description">
            {t2('Olayın kısa anlatımı', 'Brief description')}
          </label>
          <textarea
            id="pi-inc-description"
            data-testid="pi-inc-description"
            rows={3}
            value={form.description}
            onChange={(e) => set('description', e.target.value)}
          />
        </div>
        <button type="button" className="cx-btn primary" data-testid="pi-inc-add" disabled={!canAdd} onClick={add}>
          {t2('Deftere yaz', 'Add to log')}
        </button>
      </div>

      {incidents.length === 0 ? (
        <Note>
          <span data-testid="pi-inc-empty">{t2('Bu gemi için kayıtlı olay yok.', 'No incidents logged for this ship.')}</span>
        </Note>
      ) : null}

      {incidents.map((inc) => {
        const list = evidenceChecklist(inc.category);
        const done = new Set(inc.evidenceDone);
        const nl = noticeLang[inc.id] ?? 'en';
        const notice = buildFirstNotice(inc, cover, nl);
        const hours = hoursSince(inc.occurredAt, now);
        const catLabel = INCIDENT_CATEGORIES.find((c) => c.id === inc.category)?.label[lang] ?? inc.category;
        return (
          <div key={inc.id} data-testid={`pi-inc-${inc.id}`}
            style={{ marginTop: 12, padding: 12, borderRadius: 8, border: '1px solid var(--cx-line-strong)' }}>
            <div className="cx-row" style={{ gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <strong>{catLabel}</strong>
              <span className="cx-num">{inc.occurredAt.replace('T', ' ')}</span>
              {hours !== null ? (
                <Pill tone={hours < 24 ? 'warn' : 'info'}>
                  {t2(`${hours} saat önce`, `${hours} hours ago`)}
                </Pill>
              ) : null}
              <span data-testid={`pi-inc-progress-${inc.id}`} className="cx-num">
                {t2(`Kanıt ${done.size}/${list.length}`, `Evidence ${done.size}/${list.length}`)}
              </span>
              <button
                type="button"
                className="cx-btn"
                aria-label={t2('Olay kaydını sil', 'Delete incident entry')}
                onClick={() => {
                  removeIncident(inc.id);
                  bump((n) => n + 1);
                }}
              >
                {t2('Sil', 'Delete')}
              </button>
            </div>
            <ul style={{ listStyle: 'none', paddingLeft: 0 }}>
              {list.map((item, i) => (
                <li key={item.en}>
                  <label>
                    <input
                      type="checkbox"
                      data-testid={`pi-inc-ev-${inc.id}-${i}`}
                      checked={done.has(i)}
                      onChange={(e) => {
                        const next = new Set(done);
                        if (e.target.checked) next.add(i);
                        else next.delete(i);
                        setIncidentEvidence(inc.id, [...next]);
                        bump((n) => n + 1);
                      }}
                    />{' '}
                    {item[lang]}
                  </label>
                </li>
              ))}
            </ul>
            <div className="cx-row" style={{ gap: 8, alignItems: 'center' }}>
              <span className="cx-label">{t2('İlk bildirim taslağı', 'Draft first notice')}</span>
              <select
                data-testid={`pi-inc-lang-${inc.id}`}
                aria-label={t2('Taslak dili', 'Draft language')}
                value={nl}
                onChange={(e) => setNoticeLang((m) => ({ ...m, [inc.id]: e.target.value === 'tr' ? 'tr' : 'en' }))}
              >
                <option value="en">{t2('İngilizce', 'English')}</option>
                <option value="tr">{t2('Türkçe', 'Turkish')}</option>
              </select>
              <button
                type="button"
                className="cx-btn"
                data-testid={`pi-inc-copy-${inc.id}`}
                onClick={() => void copy(inc.id, `${notice.subject}\n\n${notice.body}`)}
              >
                {copied === inc.id ? t2('Kopyalandı', 'Copied') : t2('Taslağı kopyala', 'Copy draft')}
              </button>
            </div>
            <pre data-testid={`pi-inc-notice-${inc.id}`} style={{ whiteSpace: 'pre-wrap' }}>
              {`${notice.subject}\n\n${notice.body}`}
            </pre>
            {!cover.club ? (
              <Note>
                {t2(
                  'Kulüp adı ve giriş belgesi numarası, P&I giriş belgesi kasaya kaydedilince taslağa kendiliğinden girer.',
                  'The club name and certificate of entry number fill in once the P&I certificate of entry is saved to the vault.'
                )}
              </Note>
            ) : null}
          </div>
        );
      })}
    </Section>
  );
};
