/**
 * Limit devri: ortak durum deposu.
 *
 * Durum, ana dalla geçmişi ortak olmayan "caelus-devir" dalında tek bir devir/durum.json olarak
 * durur: PR istemez, GitHub denetimlerini tetiklemez, her değişiklik bir commit olarak izlenir.
 * Dal olmayan bir referans daha sessiz olurdu, ama bulut görevleri yalnız dallara gönderebiliyor.
 * Yazma "karşılaştır ve yaz"dır: uzak referans okuduğumuzdan beri değiştiyse push reddedilir,
 * yeniden okunup kural yeniden uygulanır. Bu yüzden bir işi aynı anda iki kişi alamaz.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { SURUM, bosDurum, gizliBul } from './cekirdek.mjs';

export const REF = 'refs/heads/caelus-devir';
const DOSYA = 'devir/durum.json';
const KIMLIK = {
  GIT_AUTHOR_NAME: 'CAELUS devir',
  GIT_AUTHOR_EMAIL: 'devir@caelus.invalid',
  GIT_COMMITTER_NAME: 'CAELUS devir',
  GIT_COMMITTER_EMAIL: 'devir@caelus.invalid',
};

export function git(kok, args, { input, env, izinli = false } = {}) {
  const r = spawnSync('git', args, {
    cwd: kok,
    input,
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: 64 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never', ...env },
  });
  if (r.error) throw new Error(`git çalıştırılamadı: ${r.error.message}`);
  if (r.status !== 0 && !izinli) throw new Error(`git ${args[0]} başarısız: ${(r.stderr || r.stdout).trim().slice(0, 600)}`);
  return izinli ? { kod: r.status, cikti: r.stdout.trim(), hata: r.stderr.trim() } : r.stdout.trim();
}

export function depoKoku(klasor = process.cwd()) {
  return path.resolve(git(klasor, ['rev-parse', '--show-toplevel']));
}

/** Bu bilgisayara özel kayıtlar .git içinde durur; hiçbir zaman commit edilemez. */
export function yerelKlasor(kok) {
  const ortak = path.resolve(kok, git(kok, ['rev-parse', '--git-common-dir']));
  const klasor = path.join(ortak, 'caelus-devir');
  fs.mkdirSync(klasor, { recursive: true });
  return klasor;
}

export function yerelOku(kok, ad, yoksa = null) {
  try {
    return JSON.parse(fs.readFileSync(path.join(yerelKlasor(kok), ad), 'utf8'));
  } catch {
    return yoksa;
  }
}

export function yerelYaz(kok, ad, deger) {
  const hedef = path.join(yerelKlasor(kok), ad);
  fs.mkdirSync(path.dirname(hedef), { recursive: true });
  const gecici = `${hedef}.${process.pid}`;
  fs.writeFileSync(gecici, JSON.stringify(deger, null, 2));
  fs.renameSync(gecici, hedef);
}

/**
 * Uzak referansın commit'ini getirir; yoksa null. FETCH_HEAD ve origin/* izleme dallarına yazmaz,
 * çünkü aynı klasörde çalışan iki oturum bu dosyalar yüzünden birbirini düşürebiliyor.
 */
export function uzakGetir(kok, ref) {
  const sha = git(kok, ['ls-remote', 'origin', ref]).split(/\s+/)[0];
  if (!sha) return null;
  if (git(kok, ['cat-file', '-e', `${sha}^{commit}`], { izinli: true }).kod !== 0) {
    git(kok, ['fetch', '--quiet', '--no-tags', '--no-write-fetch-head', '--refmap=', 'origin', ref]);
  }
  return sha;
}

/** @returns {{durum: ReturnType<typeof bosDurum>, sha: string|null}} */
export function oku(kok) {
  const sha = uzakGetir(kok, REF);
  if (!sha) return { durum: bosDurum(), sha: null };
  const durum = JSON.parse(git(kok, ['show', `${sha}:${DOSYA}`]));
  if (durum.surum !== SURUM) throw new Error(`Devir kaydının sürümü ${durum.surum}; bu modül ${SURUM} bekliyor. Modülü güncelle.`);
  return { durum, sha };
}

/** Kuralı güncel duruma uygular ve yazar; araya başkası girerse yeniden dener. */
export function degistir(kok, mesaj, kural) {
  let sonHata = '';
  for (let i = 0; i < 6; i += 1) {
    const { durum, sha } = oku(kok);
    const sonuc = kural(durum);
    const metin = `${JSON.stringify(durum, null, 2)}\n`;
    const gizli = gizliBul(metin);
    if (gizli.length) throw new Error(`Kayda gizli bilgi yazılamaz: ${gizli.join(', ')}`);
    if (sha && metin.trim() === git(kok, ['show', `${sha}:${DOSYA}`])) return sonuc;
    const blob = git(kok, ['hash-object', '-w', '--stdin'], { input: metin });
    const klasor = git(kok, ['mktree'], { input: `100644 blob ${blob}\tdurum.json\n` });
    const agac = git(kok, ['mktree'], { input: `040000 tree ${klasor}\tdevir\n` });
    const commit = git(kok, ['commit-tree', agac, ...(sha ? ['-p', sha] : []), '-m', `devir: ${mesaj}`], { env: KIMLIK });
    const r = git(kok, ['push', '--quiet', '--no-verify', `--force-with-lease=${REF}:${sha ?? ''}`, 'origin', `${commit}:${REF}`], { izinli: true });
    if (r.kod === 0) return sonuc;
    sonHata = r.hata;
    if (!/stale info|rejected|fetch first|cannot lock ref|already exists/i.test(sonHata)) break;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 150 * (i + 1) + Math.random() * 200);
  }
  throw new Error(`Devir kaydı yazılamadı: ${sonHata.slice(0, 600)}`);
}

/** İşin dalındaki son commit zamanı (ms); dal yoksa 0. */
export function sonCommitZamani(kok, dal) {
  if (!dal) return 0;
  const sha = uzakGetir(kok, `refs/heads/${dal}`);
  return sha ? Number(git(kok, ['log', '-1', '--format=%ct', sha])) * 1000 : 0;
}
