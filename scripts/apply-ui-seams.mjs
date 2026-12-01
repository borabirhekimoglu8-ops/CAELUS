/**
 * Yeni ekran platformunu, başka ekiplerin sahip olduğu dosyalara TEK SEFERDE ve İDEMPOTENT bağlar.
 *
 *   node scripts/apply-ui-seams.mjs          → eksik bağlantıları uygular
 *   node scripts/apply-ui-seams.mjs --check  → eksik bağlantı varsa çıkış kodu 1
 *
 * Başka bir ekip bu dosyalardan birini yeniden yazarsa komutu tekrar çalıştırmak yeterlidir.
 * Her bağlantı `CAELUS-SEAM` işaretiyle aranır; işaret yoksa uygulanır.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHECK = process.argv.includes('--check');
const NEW_IDS = [
  'operations_ports',
  'port_dossier',
  'class_fleet',
  'suppliers_legal',
  'finance_cash',
  'crew_stcw',
  'season_calendar',
];

let missing = 0;
let applied = 0;

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8');
}
function write(rel, text) {
  fs.writeFileSync(path.join(root, rel), text, 'utf8');
}

function seam(rel, name, apply, isPresent) {
  let text = read(rel);
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  text = text.replace(/\r\n/g, '\n');
  if (isPresent(text)) {
    console.log(`  ok       ${rel} :: ${name}`);
    return;
  }
  missing += 1;
  if (CHECK) {
    console.log(`  EKSİK    ${rel} :: ${name}`);
    return;
  }
  const next = apply(text);
  if (next === text || !isPresent(next)) {
    console.log(`  BAŞARISIZ ${rel} :: ${name} (çapa bulunamadı; elle uygulayın)`);
    process.exitCode = 1;
    return;
  }
  write(rel, next.replace(/\n/g, eol));
  applied += 1;
  console.log(`  uygulandı ${rel} :: ${name}`);
}

/* ------------------------------------------------------------------ palette */
seam(
  'src/theme/caelusPalette.ts',
  'PassageDrawerId yeni modül kimlikleri',
  (t) =>
    t.replace(/export type PassageDrawerId =\n/, (m) => {
      const have = t.match(/export type PassageDrawerId =([\s\S]*?);/)?.[1] ?? '';
      const add = NEW_IDS.filter((id) => !have.includes(`'${id}'`));
      return m + add.map((id) => `  | '${id}'\n`).join('');
    }),
  (t) => {
    const have = t.match(/export type PassageDrawerId =([\s\S]*?);/)?.[1] ?? '';
    return NEW_IDS.every((id) => have.includes(`'${id}'`));
  }
);

