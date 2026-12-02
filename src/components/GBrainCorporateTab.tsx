import React, { useEffect, useState } from 'react';
import { Database, FileCheck2, PlusCircle } from 'lucide-react';
import {
  addCorporateDecisionRecord,
  listCorporateMemorySnapshot,
  type CorporateDecisionRecord,
  type CorporateDocumentRecord,
} from '../corporate/gbrainPgliteStore';

export const GBrainCorporateTab: React.FC = () => {
  const [decisions, setDecisions] = useState<CorporateDecisionRecord[]>([]);
  const [documents, setDocuments] = useState<CorporateDocumentRecord[]>([]);
  const [totalEbitda, setTotalEbitda] = useState<number>(0);
  const [loading, setLoading] = useState<boolean>(true);

  const [title, setTitle] = useState('');
  const [corridor, setCorridor] = useState('NLRTM-SGSIN');
  const [citation, setCitation] = useState('');
  const [ebitdaInput, setEbitdaInput] = useState('420000');

  useEffect(() => {
    let active = true;
    listCorporateMemorySnapshot()
      .then((snap) => {
        if (!active) return;
        setDecisions(snap.decisions);
        setDocuments(snap.documents);
        setTotalEbitda(snap.totalPlannedEbitdaEur);
        setLoading(false);
      })
      .catch(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleAddDecision = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !citation.trim()) return;
    const rows = await addCorporateDecisionRecord({
      decisionTitle: title,
      corridorCode: corridor,
      citationSource: citation,
      expectedAnnualEbitdaEur: Number(ebitdaInput) || 0,
    });
    setDecisions(rows);
    setTotalEbitda(rows.reduce((acc, r) => acc + r.expected_annual_ebitda_eur, 0));
    setTitle('');
    setCitation('');
  };

  return (
    <div
      data-testid="gbrain-corporate-tab"
      style={{ display: 'flex', flexDirection: 'column', gap: '20px', paddingBottom: '28px' }}
    >
      {/* Üst Kurumsal İstatistik Kartları */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: '14px' }}>
        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>Kaynaklı Yönetim Kararı Sayısı</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginTop: '6px' }}>
            {decisions.length} Kayıt
          </div>
          <div style={{ fontSize: '11px', color: 'var(--caelus-accent-cyan)', marginTop: '3px' }}>
            Yerel Kurumsal Karar Veritabanı Aktif
          </div>
        </div>

        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>Onaylı Kararların Yıllık Kâr Hedefi</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginTop: '6px' }}>
            {totalEbitda.toLocaleString('tr-TR')} €
          </div>
          <div style={{ fontSize: '11px', color: 'var(--caelus-accent-cyan)', marginTop: '3px' }}>
            Yıllık Planlanan İşletme Katkısı
          </div>
        </div>

        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)' }}>Geçerli Gemi ve Liman Belgeleri</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: 'var(--caelus-ink-primary)', marginTop: '6px' }}>
            {documents.length} Resmi Belge
          </div>
          <div style={{ fontSize: '11px', color: 'var(--caelus-accent-cyan)', marginTop: '3px' }}>
            Klas, Sigorta Mavi Kart ve Rıhtım İzinleri
          </div>
        </div>
      </div>

      {/* Yeni Kaynaklı Kurumsal Karar Ekleme */}
      <form
        onSubmit={handleAddDecision}
        className="caelus-frosted-panel"
        style={{
          borderRadius: '14px',
          padding: '18px 20px',
          display: 'grid',
          gridTemplateColumns: '1.6fr 0.8fr 1.4fr 0.9fr auto',
          gap: '10px',
          alignItems: 'end',
        }}
      >
        <div>
          <label htmlFor="gbrain-decision-title" style={{ display: 'block', fontSize: '11px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            KARAR BAŞLIĞI
          </label>
          <input
            id="gbrain-decision-title"
            type="text"
            className="caelus-input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Örn. Kuşadası – Samos İkinci Sefer Onayı"
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label htmlFor="gbrain-corridor-code" style={{ display: 'block', fontSize: '11px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            HAT KODU
          </label>
          <input
            id="gbrain-corridor-code"
            type="text"
            className="caelus-input"
            value={corridor}
            onChange={(e) => setCorridor(e.target.value)}
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label htmlFor="gbrain-citation-src" style={{ display: 'block', fontSize: '11px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            DAYANAK BELGE / KAYNAK
          </label>
          <input
            id="gbrain-citation-src"
            type="text"
            className="caelus-input"
            value={citation}
            onChange={(e) => setCitation(e.target.value)}
            placeholder="Örn. Yönetim Kurulu Raporu #2026-09"
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label htmlFor="gbrain-annual-target" style={{ display: 'block', fontSize: '11px', color: 'var(--caelus-ink-secondary)', marginBottom: '5px' }}>
            YILLIK HEDEF (€)
          </label>
          <input
            id="gbrain-annual-target"
            type="number"
            className="caelus-input"
            value={ebitdaInput}
            onChange={(e) => setEbitdaInput(e.target.value)}
            style={{
              width: '100%',
              borderRadius: '8px',
              padding: '9px 11px',
              fontSize: '12.5px',
            }}
          />
        </div>
        <button
          type="submit"
          className="caelus-btn-primary"
          style={{
            height: '38px',
            padding: '0 16px',
            borderRadius: '8px',
            fontSize: '12.5px',
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: '6px',
            cursor: 'pointer',
          }}
        >
          <PlusCircle size={15} />
          <span>Hafızaya İşle</span>
        </button>
      </form>

      {/* İki Sütunlu Tablo: Karar Hafızası & Şirket Belgeleri */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: '16px' }}>
        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '14px',
            padding: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <Database size={16} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              Kaynaklı Kurumsal Karar Hafızası
            </span>
          </div>
          {loading ? (
            <div style={{ color: 'var(--caelus-ink-muted)', fontSize: '12.5px' }}>Kurumsal hafıza yükleniyor...</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {decisions.map((d) => (
                <div
                  key={d.id}
                  style={{
                    background: 'rgba(11, 20, 38, 0.78)',
                    border: '1px solid var(--caelus-border-subtle)',
                    borderRadius: '9px',
                    padding: '11px 14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
                      {d.decision_title}
                    </span>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: 'var(--caelus-accent-cyan)' }}>
                      +{d.expected_annual_ebitda_eur.toLocaleString('tr-TR')} €
                    </span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: 'var(--caelus-ink-muted)', marginTop: '4px' }}>
                    Hat: {d.corridor_code} • Kaynak: {d.citation_source} • Tarih: {d.created_at}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          className="caelus-frosted-panel"
          style={{
            borderRadius: '14px',
            padding: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <FileCheck2 size={16} color="var(--caelus-accent-cyan)" />
            <span style={{ fontSize: '14.5px', fontWeight: 700, color: 'var(--caelus-ink-primary)' }}>
              Filo Sertifika ve Sözleşme Kasası
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {documents.map((doc) => (
              <div
                key={doc.id}
                style={{
                  background: 'rgba(11, 20, 38, 0.78)',
                  border: '1px solid var(--caelus-border-subtle)',
                  borderRadius: '9px',
                  padding: '11px 14px',
                }}
              >
                <div style={{ fontSize: '12.5px', fontWeight: 600, color: 'var(--caelus-ink-primary)' }}>
                  {doc.doc_title}
                </div>
                <div style={{ fontSize: '11px', color: 'var(--caelus-ink-muted)', marginTop: '4px' }}>
                  {doc.doc_type} • IMO {doc.vessel_imo} • Geçerlilik: {doc.valid_until}
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
