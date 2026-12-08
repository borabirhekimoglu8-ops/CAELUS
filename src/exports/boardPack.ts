import type { BaseContext, BoardSection } from '../platform/types';
import type { FontLoader } from './pdfKit';
import { formatFreshnessTr } from '../platform/freshness';
import { pickLocaleText } from '../i18n/activeLocale';
import { buildBoardPackModel, boardPackFileName } from './boardPackModel';
import { renderBoardPackHtml } from './boardPackHtml';
import { renderBoardPackPdf } from './boardPackPdf';
import { renderBoardPackXlsx } from './boardPackXlsx';

export { boardPackFileName };

export interface BoardPackOptions {
  /** Verilirse diğer grupların bölümleri yerine bunlar kullanılır (test / önizleme). */
  sections?: BoardSection[];
  fontLoader?: FontLoader;
  now?: Date;
}

export interface BoardPackResult {
  pdf: Uint8Array;
  html: string;
  xlsx: Uint8Array;
  /** Pakette yer alan bölüm sayısı: kapak (Yönetici Özeti) + Satış + Bakım + diğer gruplar. */
  sectionCount: number;
  /** Üretilen bölümlerin başlığı ve tazelik rozeti metni (arayüz listesi için). */
  sections: { id: string; titleTr: string; badgeTr: string }[];
  warnings: string[];
}

/**
 * Diğer ekran gruplarının kurul bölümleri. Kayıt defteri geç yüklenir (döngüsel bağımlılığı ve
 * Node ortamında arayüz yüklemesini önlemek için) ve herhangi bir grup hata verirse paket yine üretilir.
 */
async function collectExternalSections(ctx: BaseContext, warnings: string[]): Promise<BoardSection[]> {
  try {
    const { collectBoardSections } = await import('../screens/registry');
    const out = collectBoardSections(ctx);
    return Array.isArray(out) ? out : [];
  } catch (err) {
    warnings.push(
      pickLocaleText({
        tr: 'Diğer ekran gruplarının bölümleri alınamadı; paket temel bölümlerle üretildi.',
        en: 'Could not load sections from other screen groups; board pack generated with core sections only.',
      })
    );
    if (typeof console !== 'undefined') console.warn('[board-pack] failed to collect external sections', err);
    return [];
  }
}

export async function prepareBoardPackModel(
  ctx: BaseContext,
  opts: BoardPackOptions = {}
) {
  const now = opts.now ?? ctx.now();
  const warnings: string[] = [];
  const external = opts.sections ?? (await collectExternalSections(ctx, warnings));
  const model = buildBoardPackModel(ctx, now, external);
  model.warnings.push(...warnings);
  const listed = [model.cover, ...model.sections];
  return {
    now,
    model,
    sectionCount: listed.length,
    sections: listed.map((s) => ({
      id: s.id,
      titleTr: s.titleTr,
      badgeTr: formatFreshnessTr(s.provenance, now),
    })),
    warnings: model.warnings,
  };
}

export async function buildBoardPackHtml(
  ctx: BaseContext,
  opts: BoardPackOptions = {}
): Promise<{ html: string; sectionCount: number; sections: BoardPackResult['sections']; warnings: string[] }> {
  const prepared = await prepareBoardPackModel(ctx, opts);
  const html = renderBoardPackHtml(prepared.model);
  return {
    html,
    sectionCount: prepared.sectionCount,
    sections: prepared.sections,
    warnings: prepared.warnings,
  };
}

export async function buildBoardPackPdf(
  ctx: BaseContext,
  opts: BoardPackOptions = {}
): Promise<{ pdf: Uint8Array; sectionCount: number; sections: BoardPackResult['sections']; warnings: string[] }> {
  const prepared = await prepareBoardPackModel(ctx, opts);
  const pdf = await renderBoardPackPdf(prepared.model, { fontLoader: opts.fontLoader });
  return {
    pdf,
    sectionCount: prepared.sectionCount,
    sections: prepared.sections,
    warnings: prepared.warnings,
  };
}

export async function buildBoardPackXlsx(
  ctx: BaseContext,
  opts: BoardPackOptions = {}
): Promise<{ xlsx: Uint8Array; sectionCount: number; sections: BoardPackResult['sections']; warnings: string[] }> {
  const prepared = await prepareBoardPackModel(ctx, opts);
  const xlsx = await renderBoardPackXlsx(prepared.model);
  return {
    xlsx,
    sectionCount: prepared.sectionCount,
    sections: prepared.sections,
    warnings: prepared.warnings,
  };
}

export async function buildBoardPack(
  ctx: BaseContext,
  opts: BoardPackOptions = {}
): Promise<BoardPackResult> {
  const prepared = await prepareBoardPackModel(ctx, opts);
  const [pdf, xlsx] = await Promise.all([
    renderBoardPackPdf(prepared.model, { fontLoader: opts.fontLoader }),
    renderBoardPackXlsx(prepared.model),
  ]);
  const html = renderBoardPackHtml(prepared.model);

  return {
    pdf,
    html,
    xlsx,
    sectionCount: prepared.sectionCount,
    sections: prepared.sections,
    warnings: prepared.warnings,
  };
}
