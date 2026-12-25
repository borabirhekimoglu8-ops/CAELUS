import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ALL_LOCALES, I18N_DICTIONARIES, I18nProvider, type UiLocale } from '../src/i18n';
import { EXTRA_LOCALES, loadExtraWords } from '../src/i18n/extraLocales';
import { validateI18nDictionaries } from '../src/i18n/check-missing-keys';
import { FRAME_COPY, loadFrameCopy } from '../src/components/frame/frameCopy';
import { HorizonFrame } from '../src/components/frame/HorizonFrame';
import { WORK_SCREENS, type FramePlace, type WorkScreenId } from '../src/domain/navigation/workScreens';
import {
  formatRuleSourceText,
  loadPortEntryCopy,
  PORT_ENTRY_COPY,
  type PortEntryCopy,
  type PortEntryMissingField,
} from '../src/i18n/portEntryCopy';
import type { ShipCategory } from '../src/domain/portEntry/requirementsEngine';
import { PortEntryPanel } from '../src/views/PortEntry/PortEntryPanel';
import enFtl from '../src/i18n/locales/en-US.ftl?raw';
import trFtl from '../src/i18n/locales/tr-TR.ftl?raw';
import elFtl from '../src/i18n/locales/el-GR.ftl?raw';
import frFtl from '../src/i18n/locales/fr-FR.ftl?raw';

afterEach(() => {
  cleanup();
  document.documentElement.dir = 'ltr';
  document.documentElement.lang = 'en-US';
});

const BANNED_UI_WORD_RE = /\b(asistan|assistant|assistent|asistente|assistente|asystent)\b/i;

const ftlEntries = (ftl: string): Map<string, string> => {
  const out = new Map<string, string>();
  for (const m of ftl.matchAll(/^([a-z0-9-]+) = (.*)$/gm)) {
    out.set(m[1]!, m[2]!.trim());
  }
  return out;
};

const ftlVars = (val: string): string[] => (val.match(/\$[a-z]+/g) ?? []).sort();

/** Genuine international proper nouns or exact per-language cognates where a locale legitimately matches English. */
const ALLOWED_SAME_AS_ENGLISH_EXTRA_DICT = new Set(EXTRA_LOCALES.map((c) => `${c}:nav.assistant`));
const ALLOWED_SAME_AS_ENGLISH_FRAME = new Set([
  'tr:groups.cekirdek',
  'el:groups.cekirdek',
  'fr:groups.cekirdek',
  'es:groups.cekirdek',
  'de:groups.cekirdek',
  'it:groups.cekirdek',
  'pl:groups.cekirdek',
  'nb:groups.cekirdek',
  'hr:groups.cekirdek',
  'ru:groups.cekirdek',
  'uk:groups.cekirdek',
  'zh:groups.cekirdek',
  'ar:groups.cekirdek',
  // Exact French / Italian / Polish / German cognates
  'fr:places.sefer', // Voyage
  'fr:groups.sefer', // Voyage
  'fr:menu', // Menu
  'it:menu', // Menu
  'pl:menu', // Menu
  'fr:searchGroups.port', // Ports
  'fr:searchGroups.action', // Actions
  'fr:actions', // Actions
  'fr:shipRoute', // Route
  'de:shipRoute', // Route
]);
const ALLOWED_SAME_AS_ENGLISH_PORT_ENTRY = new Set([
  'tr:srcWikidata',
  'el:srcWikidata',
  'fr:srcWikidata',
  'es:srcWikidata',
  'de:srcWikidata',
  'it:srcWikidata',
  'pl:srcWikidata',
  'nb:srcWikidata',
  'hr:srcWikidata',
  'ru:srcWikidata',
  'uk:srcWikidata',
  'zh:srcWikidata',
  'ar:srcWikidata',
  // Exact French / Norwegian cognate "Type"
  'fr:type',
  'nb:type',
]);

const FRAME_PLACES: readonly FramePlace[] = ['filo', 'sefer', 'cekirdek', 'sirket'];
const SEARCH_CATEGORIES = ['screen', 'module', 'port', 'vessel', 'action'] as const;
const FRAME_SCALAR_KEYS = [
  'placesAria',
  'home',
  'emergency',
  'search',
  'menu',
  'close',
  'searchHint',
  'shortcut',
  'noHit',
  'askCaelusSummary',
  'searchAllSummary',
  'thisScreen',
  'pinned',
  'lastSeen',
  'shipPage',
  'shipPapers',
  'shipRoute',
  'thisVoyage',
  'export',
  'actions',
  'language',
  'on',
] as const;

