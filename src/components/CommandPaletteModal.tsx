import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Anchor,
  Ship,
  BookOpen,
  Building2,
  FileSpreadsheet,
  WifiOff,
  Mic,
  ClipboardList,
  Languages,
  CornerDownLeft,
  X,
} from 'lucide-react';
import {
  searchMaritimePortsDynamic,
  VERIFIED_MARITIME_PORTS,
  type MaritimePort,
} from '../data/portsRegistry';
import {
  searchVerifiedImoVessels,
  type ClassificationSocietyId,
  type VerifiedImoVessel,
} from '../data/imoVesselsRegistry';
import { VERIFIED_PORT_AGENTS } from '../commercial/portAgentsAndCompetitors';
import { FIVE_CLASS_SOCIETIES } from '../commercial/salesAndClassMaintenance';
import type { KnowledgeSourceDocument } from '../notebook/knowledgeNotebook';

export type CommandPaletteCategory =
  | 'all'
  | 'ports'
  | 'vessels'
  | 'regulations'
  | 'suppliers'
  | 'reports';

export interface CommandPaletteItem {
  id: string;
  category: Exclude<CommandPaletteCategory, 'all'>;
  categoryLabelTr: string;
  title: string;
  subtitle: string;
  badge: string;
  keywords: string;
  onSelect: () => void;
}

