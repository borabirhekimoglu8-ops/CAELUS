/**
 * Limit devri: Gemini'yi (Antigravity CLI, `agy`) bir iş için kendi çalışma ağacında çalıştırır.
 *
 * Gemini yalnız o klasördeki dosyaları düzenler. Komut, ağ ve MCP kapalıdır; commit, push ve
 * taslak PR'ı bu dosya yapar. Birleştirme hiçbir koşulda yapılmaz.
 */
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  EN_COK_DENEME,
  GEMINI_AYARLARI,
  YANIT_SEMASI,
  al,
  birak,
  geminiIcinSec,
  gizliBul,
  isBul,
  istemYaz,
  limitDoluMu,
  sinirIhlalleri,
} from './cekirdek.mjs';
import { degistir, git, oku, sonCommitZamani, uzakGetir, yerelKlasor, yerelOku } from './depo.mjs';

const YOKLAMA_MS = 10 * 60_000;
/** İki tur (iş ve düzeltme) sahiplik süresini aşmasın diye tur başına en çok bu kadar. */
const EN_UZUN_TUR_DK = 75;

/** Anahtar taşıyabilecek ortam değişkenleri Gemini'ye geçmez. */
export function temizOrtam(ortam = process.env) {
  return Object.fromEntries(Object.entries(ortam).filter(([ad]) => !/TOKEN|SECRET|PASSW|CREDENTIAL|API_?KEY|ACCESS_KEY|PRIVATE/i.test(ad)));
}

export function agyKomutu(ayar) {
  const k = ayar?.agy;
  return Array.isArray(k) && k.length ? k : ['agy'];
}

/** Kurulum ve giriş kullanıcınındır; burada yalnız bakılır. */
export function agyHazirMi(ayar) {
  const [prog, ...on] = agyKomutu(ayar);
  const calistir = (args) => spawnSync(prog, [...on, ...args], { encoding: 'utf8', timeout: 60_000, windowsHide: true, env: temizOrtam() });
  const surum = calistir(['--version']);
  if (surum.error || surum.status !== 0) return { hazir: false, neden: 'Antigravity CLI (agy) bulunamadı. Kurman gerekiyor.' };
  if (calistir(['login', '--status']).status !== 0) return { hazir: false, neden: 'Antigravity CLI girişi yok. Bir kez "agy login" çalıştır.' };
  return { hazir: true, surum: surum.stdout.trim() };
}

function kilitAl(kok) {
  const dosya = path.join(yerelKlasor(kok), 'gemini.kilit');
  for (let i = 0; i < 2; i += 1) {
    try {
      fs.writeFileSync(dosya, String(process.pid), { flag: 'wx' });
      return () => fs.rmSync(dosya, { force: true });
    } catch {
      const pid = Number(fs.readFileSync(dosya, 'utf8'));
      try {
        process.kill(pid, 0);
        return null;
      } catch (e) {
        if (e.code === 'EPERM') return null;
        fs.rmSync(dosya, { force: true });
      }
    }
  }
  return null;
}

/**
 * Çalışma ağacı için git. Gemini'nin yazabildiği klasördeki .git dosyasına güvenmez,
 * kanca ve fsmonitor çalıştırmaz.
 */