const PORT_ENTRY_SCALAR_KEYS = [
  'needImo',
  'port',
  'portPh',
  'loading',
  'failed',
  'ship',
  'unknownVal',
  'srcWikidata',
  'srcAis',
  'srcManual',
  'gt',
  'len',
  'flag',
  'built',
  'type',
  'fillMissing',
  'authority',
  'psc',
  'required',
  'conditional',
  'upcoming',
  'unknown',
  'missing',
  'from',
  'groups_certificate',
  'groups_insurance',
  'groups_document',
  'groups_notification',
  'groups_crew',
  'groups_operational',
  'national',
  'verify',
  'login',
  'agents',
  'agentsLoading',
  'agentsNone',
  'agentsRegistryTr',
  'eca',
  'ecaIn',
  'ecaOut',
  'ecaUnknown',
  'pickType',
] as const;

const SHIP_CATEGORIES: readonly ShipCategory[] = [
  'passenger',
  'oil_tanker',
  'chemical_tanker',
  'gas_carrier',
  'tanker',
  'bulk_carrier',
  'container',
  'general_cargo',
  'ro_ro_cargo',
  'offshore',
  'other_cargo',
  'unknown',
];

const MISSING_FIELDS: readonly PortEntryMissingField[] = [
  'grossTonnage',
  'lengthMeters',
  'category',
  'buildYear',
  'flagIso2',
  'coordinates',
];

