import { getActiveIntlLocale, pickLocaleText } from '../../i18n/activeLocale';
import type { BaseContext, BoardSection, BriefingItem, ScreenGroup } from '../../platform/types';
import { modelProvenance } from '../../platform/freshness';
import {
  localizeChargeLine,
  localizeReferenceTariffLabel,
  makeLocalizedScreen,
} from '../screenLocale';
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
  n.toLocaleString(getActiveIntlLocale(), { minimumFractionDigits: d, maximumFractionDigits: d });

function operationsBoardSections(ctx: BaseContext): BoardSection[] {
  const now = ctx.now();
  const ta = runTurnaround(ctx, defaultTurnaroundParams(ctx));
  const pda = runPda(ctx, defaultPdaParams(ctx));
  const unstable = ta.result.queue.anyUnstable;
  const queueDelay = ta.result.queue.queueDelayMin;
  const minUnit = pickLocaleText({ tr: 'dk', en: 'min', el: 'λεπτά', fr: 'min' });

  const turnaroundSection: BoardSection = {
    id: 'ops-turnaround-queue',
    titleTr: pickLocaleText({
      tr: 'Liman dönüşü ve pasaport kuyruğu',
      en: 'Port turnaround & border queue',
    }),
    summaryTr: unstable
      ? pickLocaleText({
          tr: `Toplam dönüş ${Math.round(ta.result.turnaroundMin)} dk; pasaport/vize kuyruğu kararsız (kapasite yetersiz).`,
          en: `Total turnaround ${Math.round(ta.result.turnaroundMin)} min; passport/visa queue unstable (insufficient booths).`,
        })
      : pickLocaleText({
          tr: `Toplam dönüş ${Math.round(ta.result.turnaroundMin)} dk; pasaport/vize kuyruğu gecikme ${nf(queueDelay, 1)} dk.`,
          en: `Total turnaround ${Math.round(ta.result.turnaroundMin)} min; passport/visa queue delay ${nf(queueDelay, 1)} min.`,
        }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'Nihai dönüş süresi', en: 'Total turnaround' }),
        valueText: `${Math.round(ta.result.turnaroundMin)} ${minUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Kuyruk gecikmesi', en: 'Queue delay' }),
        valueText: unstable
          ? pickLocaleText({ tr: 'Kararsız', en: 'Unstable' })
          : `${nf(queueDelay, 1)} ${minUnit}`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Slot aşımı', en: 'Slot overrun' }),
        valueText:
          ta.result.slotOverrunMin > 0
            ? `+${Math.round(ta.result.slotOverrunMin)} ${minUnit}`
            : pickLocaleText({ tr: 'Yok', en: 'None' }),
      },
    ],
    provenance: modelProvenance(
      pickLocaleText({
        tr: 'Liman Dönüş ve Kuyruk Modeli',
        en: 'Port Turnaround & Queue Model',
      }),
      now,
      80
    ),
  };

  const lines = pda.proforma.lines;
  const lastRow = lines.length + 1;
  const pdaSection: BoardSection = {
    id: 'ops-pda-charges',
    titleTr: pickLocaleText({
      tr: 'Proforma liman masrafı (PDA)',
      en: 'Proforma port disbursement (PDA)',
    }),
    summaryTr: pickLocaleText({
      tr: `Sefer başı toplam proforma liman masrafı ${nf(pda.proforma.totalEur)} € (${localizeReferenceTariffLabel('tr').toLowerCase()}).`,
      en: `Total proforma port charges per call ${nf(pda.proforma.totalEur)} € (${localizeReferenceTariffLabel('en').toLowerCase()}).`,
    }),
    kpis: [
      {
        labelTr: pickLocaleText({ tr: 'Toplam PDA (€)', en: 'Total PDA (€)' }),
        valueText: `${nf(pda.proforma.totalEur)} €`,
      },
      {
        labelTr: pickLocaleText({ tr: 'Kalem sayısı', en: 'Line items' }),
        valueText: String(lines.length),
      },
    ],
    table: {
      headersTr: [
        pickLocaleText({ tr: 'Masraf kalemi', en: 'Charge item' }),
        pickLocaleText({ tr: 'GT payı (€)', en: 'GT component (€)' }),
        pickLocaleText({ tr: 'Birim + Sabit (€)', en: 'Unit + Fixed (€)' }),
        pickLocaleText({ tr: 'Proforma (€)', en: 'Proforma (€)' }),
      ],
      rows: [
        ...lines.map((l, i) => {
          const r = i + 2;
          const gtPart = Number(l.gtPart.toFixed(2));
          const other = Number((l.unitPart + l.fixedPart).toFixed(2));
          const amount = Number((gtPart + other).toFixed(2));
          return [
            localizeChargeLine(l).label,
            gtPart,
            other,
            { formula: `ROUND(B${r}+C${r},2)`, result: amount },
          ];
        }),
        [
          pickLocaleText({ tr: 'Toplam PDA', en: 'Total PDA' }),
          {
            formula: `SUM(B2:B${lastRow})`,
            result: Number(lines.reduce((a, l) => a + Number(l.gtPart.toFixed(2)), 0).toFixed(2)),
          },
          {
            formula: `SUM(C2:C${lastRow})`,
            result: Number(
              lines.reduce((a, l) => a + Number((l.unitPart + l.fixedPart).toFixed(2)), 0).toFixed(2)
            ),
          },
          {
            formula: `SUM(D2:D${lastRow})`,
            result: Number(
              lines
                .reduce(
                  (a, l) =>
                    a +
                    Number(
                      (
                        Number(l.gtPart.toFixed(2)) +
                        Number((l.unitPart + l.fixedPart).toFixed(2))
                      ).toFixed(2)
                    ),
                  0
                )
                .toFixed(2)
            ),
          },
        ],
      ],
      numericColumns: [1, 2, 3],
      columnFormats: { 1: '#,##0.00', 2: '#,##0.00', 3: '#,##0.00' },
    },
    provenance: modelProvenance(
      pickLocaleText({ tr: 'Referans PDA Tarifesi', en: 'Reference PDA Tariff' }),
      now,
      55
    ),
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
        ? pickLocaleText({
            tr: 'Pasaport / kapıda vize kuyruğu kararsız (gişe yetersiz)',
            en: 'Passport / visa-on-arrival queue unstable (insufficient booths)',
          })
        : pickLocaleText({
            tr: `Liman dönüşü slotu ${Math.round(ta.result.slotOverrunMin)} dk aşıyor`,
            en: `Port turnaround overruns berth slot by ${Math.round(ta.result.slotOverrunMin)} min`,
          }),
      detailTr: pickLocaleText({
        tr: `Nihai dönüş süresi ${Math.round(ta.result.turnaroundMin)} dk; ek pasaport gişesi planlayın.`,
        en: `Total turnaround ${Math.round(ta.result.turnaroundMin)} min; allocate additional border booths.`,
      }),
      target: { moduleId: 'operations_ports', screenId: 'turnaround' },
      roles: ['operations_captain', 'executive'],
      provenance: modelProvenance(
        pickLocaleText({ tr: 'Liman Kuyruk Simülatörü', en: 'Port Queue Simulator' }),
        now,
        80
      ),
    });
  }
  return items.slice(0, 2);
}

export const OPERATIONS_GROUP: ScreenGroup = {
  modules: [
    {
      moduleId: 'operations_ports',
      screens: [
        makeLocalizedScreen({
          id: 'turnaround',
          title: {
            tr: 'Liman Dönüş ve Pasaport / Kapıda Vize Kuyruğu',
            en: 'Port Turnaround & Passport / Visa Gate Queue',
            el: 'Αναστροφή Λιμένα & Ουρά Διαβατηρίων / Βίζας',
            fr: 'Rotation Portuaire & File Passeports / Visa',
          },
          tabLabel: {
            tr: 'Dönüş ve Kuyruk',
            en: 'Turnaround',
            el: 'Αναστροφή',
            fr: 'Rotation',
          },
          focusRoles: ['operations_captain'],
          component: TurnaroundScreen,
        }),
        makeLocalizedScreen({
          id: 'schedule',
          title: {
            tr: 'Çakışmasız Sefer Tarifesi',
            en: 'Conflict-Free Sailing Schedule',
            el: 'Πρόγραμμα Δρομολογίων Χωρίς Συγκρούσεις',
            fr: 'Horaire de Traversées Sans Conflit',
          },
          tabLabel: {
            tr: 'Tarife',
            en: 'Schedule',
            el: 'Πρόγραμμα',
            fr: 'Horaires',
          },
          focusRoles: ['operations_captain'],
          component: ScheduleScreen,
        }),
        makeLocalizedScreen({
          id: 'pda_fda',
          title: {
            tr: 'Proforma / Final Liman Masrafı (PDA/FDA)',
            en: 'Proforma / Final Port Disbursements (PDA/FDA)',
            el: 'Προϋπολογισμός / Τελικός Λογαριασμός Λιμένα (PDA/FDA)',
            fr: 'Débours Portuaires Proforma / Finaux (PDA/FDA)',
          },
          tabLabel: { tr: 'PDA / FDA', en: 'PDA / FDA', el: 'PDA / FDA', fr: 'PDA / FDA' },
          focusRoles: ['operations_captain', 'executive'],
          component: PdaFdaScreen,
        }),
        makeLocalizedScreen({
          id: 'diversion',
          title: {
            tr: 'Kriz ve Alternatif Liman (Diversion)',
            en: 'Crisis & Alternate Port (Diversion)',
            el: 'Κρίση & Εναλλακτικός Λιμένας (Diversion)',
            fr: 'Crise & Port de Déroutement (Diversion)',
          },
          tabLabel: {
            tr: 'Alternatif Liman',
            en: 'Diversion',
            el: 'Εναλλακτικός',
            fr: 'Déroutement',
          },
          focusRoles: ['operations_captain'],
          component: DiversionScreen,
        }),
        makeLocalizedScreen({
          id: 'laytime',
          title: {
            tr: 'Laytime ve Sürastarya (Demurrage) Masası',
            en: 'Laytime & Demurrage Desk',
            el: 'Γραφείο Laytime & Επισταλιών (Demurrage)',
            fr: 'Bureau Staries & Surestaries (Demurrage)',
          },
          tabLabel: {
            tr: 'Sürastarya',
            en: 'Laytime',
            el: 'Επισταλίες',
            fr: 'Surestaries',
          },
          focusRoles: ['operations_captain', 'compliance_class'],
          component: LaytimeDemurrageDesk,
        }),
        makeLocalizedScreen({
          id: 'nmea_bridge',
          title: {
            tr: 'Köprüüstü NMEA 0183 / 2000 ve AIS Anomali Denetimi',
            en: 'Bridge NMEA 0183 / 2000 & AIS Spoofing Audit',
            el: 'Έλεγχος Γέφυρας NMEA 0183 / 2000 & Παραποίησης AIS',
            fr: 'Audit Passerelle NMEA 0183 / 2000 & Usurpation AIS',
          },
          tabLabel: {
            tr: 'NMEA ve AIS',
            en: 'NMEA & AIS',
            el: 'NMEA & AIS',
            fr: 'NMEA & AIS',
          },
          focusRoles: ['operations_captain'],
          component: NmeaBridgeScreen,
        }),
      ],
    },
    {
      moduleId: 'port_dossier',
      screens: [
        makeLocalizedScreen({
          id: 'dossier',
          title: {
            tr: 'Liman Ziyareti Dosyası (FAL 1–7 + PDA)',
            en: 'Port Call Dossier (FAL 1–7 + PDA)',
            el: 'Φάκελος Προσέγγισης Λιμένα (FAL 1–7 + PDA)',
            fr: 'Dossier d’Escale Portuaire (FAL 1–7 + PDA)',
          },
          tabLabel: {
            tr: 'Liman Dosyası',
            en: 'Port Dossier',
            el: 'Φάκελος Λιμένα',
            fr: 'Dossier Escale',
          },
          focusRoles: ['operations_captain', 'compliance_class'],
          component: DossierScreen,
        }),
      ],
    },
  ],
  boardSections: operationsBoardSections,
  briefingItems: operationsBriefingItems,
};
