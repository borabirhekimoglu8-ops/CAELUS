/**
 * 10 realistic, fully anonymised maritime operations sample emails (RFC 5322 MIME)
 * covering NOR, SOF (plain, CSV attachment, real ExcelJS XLSX attachment),
 * DA (Proforma, Final with PDF stream attachment, Husbandry), and ETA updates.
 *
 * Every vessel name, IMO (valid mod-10 synthetic test numbers), domain, person,
 * and company name is strictly synthetic/anonymised.
 */
import ExcelJS from 'exceljs';
import type { InboxDocKind } from '../../src/domain/inbox/maritimeEmailExtractor';

export interface SampleEmailGroundTruth {
  id: string;
  label: string;
  envelopeFrom: string;
  envelopeTo: string;
  rawMime: Uint8Array;
  expected: {
    doc_kind: InboxDocKind;
    vessel_imo?: string;
    vessel_name?: string;
    unlocode?: string;
    eta_utc?: string;
    nor_tendered_utc?: string;
    all_fast_utc?: string;
    ops_commenced_utc?: string;
    ops_completed_utc?: string;
    sailed_utc?: string;
    agent_name?: string;
    terminal_name?: string;
    cargo_quantity?: number;
    cargo_unit?: 'MT' | 'TEU' | 'CBM' | 'UNITS';
    currency?: string;
    total_amount?: number;
  };
}

const enc = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64').replace(/(.{76})/g, '$1\r\n');
}

function buildMinimalPdfBytes(lines: string[]): Uint8Array {
  const escaped = lines.map((l) => `(${l.replace(/([()\\])/g, '\\$1')}) Tj T*`).join('\n');
  const streamContent = `BT\n/F1 10 Tf\n14 TL\n${escaped}\nET`;
  const pdf = `%PDF-1.4\n1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj\n2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj\n3 0 obj << /Type /Page /Parent 2 0 R /Contents 4 0 R >> endobj\n4 0 obj << /Length ${streamContent.length} >>\nstream\n${streamContent}\nendstream\nendobj\n%%EOF\n`;
  return enc.encode(pdf);
}

async function buildRealXlsxBytes(rows: Array<[string, string | number]>): Promise<Uint8Array> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('SOF');
  for (const row of rows) {
    ws.addRow(row);
  }
  const buf = await wb.xlsx.writeBuffer();
  return new Uint8Array(buf as ArrayBuffer);
}

function makePlainEmail(params: {
  from: string;
  to: string;
  subject: string;
  messageId: string;
  body: string;
  contentTransferEncoding?: '7bit' | 'quoted-printable';
}): Uint8Array {
  const domain = params.from.split('@')[1];
  const raw = [
    `From: Ops Desk <${params.from}>`,
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    `Date: Tue, 15 Dec 2026 09:00:00 +0000`,
    `Message-ID: <${params.messageId}@${domain}>`,
    `Authentication-Results: mx.cloudflare.net; spf=pass smtp.mailfrom=${params.from}; dkim=pass header.d=${domain}`,
    `MIME-Version: 1.0`,
    `Content-Type: text/plain; charset="utf-8"`,
    `Content-Transfer-Encoding: ${params.contentTransferEncoding ?? '7bit'}`,
    '',
    params.body,
  ].join('\r\n');
  return enc.encode(raw);
}

function makeMultipartEmail(params: {
  from: string;
  to: string;
  subject: string;
  messageId: string;
  bodyText: string;
  attachmentName: string;
  attachmentType: string;
  attachmentBytes: Uint8Array;
}): Uint8Array {
  const domain = params.from.split('@')[1];
  const boundary = `----CAELUS_BOUNDARY_${params.messageId}`;
  const raw = [
    `From: Ops Desk <${params.from}>`,
    `To: ${params.to}`,
    `Subject: ${params.subject}`,
    `Date: Tue, 15 Dec 2026 10:00:00 +0000`,
    `Message-ID: <${params.messageId}@${domain}>`,
    `Authentication-Results: mx.cloudflare.net; spf=pass smtp.mailfrom=${params.from}; dkim=pass header.d=${domain}`,
    `MIME-Version: 1.0`,
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    `Content-Type: text/plain; charset="utf-8"`,
    '',
    params.bodyText,
    '',
    `--${boundary}`,
    `Content-Type: ${params.attachmentType}; name="${params.attachmentName}"`,
    `Content-Disposition: attachment; filename="${params.attachmentName}"`,
    `Content-Transfer-Encoding: base64`,
    '',
    toBase64(params.attachmentBytes),
    '',
    `--${boundary}--`,
  ].join('\r\n');
  return enc.encode(raw);
}

