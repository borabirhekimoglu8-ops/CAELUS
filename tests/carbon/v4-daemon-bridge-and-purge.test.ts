import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  CAELUS_DAEMON_ORIGIN,
  fetchDaemonHealth,
} from '../../src/core/daemonBridgeClient';
import {
  addCompanyDocumentRecord,
  addCorporateDecisionRecord,
  listCorporateMemorySnapshot,
  listMeetingActionItems,
  persistMeetingActionItem,
} from '../../src/corporate/gbrainPgliteStore';
import { searchCheckedNotebookDocsOrama } from '../../src/core/deterministicQuadEngine';

describe('CARBON V4.0 — Single-Spine SQLite/Daemon Bridge, Zero-Bloat Purge & MCP Skills Registry', () => {
  const repoRoot = process.cwd();

  it('1. Zero-Bloat & Zero-Fake Purge Report verifies bloatCount === 0, zeroFakeCount === 0, and banned packages removed', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
    const allDeps = {
      ...(pkg.dependencies || {}),
      ...(pkg.devDependencies || {}),
    };
    expect(allDeps['@electric-sql/pglite']).toBeUndefined();
    expect(allDeps['kuzu-wasm']).toBeUndefined();
    expect(allDeps['@orama/orama']).toBeUndefined();

    const reportPath = path.join(repoRoot, 'purge_audit_report.json');
    expect(fs.existsSync(reportPath)).toBe(true);
    const report = JSON.parse(fs.readFileSync(reportPath, 'utf8'));
    expect(report.bloatCount).toBe(0);
    expect(report.zeroFakeCount).toBe(0);
    expect(report.findings).toEqual([]);
  });

  it('2. MCP Skills Registry & SQLite WAL+FTS5 Schema match V4.0 specification', () => {
    expect(CAELUS_DAEMON_ORIGIN).toBe('http://127.0.0.1:8787');

    const mcpReg = JSON.parse(
      fs.readFileSync(path.join(repoRoot, 'mcp', 'caelus_skills_registry.json'), 'utf8')
    );
    expect(mcpReg.registry_version).toBe('4.0.0');
    expect(mcpReg.airgap_default).toBe(true);
    expect(mcpReg.skills).toHaveLength(7);

    const sql = fs.readFileSync(
      path.join(repoRoot, 'db', 'migrations', '0001_caelus_world_init.sql'),
      'utf8'
    );
    expect(sql).toContain('PRAGMA journal_mode = WAL;');
    expect(sql).toContain('CREATE VIRTUAL TABLE IF NOT EXISTS global_fts USING fts5');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS provenance_records');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS entity_edges');
    expect(sql).toContain('CREATE TABLE IF NOT EXISTS inbox_artifacts');
  });

  it('3. Single-Spine Corporate Memory & Pure-TS BM25 Hybrid Search operate deterministically without PGLite or Orama', async () => {
    const snap = await listCorporateMemorySnapshot();
    expect(snap.decisions.length).toBeGreaterThanOrEqual(2);

    const afterDecision = await addCorporateDecisionRecord({
      decisionTitle: 'Bodrum – Kos Hızlı Katamaran Kapasite Artışı',
      corridorCode: 'TRBXN-GRKGS',
      citationSource: 'Yatırım Kurulu #2026-09',
      expectedAnnualEbitdaEur: 420000,
    });
    expect(afterDecision.some((d) => d.corridor_code === 'TRBXN-GRKGS')).toBe(true);

    const afterDoc = await addCompanyDocumentRecord({
      docTitle: 'ISM Emniyetli Yönetim Sertifikası',
      docType: 'Klas Belgesi',
      vesselImo: '8607933',
      validUntil: '2028-05-01',
    });
    expect(afterDoc.some((d) => d.doc_title.includes('ISM'))).toBe(true);

    await persistMeetingActionItem({
      id: 'act-v4-1',
      sourceChannel: 'VHF Ch 12',
      taskTitle: 'Rıhtım usturmaça kontrolü',
      portOrVessel: 'TRSEF',
      ownerRole: 'Güverte Zabiti',
      deadlineText: 'Bugün 18:00',
      priority: 'Yüksek',
    });
    const actions = await listMeetingActionItems();
    expect(actions.some((a) => a.id === 'act-v4-1')).toBe(true);

    // Pure-TS BM25 + 1-edit Levenshtein fuzzy search
    const hits = await searchCheckedNotebookDocsOrama(
      [
        {
          id: 'doc-1',
          title: 'SOLAS Yüksek Hızlı Tekne Sörvey Esasları',
          category: 'Klas & Bakım',
          sourceOrigin: 'IMO',
          content: 'Alüminyum katamaran su jeti keçe denetimi her 1500 saatte yapılır.',
        },
        {
          id: 'doc-2',
          title: 'Ege Biyometrik Hudut Geçişi',
          category: 'Mevzuat',
          sourceOrigin: 'AB',
          content: 'Kapıda vize ön manifestosu 48 saat önce iletilir.',
        },
      ],
      'katamaran sörvey',
      4
    );
    expect(hits.length).toBeGreaterThanOrEqual(1);
    expect(hits[0].id).toBe('doc-1');

    // Daemon health probe fails gracefully (null or OK) without throwing
    const health = await fetchDaemonHealth(150);
    if (health !== null) {
      expect(health.status).toBe('OK');
    }
  });
});