function agacGit(agac) {
  const sabit = [`--git-dir=${agac.gitDir}`, `--work-tree=${agac.klasor}`, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false'];
  return (args, secenek) => git(agac.klasor, [...sabit, ...args], secenek);
}

function agacHazirla(kok, is) {
  const anaKok = path.dirname(path.resolve(kok, git(kok, ['rev-parse', '--git-common-dir'])));
  const dal = `gemini/${is.id}`;
  const klasor = path.join(anaKok, '.worktrees', `devir-${is.id}`);
  // Önce Gemini'nin önceki denemesi, sonra Claude'un dalı, ikisi de yoksa ana dal.
  let taban = null;
  let bas = null;
  for (const ad of [dal, is.dal, 'main']) {
    bas = ad ? uzakGetir(kok, `refs/heads/${ad}`) : null;
    if (bas) {
      taban = ad;
      break;
    }
  }
  if (!bas) throw new Error('Uzak depoda ana dal bulunamadı.');
  if (fs.existsSync(klasor)) {
    // Önceki deneme yarıda kaldıysa aynı klasörden sürer; Gemini'nin yazabildiği .git dosyası önce doğrulanır.
    const isaret = /^gitdir: (.+)$/m.exec(fs.readFileSync(path.join(klasor, '.git'), 'utf8'))?.[1];
    const agaclar = path.join(anaKok, '.git', 'worktrees') + path.sep;
    const eskiDir = path.resolve(klasor, isaret ?? '');
    if (!isaret || !eskiDir.startsWith(agaclar)) throw new Error(`${klasor} güvenilir bir çalışma ağacı değil. İçine bakıp klasörü kaldır.`);
    const eski = agacGit({ klasor, gitDir: eskiDir });
    if (eski(['status', '--porcelain'])) {
      if (eski(['rev-parse', 'HEAD']) !== bas) throw new Error(`${klasor} içinde eski bir denemeden kalan değişiklik var. İçine bakıp klasörü kaldır.`);
      return { klasor, dal, gitDir: eskiDir, taban, anaKok };
    }
    git(kok, ['worktree', 'remove', '--force', klasor]);
  }
  git(kok, ['worktree', 'add', '--quiet', '--force', '-B', dal, klasor, bas]);
  const gitDir = path.resolve(klasor, git(klasor, ['rev-parse', '--git-dir']));
  return { klasor, dal, gitDir, taban, anaKok };
}

function agyCalistir(ayar, agac, istem, konusma, dur) {
  const gecici = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-devir-'));
  const ayarDosyasi = path.join(gecici, 'ayar.json');
  const semaDosyasi = path.join(gecici, 'sema.json');
  fs.writeFileSync(ayarDosyasi, JSON.stringify(GEMINI_AYARLARI));
  fs.writeFileSync(semaDosyasi, JSON.stringify(YANIT_SEMASI));
  const dakika = Math.min(Math.max(Number(ayar.sureDk) || 45, 5), EN_UZUN_TUR_DK);
  const [prog, ...on] = agyKomutu(ayar);
  const args = [
    ...on,
    '-p', istem,
    '--mode', 'accept-edits',
    '--settings', ayarDosyasi,
    '--output-format', 'json',
    '--json-schema', semaDosyasi,
    '--print-timeout', `${dakika}m`,
    ...(ayar.model ? ['--model', ayar.model] : []),
    ...(konusma ? ['--conversation', konusma] : []),
  ];
  return new Promise((bitir) => {
    let cikti = '';
    let hata = '';
    const c = spawn(prog, args, { cwd: agac.klasor, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: temizOrtam() });
    const sinir = setTimeout(() => c.kill(), (dakika + 2) * 60_000);
    dur.durdur = () => c.kill();
    c.stdout.on('data', (d) => { cikti += d; });
    c.stderr.on('data', (d) => { hata += d; });
    const son = (sonuc) => {
      clearTimeout(sinir);
      fs.rmSync(gecici, { recursive: true, force: true });
      bitir(sonuc);
    };
    c.on('error', (e) => son({ tamam: false, neden: `agy başlatılamadı: ${e.message}` }));
    c.on('close', (kod) => {
      let z = null;
      try {
        z = JSON.parse(cikti);
      } catch { /* aşağıda ele alınır */ }
      if (kod !== 0 || !z || z.status !== 'SUCCESS') {
        const metin = String(z?.error ?? hata ?? '').trim().slice(-300) || `çıkış kodu ${kod}`;
        son({ tamam: false, neden: gizliBul(metin).length ? 'agy hata verdi (ayrıntı gizli bilgi içerdiği için yazılmadı)' : `agy: ${metin}` });
        return;
      }
      let yanit = z.structured_output;
      if (!yanit) {
        try {
          yanit = JSON.parse(z.response);
        } catch {
          yanit = { ozet: String(z.response ?? ''), kalan: 'Gemini beklenen biçimde yanıt vermedi; değişikliği baştan incele.', bitti: false };
        }
      }
      son({ tamam: true, yanit, konusma: z.conversation_id ?? null });
    });
  });
}

function degisenler(g) {
  g(['add', '--all', '--', '.']);
  const satirlar = g(['diff', '--cached', '--raw', '--no-renames', '-z']).split('\0').filter(Boolean);
  const sonuc = [];
  for (let i = 0; i + 1 < satirlar.length; i += 2) {
    const [, yeniKip, , , tur] = satirlar[i].split(' ');
    sonuc.push({ yol: satirlar[i + 1], tur, baglanti: yeniKip === '120000' || yeniKip === '160000' });
  }
  return sonuc;
}

/** Yalnız tsc: depodaki kodu çalıştırmadan denetler. Testler GitHub'da koşar. */
function tipDenetimi(agac) {
  const tsc = path.join(agac.anaKok, 'node_modules', 'typescript', 'bin', 'tsc');
  if (!fs.existsSync(tsc) || !fs.existsSync(path.join(agac.klasor, 'tsconfig.json'))) return { durum: 'atlandı', cikti: '' };
  const r = spawnSync(process.execPath, [tsc, '--noEmit', '-p', agac.klasor], { encoding: 'utf8', timeout: 10 * 60_000, windowsHide: true, env: temizOrtam() });
  return { durum: r.status === 0 ? 'geçti' : 'kaldı', cikti: `${r.stdout ?? ''}${r.stderr ?? ''}`.slice(0, 6000) };
}

function prAc(kok, agac, is, yanit, tip) {
  const govde = [
    `**Before:** \`${is.id}\` yarımdı; Claude'un limiti dolduğu için Gemini'ye devredildi.`,
    '',
    `**After:** ${yanit.ozet || '(özet yok)'}`,
    '',
    `Kalan: ${yanit.kalan || 'yok'}`,
    '',
    '### Kabul ölçütleri (inceleyen işaretler)',
    ...is.not.kabul.map((x) => `- [ ] ${x}`),
    '',
    `Tip denetimi: ${tip.durum}. Yazan: Gemini (Antigravity CLI), \`scripts/devir\` ile. Claude ya da depo sahibi incelemeden birleştirilmez.`,
  ].join('\n');
  const r = spawnSync('gh', ['pr', 'create', '--draft', '--base', 'main', '--head', agac.dal, '--title', `devir(${is.id}): ${is.baslik}`, '--body-file', '-'], {
    cwd: kok, input: govde, encoding: 'utf8', timeout: 120_000, windowsHide: true,
  });
  const no = r.status === 0 ? /\/pull\/(\d+)/.exec(r.stdout)?.[1] : null;
  return no ? Number(no) : null;
}

/** Tek bir işi baştan sona yürütür. */
async function isiYurut(kok, ayar, is, oturum, yaz) {
  const kimlik = { id: is.id, kim: 'gemini', oturum };
  const dur = { durdur: null, kaybedildi: false };
  const bizdeMi = () => {
    const x = oku(kok).durum.isler.find((y) => y.id === is.id);
    return x?.durum === 'calisiliyor' && x.sahip?.oturum === oturum;
  };
  const sayac = setInterval(() => {
    try {
      if (bizdeMi()) return;
    } catch {
      return; // ağ kesintisi: sahipliği göndermeden önce yeniden bakılır
    }
    dur.kaybedildi = true;
    dur.durdur?.();
  }, YOKLAMA_MS);
  const kapat = (sonuc, ek = {}) => degistir(kok, `${is.id} ${sonuc}`, (d) => birak(d, { ...kimlik, sonuc, ...ek }, Date.now()));
  const geriVer = (neden) => {
    const temiz = gizliBul(neden).length ? 'Ayrıntı gizli bilgi içeriyor; yerel çıktıya bak.' : neden.replace(/\S+@\S+/g, '(adres)').slice(0, 480);
    degistir(kok, `${is.id} geri`, (d) => {
      const k = isBul(d, is.id);
      k.deneme += 1;
      return birak(d, { ...kimlik, sonuc: k.deneme >= EN_COK_DENEME ? 'engelli' : 'devir', neden: temiz }, Date.now());
    });
    return { sonuc: 'olmadı', neden: temiz };
  };
  try {
    const agac = agacHazirla(kok, is);
    const g = agacGit(agac);
    yaz(`Gemini "${is.baslik}" üzerinde çalışıyor (${agac.taban} dalından).`);
    let r = await agyCalistir(ayar, agac, istemYaz(is), null, dur);
    if (dur.kaybedildi) return { sonuc: 'bırakıldı', neden: 'İşi başkası aldı; hiçbir şey gönderilmedi.' };
    if (!r.tamam) return geriVer(r.neden);

    const denetle = () => {
      const liste = degisenler(g);
      const ihlal = sinirIhlalleri(liste);
      const eklenen = g(['diff', '--cached', '--no-ext-diff', '--no-textconv', '--unified=0']).split('\n').filter((x) => x.startsWith('+')).join('\n');
      for (const ad of gizliBul(eklenen)) ihlal.push(`değişiklikte gizli bilgi: ${ad}`);
      return { liste, ihlal };
    };
    const durdur = (ihlal) => {
      kapat('engelli', { neden: `Sınır aşıldı, gönderilmedi: ${ihlal.slice(0, 4).join('; ')}`.slice(0, 480) });
      return { sonuc: 'engelli', neden: ihlal.join('; '), klasor: agac.klasor };
    };
    let { liste, ihlal } = denetle();
    if (ihlal.length) return durdur(ihlal);
    if (!liste.length) return geriVer(`Gemini dosya değiştirmedi. ${r.yanit.ozet}`.slice(0, 400));

    let tip = tipDenetimi(agac);
    if (tip.durum === 'kaldı' && r.konusma) {
      const duzeltme = await agyCalistir(ayar, agac, `Tip denetimi kaldı. Yalnız bu hataları düzelt, sınırlar aynı:\n\n${tip.cikti}`, r.konusma, dur);
      if (dur.kaybedildi) return { sonuc: 'bırakıldı', neden: 'İşi başkası aldı; hiçbir şey gönderilmedi.' };
      if (duzeltme.tamam) r = duzeltme;
      ({ liste, ihlal } = denetle());
      if (ihlal.length) return durdur(ihlal);
      if (!liste.length) return geriVer('Düzeltme turundan sonra değişiklik kalmadı.');
      tip = tipDenetimi(agac);
    }

    // Göndermeden hemen önce iş hâlâ bizde mi?
    if (!bizdeMi()) return { sonuc: 'bırakıldı', neden: 'İşi başkası aldı; hiçbir şey gönderilmedi.' };
    g(['commit', '--quiet', '--no-verify', '-m', `devir(${is.id}): ${is.baslik}\n\nYazan: Gemini (Antigravity CLI). İnceleme bekliyor.`]);
    g(['push', '--quiet', '--no-verify', 'origin', `HEAD:refs/heads/${agac.dal}`]);
    const ozet = gizliBul(`${r.yanit.ozet ?? ''}\n${r.yanit.kalan ?? ''}`).length ? { ozet: '(özet gizlendi)', kalan: '' } : r.yanit;
    const temizle = (x) => String(x ?? '').replace(/\S+@\S+/g, '(adres)').slice(0, 1500);
    const temizOzet = { ozet: temizle(ozet.ozet), kalan: temizle(ozet.kalan) };
    const pr = ayar.pr === false ? null : prAc(kok, agac, is, temizOzet, tip);
    kapat('pr', {
      pr,
      dal: agac.dal,
      not: {
        yapildi: `${is.not.yapildi}\n\nGemini: ${temizOzet.ozet}`.trim().slice(-4000),
        kalan: temizOzet.kalan || 'İncele, denetimler yeşilse birleştir.',
        uyari: `Tip denetimi: ${tip.durum}. Gemini "bitti" dedi mi: ${r.yanit.bitti ? 'evet' : 'hayır'}.`,
      },
    });
    git(kok, ['worktree', 'remove', '--force', agac.klasor], { izinli: true });
    return { sonuc: 'pr', pr, dal: agac.dal, tip: tip.durum };
  } catch (e) {
    if (e.kod === 3) return { sonuc: 'bırakıldı', neden: 'İşi başkası aldı; hiçbir şey gönderilmedi.' };
    try {
      return geriVer(e.message);
    } catch {
      return { sonuc: 'olmadı', neden: e.message };
    }
  } finally {
    clearInterval(sayac);
  }
}

/**
 * Sıradaki uygun işleri Gemini'ye yaptırır. `id` verilirse yalnız onu.
 * @returns {Promise<object[]>}
 */
export async function geminiSur(kok, { id = null, enCok = 1, yaz = console.log } = {}) {
  const ayar = yerelOku(kok, 'ayar.json', {});
  const birakKilit = kilitAl(kok);
  if (!birakKilit) {
    yaz('Gemini bu bilgisayarda zaten çalışıyor.');
    return [];
  }
  const sonuclar = [];
  try {
    for (let i = 0; i < enCok; i += 1) {
      const { durum } = oku(kok);
      const calisan = durum.isler.filter((x) => x.durum === 'calisiliyor' && x.sahip?.kim === 'claude');
      const sonCommitler = Object.fromEntries(calisan.map((x) => [x.id, sonCommitZamani(kok, x.dal)]));
      const is = id ? isBul(durum, id) : geminiIcinSec(durum, Date.now(), sonCommitler);
      if (!is) {
        yaz(limitDoluMu(durum, Date.now()) ? 'Claude limiti dolu görünüyor ama Gemini için hazır iş yok.' : 'Gemini için bekleyen iş yok.');
        break;
      }
      const hazir = agyHazirMi(ayar);
      if (!hazir.hazir) {
        yaz(hazir.neden);
        sonuclar.push({ id: is.id, sonuc: 'olmadı', neden: hazir.neden });
        break;
      }
      const oturum = `agy-${randomUUID().slice(0, 8)}`;
      let alinan;
      try {
        alinan = degistir(kok, `${is.id} gemini aldı`, (d) => al(d, { id: is.id, kim: 'gemini', oturum, sonCommitMs: sonCommitler[is.id] }, Date.now()));
      } catch (e) {
        if (e.kod !== 3 || id) throw e;
        continue;
      }
      const s = { id: is.id, ...(await isiYurut(kok, ayar, alinan, oturum, yaz)) };
      sonuclar.push(s);
      yaz(`${s.id}: ${s.sonuc}${s.pr ? ` (PR #${s.pr})` : ''}${s.neden ? ` — ${s.neden}` : ''}`);
      if (id || s.sonuc === 'olmadı') break;
    }
  } finally {
    birakKilit();
  }
  return sonuclar;
}
