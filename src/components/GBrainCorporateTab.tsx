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
          style={{
            background: 'rgba(7, 19, 28, 0.92)',
            border: '1px solid rgba(180, 153, 111, 0.28)',
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '11.5px', color: '#ACACAC' }}>Kaynaklı Yönetim Kararı Sayısı</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#E5CE9F', marginTop: '6px' }}>
            {decisions.length} Kayıt
          </div>
          <div style={{ fontSize: '11px', color: '#B4996F', marginTop: '3px' }}>
            Yerel Kurumsal Karar Veritabanı Aktif
          </div>
        </div>

        <div
          style={{
            background: 'rgba(7, 19, 28, 0.92)',
            border: '1px solid rgba(180, 153, 111, 0.28)',
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '11.5px', color: '#ACACAC' }}>Onaylı Kararların Yıllık Kâr Hedefi</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#E5CE9F', marginTop: '6px' }}>
            {totalEbitda.toLocaleString('tr-TR')} €
          </div>
          <div style={{ fontSize: '11px', color: '#B4996F', marginTop: '3px' }}>
            Yıllık Planlanan İşletme Katkısı
          </div>
        </div>

        <div
          style={{
            background: 'rgba(7, 19, 28, 0.92)',
            border: '1px solid rgba(180, 153, 111, 0.28)',
            borderRadius: '12px',
            padding: '16px 18px',
          }}
        >
          <div style={{ fontSize: '11.5px', color: '#ACACAC' }}>Geçerli Gemi ve Liman Belgeleri</div>
          <div style={{ fontSize: '24px', fontWeight: 700, color: '#E5CE9F', marginTop: '6px' }}>
            {documents.length} Resmi Belge
          </div>
          <div style={{ fontSize: '11px', color: '#B4996F', marginTop: '3px' }}>
            Klas, Sigorta Mavi Kart ve Rıhtım İzinleri
          </div>
        </div>
      </div>

      {/* Yeni Kaynaklı Kurumsal Karar Ekleme */}
      <form
        onSubmit={handleAddDecision}
        style={{
          background: 'rgba(7, 19, 28, 0.92)',
          border: '1px solid rgba(180, 153, 111, 0.28)',
          borderRadius: '14px',
          padding: '18px 20px',
          display: 'grid',
          gridTemplateColumns: '1.6fr 0.8fr 1.4fr 0.9fr auto',
          gap: '10px',
          alignItems: 'end',
        }}
      >
        <div>
          <label style={{ display: 'block', fontSize: '11px', color: '#B4996F', marginBottom: '5px' }}>
            KARAR BAŞLIĞI
          </label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Örn. Kuşadası – Samos İkinci Sefer Onayı"
            style={{
              width: '100%',
              background: '#030A0E',
              border: '1px solid rgba(12,83,155,0.45)',
              borderRadius: '8px',
              padding: '9px 11px',
              color: '#CFCFCF',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '11px', color: '#B4996F', marginBottom: '5px' }}>
            HAT KODU
          </label>
          <input
            type="text"
            value={corridor}
            onChange={(e) => setCorridor(e.target.value)}
            style={{
              width: '100%',
              background: '#030A0E',
              border: '1px solid rgba(180,153,111,0.28)',
              borderRadius: '8px',
              padding: '9px 11px',
              color: '#CFCFCF',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '11px', color: '#B4996F', marginBottom: '5px' }}>
            DAYANAK BELGE / KAYNAK
          </label>
          <input
            type="text"
            value={citation}
            onChange={(e) => setCitation(e.target.value)}
            placeholder="Örn. Yönetim Kurulu Raporu #2026-09"
            style={{
              width: '100%',
              background: '#030A0E',
              border: '1px solid rgba(180,153,111,0.28)',
              borderRadius: '8px',
              padding: '9px 11px',
              color: '#CFCFCF',
              fontSize: '12.5px',
            }}
          />
        </div>
        <div>
          <label style={{ display: 'block', fontSize: '11px', color: '#B4996F', marginBottom: '5px' }}>
            YILLIK HEDEF (€)
          </label>
          <input
            type="number"
            value={ebitdaInput}
            onChange={(e) => setEbitdaInput(e.target.value)}
            style={{
              width: '100%',
              background: '#030A0E',
              border: '1px solid rgba(180,153,111,0.28)',
              borderRadius: '8px',
              padding: '9px 11px',
              color: '#CFCFCF',
              fontSize: '12.5px',
            }}
          />
        </div>
        <button
          type="submit"
          style={{
            height: '38px',
            padding: '0 16px',
            borderRadius: '8px',
            border: 'none',
            background: '#0C539B',
            color: '#E5CE9F',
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
          style={{
            background: 'rgba(7, 19, 28, 0.92)',
            border: '1px solid rgba(180, 153, 111, 0.28)',
            borderRadius: '14px',
            padding: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <Database size={16} color="#E5CE9F" />
            <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#E5CE9F' }}>
              Kaynaklı Kurumsal Karar Hafızası
            </span>
          </div>
          {loading ? (
            <div style={{ color: '#ACACAC', fontSize: '12.5px' }}>Kurumsal hafıza yükleniyor...</div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {decisions.map((d) => (
                <div
                  key={d.id}
                  style={{
                    background: '#030A0E',
                    border: '1px solid rgba(180, 153, 111, 0.18)',
                    borderRadius: '9px',
                    padding: '11px 14px',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: '13px', fontWeight: 700, color: '#E5CE9F' }}>
                      {d.decision_title}
                    </span>
                    <span style={{ fontSize: '12.5px', fontWeight: 700, color: '#B4996F' }}>
                      +{d.expected_annual_ebitda_eur.toLocaleString('tr-TR')} €
                    </span>
                  </div>
                  <div style={{ fontSize: '11.5px', color: '#ACACAC', marginTop: '4px' }}>
                    Hat: {d.corridor_code} • Kaynak: {d.citation_source} • Tarih: {d.created_at}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div
          style={{
            background: 'rgba(7, 19, 28, 0.92)',
            border: '1px solid rgba(180, 153, 111, 0.28)',
            borderRadius: '14px',
            padding: '18px',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginBottom: '12px' }}>
            <FileCheck2 size={16} color="#B4996F" />
            <span style={{ fontSize: '14.5px', fontWeight: 700, color: '#E5CE9F' }}>
              Filo Sertifika ve Sözleşme Kasası
            </span>
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
            {documents.map((doc) => (
              <div
                key={doc.id}
                style={{
                  background: '#030A0E',
                  border: '1px solid rgba(12, 83, 155, 0.35)',
                  borderRadius: '9px',
                  padding: '11px 14px',
                }}
              >
                <div style={{ fontSize: '12.5px', fontWeight: 600, color: '#E5CE9F' }}>
                  {doc.doc_title}
                </div>
                <div style={{ fontSize: '11px', color: '#ACACAC', marginTop: '4px' }}>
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
