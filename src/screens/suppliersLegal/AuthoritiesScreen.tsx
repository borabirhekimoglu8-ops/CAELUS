import React, { useMemo, useState } from 'react';
import { useCaelus } from '../../platform/CaelusContext';
import type { Provenance } from '../../platform/types';
import {
  DataTable,
  Note,
  Pill,
  ScreenRoot,
  Section,
  Segmented,
} from '../../ui/primitives';
import {
  filterAuthorities,
  type PortAuthorityEntry,
} from '../../engines/suppliersLegal/authorities';

export const AuthoritiesScreen: React.FC = () => {
  const ctx = useCaelus();
  const [country, setCountry] = useState<'ALL' | 'TR' | 'GR'>('ALL');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => filterAuthorities({ country, query }), [country, query]);

  const toProv = (a: PortAuthorityEntry): Provenance => ({
    kind: 'cache',
    sourceTr: `Resmi kurum kaydı (${a.officialDomain})`,
    asOfIso: a.asOfIso,
    reliability: a.reliability,
  });

  return (
    <ScreenRoot testId="screen-authorities">
      <Section
        title="Liman otoriteleri dizini"
        subtitle={`Aktif koridor: ${ctx.route.origin.name} (${ctx.route.origin.country}) → ${ctx.route.destination.name} (${ctx.route.destination.country})`}
      >
        <Note>
          Yerel şube telefon/e-posta bilgileri uydurulmaz; yalnızca resmi kurum adları, bildirim eşikleri ve
          kurumsal alan adları listelenir. Yerel numaraları kendi acente/SMS rehberinizden ekleyin.
        </Note>
        <Segmented<'ALL' | 'TR' | 'GR'>
          label="Ülke filtresi"
          value={country}
          options={[
            { value: 'ALL', labelTr: 'Tümü (TR + GR)' },
            { value: 'TR', labelTr: 'Türkiye' },
            { value: 'GR', labelTr: 'Yunanistan' },
          ]}
          onChange={setCountry}
        />
        <div className="cx-field">
          <label className="cx-label" htmlFor="auth-search">
            Kurum veya görev ara
          </label>
          <input
            id="auth-search"
            type="text"
            placeholder="Örn. Liman Başkanlığı, Gümrük, Schengen, Λιμενικό…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
      </Section>

      <Section title={`Kayıtlı otoriteler (${rows.length})`}>
        <DataTable<PortAuthorityEntry>
          testId="authorities-table"
          columns={[
            {
              key: 'name',
              headerTr: 'Otorite',
              widthPct: 40,
              render: (a) => (
                <div>
                  <strong style={{ fontSize: 12 }}>{a.nameTr}</strong>
                  <div className="cx-muted" style={{ fontSize: 10.5 }}>
                    {a.localName}
                  </div>
                </div>
              ),
            },
            {
              key: 'country',
              headerTr: 'Ülke',
              widthPct: 14,
              render: (a) => <Pill tone="info">{a.country}</Pill>,
            },
            {
              key: 'trigger',
              headerTr: 'Bildirim / Görev',
              widthPct: 46,
              render: (a) => (
                <div style={{ fontSize: 11.5 }}>
                  <div>{a.notificationTriggerTr}</div>
                  <div className="cx-muted" style={{ fontSize: 10.5 }}>
                    {a.officialDomain} · {a.contactNoteTr}
                  </div>
                </div>
              ),
            },
          ]}
          rows={rows}
          rowKey={(a) => a.id}
          rowProvenance={toProv}
          rowEvidence={(a) => ({
            titleTr: `${a.nameTr} — doğrulama bilgisi`,
            formulaTr: 'Resmi kurum kaydı · yerel şube telefonu doğrulama gerektirir',
            inputs: [
              { labelTr: 'Resmi alan adı', value: a.officialDomain },
              { labelTr: 'Görev alanı', value: a.roleTr },
              { labelTr: 'İletişim durumu', value: a.contactNoteTr },
            ],
            resultLabelTr: 'Güvenilirlik',
            resultValue: `${a.reliability}/100`,
            basisTr: `Kayıt tarihi: ${a.asOfIso.slice(0, 10)}`,
          })}
        />
      </Section>
    </ScreenRoot>
  );
};
