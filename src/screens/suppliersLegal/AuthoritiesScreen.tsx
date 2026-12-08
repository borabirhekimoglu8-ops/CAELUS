import React, { useMemo, useState } from 'react';
import { pickLocaleText, useI18n } from '../../i18n';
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
  PORT_AUTHORITIES,
  filterAuthorities,
  type PortAuthorityEntry,
} from '../../engines/suppliersLegal/authorities';
import { localizeAuthority } from '../screenLocale';

export const AuthoritiesScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useCaelus();
  const [country, setCountry] = useState<'ALL' | 'TR' | 'GR'>('ALL');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const q = query.trim();
    if (!q) return filterAuthorities({ country, query: '' });
    const qLower = q.toLowerCase();
    return PORT_AUTHORITIES.filter((a) => {
      if (country !== 'ALL' && a.country !== country) return false;
      if (filterAuthorities({ country, query: q }).some((m) => m.id === a.id)) return true;
      const loc = localizeAuthority(a, locale);
      return `${loc.name} ${loc.role} ${loc.trigger} ${a.officialDomain}`
        .toLowerCase()
        .includes(qLower);
    });
  }, [country, query, locale]);

  const toProv = (a: PortAuthorityEntry): Provenance => ({
    kind: 'cache',
    sourceTr: pickLocaleText(
      {
        tr: `Resmi kurum kaydı (${a.officialDomain})`,
        en: `Official institution record (${a.officialDomain})`,
      },
      locale
    ),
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
        subtitle={pickLocaleText(
          {
            tr: `Aktif koridor: ${originLabel} → ${destLabel}`,
            en: `Active corridor: ${originLabel} → ${destLabel}`,
          },
          locale
        )}
      >
        <Note>{t('screens.authorities.disclaimer')}</Note>
        <Segmented<'ALL' | 'TR' | 'GR'>
          label={pickLocaleText({ tr: 'Ülke filtresi', en: 'Country filter' }, locale)}
          value={country}
          options={[
            {
              value: 'ALL',
              labelTr: pickLocaleText(
                { tr: 'Tümü (TR + GR)', en: 'All (TR + GR)', el: 'Όλα (TR + GR)', fr: 'Tous (TR + GR)' },
                locale
              ),
            },
            {
              value: 'TR',
              labelTr: pickLocaleText(
                { tr: 'Türkiye', en: 'Turkey', el: 'Τουρκία', fr: 'Turquie' },
                locale
              ),
            },
            {
              value: 'GR',
              labelTr: pickLocaleText(
                { tr: 'Yunanistan', en: 'Greece', el: 'Ελλάδα', fr: 'Grèce' },
                locale
              ),
            },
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

      <Section
        title={pickLocaleText(
          {
            tr: `Kayıtlı otoriteler (${rows.length})`,
            en: `Registered authorities (${rows.length})`,
          },
          locale
        )}
      >
        <DataTable<PortAuthorityEntry>
          testId="authorities-table"
          columns={[
            {
              key: 'name',
              headerTr: pickLocaleText({ tr: 'Otorite', en: 'Authority' }, locale),
              widthPct: 40,
              render: (a) => {
                const loc = localizeAuthority(a, locale);
                return (
                  <div>
                    <strong style={{ fontSize: 12 }}>{loc.name}</strong>
                    <div className="cx-muted" style={{ fontSize: 10.5 }}>
                      {locale === 'tr'
                        ? a.localName
                        : a.country === 'TR'
                          ? loc.role
                          : a.localName}
                    </div>
                  </div>
                );
              },
            },
            {
              key: 'country',
              headerTr: pickLocaleText({ tr: 'Ülke', en: 'Country' }, locale),
              widthPct: 14,
              render: (a) => <Pill tone="info">{a.country}</Pill>,
            },
            {
              key: 'trigger',
              headerTr: pickLocaleText(
                { tr: 'Bildirim / Görev', en: 'Notice / Mandate' },
                locale
              ),
              widthPct: 46,
              render: (a) => {
                const loc = localizeAuthority(a, locale);
                return (
                  <div style={{ fontSize: 11.5 }}>
                    <div>{loc.trigger}</div>
                    <div className="cx-muted" style={{ fontSize: 10.5 }}>
                      {`${a.officialDomain} · ${loc.contactNote}`}
                    </div>
                  </div>
                );
              },
            },
          ]}
          rows={rows}
          rowKey={(a) => a.id}
          rowProvenance={toProv}
          rowEvidence={(a) => {
            const loc = localizeAuthority(a, locale);
            return {
              titleTr: pickLocaleText(
                {
                  tr: `${loc.name} — doğrulama bilgisi`,
                  en: `${loc.name} — verification record`,
                },
                locale
              ),
              formulaTr: pickLocaleText(
                {
                  tr: 'Resmi kurum kaydı · yerel şube telefonu doğrulama gerektirir',
                  en: 'Official institution record · local branch contact requires verification',
                },
                locale
              ),
              inputs: [
                {
                  labelTr: pickLocaleText({ tr: 'Resmi alan adı', en: 'Official domain' }, locale),
                  value: a.officialDomain,
                },
                {
                  labelTr: pickLocaleText({ tr: 'Görev alanı', en: 'Mandate' }, locale),
                  value: loc.role,
                },
                {
                  labelTr: pickLocaleText({ tr: 'İletişim durumu', en: 'Contact status' }, locale),
                  value: loc.contactNote,
                },
              ],
              resultLabelTr: pickLocaleText({ tr: 'Güvenilirlik', en: 'Reliability' }, locale),
              resultValue: `${a.reliability}/100`,
              basisTr: pickLocaleText(
                {
                  tr: `Kayıt tarihi: ${a.asOfIso.slice(0, 10)}`,
                  en: `Record date: ${a.asOfIso.slice(0, 10)}`,
                },
                locale
              ),
            };
          }}
        />
      </Section>
    </ScreenRoot>
  );
};
