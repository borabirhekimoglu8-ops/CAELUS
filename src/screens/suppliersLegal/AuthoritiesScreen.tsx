import React, { useMemo, useState } from 'react';
import { useFinding } from '../finding';
import { SUPPLIER_FINDINGS } from './findings';
import { pickLocaleText, useI18n } from '../../i18n';
import { useBaseCaelus } from '../../platform/CaelusContext';
import type { Provenance } from '../../platform/types';
import {
  DataTable,
  Note,
  Pill,
  ScreenRoot,
  Section,
} from '../../ui/primitives';
import {
  AUTHORITY_COUNTRIES,
  PORT_AUTHORITIES,
  filterAuthorities,
  type PortAuthorityEntry,
} from '../../engines/suppliersLegal/authorities';
import { localizeAuthority } from '../screenLocale';

/** Every row cites an official site, so all start equal; the badge then falls with the record's age. */
const OFFICIAL_SOURCE_RELIABILITY = 90;

export const AuthoritiesScreen: React.FC = () => {
  const { t, locale } = useI18n();
  const ctx = useBaseCaelus();
  const [country, setCountry] = useState('ALL');
  const [query, setQuery] = useState('');

  const countryName = useMemo(() => {
    const names = new Intl.DisplayNames([locale], { type: 'region' });
    return (iso2: string) => names.of(iso2) ?? iso2;
  }, [locale]);
  const rows = useMemo(() => {
    const q = query.trim();
    if (!q) return filterAuthorities({ country, query: '' });
    const qLower = q.toLowerCase();
    return PORT_AUTHORITIES.filter((a) => {
      if (country !== 'ALL' && a.country !== country) return false;
      if (filterAuthorities({ country, query: q }).some((m) => m.id === a.id)) return true;
      const loc = localizeAuthority(a, locale);
      return `${loc.name} ${loc.role} ${loc.trigger} ${a.officialDomain} ${countryName(a.country)}`
        .toLowerCase()
        .includes(qLower);
    });
  }, [country, query, locale, countryName]);

  const countryOptions = useMemo(
    () =>
      AUTHORITY_COUNTRIES.map((iso2) => ({ iso2, name: countryName(iso2) })).sort((a, b) =>
        a.name.localeCompare(b.name, locale)
      ),
    [countryName, locale]
  );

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
    reliability: OFFICIAL_SOURCE_RELIABILITY,
  });

  const say = SUPPLIER_FINDINGS[locale].authorities;
  useFinding({ title: rows.length > 0 ? say.found(rows.length) : say.none, lead: say.lead });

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
        <div className="cx-field">
          <label className="cx-label" htmlFor="auth-country">
            {pickLocaleText({ tr: 'Ülke', en: 'Country', el: 'Χώρα', fr: 'Pays' }, locale)}
          </label>
          <select id="auth-country" value={country} onChange={(e) => setCountry(e.target.value)}>
            <option value="ALL">
              {pickLocaleText({ tr: 'Tüm ülkeler', en: 'All countries', el: 'Όλες οι χώρες', fr: 'Tous les pays' }, locale)}
            </option>
            {countryOptions.map((o) => (
              <option key={o.iso2} value={o.iso2}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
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
                    <div className="cx-muted" style={{ fontSize: 12 }}>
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
              render: (a) => <Pill tone="info">{countryName(a.country)}</Pill>,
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
                  <div style={{ fontSize: 12 }}>
                    <div>{loc.trigger}</div>
                    <div className="cx-muted" style={{ fontSize: 12 }}>
                      <a href={`https://${a.officialDomain}`} target="_blank" rel="noreferrer">
                        {a.officialDomain}
                      </a>
                      {` · ${loc.contactNote} · ${a.asOfIso.slice(0, 10)}`}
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
              resultLabelTr: pickLocaleText({ tr: 'Kayıt tarihi', en: 'Record date' }, locale),
              resultValue: a.asOfIso.slice(0, 10),
              basisTr: pickLocaleText(
                {
                  tr: `Kaynak: ${a.officialDomain}`,
                  en: `Source: ${a.officialDomain}`,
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
