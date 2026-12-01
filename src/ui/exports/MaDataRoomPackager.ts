import JSZip from 'jszip';
import type { BaseContext, BoardSection } from '../../platform/types';
import type { FontLoader } from '../../exports/pdfKit';
import { buildBoardPack } from '../../exports/boardPack';
import { sha256Hex } from '../../exports/sha256';
import { summarizeSbom, type CycloneDxBom } from '../../exports/sbom';
import { assessTrl, type TrlEvidence } from '../../exports/trlEvidence';
import { buildLloydsPitchPdf, buildNatoQuadChartPdf } from './NatoQuadChartPdf';

/**
 * Tek Tıkla M&A / Yatırımcı / Hibe Veri Odası Paketleyici (ZIP).
 * Tüm dosyalar SHA-256 doğrulama özetiyle `00_INDEX_MANIFEST.json` içine yazılır.
 */

export interface DataRoomFileEntry {
  path: string;
  bytes: number;
  sha256: string;
  descriptionTr: string;
}

export interface DataRoomManifest {
  packageTitle: string;
  generatedAtIso: string;
  routeLabel: string;
  vesselLabel: string;
  trlClaimed: number;
  trlBasisTr: string;
  sbomComponentCount: number;
  boardSectionCount: number;
  files: DataRoomFileEntry[];
}

export interface DataRoomOptions {
  sections?: BoardSection[];
  fontLoader?: FontLoader;
  trlEvidence?: TrlEvidence | null;
  sbom?: CycloneDxBom | null;
  now?: Date;
}

export interface BuiltDataRoom {
  zip: Uint8Array;
  manifest: DataRoomManifest;
  files: DataRoomFileEntry[];
}

const UTF8 = new TextEncoder();

