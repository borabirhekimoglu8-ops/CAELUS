import { useState } from 'react';

/**
 * Agents at a port, as the edge agency agent returns them: firms at the port first (nearest first,
 * ship agents before other maritime offices), then country-wide registrations folded away.
 * Every card says how the firm was found and links to that source.
 */

export interface PortAgentRow {
  agency_id: string;
  legal_name: string;
  website_url: string | null;
  ops_phone_24_7: string | null;
  ops_email: string | null;
  physical_address: string | null;
  source_url: string;
  registry_sources: string[];
  lei_code?: string | null;
  national_registry_id?: string | null;
  founded_year?: number | null;
  legal_status?: string | null;
  distance_km?: number | null;
  in_port_area?: boolean;
  activity_label?: string | null;
  lat?: number | null;
  lon?: number | null;
  geo_source?: 'source_position' | 'address_geocoded' | null;
  geo_provider?: string | null;
  geo_precision?: string | null;
}

export type Lang = 'tr' | 'en';

export const AGENT_COPY: Record<Lang, Record<string, string>> = {
  tr: {
    atPort: 'Limanda',
    countryWide: 'Ülke genelinde kayıtlı denizcilik şirketleri',
    none: 'Açık kayıtlarda bu limanda acente bulunamadı.',
    shipAgent: 'Gemi acentesi (haritada)',
    shipping: 'Denizcilik ofisi (haritada)',
    chandler: 'Gemi kumanyacısı (haritada)',
    mapped: 'Denizcilik adıyla kayıtlı ofis (haritada)',
    sirene: 'Liman/deniz taşımacılığı hizmeti — resmi sicil (NAF 52.22Z)',
    ch: 'Deniz taşımacılığı hizmeti — resmi sicil (SIC 52220)',
    gleifCity: 'LEI kaydı, liman şehrinde',
    gleif: 'LEI kaydı',
    km: 'km',
    founded: 'kuruluş',
    source: 'Kaynak',
    showMore: 'Tümünü göster',
    call: 'Ara',
    web: 'Web',
    mail: 'E-posta',
    geoSource: 'Konum: kaynaktaki koordinat',
    geoAddress: 'Konum: adresten eşlendi',
    geoNone: 'Konum yok: adres sokak düzeyinde eşlenemedi',
    evMapOnly: 'Yalnızca harita (doğrulanmamış)',
    evRegistryOnly: 'Sicil kaydı (faaliyet kanıtı bekleniyor)',
  },
  en: {
    atPort: 'At the port',
    countryWide: 'Maritime companies registered elsewhere in the country',
    none: 'No agents found at this port in open registries.',
    shipAgent: 'Ship agent (mapped)',
    shipping: 'Shipping office (mapped)',
    chandler: 'Ship chandler (mapped)',
    mapped: 'Office with a maritime name (mapped)',
    sirene: 'Water-transport port services — official register (NAF 52.22Z)',
    ch: 'Water-transport services — official register (SIC 52220)',
    gleifCity: 'LEI record, in the port city',
    gleif: 'LEI record',
    km: 'km',
    founded: 'founded',
    source: 'Source',
    showMore: 'Show all',
    call: 'Call',
    web: 'Web',
    mail: 'Email',
    geoSource: 'Position: coordinates from the source',
    geoAddress: 'Position: geocoded from the address',
    geoNone: 'No position: address could not be matched to a street',
    evMapOnly: 'Map only (unverified)',
    evRegistryOnly: 'Registry only (awaiting activity evidence)',
  },
};

export function agentKind(a: PortAgentRow, c: Record<string, string>): { label: string; strong: boolean } {
  const src = a.registry_sources ?? [];
  if (src.some((s) => s.startsWith('OPENSTREETMAP'))) {
    if (a.activity_label === 'office=shipping_agent') return { label: c.shipAgent, strong: true };
    if (a.activity_label === 'shop=ship_chandler') return { label: c.chandler, strong: false };
    if (a.activity_label === 'office=shipping' || a.activity_label === 'office=maritime') return { label: c.shipping, strong: true };
    return { label: c.mapped, strong: false };
  }
  if (src.includes('FR_SIRENE_NAF_5222Z')) return { label: c.sirene, strong: true };
  if (src.includes('UK_COMPANIES_HOUSE_SIC_52220')) return { label: c.ch, strong: true };
  return { label: a.in_port_area ? c.gleifCity : c.gleif, strong: false };
}