interface CommandPaletteModalProps {
  open: boolean;
  onClose: () => void;
  sources: KnowledgeSourceDocument[];
  offlineMode: boolean;
  onSelectPortAction: (port: MaritimePort) => void;
  onSelectVesselAction: (vessel: VerifiedImoVessel) => void;
  onOpenRegulationAction: (source: KnowledgeSourceDocument) => void;
  onOpenAgentOrClassAction: (opts: { unlocode?: string; classId?: ClassificationSocietyId }) => void;
  onTriggerQuickAction: (
    actionId:
      | 'open_executive_report'
      | 'open_deck_logbook'
      | 'open_correspondence'
      | 'open_gbrain'
      | 'open_worldmonitor'
      | 'run_90s_briefing'
      | 'toggle_offline'
      | 'open_trsef_grsmi'
      | 'open_red_team'
      | 'open_whitespace_finder'
      | 'open_eod_variance'
      | 'open_meeting_vhf'
      | 'open_competitor_parser'
      | 'start_guided_demo'
      | 'cycle_language'
  ) => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  open,
  onClose,
  sources,
  offlineMode,
  onSelectPortAction,
  onSelectVesselAction,
  onOpenRegulationAction,
  onOpenAgentOrClassAction,
  onTriggerQuickAction,
}) => {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<CommandPaletteCategory>('all');
  const [activeIndex, setActiveIndex] = useState(0);
  const [dynamicPorts, setDynamicPorts] = useState<MaritimePort[]>([...VERIFIED_MARITIME_PORTS]);
  const [dynamicVessels, setDynamicVessels] = useState<VerifiedImoVessel[]>([]);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setCategory('all');
      setActiveIndex(0);
      window.setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    let active = true;
    if (query.trim().length < 2) {
      setDynamicPorts([...VERIFIED_MARITIME_PORTS]);
      setDynamicVessels([]);
      return;
    }
    Promise.all([
      searchMaritimePortsDynamic(query),
      searchVerifiedImoVessels(query),
    ]).then(([ports, vessels]) => {
      if (!active) return;
      setDynamicPorts(ports.slice(0, 12));
      setDynamicVessels(vessels.slice(0, 10));
    });
    return () => {
      active = false;
    };
  }, [query, open]);

  const allItems = useMemo<CommandPaletteItem[]>(() => {
    const items: CommandPaletteItem[] = [];

    // 1. Raporlar ve Komut Aksiyonları
    items.push(
      {
        id: 'cmd-open-trsef-grsmi',
        category: 'reports',
        categoryLabelTr: 'Rapor & Komut',
        title: 'Sığacık (TRSEF) → Samos (GRSMI) 3B Sefer Hattını Aç',
        subtitle: 'Mendirek çıkışı, boğaz derinliği ve deterministik optimizasyonla doğrudan aç',
        badge: 'HIZLI HAT',
        keywords: 'sigacik samos trsef grsmi rota ac sefer harita',
        onSelect: () => onTriggerQuickAction('open_trsef_grsmi'),
      },
      {
        id: 'cmd-exec-report',
        category: 'reports',
        categoryLabelTr: 'Rapor & Komut',
        title: 'Yönetici Nihai Fizibilite Raporu (4 KPI & PDF/HTML)',
        subtitle: 'FAVÖK, Başabaş Doluluk, 5 Yıllık NBD ve Emniyet Özeti',
        badge: 'RAPOR',
        keywords: 'yonetici fizibilite raporu kpi favok nbd pdf html',
        onSelect: () => onTriggerQuickAction('open_executive_report'),
      },
      {
        id: 'cmd-90s-briefing',
        category: 'reports',
        categoryLabelTr: 'Rapor & Komut',
        title: '90 Saniyelik Sesli Yönetici Brifingini Başlat',
        subtitle: 'Çift beyinli asistanla doğrulanmış emniyet, hız ve kâr brifingi oku',
        badge: 'SESLİ',
        keywords: '90 saniye sesli brifing asistan okuma',
        onSelect: () => onTriggerQuickAction('run_90s_briefing'),
      },
      {
        id: 'cmd-deck-logbook',
        category: 'reports',
        categoryLabelTr: 'Rapor & Komut',
        title: 'Çevrimdışı Sesli Seyir & Olay Defteri (İmzalı JSON)',
        subtitle: 'Palamar, rıhtım ve rüzgâr notlarını SHA-256 zincirli kayda işle',
        badge: 'DEFTER',
        keywords: 'seyir defteri olay defteri palamar imzali json',
        onSelect: () => onTriggerQuickAction('open_deck_logbook'),
      },
      {
        id: 'cmd-correspondence',
        category: 'reports',
        categoryLabelTr: 'Rapor & Komut',
        title: 'Çok Dilli Yazışma Çevirmeni & Aksiyon Çıkarıcı (EN/EL/FR)',
        subtitle: 'Liman/acente/klas e-postasından Türkçe özet + diplomatik yanıt üret',
        badge: 'ÇEVİRMEN',
        keywords: 'yazisma eposta ceviri ingilizce yunanca fransizca diplomatik yanit',
        onSelect: () => onTriggerQuickAction('open_correspondence'),
      },
      {
        id: 'cmd-gbrain',
        category: 'reports',
        categoryLabelTr: 'Rapor & Komut',
        title: 'Kurumsal Karar Hafızası ve Sertifika Kasası',
        subtitle: 'Onaylı yönetim kararları, filo belgeleri ve yerel karar veritabanı',
        badge: 'HAFIZA',
        keywords: 'gbrain kurumsal hafiza karar sertifika veritabani',
        onSelect: () => onTriggerQuickAction('open_gbrain'),
      },
      {
        id: 'cmd-red-team',
        category: 'reports',
        categoryLabelTr: 'Otonom Zeka',
        title: 'Kırmızı Takım — En Sert 5 Veri-Destekli Karşı-Argüman',
        subtitle: 'Monte Carlo kuyruk riski, bileşik şok ve fiyat savaşı stres analizi',
        badge: 'KIRMIZI TAKIM',
        keywords: 'kirmizi takim red team devils advocate stres test monte carlo sok',
        onSelect: () => onTriggerQuickAction('open_red_team'),
      },
      {
        id: 'cmd-whitespace',
        category: 'reports',
        categoryLabelTr: 'Otonom Zeka',
        title: 'Küresel Boş Hat Keşifçisi (White-Space Corridor Finder)',
        subtitle: 'Gemi su çekimi, menzil, hava penceresi ve düşük rekabetli koridor taraması',
        badge: 'BOŞ HAT',
        keywords: 'bos hat kesif white space corridor yeni rota firsat',
        onSelect: () => onTriggerQuickAction('open_whitespace_finder'),
      },
      {
        id: 'cmd-eod-variance',
        category: 'reports',
        categoryLabelTr: 'Otonom Zeka',
        title: '60 Sn Gün Sonu Kapanış & Sapma Brifingi',
        subtitle: 'En büyük 3 sapma nedeni ve yarın için 1 somut aksiyon (4 dil sesli)',
        badge: 'GÜN SONU',
        keywords: 'gun sonu sapma variance eod 60 sn brifing',
        onSelect: () => onTriggerQuickAction('open_eod_variance'),
      },
      {
        id: 'cmd-meeting-vhf',
        category: 'reports',
        categoryLabelTr: 'Otonom Zeka',
        title: 'Canlı Toplantı / VHF Dinleyici & GBrain Aksiyon Çıkarıcı',
        subtitle: 'Telsiz ve kurul konuşmalarını karar + liman/gemi görevlerine dönüştür',
        badge: 'VHF / KURUL',
        keywords: 'toplanti vhf telsiz karar gorev aksiyon gbrain',
        onSelect: () => onTriggerQuickAction('open_meeting_vhf'),
      },
      {
        id: 'cmd-guided-demo',
        category: 'reports',
        categoryLabelTr: 'Jüri Sunumu',
        title: '3-Dk Sinematik Jüri Sunum Modunu Başlat (NATO DIANA / Lloyd’s)',
        subtitle: 'Otomatik kamera, çekmece, Uçak Modu ve 360° Gemi geçişli canlı sunum',
        badge: '3-DK SUNUM',
        keywords: 'sunum nato diana lloyds sinematik juri',
        onSelect: () => onTriggerQuickAction('start_guided_demo'),
      },
      {
        id: 'cmd-cycle-lang',
        category: 'reports',
        categoryLabelTr: 'Çoklu Dil',
        title: 'Arayüz, Ses ve Rapor Dilini Değiştir (TR / EN / EL / FR)',
        subtitle: 'Tek tıkla tüm ekran, sesli asistan ve rapor dilini çevir',
        badge: '4 DİL',
        keywords: 'dil language tr en el fr turkce english greek french',
        onSelect: () => onTriggerQuickAction('cycle_language'),
      },
      {
        id: 'cmd-offline-toggle',
        category: 'reports',
        categoryLabelTr: 'Rapor & Komut',
        title: offlineMode
          ? 'Çevrimdışı / Uçak Modunu Kapat (Çevrimiçine Geç)'
          : 'Çevrimdışı / Uçak Modunu Aç (Canlı Test)',
        subtitle: 'Tüm harici ağ çağrılarını kilitleyip %100 cihaz içi çalışmayı doğrula',
        badge: offlineMode ? 'AÇIK' : 'UÇAK MODU',
        keywords: 'cevrimdisi ucak modu offline airplane test',
        onSelect: () => onTriggerQuickAction('toggle_offline'),
      }
    );

    // 2. Limanlar (UN/LOCODE)
    for (const p of dynamicPorts) {
      items.push({
        id: `port-${p.unlocode}`,
        category: 'ports',
        categoryLabelTr: 'Liman (UN/LOCODE)',
        title: `${p.name} (${p.unlocode})`,
        subtitle: `${p.regionLabel} • Azami Derinlik ${p.maxDepthMeters} m • Boy ${p.maxLoaMeters} m`,
        badge: p.unlocode,
        keywords: `${p.unlocode} ${p.name} ${p.regionLabel} ${p.country} liman`,
        onSelect: () => onSelectPortAction(p),
      });
    }

    // 3. IMO Gemileri
    for (const v of dynamicVessels) {
      items.push({
        id: `vessel-${v.imo}`,
        category: 'vessels',
        categoryLabelTr: 'IMO Gemisi',
        title: `${v.name} — IMO ${v.imo}`,
        subtitle: `${v.operator} • ${v.loaMeters} m • ${v.paxCapacity} Yolcu • ${v.serviceSpeedKnots} kn`,
        badge: `IMO ${v.imo}`,
        keywords: `${v.imo} ${v.name} ${v.operator} ${v.mmsi} gemi katamaran`,
        onSelect: () => onSelectVesselAction(v),
      });
    }

    // 4. Mevzuat & Bilgi Defteri Kaynakları
    for (const src of sources) {
      items.push({
        id: `reg-${src.id}`,
        category: 'regulations',
        categoryLabelTr: 'Mevzuat & Bilgi',
        title: src.title,
        subtitle: `${src.category} • ${src.sourceOrigin} • Güven ${src.trustScore}/100`,
        badge: src.checked ? 'İŞARETLİ' : 'KAYNAK',
        keywords: `${src.title} ${src.category} ${src.sourceOrigin} ${src.markdownContent.slice(0, 140)}`,
        onSelect: () => onOpenRegulationAction(src),
      });
    }

    // 5. Tedarikçiler, Liman Acenteleri & Klas Kuruluşları
    for (const ag of VERIFIED_PORT_AGENTS) {
      items.push({
        id: `agent-${ag.id}`,
        category: 'suppliers',
        categoryLabelTr: 'Acente / Tedarikçi',
        title: ag.agencyName,
        subtitle: `${ag.unlocode} • ${ag.registryBody} • Güven ${ag.trustBreakdown.totalScore}/100`,
        badge: ag.unlocode,
        keywords: `${ag.agencyName} ${ag.unlocode} ${ag.registryBody} ${ag.servicesTr.join(' ')} acente tedarikci`,
        onSelect: () => onOpenAgentOrClassAction({ unlocode: ag.unlocode }),
      });
    }
    for (const soc of Object.values(FIVE_CLASS_SOCIETIES)) {
      items.push({
        id: `class-${soc.id}`,
        category: 'suppliers',
        categoryLabelTr: 'Klas Kuruluşu',
        title: `${soc.nameTr} — Klas & Sörvey Profili`,
        subtitle: soc.hscBottomInspectionCycle,
        badge: 'KLAS',
        keywords: `${soc.nameTr} ${soc.id} klas sorvey bakim havuzlama`,
        onSelect: () => onOpenAgentOrClassAction({ classId: soc.id }),
      });
    }

    return items;
  }, [
    dynamicPorts,
    dynamicVessels,
    sources,
    offlineMode,
    onSelectPortAction,
    onSelectVesselAction,
    onOpenRegulationAction,
    onOpenAgentOrClassAction,
    onTriggerQuickAction,
  ]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allItems
      .filter((item) => (category === 'all' ? true : item.category === category))
      .filter((item) => {
        if (!q) return true;
        return (
          item.title.toLowerCase().includes(q) ||
          item.subtitle.toLowerCase().includes(q) ||
          item.keywords.toLowerCase().includes(q)
        );
      })
      .slice(0, 18);
  }, [allItems, category, query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, category]);

  if (!open) return null;

  const executeItem = (item: CommandPaletteItem | undefined) => {
    if (!item) return;
    item.onSelect();
    onClose();
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      onClose();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex((prev) => Math.min(Math.max(0, filtered.length - 1), prev + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex((prev) => Math.max(0, prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      executeItem(filtered[activeIndex]);
    }
  };

  const renderCategoryIcon = (cat: CommandPaletteItem['category'], id: string) => {
    if (id === 'cmd-offline-toggle') return <WifiOff size={14} color="#38BDF8" />;
    if (id === 'cmd-90s-briefing') return <Mic size={14} color="#38BDF8" />;
    if (id === 'cmd-deck-logbook') return <ClipboardList size={14} color="#38BDF8" />;
    if (id === 'cmd-correspondence') return <Languages size={14} color="#38BDF8" />;
    if (cat === 'ports') return <Anchor size={14} color="#7DD3FC" />;
    if (cat === 'vessels') return <Ship size={14} color="#F1F5F9" />;
    if (cat === 'regulations') return <BookOpen size={14} color="#7DD3FC" />;
    if (cat === 'suppliers') return <Building2 size={14} color="#7DD3FC" />;
    return <FileSpreadsheet size={14} color="#F1F5F9" />;
  };

  return (
    <div
      data-testid="command-palette-backdrop"
      className="no-print"
      onClick={onClose}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 90,
        background: 'rgba(6, 11, 20, 0.65)',
        backdropFilter: 'blur(6px)',
        display: 'flex',
        alignItems: 'flex-start',
        justifyContent: 'center',
        paddingTop: '72px',
      }}
    >
      <div
        data-testid="command-palette-modal"
        role="dialog"
        aria-label="CAELUS Komut Paleti"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        style={{
          width: '660px',
          maxWidth: '92vw',
          maxHeight: '76vh',
          background: '#0F192D',
          border: '1px solid var(--caelus-border-strong)',
          borderRadius: '8px',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          color: 'var(--caelus-ink-primary)',
        }}
      >
        {/* Arama Satırı */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: '10px',
            padding: '13px 16px',
            borderBottom: '1px solid var(--caelus-border-subtle)',
            background: 'rgba(9, 17, 33, 0.90)',
          }}
        >
          <Search size={17} color="#38BDF8" />
          <input
            ref={inputRef}
            data-testid="command-palette-input"
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Liman (TRSEF), IMO gemisi (8607933), mevzuat, acente veya rapor ara..."
            style={{
              flex: 1,
              background: 'transparent',
              border: 'none',
              outline: 'none',
              color: '#F1F5F9',
              fontSize: '14px',
            }}
          />
          <span
            style={{
              fontSize: '10.5px',
              fontFamily: 'JetBrains Mono, monospace',
              color: '#CBD5E1',
              background: 'rgba(15, 25, 45, 0.85)',
              border: '1px solid var(--caelus-border-subtle)',
              borderRadius: '5px',
              padding: '2px 6px',
            }}
          >
            ESC
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Komut paletini kapat"
            style={{
              background: 'transparent',
              border: 'none',
              color: '#94A3B8',
              cursor: 'pointer',
              padding: '2px',
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Kategori Filtre Çipleri */}
        <div
          style={{
            display: 'flex',
            gap: '6px',
            padding: '8px 14px',
            borderBottom: '1px solid var(--caelus-border-subtle)',
            overflowX: 'auto',
          }}
        >
          {[
            { id: 'all' as const, label: 'Tümü' },
            { id: 'ports' as const, label: 'Limanlar' },
            { id: 'vessels' as const, label: 'IMO Gemileri' },
            { id: 'regulations' as const, label: 'Mevzuat' },
            { id: 'suppliers' as const, label: 'Tedarikçi & Klas' },
            { id: 'reports' as const, label: 'Rapor & Komutlar' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setCategory(tab.id)}
              style={{
                whiteSpace: 'nowrap',
                padding: '4px 10px',
                borderRadius: '999px',
                border:
                  category === tab.id
                    ? '1px solid rgba(56, 189, 248, 0.45)'
                    : '1px solid var(--caelus-border-subtle)',
                background: category === tab.id ? 'var(--caelus-accent-btn-gradient)' : 'rgba(15, 25, 45, 0.72)',
                color: category === tab.id ? '#F8FAFC' : '#CBD5E1',
                fontSize: '11px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Sonuç Listesi */}
        <div
          data-testid="command-palette-results"
          style={{
            flex: 1,
            overflowY: 'auto',
            padding: '8px 10px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px',
          }}
        >
          {filtered.length === 0 ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#94A3B8', fontSize: '12.5px' }}>
              Aramanızla eşleşen liman, IMO gemisi, mevzuat veya rapor bulunamadı.
            </div>
          ) : (
            filtered.map((item, idx) => {
              const selected = idx === activeIndex;
              return (
                <button
                  key={item.id}
                  type="button"
                  data-testid={`cmd-item-${item.id}`}
                  onMouseEnter={() => setActiveIndex(idx)}
                  onClick={() => executeItem(item)}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: '12px',
                    padding: '9px 11px',
                    borderRadius: '9px',
                    border: selected
                      ? '1px solid rgba(56, 189, 248, 0.35)'
                      : '1px solid transparent',
                    background: selected ? 'rgba(56, 189, 248, 0.14)' : 'transparent',
                    cursor: 'pointer',
                    textAlign: 'left',
                    width: '100%',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                    <div
                      style={{
                        width: '30px',
                        height: '30px',
                        borderRadius: '8px',
                        background: 'rgba(11, 20, 38, 0.84)',
                        border: '1px solid var(--caelus-border-subtle)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                      }}
                    >
                      {renderCategoryIcon(item.category, item.id)}
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontSize: '12.5px',
                          fontWeight: 600,
                          color: '#F1F5F9',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.title}
                      </div>
                      <div
                        style={{
                          fontSize: '11px',
                          color: '#94A3B8',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {item.subtitle}
                      </div>
                    </div>
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                    <span
                      style={{
                        fontSize: '10px',
                        fontFamily: 'JetBrains Mono, monospace',
                        color: '#7DD3FC',
                        background: 'rgba(56, 189, 248, 0.12)',
                        border: '1px solid rgba(56, 189, 248, 0.30)',
                        borderRadius: '5px',
                        padding: '2px 6px',
                      }}
                    >
                      {item.badge}
                    </span>
                    {selected && <CornerDownLeft size={13} color="#38BDF8" />}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Alt Kısayol Çubuğu */}
        <div
          style={{
            padding: '8px 14px',
            borderTop: '1px solid var(--caelus-border-subtle)',
            background: 'rgba(9, 17, 33, 0.90)',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: '10.5px',
            color: '#94A3B8',
          }}
        >
          <span>↑↓ Gezin • Enter Çalıştır • Esc Kapat</span>
          <span style={{ color: '#38BDF8' }}>CAELUS Tek Komut Paleti (Ctrl+K / Cmd+K)</span>
        </div>
      </div>
    </div>
  );
};