export async function buildMaDataRoomZip(
  ctx: BaseContext,
  opts: DataRoomOptions = {}
): Promise<BuiltDataRoom> {
  const now = opts.now ?? ctx.now();
  const sbomSummary = opts.sbom ? summarizeSbom(opts.sbom) : null;
  const trl = assessTrl(opts.trlEvidence ?? null);

  const [boardPack, quadPdf, pitchPdf] = await Promise.all([
    buildBoardPack(ctx, { sections: opts.sections, fontLoader: opts.fontLoader, now }),
    buildNatoQuadChartPdf(ctx, {
      fontLoader: opts.fontLoader,
      trlEvidence: opts.trlEvidence,
      sbomSummary,
      now,
    }),
    buildLloydsPitchPdf(ctx, {
      fontLoader: opts.fontLoader,
      trlEvidence: opts.trlEvidence,
      sbomSummary,
      now,
    }),
  ]);

  const sbomBytes = UTF8.encode(
    JSON.stringify(
      opts.sbom ?? {
        bomFormat: 'CycloneDX',
        specVersion: '1.5',
        note: 'SBOM dosyası derleme betiği (scripts/generate-sbom.ts) ile üretilir.',
        components: [],
      },
      null,
      2
    )
  );

  const trlBytes = UTF8.encode(
    JSON.stringify(
      {
        assessment: trl,
        rawEvidence: opts.trlEvidence ?? null,
      },
      null,
      2
    )
  );

  const notesBytes = UTF8.encode(
    [
      'CAELUS OS — M&A / YATIRIMCI / HİBE VERİ ODASI',
      `Oluşturulma: ${now.toISOString()}`,
      `Gemi: ${ctx.vessel ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})` : 'Gemi seçilmedi'}`,
      `Koridor: ${ctx.route ? `${ctx.route.origin.name} → ${ctx.route.destination.name}` : 'Seçilmedi'}`,
      `Teknik Olgunluk (Öz Değerlendirme): TRL ${trl.claimed} — ${trl.basisTr}`,
      '',
      'Klasör Yapısı:',
      '  00_INDEX_MANIFEST.json — Tüm dosyaların SHA-256 doğrulama özetleri',
      '  01_Executive/CAELUS_Kurul_Paketi.pdf — CAELUS logolu yönetici kurul sunumu (PDF)',
      '  01_Executive/CAELUS_Kurul_Paketi.html — Tek dosya kurul sunumu (HTML)',
      '  02_Financial_Model/CAELUS_Finans_Modeli.xlsx — Canlı formüllü finansal model',
      '  03_Defence_Grant/CAELUS_NATO_DIANA_Quad_Chart_A4.pdf — Tek sayfa A4 NATO DIANA Quad Chart',
      '  03_Defence_Grant/CAELUS_Lloyds_5Min_Pitch.pdf — 5 slaytlık yönetici sunumu',
      '  04_Compliance_Tech/sbom.cdx.json — CycloneDX 1.5 Yazılım Malzeme Listesi',
      '  04_Compliance_Tech/trl_evidence.json — Depodan türetilen TRL kanıtları',
    ].join('\n')
  );

  const payloadFiles: { path: string; data: Uint8Array; descriptionTr: string }[] = [
    {
      path: '01_Executive/CAELUS_Kurul_Paketi.pdf',
      data: boardPack.pdf,
      descriptionTr: 'CAELUS logolu kurul sunumu paketi (PDF)',
    },
    {
      path: '01_Executive/CAELUS_Kurul_Paketi.html',
      data: UTF8.encode(boardPack.html),
      descriptionTr: 'CAELUS logolu kurul sunumu paketi (HTML)',
    },
    {
      path: '02_Financial_Model/CAELUS_Finans_Modeli.xlsx',
      data: boardPack.xlsx,
      descriptionTr: 'Canlı formüllü Excel finans modeli (.xlsx)',
    },
    {
      path: '03_Defence_Grant/CAELUS_NATO_DIANA_Quad_Chart_A4.pdf',
      data: quadPdf,
      descriptionTr: 'Tek sayfa A4 NATO DIANA Quad Chart (PDF)',
    },
    {
      path: '03_Defence_Grant/CAELUS_Lloyds_5Min_Pitch.pdf',
      data: pitchPdf,
      descriptionTr: "Lloyd's 5-Dakikalık Yönetici Sunumu (PDF)",
    },
    {
      path: '04_Compliance_Tech/sbom.cdx.json',
      data: sbomBytes,
      descriptionTr: 'CycloneDX 1.5 SBOM (npm + Cargo)',
    },
    {
      path: '04_Compliance_Tech/trl_evidence.json',
      data: trlBytes,
      descriptionTr: 'TRL öz değerlendirme ve depo kanıtları',
    },
    {
      path: '04_Compliance_Tech/DATA_ROOM_NOTES.txt',
      data: notesBytes,
      descriptionTr: 'Veri odası kılavuzu ve kapsam notu',
    },
  ];

  const files: DataRoomFileEntry[] = payloadFiles.map((f) => ({
    path: f.path,
    bytes: f.data.byteLength,
    sha256: sha256Hex(f.data),
    descriptionTr: f.descriptionTr,
  }));

  const manifest: DataRoomManifest = {
    packageTitle: 'CAELUS OS M&A / Yatırımcı / Hibe Veri Odası',
    generatedAtIso: now.toISOString(),
    routeLabel: ctx.route
      ? `${ctx.route.origin.unlocode} → ${ctx.route.destination.unlocode}`
      : 'Rota seçilmedi',
    vesselLabel: ctx.vessel ? `${ctx.vessel.name} (IMO ${ctx.vessel.imo})` : 'Gemi seçilmedi',
    trlClaimed: trl.claimed,
    trlBasisTr: trl.basisTr,
    sbomComponentCount: sbomSummary?.total ?? 0,
    boardSectionCount: boardPack.sectionCount,
    files,
  };

  const zip = new JSZip();
  zip.file('00_INDEX_MANIFEST.json', JSON.stringify(manifest, null, 2));
  for (const f of payloadFiles) {
    zip.file(f.path, f.data);
  }

  const zipBytes = await zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  return { zip: zipBytes, manifest, files };
}