describe('Strict 14-language completeness gate', () => {
  it('verifies 100% parity across all 4 core JSON and 4 core FTL locales with zero empty strings', () => {
    const report = validateI18nDictionaries();
    expect(report.ok).toBe(true);
    expect(report.missingKeysByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.extraKeysByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.emptyValuesByLocale).toEqual({ tr: [], en: [], el: [], fr: [] });
    expect(report.placeholderMismatches).toEqual([]);

    const coreFtls = { tr: ftlEntries(trFtl), en: ftlEntries(enFtl), el: ftlEntries(elFtl), fr: ftlEntries(frFtl) };
    const enIds = [...coreFtls.en.keys()].sort();
    for (const [loc, map] of Object.entries(coreFtls)) {
      expect([...map.keys()].sort(), `${loc} FTL key parity`).toEqual(enIds);
      for (const [id, val] of map.entries()) {
        expect(val.length, `${loc} FTL ${id} non-empty`).toBeGreaterThan(0);
        expect(ftlVars(val), `${loc} FTL ${id} vars`).toEqual(ftlVars(coreFtls.en.get(id)!));
      }
    }
  });

  it('audits all 10 src/i18n/extra/*.ts bundles against English: zero missing keys, zero empty strings, zero untranslated English copies', async () => {
    const enMap = ftlEntries(enFtl);
    const enDict = I18N_DICTIONARIES.en as unknown as Record<string, Record<string, string>>;
    const loaded = await Promise.all(EXTRA_LOCALES.map(async (code) => ({ code, words: await loadExtraWords(code) })));
    const expectedFtlIds = [...ftlEntries(loaded[0]!.words.ftl).keys()].sort();
    const expectedDictKeys = Object.entries(loaded[0]!.words.dictionary)
      .flatMap(([g, obj]) => Object.keys(obj).map((k) => `${g}.${k}`))
      .sort();

    for (const { code, words } of loaded) {
      const map = ftlEntries(words.ftl);
      expect([...map.keys()].sort(), `${code} FTL key parity`).toEqual(expectedFtlIds);

      for (const [id, val] of map.entries()) {
        const enVal = enMap.get(id);
        expect(enVal, `${code} FTL ${id} exists in en-US.ftl`).toBeTruthy();
        expect(val.length, `${code} FTL ${id} non-empty`).toBeGreaterThan(0);
        expect(ftlVars(val), `${code} FTL ${id} vars`).toEqual(ftlVars(enVal!));
        expect(val, `${code} FTL ${id} banned word`).not.toMatch(BANNED_UI_WORD_RE);
        expect(val, `${code} FTL ${id} must be translated, not English`).not.toBe(enVal);
      }

      const dictKeys = Object.entries(words.dictionary)
        .flatMap(([g, obj]) => Object.keys(obj).map((k) => `${g}.${k}`))
        .sort();
      expect(dictKeys, `${code} dictionary key parity`).toEqual(expectedDictKeys);

      for (const [group, entries] of Object.entries(words.dictionary)) {
        for (const [key, val] of Object.entries(entries)) {
          const fullKey = `${group}.${key}`;
          const enVal = enDict[group]?.[key];
          expect(enVal, `${code} ${fullKey} exists in en.json`).toBeTruthy();
          expect(val.trim().length, `${code} ${fullKey} non-empty`).toBeGreaterThan(0);
          expect(val, `${code} ${fullKey} banned word`).not.toMatch(BANNED_UI_WORD_RE);
          if (!ALLOWED_SAME_AS_ENGLISH_EXTRA_DICT.has(`${code}:${fullKey}`)) {
            expect(val.trim(), `${code} ${fullKey} must be translated, not English`).not.toBe(enVal?.trim());
          }
        }
      }
    }
  });

  it('verifies Horizon frameCopy across all 14 languages: complete, non-empty, zero banned words, zero untranslated English', async () => {
    const enCopy = FRAME_COPY.en;
    const allCopies = await Promise.all(
      ALL_LOCALES.map(async (code) => ({ code, copy: await loadFrameCopy(code) }))
    );

    const checkNonEmpty = (code: UiLocale, key: string, val: string, enVal: string) => {
      expect(val.trim().length, `${code} frame.${key} non-empty`).toBeGreaterThan(0);
      expect(val, `${code} frame.${key} banned word`).not.toMatch(BANNED_UI_WORD_RE);
      expect(val, `${code} frame.${key} module code`).not.toMatch(/\bM\d\d\b/);
      if (code !== 'en' && !ALLOWED_SAME_AS_ENGLISH_FRAME.has(`${code}:${key}`)) {
        expect(val.trim(), `${code} frame.${key} must be translated, not English`).not.toBe(enVal.trim());
      }
    };

    for (const { code, copy } of allCopies) {
      for (const place of FRAME_PLACES) {
        checkNonEmpty(code, `places.${place}`, copy.places[place], enCopy.places[place]);
        checkNonEmpty(code, `groups.${place}`, copy.groups[place], enCopy.groups[place]);
      }
      for (const cat of SEARCH_CATEGORIES) {
        checkNonEmpty(code, `searchGroups.${cat}`, copy.searchGroups[cat], enCopy.searchGroups[cat]);
      }
      for (const key of FRAME_SCALAR_KEYS) {
        checkNonEmpty(code, key, copy[key], enCopy[key]);
      }
      for (const tupleKey of ['redaction', 'board', 'bridgeNight'] as const) {
        checkNonEmpty(code, `${tupleKey}[0]`, copy[tupleKey][0], enCopy[tupleKey][0]);
        checkNonEmpty(code, `${tupleKey}[1]`, copy[tupleKey][1], enCopy[tupleKey][1]);
      }
      for (const fnKey of ['askCaelus', 'searchAll', 'pin', 'unpin', 'modesOn'] as const) {
        const sample = copy[fnKey]('NLRTM');
        const enSample = enCopy[fnKey]('NLRTM');
        expect(sample, `${code} frame.${fnKey} includes arg`).toContain('NLRTM');
        checkNonEmpty(code, fnKey, sample, enSample);
      }
      for (const { id } of WORK_SCREENS) {
        const [title, summary] = copy.screens[id];
        const [enTitle, enSummary] = enCopy.screens[id];
        checkNonEmpty(code, `screens.${id}[0]`, title, enTitle);
        checkNonEmpty(code, `screens.${id}[1]`, summary, enSummary);
      }
      const emergencyText = copy.screens.emergency_cards.join(' ');
      expect(emergencyText, `${code} emergency cards accuracy`).not.toMatch(
        /karaya|dümen|ground|steering|échou|barre|προσάρ|πηδάλ/i
      );
    }
  });

  it('verifies PortEntryPanel copy across all 14 languages: complete, non-empty, zero untranslated English', async () => {
    const enCopy: PortEntryCopy = PORT_ENTRY_COPY.en;
    const allCopies = await Promise.all(
      ALL_LOCALES.map(async (code) => ({ code, copy: await loadPortEntryCopy(code) }))
    );

    const checkVal = (code: UiLocale, key: string, val: string, enVal: string) => {
      expect(val.trim().length, `${code} portEntry.${key} non-empty`).toBeGreaterThan(0);
      expect(val, `${code} portEntry.${key} banned word`).not.toMatch(BANNED_UI_WORD_RE);
      if (code !== 'en' && !ALLOWED_SAME_AS_ENGLISH_PORT_ENTRY.has(`${code}:${key}`)) {
        expect(val.trim(), `${code} portEntry.${key} must be translated, not English`).not.toBe(enVal.trim());
      }
    };

    for (const { code, copy } of allCopies) {
      for (const key of PORT_ENTRY_SCALAR_KEYS) {
        checkVal(code, key, copy[key], enCopy[key]);
      }
      for (const cat of SHIP_CATEGORIES) {
        checkVal(code, `typeLabels.${cat}`, copy.typeLabels[cat], enCopy.typeLabels[cat]);
      }
      for (const field of MISSING_FIELDS) {
        checkVal(code, `missingLabels.${field}`, copy.missingLabels[field], enCopy.missingLabels[field]);
      }

      const states = [
        { state: 'needs_review' as const, officialVersion: '2026-12-16', reviewedVersion: '2026-12-10', checkedUtc: '2026-12-23T08:00:00Z' },
        { state: 'current' as const, officialVersion: '2026-12-16', reviewedVersion: '2026-12-16', checkedUtc: '2026-12-23T08:00:00Z' },
        { state: 'manual_only' as const, officialVersion: null, reviewedVersion: '2026-12-10', checkedUtc: null },
        { state: 'unknown' as const, officialVersion: null, reviewedVersion: '2026-12-10', checkedUtc: '2026-12-23T08:00:00Z' },
      ];
      for (const st of states) {
        const text = formatRuleSourceText(st, copy);
        const enText = formatRuleSourceText(st, enCopy);
        expect(text, `${code} ruleSource.${st.state} includes version`).toContain(st.officialVersion ?? st.reviewedVersion);
        checkVal(code, `ruleSource.${st.state}`, text, enText);
      }
    }
  });

  it('renders HorizonFrame and HorizonMenu lazily in German and Arabic (RTL) without touching entry bundle', async () => {
    const mode = () => ({ on: false, toggle: vi.fn() });
    const baseProps = {
      activeDomain: 'fleet' as const,
      inPassage: false,
      page: null,
      badgeCounts: { fleetCount: 0, activeVoyageCount: 0, openIngestCount: 0, warningCount: 0 },
      companyBrand: null,
      settings: <p>settings</p>,
      current: 'fleet' as const,
      persona: 'fleet_manager' as const,
      ship: { imo: '9074729', name: 'Test ship' },
      voyage: 'TRSEF → GRSMI',
      recents: [],
      hidden: new Set<WorkScreenId>(),
      redaction: mode(),
      board: mode(),
      bridgeNight: mode(),
      exportHandlers: { onPrintA4: vi.fn(), onPrintAuthority: vi.fn(), onCopySummary: vi.fn(), onOpenStudio3d: vi.fn() },
      onOpen: vi.fn(),
      settingsOpen: false,
      onCloseSettings: vi.fn(),
      onRecent: vi.fn(),
      onShipPapers: vi.fn(),
      onShipRoute: vi.fn(),
      onSearch: vi.fn(),
      onAsk: vi.fn(),
      onHome: vi.fn(),
      onPlace: vi.fn(),
      onEmergency: vi.fn(),
    };

    render(
      <I18nProvider initialLocale="de">
        <HorizonFrame {...baseProps} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('nav-heading-filo')).toHaveTextContent('Flotte'));
    expect(screen.getByTestId('topbar-crisis-btn')).toHaveTextContent('Notfall');
    expect(screen.getByTestId('frame-menu-btn')).toHaveTextContent('Menü');
    fireEvent.click(screen.getByTestId('frame-menu-btn'));
    expect(screen.getByTestId('primary-rail-fleet')).toHaveTextContent('Flottenstudio');

    cleanup();
    render(
      <I18nProvider initialLocale="ar">
        <HorizonFrame {...baseProps} />
      </I18nProvider>
    );
    await waitFor(() => expect(screen.getByTestId('nav-heading-filo')).toHaveTextContent('الأسطول'));
    expect(screen.getByTestId('topbar-crisis-btn')).toHaveTextContent('طوارئ');
    expect(document.documentElement.dir).toBe('rtl');
  });

  it('renders PortEntryPanel in tr, en, el, fr, and lazy extra languages while keeping data-testid intact', async () => {
    const { rerender } = render(
      <I18nProvider initialLocale="el">
        <PortEntryPanel imo="9074729" defaultUnlocode="NLRTM" locale="el" />
      </I18nProvider>
    );
    expect(screen.getByTestId('port-entry-panel')).toHaveTextContent('Λιμένας προσέγγισης');
    expect(screen.getByTestId('port-entry-port-search')).toHaveAttribute(
      'placeholder',
      PORT_ENTRY_COPY.el.portPh
    );

    rerender(
      <I18nProvider initialLocale="fr">
        <PortEntryPanel imo="9074729" defaultUnlocode="NLRTM" locale="fr" />
      </I18nProvider>
    );
    expect(screen.getByTestId('port-entry-panel')).toHaveTextContent('Port d’escale');

    cleanup();
    render(
      <I18nProvider initialLocale="de">
        <PortEntryPanel imo="9074729" defaultUnlocode="NLRTM" locale="en" />
      </I18nProvider>
    );
    await waitFor(() =>
      expect(screen.getByTestId('port-entry-panel')).toHaveTextContent('Anlaufhafen')
    );

    // Ensure existing tr and en wording is preserved verbatim.
    cleanup();
    render(
      <I18nProvider initialLocale="tr">
        <PortEntryPanel imo="9074729" defaultUnlocode="NLRTM" locale="tr" />
      </I18nProvider>
    );
    expect(screen.getByTestId('port-entry-panel')).toHaveTextContent('Varış limanı');
    expect(screen.getByTestId('port-entry-port-search')).toHaveAttribute(
      'placeholder',
      'Liman adı veya UN/LOCODE (ör. Rotterdam, NLRTM)'
    );
  });
});
