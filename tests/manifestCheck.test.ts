import { describe, expect, it } from 'vitest';
import {
  MAX_MANIFEST_ROWS,
  SAMPLE_MANIFEST_CSV,
  checkManifest,
  maskDocNo,
  parseDate,
  parseManifestCsv,
} from '../src/intake/manifestCheck';

const SAILING = new Date(Date.UTC(2026, 11, 13));

describe('passenger list check', () => {
  it('reads the sample list and finds every planted problem', () => {
    const parsed = parseManifestCsv(SAMPLE_MANIFEST_CSV);
    expect(parsed.missingColumns).toEqual([]);
    expect(parsed.rows).toHaveLength(8);
    const s = checkManifest(parsed.rows, SAILING);
    const kinds = (line: number) => s.issues.filter((i) => i.line === line).map((i) => i.kind).sort();
    expect(kinds(2)).toEqual([]);
    expect(kinds(3)).toEqual(['expires_soon']);
    expect(kinds(4)).toEqual(['expired']);
    expect(kinds(5)).toEqual(['bad_date']);
    expect(kinds(7)).toEqual(['missing_name']);
    expect(kinds(8)).toEqual(['duplicate_doc']);
    expect(kinds(9)).toEqual(['missing_doc']);
    expect(s.withIssues).toBe(6);
    expect(s.byNationality.map((n) => `${n.code}${n.count}`)).toEqual(['FR2', 'GB2', 'TR2', 'DE1', 'NL1']);
  });

  it('accepts comma lists with English headers and quoted names', () => {
    const csv = 'Name,Nationality,Passport No,Expiry\n"Doe, Jane",gr,AB 123 456,15.06.2030\n';
    const parsed = parseManifestCsv(csv);
    expect(parsed.rows[0]).toMatchObject({ fullName: 'Doe, Jane', nationality: 'GR', docNo: 'AB123456', docExpiry: '15.06.2030' });
    expect(checkManifest(parsed.rows, SAILING).issues).toEqual([]);
  });

  it('reports missing name or document columns', () => {
    expect(parseManifestCsv('Uyruk;Geçerlilik\nTR;2030-01-01').missingColumns).toEqual(['fullName', 'docNo']);
    expect(parseManifestCsv('').rows).toEqual([]);
  });

  it('caps very long lists', () => {
    const body = Array.from({ length: MAX_MANIFEST_ROWS + 5 }, (_, i) => `P${i};X${i}`).join('\n');
    expect(parseManifestCsv(`Ad Soyad;Belge No\n${body}`).rows).toHaveLength(MAX_MANIFEST_ROWS);
  });

  it('parses only real calendar dates', () => {
    expect(parseDate('2026-02-29')).toBeNull();
    expect(parseDate('29.02.2028')?.toISOString().slice(0, 10)).toBe('2028-02-29');
    expect(parseDate('2028/02/29')).toBeNull();
  });

  it('shows only the last three characters of a document number', () => {
    expect(maskDocNo('U00000011')).toBe('••••••011');
    expect(maskDocNo('AB1')).toBe('•••AB1');
    expect(maskDocNo('')).toBe('');
  });
});
