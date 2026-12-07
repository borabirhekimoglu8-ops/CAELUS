import React, { useMemo, useState } from 'react';
import { useI18n } from '../../i18n';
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
  const { t } = useI18n();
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

  const originLabel = ctx.route?.origin
    ? `${ctx.route.origin.name} (${ctx.route.origin.country})`
    : ctx.originPort
      ? `${ctx.originPort.name} (${ctx.originPort.country})`
      : '—';
  const destLabel = ctx.route?.destination
    ? `${ctx.route.destination.name} (${ctx.route.destination.country})`
    : ctx.destinationPort
      ? `${ctx.destinationPort.name} (${ctx.destinationPort.country})`
      : '—';

  return (
    <ScreenRoot testId="screen-authorities">
      <Section
        title={t('screens.authorities.title')}
        subtitle={`Aktif koridor: ${originLabel} → ${destLabel}`}
      >
        <Note>
          {t('screens.authorities.disclaimer')}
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
            {t('screens.authorities.searchLabel')}
          </label>
          <input
            id="auth-search"
            type="text"
            placeholder={t('screens.authorities.searchPlaceholder')}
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
