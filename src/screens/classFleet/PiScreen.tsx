import React, { useState } from 'react';
import { pickLocaleText, useI18n, type CaelusLocale } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import { modelProvenance } from '../../platform/freshness';
import type { CalcEvidence, Provenance } from '../../platform/types';
import { DataTable, Kpis, Note, Pill, ScreenRoot, Section } from '../../ui/primitives';
import {
  CERTIFICATE_KINDS,
  latestOfKind,
  type CertificateState,
  type ShipCertificate,
} from '../../domain/portEntry/certificateTracker';
import {
  addShipCertificate,
  loadShipCertificates,
  removeShipCertificate,
} from '../../data/browserCertificateStore';
import { buildPiCoverBoard, type PiCoverRow } from '../../engines/classFleet/piCover';
import { readCertificateText, type CertificateReading } from '../../engines/classFleet/certificateReader';
import { todayIstanbulIso } from '../../engines/classFleet/certificates';
import { readPdfTextLayer } from '../../ingestion/pdfTextLayer';
import { fmtIsoDateLocale } from '../screenLocale';
import { useFinding } from '../finding';
import { CLASS_FINDINGS } from './findings';
import { PiRiskSection } from './PiRiskSection';
import { PiIncidentSection } from './PiIncidentSection';

type Tri = 'unknown' | 'yes' | 'no';
const triToBool = (t: Tri): boolean | null => (t === 'unknown' ? null : t === 'yes');

const STATE_TONE: Record<CertificateState, 'risk' | 'warn' | 'info' | 'ok' | 'neutral'> = {
  expired: 'risk',
  missing: 'risk',
  expires_before_arrival: 'warn',
  no_expiry_date: 'warn',
  expires_soon: 'warn',
  not_entered: 'neutral',
  valid: 'ok',
};

function stateLabel(s: CertificateState, locale: CaelusLocale): string {
  const map: Record<CertificateState, { tr: string; en: string; el: string; fr: string }> = {
    expired: { tr: 'Süresi doldu', en: 'Expired', el: 'Ληγμένο', fr: 'Expiré' },
    missing: { tr: 'Eksik', en: 'Missing', el: 'Λείπει', fr: 'Manquant' },
    expires_before_arrival: { tr: 'Varıştan önce bitiyor', en: 'Expires before arrival', el: 'Λήγει πριν την άφιξη', fr: "Expire avant l'arrivée" },
    no_expiry_date: { tr: 'Bitiş tarihi yok', en: 'No expiry date', el: 'Χωρίς ημ. λήξης', fr: "Sans date d'expiration" },
    expires_soon: { tr: '30 gün içinde bitiyor', en: 'Expires within 30 days', el: 'Λήγει σε 30 ημ.', fr: 'Expire sous 30 j' },
    not_entered: { tr: 'Girilmedi', en: 'Not entered', el: 'Δεν καταχωρήθηκε', fr: 'Non saisi' },
    valid: { tr: 'Geçerli', en: 'Valid', el: 'Σε ισχύ', fr: 'Valide' },
  };
  return pickLocaleText(map[s], locale);
}

const kindTitle = (kindId: string, locale: CaelusLocale): string => {
  const k = CERTIFICATE_KINDS.find((x) => x.id === kindId);
  if (!k) return kindId;
  return locale === 'tr' ? k.title.tr : k.title.en;
};

interface DraftForm {
  kind: string;
  number: string;
  issuedBy: string;
  issuedOn: string;
  expiresOn: string;
}

const EMPTY_FORM: DraftForm = { kind: '', number: '', issuedBy: '', issuedOn: '', expiresOn: '' };