function Card({ a, c, lang }: { a: PortAgentRow; c: Record<string, string>; lang: Lang }) {
  const k = agentKind(a, c);
  const srcList = a.registry_sources ?? [];
  const isMapOnly =
    srcList.length > 0 && srcList.every((s) => s.startsWith('OPENSTREETMAP'));
  const meta = [
    a.founded_year ? `${c.founded} ${a.founded_year}` : null,
    a.lei_code ? `LEI ${a.lei_code}` : null,
    a.national_registry_id ? `${a.registry_sources.some((s) => s.startsWith('FR_SIRENE')) ? 'SIREN' : a.registry_sources.some((s) => s.startsWith('UK_')) ? 'Company No' : 'ID'} ${a.national_registry_id}` : null,
    a.legal_status ?? null,
  ].filter(Boolean);
  const link = { color: '#9CD8F0', fontSize: 12, textDecoration: 'none' } as const;
  return (
    <article
      data-testid="port-agent-card"
      style={{ borderLeft: `2px solid ${k.strong ? 'rgba(74,222,154,0.6)' : '#2A4358'}`, padding: '6px 0 6px 10px', display: 'flex', flexDirection: 'column', gap: 3 }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, alignItems: 'baseline' }}>
        <span style={{ fontSize: 13, fontWeight: 650, color: '#E9F0F5' }}>{a.legal_name}</span>
        {a.distance_km != null && (
          <span style={{ fontSize: 12, color: '#B6C6D2', whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
            {`${a.distance_km.toLocaleString(lang === 'tr' ? 'tr-TR' : 'en-GB', { maximumFractionDigits: 1 })} ${c.km}`}
          </span>
        )}
      </div>
      <span style={{ fontSize: 12, color: k.strong ? '#9fe8c4' : '#8CA2B3' }}>{k.label}</span>
      {srcList.length > 0 && (
        <span data-testid="port-agent-evidence-badge" style={{ fontSize: 11, color: '#94A3B8' }}>
          {isMapOnly ? c.evMapOnly : c.evRegistryOnly}
        </span>
      )}
      {a.physical_address && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{a.physical_address}</span>}
      {meta.length > 0 && <span style={{ fontSize: 12, color: '#5E7587' }}>{meta.join(' · ')}</span>}
      {a.geo_source !== undefined && (
        <span data-testid="port-agent-geo" style={{ fontSize: 12, color: '#5E7587' }}>
          {a.geo_source === 'source_position'
            ? c.geoSource
            : a.geo_source === 'address_geocoded'
              ? `${c.geoAddress} (${a.geo_provider ?? ''}${a.geo_precision ? `, ${a.geo_precision}` : ''})`
              : c.geoNone}
        </span>
      )}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, marginTop: 1 }}>
        {a.ops_phone_24_7 && (
          <a href={`tel:${a.ops_phone_24_7.replace(/[^\d+]/g, '')}`} style={link}>{`${c.call} ${a.ops_phone_24_7}`}</a>
        )}
        {a.ops_email && <a href={`mailto:${a.ops_email}`} style={link}>{c.mail}</a>}
        {a.website_url && (
          <a href={a.website_url.startsWith('http') ? a.website_url : `https://${a.website_url}`} target="_blank" rel="noreferrer" style={link}>
            {c.web}
          </a>
        )}
        <a href={a.source_url} target="_blank" rel="noreferrer" style={{ ...link, color: '#5FA9C9' }}>{c.source}</a>
      </div>
    </article>
  );
}

export function PortAgentList({ agents, lang }: { agents: PortAgentRow[]; lang: Lang }) {
  const c = AGENT_COPY[lang];
  const [showAll, setShowAll] = useState(false);
  const atPort = agents.filter((a) => a.in_port_area !== false);
  const elsewhere = agents.filter((a) => a.in_port_area === false);
  const shown = showAll ? atPort : atPort.slice(0, 15);
  if (agents.length === 0) return <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.none}</span>;
  return (
    <div data-testid="port-agent-list" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
      <span style={{ fontSize: 12, color: '#B6C6D2', fontWeight: 600 }}>{`${c.atPort} · ${atPort.length}`}</span>
      {atPort.length === 0 && <span style={{ fontSize: 12, color: '#8CA2B3' }}>{c.none}</span>}
      {shown.map((a) => (
        <Card key={a.agency_id} a={a} c={c} lang={lang} />
      ))}
      {!showAll && atPort.length > shown.length && (
        <button type="button" onClick={() => setShowAll(true)} style={{ all: 'unset', cursor: 'pointer', fontSize: 12, color: '#4DD0E1' }}>
          {`${c.showMore} (${atPort.length})`}
        </button>
      )}
      {elsewhere.length > 0 && (
        <details>
          <summary style={{ cursor: 'pointer', fontSize: 12, color: '#8CA2B3' }}>{`${c.countryWide} · ${elsewhere.length}`}</summary>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginTop: 8 }}>
            {elsewhere.map((a) => (
              <Card key={a.agency_id} a={a} c={c} lang={lang} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
