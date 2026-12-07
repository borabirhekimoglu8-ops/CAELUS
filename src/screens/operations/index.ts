import type { BaseContext, BoardSection, BriefingItem, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import { TurnaroundScreen } from './TurnaroundScreen';
import { ScheduleScreen } from './ScheduleScreen';
import { PdaFdaScreen } from './PdaFdaScreen';
import { DiversionScreen } from './DiversionScreen';
import { DossierScreen } from './DossierScreen';
import { NmeaBridgeScreen } from './NmeaBridgeScreen';
import { LaytimeDemurrageDesk } from '../../ui/operations/LaytimeDemurrageDesk';
import { laytimeBoardSection } from '../../engines/laytime/boardSection';
import {
  defaultPdaParams,
  defaultTurnaroundParams,
  runPda,
  runTurnaround,
} from './scenarios';

const nf = (n: number, d = 0) =>
  n.toLocaleString('tr-TR', { minimumFractionDigits: d, maximumFractionDigits: d });

function operationsBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const ta = runTurnaround(ctx, defaultTurnaroundParams(ctx));
  const pda = runPda(ctx, defaultPdaParams(ctx));
  const unstable = ta.result.queue.anyUnstable;
  const queueDelay = ta.result.queue.queueDelayMin;

  const turnaroundSection: BoardSection = {
    id: 'ops-turnaround-queue',
    titleTr: 'Liman dönüşü ve pasaport kuyruğu',
    summaryTr: `Toplam dönüş ${Math.round(ta.result.turnaroundMin)} dk; pasaport/vize kuyruğu ${
      unstable ? 'kararsız (kapasite yetersiz)' : `gecikme ${nf(queueDelay, 1)} dk`
    }.`,
    kpis: [
      { labelTr: 'Nihai dönüş süresi', valueText: `${Math.round(ta.result.turnaroundMin)} dk` },
      { labelTr: 'Kuyruk gecikmesi', valueText: unstable ? 'Kararsız' : `${nf(queueDelay, 1)} dk` },
      { labelTr: 'Slot aşımı', valueText: ta.result.slotOverrunMin > 0 ? `+${Math.round(ta.result.slotOverrunMin)} dk` : 'Yok' },
    ],
    provenance: modelProvenance('Liman Dönüş ve Kuyruk Modeli', now, 80),
  };

  const lines = pda.proforma.lines;
  const lastRow = lines.length + 1;
  const pdaSection: BoardSection = {
    id: 'ops-pda-charges',
    titleTr: 'Proforma liman masrafı (PDA)',
    summaryTr: `Sefer başı toplam proforma liman masrafı ${nf(pda.proforma.totalEur)} € (referans tarife — resmi liman tarifesiyle değiştirin).`,
    kpis: [
      { labelTr: 'Toplam PDA (€)', valueText: `${nf(pda.proforma.totalEur)} €` },
      { labelTr: 'Kalem sayısı', valueText: String(lines.length) },
    ],
    table: {
      headersTr: ['Masraf kalemi', 'GT payı (€)', 'Birim + Sabit (€)', 'Proforma (€)'],
      rows: [
        ...lines.map((l, i) => {
          const r = i + 2;
          const gtPart = Number(l.gtPart.toFixed(2));
          const other = Number((l.unitPart + l.fixedPart).toFixed(2));
          const amount = Number((gtPart + other).toFixed(2));
          return [
            l.labelTr,
            gtPart,
            other,
            { formula: `ROUND(B${r}+C${r},2)`, result: amount },
          ];
        }),
        [
          'Toplam PDA',
          {
            formula: `SUM(B2:B${lastRow})`,
            result: Number(lines.reduce((a, l) => a + Number(l.gtPart.toFixed(2)), 0).toFixed(2)),
          },
          {
            formula: `SUM(C2:C${lastRow})`,
            result: Number(lines.reduce((a, l) => a + Number((l.unitPart + l.fixedPart).toFixed(2)), 0).toFixed(2)),
          },
          {
            formula: `SUM(D2:D${lastRow})`,
            result: Number(
              lines
                .reduce((a, l) => a + Number((Number(l.gtPart.toFixed(2)) + Number((l.unitPart + l.fixedPart).toFixed(2))).toFixed(2)), 0)
                .toFixed(2)
            ),
          },
        ],
      ],
      numericColumns: [1, 2, 3],
      columnFormats: { 1: '#,##0.00', 2: '#,##0.00', 3: '#,##0.00' },
    },
    provenance: modelProvenance('Referans PDA Tarifesi', now, 55),
  };

  return [turnaroundSection, pdaSection, laytimeBoardSection(ctx)];
}