export const PiScreen: React.FC = () => {
  const { locale } = useI18n();
  const ctx = useBaseCaelus();
  const now = ctx.now();
  const today = todayIstanbulIso(now);

  const [imo, setImo] = useState<string>(ctx.vessel?.imo ?? '');
  const [passenger, setPassenger] = useState<Tri>(
    ctx.vessel && ctx.vessel.paxCapacity > 12 ? 'yes' : 'unknown'
  );
  const [tanker, setTanker] = useState<Tri>('unknown');
  const [, bumpVault] = useState(0);
  const [text, setText] = useState('');
  const [reading, setReading] = useState<CertificateReading | null>(null);
  const [form, setForm] = useState<DraftForm>(EMPTY_FORM);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ tone: 'ok' | 'risk' | 'warn'; text: string } | null>(null);

  const imoOk = /^\d{7}$/.test(imo);
  // Kasa (tarayıcı deposu) her çizimde okunur; kayıt/silme sonrası `bumpVault` yeniden çizdirir.
  const certs: ShipCertificate[] = imoOk ? loadShipCertificates(imo) : [];
  const board = buildPiCoverBoard({
    certificates: certs,
    today,
    ship: { passenger: triToBool(passenger), tanker: triToBool(tanker) },
  });

  const say = CLASS_FINDINGS[locale].pi;
  useFinding(
    imoOk
      ? { title: say.ready(board.readiness.ready, board.readiness.required), lead: say.alerts(board.alerts.filter((a) => a.tone !== 'info').length, board.renewal.daysTo) }
      : { title: say.noShip, lead: say.noShipLead }
  );

  const t2 = (tr: string, en: string) => pickLocaleText({ tr, en }, locale);
  const userProvenance: Provenance = modelProvenance(
    t2('Kasadaki kullanıcı girdisi — asıl belgeyle doğrulanmalı', 'User entry in the vault — verify against the original certificate'),
    now,
    65
  );

  const runReader = (source: string) => {
    const r = readCertificateText(source);
    setReading(r);
    setForm({
      kind: r.kind ?? '',
      number: r.number ?? '',
      issuedBy: r.issuedBy ?? '',
      issuedOn: r.issuedOn ?? '',
      expiresOn: r.expiresOn ?? '',
    });
    if (r.notes.includes('no_text')) {
      setMessage({
        tone: 'warn',
        text: t2(
          'Belgede okunabilir metin bulunamadı. Taranmış bir belgeyse metnini aşağıya yapıştır ya da alanları elle doldur.',
          'No readable text found. If this is a scanned document, paste its text below or fill in the fields by hand.'
        ),
      });
    } else {
      setMessage(null);
    }
  };

  const onFile = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setMessage(null);
    try {
      const isPdf = /\.pdf$/i.test(file.name) || file.type === 'application/pdf';
      const content = isPdf ? await readPdfTextLayer(await file.arrayBuffer()) : await file.text();
      setText(content);
      runReader(content);
    } catch {
      setMessage({
        tone: 'risk',
        text: t2('Dosya okunamadı. Metnini yapıştırmayı dene.', 'The file could not be read. Try pasting its text.'),
      });
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    try {
      addShipCertificate(imo, {
        kind: form.kind,
        number: form.number,
        issuedBy: form.issuedBy,
        issuedOn: form.issuedOn,
        expiresOn: form.expiresOn,
      });
      bumpVault((v) => v + 1);
      setReading(null);
      setForm(EMPTY_FORM);
      setText('');
      setMessage({ tone: 'ok', text: t2('Belge kasaya kaydedildi.', 'Certificate saved to the vault.') });
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      const [tr, en] = raw.split(' / ');
      setMessage({ tone: 'risk', text: locale === 'tr' ? tr || raw : en || raw });
    }
  };

  const remove = (id: string) => {
    removeShipCertificate(id);
    bumpVault((v) => v + 1);
  };

  const rowEvidence = (r: PiCoverRow): CalcEvidence => ({
    titleTr: kindTitle(r.line, locale),
    formulaTr: t2('Kalan gün = bitiş tarihi − bugün (İstanbul)', 'Days left = expiry date − today (Istanbul)'),
    inputs: [
      { labelTr: t2('Bugün', 'Today'), value: fmtIsoDateLocale(today, locale) },
      {
        labelTr: t2('Bitiş tarihi', 'Expiry date'),
        value: r.certificate?.expiresOn ? fmtIsoDateLocale(r.certificate.expiresOn, locale) : '—',
      },
      { labelTr: t2('Düzenleyen', 'Issued by'), value: r.certificate?.issuedBy ?? '—' },
    ],
    resultLabelTr: t2('Durum', 'Status'),
    resultValue: stateLabel(r.state, locale),
    basisTr: t2(
      'Kaynak: kasaya girilen belge. Hiçbir tarih varsayılmaz.',
      'Source: the certificate entered in the vault. No date is assumed.'
    ),
  });

  const field = (id: keyof DraftForm, label: string, type: 'text' | 'date' = 'text') => (
    <div className="cx-field" key={id}>
      <label className="cx-label" htmlFor={`pi-form-${id}`}>
        {label}
      </label>
      <input
        id={`pi-form-${id}`}
        data-testid={`pi-form-${id}`}
        type={type}
        value={form[id]}
        onChange={(e) => setForm((f) => ({ ...f, [id]: e.target.value }))}
      />
    </div>
  );

  const evidenceLabel = (f: string) =>
    ({
      kind: t2('Tür', 'Type'),
      number: t2('Numara', 'Number'),
      issuedBy: t2('Düzenleyen', 'Issued by'),
      issuedOn: t2('Düzenleme', 'Issued'),
      expiresOn: t2('Bitiş', 'Expiry'),
      imo: 'IMO',
    })[f] ?? f;

  const triOptions = [
    { value: 'unknown', label: t2('Bilinmiyor', 'Unknown') },
    { value: 'yes', label: t2('Evet', 'Yes') },
    { value: 'no', label: t2('Hayır', 'No') },
  ];

  return (
    <ScreenRoot testId="screen-pi">
      <Section
        title={pickLocaleText(
          { tr: 'P&I Teminat Panosu', en: 'P&I Cover Board', el: 'Πίνακας Κάλυψης P&I', fr: 'Tableau de Couverture P&I' },
          locale
        )}
        subtitle={t2(
          'Giriş belgesi, mavi kartlar ve klas tek yerde: klas düşerse P&I panosu da uyarır.',
          'Certificate of entry, blue cards and class in one place: if class lapses, the P&I board warns too.'
        )}
      >
        <div className="cx-row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
          <div className="cx-field">
            <label className="cx-label" htmlFor="pi-imo">
              {t2('Gemi IMO numarası', 'Ship IMO number')}
            </label>
            <input
              id="pi-imo"
              data-testid="pi-imo"
              inputMode="numeric"
              maxLength={7}
              value={imo}
              onChange={(e) => setImo(e.target.value.replace(/\D/g, '').slice(0, 7))}
            />
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="pi-passenger">
              {t2('Yolcu gemisi mi?', 'Passenger ship?')}
            </label>
            <select id="pi-passenger" data-testid="pi-passenger" value={passenger} onChange={(e) => setPassenger(e.target.value as Tri)}>
              {triOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="pi-tanker">
              {t2('Dökme petrol tankeri mi?', 'Oil tanker?')}
            </label>
            <select id="pi-tanker" data-testid="pi-tanker" value={tanker} onChange={(e) => setTanker(e.target.value as Tri)}>
              {triOptions.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </div>
        </div>
        {!imoOk ? (
          <Note>{t2('Panoyu görmek için geminin 7 haneli IMO numarasını gir.', "Enter the ship's 7-digit IMO number to see the board.")}</Note>
        ) : (
          <Kpis
            testId="pi-kpis"
            items={[
              {
                labelTr: t2('Hazır belge', 'Documents ready'),
                value: `${board.readiness.ready} / ${board.readiness.required}`,
                sub: t2('gerekli ve geçerli', 'required and valid'),
              },
              {
                labelTr: t2('IG yenilemesine', 'To IG renewal'),
                value: `${board.renewal.daysTo} ${t2('gün', 'days')}`,
                sub: fmtIsoDateLocale(board.renewal.iso, locale),
              },
              {
                labelTr: t2('Uyarı', 'Alerts'),
                value: String(board.alerts.filter((a) => a.tone !== 'info').length),
                sub: t2('risk ve dikkat', 'risk and attention'),
              },
            ]}
          />
        )}
      </Section>

      {imoOk ? (
        <Section title={t2('Uyarılar', 'Alerts')}>
          <ul className="cx-stack-sm" data-testid="pi-alerts" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {board.alerts.map((a, i) => (
              <li key={`${a.id}-${i}`} data-testid={`pi-alert-${a.id}`} className="cx-row" style={{ gap: 8, alignItems: 'baseline' }}>
                <Pill tone={a.tone}>
                  {a.tone === 'risk' ? t2('Risk', 'Risk') : a.tone === 'warn' ? t2('Dikkat', 'Attention') : t2('Bilgi', 'Info')}
                </Pill>
                <span>{pickLocaleText(a.text, locale)}</span>
              </li>
            ))}
          </ul>
        </Section>
      ) : null}

      {imoOk ? (
        <Section
          title={t2('Teminat ve klas belgeleri', 'Cover and class documents')}
          subtitle={t2(
            'Sefer öncesi limanın istediği belgeler Liman Girişi ekranında aynı kasadan kontrol edilir.',
            'Before a voyage, the Port Entry screen checks the port’s required documents against the same vault.'
          )}
        >
          <DataTable<PiCoverRow>
            testId="pi-table"
            caption={t2('P&I ve klas belgeleri', 'P&I and class documents')}
            rows={board.rows}
            rowKey={(r) => r.line}
            rowProvenance={() => userProvenance}
            rowEvidence={rowEvidence}
            columns={[
              {
                key: 'doc',
                headerTr: t2('Belge', 'Document'),
                widthPct: 50,
                render: (r) => (
                  <div className="cx-stack-sm" style={{ gap: 2, overflowWrap: 'anywhere' }}>
                    <strong>{kindTitle(r.line, locale)}</strong>
                    {r.certificate ? (
                      <span className="cx-note">
                        {[r.certificate.issuedBy, r.certificate.number].filter(Boolean).join(' · ') || '—'}
                      </span>
                    ) : null}
                    {r.applies === 'unknown' ? (
                      <span className="cx-note cx-muted">{t2('Bu gemi için koşullu', 'Conditional for this ship')}</span>
                    ) : null}
                  </div>
                ),
              },
              {
                key: 'expiry',
                headerTr: t2('Bitiş', 'Expiry'),
                widthPct: 22,
                render: (r) => (
                  <span className="cx-num" data-testid={`pi-expiry-${r.line}`}>
                    {r.certificate?.expiresOn ? fmtIsoDateLocale(r.certificate.expiresOn, locale) : '—'}
                    {r.daysLeft !== null ? ` (${r.daysLeft} ${t2('gün', 'd')})` : ''}
                  </span>
                ),
              },
              {
                key: 'state',
                headerTr: t2('Durum', 'Status'),
                widthPct: 28,
                render: (r) => (
                  <div className="cx-row" style={{ gap: 6, flexWrap: 'wrap' }}>
                    <span data-testid={`pi-state-${r.line}`}>
                      <Pill tone={STATE_TONE[r.state]}>{stateLabel(r.state, locale)}</Pill>
                    </span>
                    {r.certificate ? (
                      <button
                        type="button"
                        className="cx-btn"
                        aria-label={t2(`${kindTitle(r.line, locale)} kaydını sil`, `Delete ${kindTitle(r.line, locale)} entry`)}
                        onClick={() => r.certificate && remove(r.certificate.id)}
                      >
                        {t2('Sil', 'Delete')}
                      </button>
                    ) : null}
                  </div>
                ),
              },
            ]}
          />
        </Section>
      ) : null}

      {imoOk ? (
        <Section
          title={t2('Belge okuyucu', 'Document reader')}
          subtitle={t2(
            'PDF yükle ya da metnini yapıştır: tür, numara, düzenleyen ve tarihler önerilir; sen onaylayınca kasaya girer.',
            'Upload a PDF or paste its text: type, number, issuer and dates are suggested; they enter the vault once you confirm.'
          )}
        >
          <div className="cx-row" style={{ gap: 12, flexWrap: 'wrap', alignItems: 'flex-end' }}>
            <div className="cx-field">
              <label className="cx-label" htmlFor="pi-file">
                {t2('Belge dosyası (PDF ya da metin)', 'Certificate file (PDF or text)')}
              </label>
              <input
                id="pi-file"
                data-testid="pi-file"
                type="file"
                accept=".pdf,.txt,application/pdf,text/plain"
                disabled={busy}
                onChange={(e) => void onFile(e.target.files?.[0])}
              />
            </div>
          </div>
          <div className="cx-field">
            <label className="cx-label" htmlFor="pi-text">
              {t2('ya da belge metni', 'or the certificate text')}
            </label>
            <textarea id="pi-text" data-testid="pi-text" rows={5} value={text} onChange={(e) => setText(e.target.value)} />
          </div>
          <div className="cx-row" style={{ gap: 8 }}>
            <button type="button" className="cx-btn" data-testid="pi-read" disabled={!text.trim() || busy} onClick={() => runReader(text)}>
              {t2('Metni oku', 'Read text')}
            </button>
            <button
              type="button"
              className="cx-btn"
              data-testid="pi-manual"
              onClick={() => {
                setReading(null);
                setForm(EMPTY_FORM);
              }}
            >
              {t2('Elle gir', 'Enter by hand')}
            </button>
          </div>
          {message ? (
            <p data-testid="pi-message" role="status" className="cx-note" style={{ margin: 0 }}>
              <Pill tone={message.tone}>{message.tone === 'ok' ? t2('Tamam', 'Done') : t2('Dikkat', 'Attention')}</Pill> {message.text}
            </p>
          ) : null}
          {reading && reading.imo && reading.imo !== imo ? (
            <Note>
              {t2(
                `Belgedeki IMO (${reading.imo}) seçili gemiden (${imo}) farklı. Doğru gemiyi seçtiğinden emin ol.`,
                `The IMO on the document (${reading.imo}) differs from the selected ship (${imo}). Make sure the right ship is selected.`
              )}
            </Note>
          ) : null}
          <div className="cx-stack-sm" data-testid="pi-form">
            <div className="cx-field">
              <label className="cx-label" htmlFor="pi-form-kind">
                {t2('Belge türü', 'Certificate type')}
              </label>
              <select
                id="pi-form-kind"
                data-testid="pi-form-kind"
                value={form.kind}
                onChange={(e) => setForm((f) => ({ ...f, kind: e.target.value }))}
              >
                <option value="">{t2('Seç', 'Choose')}</option>
                {CERTIFICATE_KINDS.map((k) => (
                  <option key={k.id} value={k.id}>
                    {locale === 'tr' ? k.title.tr : k.title.en}
                  </option>
                ))}
              </select>
            </div>
            <div className="cx-row" style={{ gap: 12, flexWrap: 'wrap' }}>
              {field('number', t2('Belge numarası', 'Certificate number'))}
              {field('issuedBy', t2('Düzenleyen', 'Issued by'))}
              {field('issuedOn', t2('Düzenleme tarihi', 'Issue date'), 'date')}
              {field('expiresOn', t2('Bitiş tarihi', 'Expiry date'), 'date')}
            </div>
            {reading && reading.evidence.length > 0 ? (
              <details data-testid="pi-evidence">
                <summary>{t2('Okuyucunun dayandığı satırlar', 'Lines the reader relied on')}</summary>
                <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                  {reading.evidence.map((ev, i) => (
                    <li key={`${ev.field}-${i}`} className="cx-note">
                      <strong>{evidenceLabel(ev.field)}</strong>: {ev.line}
                    </li>
                  ))}
                </ul>
                {reading.notes.includes('numeric_dates_read_day_first') ? (
                  <p className="cx-note" style={{ margin: '4px 0 0' }}>
                    {t2('Sayısal tarihler gün/ay/yıl okundu.', 'Numeric dates were read as day/month/year.')}
                  </p>
                ) : null}
                {reading.notes.includes('dates_by_order') ? (
                  <p className="cx-note" style={{ margin: '4px 0 0' }}>
                    {t2(
                      'Tarihlerin etiketi yoktu: en erken düzenleme, en geç bitiş sayıldı.',
                      'The dates had no labels: the earliest was taken as issue and the latest as expiry.'
                    )}
                  </p>
                ) : null}
              </details>
            ) : null}
            <div className="cx-row" style={{ gap: 8 }}>
              <button type="button" className="cx-btn primary" data-testid="pi-save" disabled={!form.kind} onClick={save}>
                {t2('Kontrol ettim, kasaya kaydet', 'Checked, save to vault')}
              </button>
            </div>
          </div>
        </Section>
      ) : null}

      {imoOk ? (
        <PiIncidentSection
          imo={imo}
          now={now}
          cover={{
            shipName: ctx.vessel && ctx.vessel.imo === imo ? ctx.vessel.name : null,
            club: latestOfKind(certs, 'pi-coe')?.issuedBy ?? null,
            coeNumber: latestOfKind(certs, 'pi-coe')?.number ?? null,
          }}
        />
      ) : null}

      <PiRiskSection />
    </ScreenRoot>
  );
};