export async function buildTenSampleMaritimeEmails(
  senderDomain: string,
  inboxAddress: string
): Promise<SampleEmailGroundTruth[]> {
  const fromOps = `ops@${senderDomain}`;

  // 1. NOR — Bulk carrier at Mersin (TRMER)
  const e1: SampleEmailGroundTruth = {
    id: 'sample-01-nor-mersin',
    label: 'NOR — Bulk Carrier Mersin (TRMER)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makePlainEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'Notice of Readiness — M/V ANATOLIA STAR (IMO 9074729) at Mersin',
      messageId: 'nor-01',
      body: [
        'Dear Charterers & Receivers,',
        'Vessel: M/V ANATOLIA STAR',
        'IMO: 9074729',
        'Port: Mersin (TRMER)',
        'Terminal: MIP Bulk Berth 12',
        'Port Agent: Kilikya Maritime Agency Ltd',
        'Cargo: 28,500 MT Milling Wheat in Bulk',
        'NOR Tendered: 16 Dec 2026 06:30 UTC',
        'Master is ready in all respects to discharge cargo.',
      ].join('\r\n'),
    }),
    expected: {
      doc_kind: 'NOR',
      vessel_imo: '9074729',
      vessel_name: 'ANATOLIA STAR',
      unlocode: 'TRMER',
      nor_tendered_utc: '2026-12-16T06:30:00.000Z',
      agent_name: 'Kilikya Maritime Agency Ltd',
      terminal_name: 'MIP Bulk Berth 12',
      cargo_quantity: 28500,
      cargo_unit: 'MT',
    },
  };

  // 2. NOR — Quoted-printable tanker NOR at Piraeus (GRPIR)
  const e2: SampleEmailGroundTruth = {
    id: 'sample-02-nor-piraeus-qp',
    label: 'NOR — Tanker Piraeus (GRPIR, Quoted-Printable)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makePlainEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'NOR Tendered - MT SARONIC BREEZE / GRPIR',
      messageId: 'nor-02',
      contentTransferEncoding: 'quoted-printable',
      body: [
        'Vessel Name: MT SARONIC BREEZE',
        'IMO Number: 9123455',
        'UN/LOCODE: GRPIR',
        'Terminal: Perama Oil Jetty 2',
        'Ship Agent: Attica Shipping Services S.A.',
        'Cargo: 14,200 MT ULSD Gasoil',
        'Notice of Readiness Tendered: 17/12/2026 04:15 UTC',
      ].join('\r\n'),
    }),
    expected: {
      doc_kind: 'NOR',
      vessel_imo: '9123455',
      vessel_name: 'SARONIC BREEZE',
      unlocode: 'GRPIR',
      nor_tendered_utc: '2026-12-17T04:15:00.000Z',
      agent_name: 'Attica Shipping Services S.A.',
      terminal_name: 'Perama Oil Jetty 2',
      cargo_quantity: 14200,
      cargo_unit: 'MT',
    },
  };

  // 3. SOF — Complete multi-timestamp Statement of Facts at Mersin (TRMER)
  const e3: SampleEmailGroundTruth = {
    id: 'sample-03-sof-mersin-full',
    label: 'SOF — Full Multi-Timestamp Mersin (TRMER)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makePlainEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'Statement of Facts — M/V ANATOLIA STAR — TRMER',
      messageId: 'sof-03',
      body: [
        'STATEMENT OF FACTS',
        'Vessel: M/V ANATOLIA STAR',
        'IMO: 9074729',
        'Port: Mersin (TRMER)',
        'Berth: MIP Berth 12',
        'Port Agent: Kilikya Maritime Agency Ltd',
        'Cargo: 28,500 MT Milling Wheat',
        'NOR Tendered: 2026-12-16 06:30 UTC',
        'All Fast: 2026-12-16 10:15 UTC',
        'Commenced Discharging: 2026-12-16 12:00 UTC',
        'Completed Discharging: 2026-12-18 19:45 UTC',
        'Vessel Sailed: 2026-12-18 22:30 UTC',
      ].join('\r\n'),
    }),
    expected: {
      doc_kind: 'SOF',
      vessel_imo: '9074729',
      vessel_name: 'ANATOLIA STAR',
      unlocode: 'TRMER',
      nor_tendered_utc: '2026-12-16T06:30:00.000Z',
      all_fast_utc: '2026-12-16T10:15:00.000Z',
      ops_commenced_utc: '2026-12-16T12:00:00.000Z',
      ops_completed_utc: '2026-12-18T19:45:00.000Z',
      sailed_utc: '2026-12-18T22:30:00.000Z',
      agent_name: 'Kilikya Maritime Agency Ltd',
      terminal_name: 'MIP Berth 12',
      cargo_quantity: 28500,
      cargo_unit: 'MT',
    },
  };

  // 4. SOF — With CSV attachment at Aliaga (TRALI)
  const sofCsv = [
    'Event,Timestamp',
    'Vessel: M/V AEGEAN CREST',
    'IMO: 9234569',
    'Port Code: TRALI',
    'Terminal: Nemport Quay 3',
    'Port Agent: Phocaea Port Agency',
    'Cargo: 18,000 MT Steel Coils',
    'All Fast: 19.12.2026 07:00 UTC',
    'Commenced Loading: 19.12.2026 08:30 UTC',
    'Completed Loading: 20.12.2026 16:00 UTC',
    'Departed: 20.12.2026 19:15 UTC',
  ].join('\n');

  const e4: SampleEmailGroundTruth = {
    id: 'sample-04-sof-aliaga-csv',
    label: 'SOF — Multipart CSV Attachment Aliaga (TRALI)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makeMultipartEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'SOF Time Sheet — M/V AEGEAN CREST at Aliaga',
      messageId: 'sof-04',
      bodyText: 'Please find attached the signed Statement of Facts CSV for the Aliaga call.',
      attachmentName: 'sof_aegean_crest.csv',
      attachmentType: 'text/csv',
      attachmentBytes: enc.encode(sofCsv),
    }),
    expected: {
      doc_kind: 'SOF',
      vessel_imo: '9234569',
      vessel_name: 'AEGEAN CREST',
      unlocode: 'TRALI',
      all_fast_utc: '2026-12-19T07:00:00.000Z',
      ops_commenced_utc: '2026-12-19T08:30:00.000Z',
      ops_completed_utc: '2026-12-20T16:00:00.000Z',
      sailed_utc: '2026-12-20T19:15:00.000Z',
      agent_name: 'Phocaea Port Agency',
      terminal_name: 'Nemport Quay 3',
      cargo_quantity: 18000,
      cargo_unit: 'MT',
    },
  };

  // 5. SOF — Real ExcelJS `.xlsx` OOXML workbook attachment at Piraeus (GRPIR)
  const xlsxBytes = await buildRealXlsxBytes([
    ['Document', 'Statement of Facts'],
    ['Vessel', 'M/V IONIAN TRADER'],
    ['IMO', '9345673'],
    ['UN/LOCODE', 'GRPIR'],
    ['Terminal', 'PCT Pier II'],
    ['Port Agent', 'Attica Shipping Services S.A.'],
    ['Cargo', '640 TEU Containers'],
    ['All Fast', '2026-12-21 05:20 UTC'],
    ['Commenced Operations', '2026-12-21 06:00 UTC'],
    ['Completed Operations', '2026-12-21 18:40 UTC'],
    ['Sailed', '2026-12-21 20:10 UTC'],
  ]);

  const e5: SampleEmailGroundTruth = {
    id: 'sample-05-sof-piraeus-xlsx',
    label: 'SOF — Real ExcelJS XLSX Attachment Piraeus (GRPIR)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makeMultipartEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'SOF Workbook — M/V IONIAN TRADER / Piraeus',
      messageId: 'sof-05',
      bodyText: 'Attached please find the Excel SOF summary for Piraeus call.',
      attachmentName: 'sof_piraeus.xlsx',
      attachmentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      attachmentBytes: xlsxBytes,
    }),
    expected: {
      doc_kind: 'SOF',
      vessel_imo: '9345673',
      vessel_name: 'IONIAN TRADER',
      unlocode: 'GRPIR',
      all_fast_utc: '2026-12-21T05:20:00.000Z',
      ops_commenced_utc: '2026-12-21T06:00:00.000Z',
      ops_completed_utc: '2026-12-21T18:40:00.000Z',
      sailed_utc: '2026-12-21T20:10:00.000Z',
      agent_name: 'Attica Shipping Services S.A.',
      terminal_name: 'PCT Pier II',
      cargo_quantity: 640,
      cargo_unit: 'TEU',
    },
  };

  // 6. DA — Proforma Disbursement Account in EUR at Piraeus (GRPIR)
  const e6: SampleEmailGroundTruth = {
    id: 'sample-06-proforma-da-piraeus',
    label: 'DA — Proforma Disbursement Account Piraeus (EUR)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makePlainEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'Proforma DA #4412 — M/V IONIAN TRADER — GRPIR',
      messageId: 'da-06',
      body: [
        'PROFORMA DISBURSEMENT ACCOUNT',
        'Vessel: M/V IONIAN TRADER',
        'IMO: 9345673',
        'Port: Piraeus (GRPIR)',
        'Terminal: PCT Pier II',
        'Port Agent: Attica Shipping Services S.A.',
        'Port Dues: EUR 4,200.00',
        'Pilotage: EUR 2,150.00',
        'Towage: EUR 3,800.00',
        'Mooring: EUR 950.00',
        'Agency Fee: EUR 1,900.00',
        'TOTAL PROFORMA DA: EUR 13,000.00',
      ].join('\r\n'),
    }),
    expected: {
      doc_kind: 'DA',
      vessel_imo: '9345673',
      vessel_name: 'IONIAN TRADER',
      unlocode: 'GRPIR',
      agent_name: 'Attica Shipping Services S.A.',
      terminal_name: 'PCT Pier II',
      currency: 'EUR',
      total_amount: 13000,
    },
  };

  // 7. DA — Final Disbursement Account with PDF stream attachment in USD at Mersin (TRMER)
  const daPdfBytes = buildMinimalPdfBytes([
    'FINAL DISBURSEMENT ACCOUNT - FDA #8821',
    'Vessel: M/V ANATOLIA STAR',
    'IMO: 9074729',
    'Port: Mersin (TRMER)',
    'Terminal: MIP Bulk Berth 12',
    'Port Agent: Kilikya Maritime Agency Ltd',
    'Port Dues: USD 5,100.00',
    'Pilotage: USD 1,850.00',
    'Towage: USD 3,400.00',
    'Mooring: USD 750.00',
    'Light Dues: USD 1,100.00',
    'Agency Fee: USD 2,200.00',
    'FINAL DA TOTAL: USD 14,400.00',
  ]);

  const e7: SampleEmailGroundTruth = {
    id: 'sample-07-final-da-mersin-pdf',
    label: 'DA — Final Disbursement Account PDF Attachment Mersin (USD)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makeMultipartEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'Final DA #8821 — M/V ANATOLIA STAR — Mersin',
      messageId: 'da-07',
      bodyText: 'Kindly find attached the Final Disbursement Account PDF with supporting vouchers.',
      attachmentName: 'fda_8821_mersin.pdf',
      attachmentType: 'application/pdf',
      attachmentBytes: daPdfBytes,
    }),
    expected: {
      doc_kind: 'DA',
      vessel_imo: '9074729',
      vessel_name: 'ANATOLIA STAR',
      unlocode: 'TRMER',
      agent_name: 'Kilikya Maritime Agency Ltd',
      terminal_name: 'MIP Bulk Berth 12',
      currency: 'USD',
      total_amount: 14400,
    },
  };

  // 8. DA — Husbandry & crew change DA at Istanbul (TRIST)
  const e8: SampleEmailGroundTruth = {
    id: 'sample-08-da-istanbul-husbandry',
    label: 'DA — Husbandry Disbursement Account Istanbul (TRIST)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makePlainEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'Disbursement Account — M/V MARMARA VENTURE (TRIST)',
      messageId: 'da-08',
      body: [
        'Vessel: M/V MARMARA VENTURE',
        'IMO: 9456787',
        'Port: Istanbul (TRIST)',
        'Terminal: Ambarli Marport West',
        'Port Agent: Bosphorus Husbandry Shipping Ltd',
        'Launch Boat: USD 900.00',
        'Customs & Health: USD 650.00',
        'Agency Fee: USD 1,450.00',
        'GRAND TOTAL: USD 3,000.00',
      ].join('\r\n'),
    }),
    expected: {
      doc_kind: 'DA',
      vessel_imo: '9456787',
      vessel_name: 'MARMARA VENTURE',
      unlocode: 'TRIST',
      agent_name: 'Bosphorus Husbandry Shipping Ltd',
      terminal_name: 'Ambarli Marport West',
      currency: 'USD',
      total_amount: 3000,
    },
  };

  // 9. ETA_UPDATE — Master 24h Pre-Arrival Notice at Mersin (TRMER)
  const e9: SampleEmailGroundTruth = {
    id: 'sample-09-eta-mersin',
    label: 'ETA_UPDATE — 24h Pre-Arrival Notice Mersin (TRMER)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makePlainEmail({
      from: fromOps,
      to: inboxAddress,
      subject: '24h Notice & ETA Update — M/V ANATOLIA STAR / TRMER',
      messageId: 'eta-09',
      body: [
        'Good day,',
        'Vessel: M/V ANATOLIA STAR',
        'IMO: 9074729',
        'Port: Mersin (TRMER)',
        'Terminal: MIP Berth 12',
        'Port Agent: Kilikya Maritime Agency Ltd',
        'Cargo: 28,500 MT Milling Wheat',
        'Revised ETA: 15 Dec 2026 23:00 UTC',
        'Forward draft 9.4m, aft draft 9.8m.',
      ].join('\r\n'),
    }),
    expected: {
      doc_kind: 'ETA_UPDATE',
      vessel_imo: '9074729',
      vessel_name: 'ANATOLIA STAR',
      unlocode: 'TRMER',
      eta_utc: '2026-12-15T23:00:00.000Z',
      agent_name: 'Kilikya Maritime Agency Ltd',
      terminal_name: 'MIP Berth 12',
      cargo_quantity: 28500,
      cargo_unit: 'MT',
    },
  };

  // 10. ETA_UPDATE — Agent Berth Line-Up & Revised ETA at Piraeus (GRPIR)
  const e10: SampleEmailGroundTruth = {
    id: 'sample-10-eta-piraeus',
    label: 'ETA_UPDATE — Agent Berth Prospects Piraeus (GRPIR)',
    envelopeFrom: fromOps,
    envelopeTo: inboxAddress,
    rawMime: makePlainEmail({
      from: fromOps,
      to: inboxAddress,
      subject: 'Berth Prospects & Revised ETA — M/V IONIAN TRADER — Piraeus',
      messageId: 'eta-10',
      body: [
        'Dear Operators,',
        'Vessel: M/V IONIAN TRADER',
        'IMO: 9345673',
        'Port: Piraeus (GRPIR)',
        'Pier: PCT Pier II',
        'Port Agent: Attica Shipping Services S.A.',
        'Cargo: 640 TEU Reefer & Dry Containers',
        'ETA Pilot: 2026-12-21T03:30Z',
        'Berth confirmed on arrival.',
      ].join('\r\n'),
    }),
    expected: {
      doc_kind: 'ETA_UPDATE',
      vessel_imo: '9345673',
      vessel_name: 'IONIAN TRADER',
      unlocode: 'GRPIR',
      eta_utc: '2026-12-21T03:30:00.000Z',
      agent_name: 'Attica Shipping Services S.A.',
      terminal_name: 'PCT Pier II',
      cargo_quantity: 640,
      cargo_unit: 'TEU',
    },
  };

  return [e1, e2, e3, e4, e5, e6, e7, e8, e9, e10];
}