/* -------------------------------------------------------------------- shell */
const SHELL = 'src/components/PassageSimulatorShell.tsx';
seam(
  SHELL,
  'içe aktarmalar',
  (t) =>
    t.replace(
      /^(import React[^\n]*\n)/,
      `$1import { ModuleRailButtons, moduleTitleFor } from '../screens/ModuleRailButtons'; // CAELUS-SEAM\nimport { consumePendingTarget } from '../screens/navigation';\n`
    ),
  (t) => t.includes('CAELUS-SEAM') && t.includes("from '../screens/navigation'")
);
seam(
  SHELL,
  'açılışta bekleyen çekmece isteği',
  (t) =>
    t.replace(
      /useState<PassageDrawerId>\(null\)/,
      'useState<PassageDrawerId>(() => (consumePendingTarget()?.moduleId ?? null) as PassageDrawerId)'
    ),
  (t) => t.includes('consumePendingTarget()?.moduleId')
);
seam(
  SHELL,
  'çekmece başlığı (yeni modüller)',
  (t) =>
    t
      .replace(
        /const drawerTitles: Record<NonNullable<PassageDrawerId>, string> = \{/,
        'const drawerTitles: Partial<Record<NonNullable<PassageDrawerId>, string>> = {'
      )
      .replace(/(?<!\?\? )drawerTitles\[activeDrawer\]/g, '(moduleTitleFor(activeDrawer) ?? drawerTitles[activeDrawer])'),
  (t) => !/(?<!\?\? )drawerTitles\[activeDrawer\]/.test(t) || t.includes('moduleTitleFor(activeDrawer)')
);
seam(
  SHELL,
  'sol çubuk modül düğmeleri',
  (t) =>
    t.replace(
      /(data-testid="rail-btn-executive_report"[\s\S]*?<\/button>)/,
      `$1\n\n            {/* CAELUS-SEAM:module-rail */}\n            <ModuleRailButtons activeDrawer={activeDrawer} onToggle={toggleDrawer} />`
    ),
  (t) => t.includes('<ModuleRailButtons')
);

/* ---------------------------------------------------------------------- App */
const APP = 'src/App.tsx';
seam(
  APP,
  'içe aktarmalar',
  (t) =>
    t.replace(
      /^(import React[^\n]*\n)/,
      `$1import { LegacyRenderContext } from './screens/registry'; // CAELUS-SEAM\nimport { DrawerHost } from './screens/DrawerHost';\nimport { RoleSwitch, MorningBriefing } from './screens/executive/homeWidgets';\nimport { requestOpen } from './screens/navigation';\n`
    ),
  (t) => t.includes('LegacyRenderContext') && t.includes('./screens/DrawerHost')
);
seam(
  APP,
  'çekmece gövdesi DrawerHost',
  (t) =>
    t
      .replace(
        /const renderPassageDrawer = \(drawerId: NonNullable<PassageDrawerId>\) =>/,
        'const renderLegacyDrawer = (drawerId: NonNullable<PassageDrawerId>) =>'
      )
      .replace(
        /(\n  const renderHomeTabContent)/,
        `\n  // CAELUS-SEAM: kayıtlı modüller DrawerHost ile, kayıtsızlar eski işleyiciyle çizilir.\n  const renderPassageDrawer = (drawerId: NonNullable<PassageDrawerId>) => (\n    <DrawerHost moduleId={drawerId} />\n  );\n$1`
      ),
  (t) => t.includes('<DrawerHost moduleId={drawerId}')
);
seam(
  APP,
  'eski çekmece işleyicisi (LegacyRenderContext)',
  (t) =>
    t
      .replace(
        /(<CaelusProvider value=\{[^}]+\}>)\n/,
        '$1\n      <LegacyRenderContext.Provider value={renderLegacyDrawer}>\n'
      )
      .replace(/\n(\s*)<\/CaelusProvider>/, '\n      </LegacyRenderContext.Provider>\n$1</CaelusProvider>'),
  (t) => t.includes('<LegacyRenderContext.Provider') && t.includes('</LegacyRenderContext.Provider>')
);
seam(
  APP,
  'Ana Menü rol anahtarı ve brifing',
  (t) =>
    t.replace(
      /(\n(\s*)tabContentRenderer=\{renderHomeTabContent\})/,
      `$1\n$2topBarExtra={<RoleSwitch />}\n$2passageExtra={\n$2  <MorningBriefing\n$2    canOpenTargets={Boolean(originPort && destinationPort && originPort.unlocode !== destinationPort.unlocode)}\n$2    onOpenTarget={(target) => {\n$2      requestOpen(target);\n$2      setActiveDrawer(target.moduleId as PassageDrawerId);\n$2      setScreen('passage');\n$2    }}\n$2  />\n$2}`
    ),
  (t) => t.includes('topBarExtra={<RoleSwitch />}')
);

/* ------------------------------------------------------------------ HomeHub */
const HUB = 'src/components/HomeHubScreen.tsx';
seam(
  HUB,
  'topBarExtra / passageExtra özellikleri',
  (t) =>
    t
      .replace(
        /(\n(\s*)tabContentRenderer\?: [^\n]*\n)/,
        `$1$2/** Üst şeritte sekmelerin yanında (rol görünümü anahtarı). */ // CAELUS-SEAM\n$2topBarExtra?: React.ReactNode;\n$2/** "Hat ve Sefer Planlama" sekmesinde kartın altında (sabah brifingi). */\n$2passageExtra?: React.ReactNode;\n`
      )
      .replace(/(\n(\s*)tabContentRenderer,\n)/, `$1$2topBarExtra,\n$2passageExtra,\n`),
  (t) => t.includes('topBarExtra?: React.ReactNode') && /\n\s*topBarExtra,\n/.test(t)
);
seam(
  HUB,
  'topBarExtra yerleşimi',
  (t) => t.replace(/(<\/nav>)/, `$1\n\n        {topBarExtra}`),
  (t) => t.includes('{topBarExtra}')
);
seam(
  HUB,
  'passageExtra yerleşimi',
  (t) =>
    t.replace(
      /(\{weather\.advisoryTr\}<\/span>[\s\S]*?<\/div>\s*<\/div>)/,
      `$1\n\n            {passageExtra ? <div style={{ marginTop: '22px' }}>{passageExtra}</div> : null}`
    ),
  (t) => t.includes('{passageExtra ?')
);

console.log(
  CHECK
    ? missing === 0
      ? '\nTüm bağlantılar yerinde.'
      : `\n${missing} bağlantı eksik.`
    : `\n${applied} bağlantı uygulandı.`
);
if (CHECK && missing > 0) process.exitCode = 1;