function operationsBriefingItems(ctx: BaseContext): BriefingItem[] {
  const now = ctx.now();
  const ta = runTurnaround(ctx, defaultTurnaroundParams(ctx));
  const items: BriefingItem[] = [];
  if (ta.result.queue.anyUnstable || ta.result.slotOverrunMin > 0) {
    items.push({
      id: 'ops-queue-risk',
      severity: ta.result.queue.anyUnstable ? 'critical' : 'attention',
      titleTr: ta.result.queue.anyUnstable
        ? 'Pasaport / kapıda vize kuyruğu kararsız (gişe yetersiz)'
        : `Liman dönüşü slotu ${Math.round(ta.result.slotOverrunMin)} dk aşıyor`,
      detailTr: `Nihai dönüş süresi ${Math.round(ta.result.turnaroundMin)} dk; ek pasaport gişesi planlayın.`,
      target: { moduleId: 'operations_ports', screenId: 'turnaround' },
      roles: ['operations_captain', 'executive'],
      provenance: modelProvenance('Liman Kuyruk Simülatörü', now, 80),
    });
  }
  return items.slice(0, 2);
}

export const OPERATIONS_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'operations_ports',
      screens: [
        {
          id: 'turnaround',
          titleTr: 'Liman Dönüş ve Pasaport / Kapıda Vize Kuyruğu',
          tabLabelTr: 'Dönüş ve Kuyruk',
          focusRoles: ['operations_captain'],
          component: TurnaroundScreen,
        },
        {
          id: 'schedule',
          titleTr: 'Çakışmasız Sefer Tarifesi',
          tabLabelTr: 'Tarife',
          focusRoles: ['operations_captain'],
          component: ScheduleScreen,
        },
        {
          id: 'pda_fda',
          titleTr: 'Proforma / Final Liman Masrafı (PDA/FDA)',
          tabLabelTr: 'PDA / FDA',
          focusRoles: ['operations_captain', 'executive'],
          component: PdaFdaScreen,
        },
        {
          id: 'diversion',
          titleTr: 'Kriz ve Alternatif Liman (Diversion)',
          tabLabelTr: 'Alternatif Liman',
          focusRoles: ['operations_captain'],
          component: DiversionScreen,
        },
        {
          id: 'laytime',
          titleTr: 'Laytime ve Sürastarya (Demurrage) Masası',
          tabLabelTr: 'Sürastarya',
          focusRoles: ['operations_captain', 'compliance_class'],
          component: LaytimeDemurrageDesk,
        },
        {
          id: 'nmea_bridge',
          titleTr: 'Köprüüstü NMEA 0183 / 2000 ve AIS Anomali Denetimi',
          tabLabelTr: 'NMEA ve AIS',
          focusRoles: ['operations_captain'],
          component: NmeaBridgeScreen,
        },
      ],
    },
    {
      moduleId: 'port_dossier',
      screens: [
        {
          id: 'dossier',
          titleTr: 'Liman Ziyareti Dosyası (FAL 1–7 + PDA)',
          tabLabelTr: 'Liman Dosyası',
          focusRoles: ['operations_captain', 'compliance_class'],
          component: DossierScreen,
        },
      ],
    },
  ],
  boardSections: operationsBoardSections,
  briefingItems: operationsBriefingItems,
};
