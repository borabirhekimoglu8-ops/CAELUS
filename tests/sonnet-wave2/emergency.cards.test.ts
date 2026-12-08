import { describe, it, expect } from 'vitest';
import {
  EMERGENCY_CARDS,
  EMERGENCY_TABLE_RELIABILITY,
  cardEvidence,
  cardProgress,
  filterCards,
  normalizeTr,
} from '../../src/engines/emergency/cards';

const sopep = EMERGENCY_CARDS.find((c) => c.id === 'sopep')!;

describe('acil kart ilerlemesi', () => {
  it('0/5 → 3/5 → 5/5 ve yüzde', () => {
    const ids = sopep.steps.map((s) => s.id);
    expect(sopep.steps).toHaveLength(5);
    const p0 = cardProgress(sopep, []);
    expect([p0.done, p0.total, p0.pct, p0.complete]).toEqual([0, 5, 0, false]);
    expect(p0.nextStepId).toBe(ids[0]);
    const p3 = cardProgress(sopep, ids.slice(0, 3));
    expect([p3.done, p3.pct, p3.complete]).toEqual([3, 60, false]);
    expect(p3.nextStepId).toBe(ids[3]);
    const p5 = cardProgress(sopep, ids);
    expect([p5.done, p5.pct, p5.complete, p5.nextStepId]).toEqual([5, 100, true, null]);
  });

  it('bilinmeyen ve tekrarlı kimlikler sayılmaz', () => {
    const id = sopep.steps[0].id;
    const p = cardProgress(sopep, [id, id, 'yok', 'yangin-s1']);
    expect(p.done).toBe(1);
  });

  it('kanıt formülü ve sonucu ilerlemeyle aynı', () => {
    const ev = cardEvidence(sopep, sopep.steps.slice(0, 3).map((s) => s.id));
    expect(ev.formulaTr).toBe('Progress = completed ÷ total steps');
    expect(ev.resultValue).toBe('3/5 steps (60%)');
    expect(ev.basisTr).toContain('MARPOL');
  });
});

describe('acil kart süzme', () => {
  it('boş sorgu hepsini döndürür', () => {
    expect(filterCards(EMERGENCY_CARDS, '  ')).toHaveLength(EMERGENCY_CARDS.length);
  });
  it('Türkçe büyük/küçük harf ve aksan duyarsız', () => {
    const a = filterCards(EMERGENCY_CARDS, 'YANGIN').map((c) => c.id);
    const b = filterCards(EMERGENCY_CARDS, 'yangın').map((c) => c.id);
    const c = filterCards(EMERGENCY_CARDS, 'yangin').map((x) => x.id);
    expect(a).toContain('yangin');
    expect(a).toEqual(b);
    expect(b).toEqual(c);
    expect(filterCards(EMERGENCY_CARDS, 'ÇATIŞMA').map((x) => x.id)).toContain('catma');
    expect(filterCards(EMERGENCY_CARDS, 'catisma').map((x) => x.id)).toContain('catma');
    expect(normalizeTr('İSTANBUL ISPARTA')).toBe('istanbul isparta');
  });
  it('sözcükler birlikte eşleşmeli; eşleşme yoksa boş', () => {
    expect(filterCards(EMERGENCY_CARDS, 'lloyd scopic').map((c) => c.id)).toEqual(['lof']);
    expect(filterCards(EMERGENCY_CARDS, 'mayday').map((c) => c.id)).toContain('sar');
    expect(filterCards(EMERGENCY_CARDS, 'zzzz')).toEqual([]);
  });
});

describe('acil kart verisi', () => {
  it('her kart ≥5 adım, yasal dayanak, rol, kaynak ve kayıt notu içerir', () => {
    expect(EMERGENCY_CARDS.length).toBeGreaterThanOrEqual(6);
    const ids = new Set<string>();
    for (const c of EMERGENCY_CARDS) {
      expect(c.steps.length).toBeGreaterThanOrEqual(5);
      expect(c.legalBasis.length).toBeGreaterThanOrEqual(1);
      expect(c.callRoles.length).toBeGreaterThanOrEqual(2);
      expect(c.sourcesTr.length).toBeGreaterThanOrEqual(1);
      expect(c.logNoteTr.length).toBeGreaterThan(10);
      expect(ids.has(c.id)).toBe(false);
      ids.add(c.id);
      const stepIds = new Set(c.steps.map((s) => s.id));
      expect(stepIds.size).toBe(c.steps.length);
    }
    ['sopep', 'sar', 'yangin', 'catma', 'kirlilik', 'lof'].forEach((id) => expect(ids.has(id)).toBe(true));
  });

  it('telefon numarası ve e-posta deseni içermez', () => {
    const text = JSON.stringify(EMERGENCY_CARDS);
    expect(text).not.toMatch(/[\w.+-]+@[\w-]+\.[\w.]+/); // e-posta
    expect(text).not.toMatch(/\+\d/); // uluslararası önek
    expect(text).not.toMatch(/\d{3}[\s.-]?\d{3}[\s.-]?\d{2,}/); // telefon benzeri
    expect(text).not.toMatch(/\d{7,}/);
    expect(text).not.toMatch(/https?:\/\//);
  });

  it('LOF kartı temel kavramları içerir; SOPEP kartı Kural 37 dayanağı verir', () => {
    const lof = EMERGENCY_CARDS.find((c) => c.id === 'lof')!;
    const t = JSON.stringify(lof);
    expect(t).toContain('No Cure – No Pay');
    expect(t).toContain('SCOPIC');
    expect(t).toContain('LOF 2020');
    expect(t).toContain('as agent for the owners');
    expect(JSON.stringify(sopep.legalBasis)).toContain('Reg. 37');
    expect(EMERGENCY_TABLE_RELIABILITY).toBeLessThanOrEqual(85);
  });
});
