#!/usr/bin/env node
/**
 * CAELUS limit devri: Claude'un limiti dolunca yarım işi Gemini'ye geçirir.
 * Anlatım: docs/devir.md · Kural: .claude/skills/limit-devri/SKILL.md
 */
import { parseArgs } from 'node:util';
import { DevirHatasi, al, birak, ekle, istemYaz, isBul, limitDoluMu, limitDurumu, limitYaz, nabiz, notTamMi } from './cekirdek.mjs';
import { degistir, depoKoku, oku, sonCommitZamani, yerelOku } from './depo.mjs';
import { agyHazirMi, geminiSur } from './gemini.mjs';
import { ayarOku, durumSatiri, kaldir, kur, limitDolduKancasi, uyariKancasi } from './kancalar.mjs';

const YARDIM = `Kullanım: node scripts/devir/devir.mjs <komut>

İş kaydı (Claude ve Gemini ortak):
  durum [--json]                    Kim hangi işte, ne bekliyor
  ekle <iş> --baslik "..." --kalan "..." --kabul "..." [--kabul "..."]
       [--yapildi "..."] [--dosya "..."] [--uyari "..."] [--defter yol#satır] [--dal ad] [--gemini-kapali]
  al <iş> [--kim claude|gemini] [--bulut] [--zorla]
  not <iş> [--yapildi --kalan --kabul --dosya --uyari --dal]   Notu tazeler, nabız sayılır
  birak <iş> [--sonuc devir|pr|engelli|bitti|sirada] [--pr no] [--neden "..."]
  limit --doldu [--sifirlanma ISO] | --acildi

Gemini:
  gemini [iş]                       Sıradaki işi (ya da verileni) şimdi yaptırır
  izle                              Bekleyen iş varsa en çok 3'ünü yaptırır (zamanlanmış görev bunu çağırır)
  istem <iş>                        Antigravity'ye elle yapıştırmak için metin

Bu bilgisayar:
  kur [--otomatik|--elle] [--izle] [--esik 85] [--model ad]
  kaldir
  kontrol                           Git, agy girişi, kancalar ve limit okunuyor mu
  tatbikat                          Sahte limit ve sahte Gemini ile dener; depoya ve kotana dokunmaz`;

const SECENEKLER = {
  json: { type: 'boolean' }, baslik: { type: 'string' }, yapildi: { type: 'string' }, kalan: { type: 'string' },
  kabul: { type: 'string', multiple: true }, dosya: { type: 'string', multiple: true }, uyari: { type: 'string' },
  defter: { type: 'string' }, dal: { type: 'string' }, 'gemini-kapali': { type: 'boolean' }, kim: { type: 'string' },
  oturum: { type: 'string' }, bulut: { type: 'boolean' }, zorla: { type: 'boolean' }, sonuc: { type: 'string' },
  pr: { type: 'string' }, neden: { type: 'string' }, doldu: { type: 'boolean' }, acildi: { type: 'boolean' },
  sifirlanma: { type: 'string' }, otomatik: { type: 'boolean' }, elle: { type: 'boolean' }, izle: { type: 'boolean' },
  esik: { type: 'string' }, model: { type: 'string' }, klasor: { type: 'string' }, yardim: { type: 'boolean', short: 'h' },
};

const yaz = (x) => process.stdout.write(`${x}\n`);

async function stdinJson() {
  let metin = '';
  for await (const parca of process.stdin) metin += parca;
  return metin.trim() ? JSON.parse(metin) : {};
}

function durumYaz(durum, simdi) {
  if (limitDoluMu(durum, simdi)) yaz(`Claude limiti dolu${durum.limit.sifirlanma ? `, sıfırlanma: ${durum.limit.sifirlanma}` : ''}`);
  if (!durum.isler.length) yaz('Kayıtlı iş yok.');
  for (const is of durum.isler) {
    const ek = [is.sahip && `${is.sahip.kim}, son hareket ${is.sahip.nabiz}`, is.pr && `PR #${is.pr}`, is.dal, is.neden, !is.geminiOlur && "Gemini'ye kapalı"].filter(Boolean);
    yaz(`${is.durum.padEnd(11)} ${is.id}: ${is.baslik}${ek.length ? ` (${ek.join(' · ')})` : ''}`);
  }
}

async function kanca(kok, alt, simdi) {
  const girdi = await stdinJson();
  if (alt === 'durum-satiri') yaz(durumSatiri(kok, girdi, simdi));
  else if (alt === 'uyari') {
    const metin = uyariKancasi(kok, girdi, simdi);
    if (metin) yaz(metin);
  } else if (alt === 'limit-doldu') limitDolduKancasi(kok, girdi, simdi);
}

function kontrol(kok, simdi) {
  const ayar = ayarOku(kok);
  const satir = (ad, iyi, metin) => yaz(`${iyi ? 'tamam ' : 'EKSİK '} ${ad}: ${metin}`);
  try {
    const { durum } = oku(kok);
    satir('Devir kaydı', true, `${durum.isler.length} iş okunuyor`);
  } catch (e) {
    satir('Devir kaydı', false, e.message);
  }
  const a = agyHazirMi(ayar);
  satir('Gemini (agy)', a.hazir, a.hazir ? `${a.surum}, giriş var` : a.neden);
  const l = limitDurumu(yerelOku(kok, 'limit.json'), simdi, ayar.esik);
  satir('Claude limiti', l.seviye !== 'bilinmiyor', l.seviye === 'bilinmiyor' ? 'son 30 dakikada okunmadı; terminalde Claude Code açıkken bir mesaj gönder' : `${l.ad} %${Math.round(l.yuzde)}`);
  yaz(`Eşik %${ayar.esik} · otomatik başlatma ${ayar.otomatik ? 'açık' : 'kapalı'}`);
}

async function calis(argv) {
  const { values: s, positionals } = parseArgs({ args: argv, options: SECENEKLER, allowPositionals: true });
  const [komut, id] = positionals;
  if (!komut || s.yardim) return yaz(YARDIM);
  if (komut === 'tatbikat') return (await import('./tatbikat.mjs')).tatbikat(yaz);
  const kok = depoKoku(s.klasor);
  const simdi = Date.now();
  const kim = s.kim ?? 'claude';
  const oturum = s.oturum ?? process.env.CLAUDE_CODE_SESSION_ID ?? null;
  const not = Object.fromEntries(
    Object.entries({ yapildi: s.yapildi, kalan: s.kalan, kabul: s.kabul, dosyalar: s.dosya, uyari: s.uyari }).filter(([, v]) => v != null)
  );
  switch (komut) {
    case 'durum': {
      const { durum } = oku(kok);
      return s.json ? yaz(JSON.stringify(durum, null, 2)) : durumYaz(durum, simdi);
    }
    case 'ekle':
      degistir(kok, `${id} eklendi`, (d) => ekle(d, { id, baslik: s.baslik, defter: s.defter, dal: s.dal, geminiOlur: !s['gemini-kapali'], not }, simdi));
      return yaz(`Eklendi: ${id}`);
    case 'al': {
      const dal = oku(kok).durum.isler.find((x) => x.id === id)?.dal;
      const sonCommitMs = sonCommitZamani(kok, dal);
      const yer = s.bulut || process.env.CLAUDE_CODE_REMOTE === 'true' ? 'bulut' : 'bilgisayar';
      const is = degistir(kok, `${id} ${kim} aldı`, (d) => al(d, { id, kim, oturum, yer, zorla: s.zorla, sonCommitMs }, simdi));
      return yaz(`Aldın: ${id}${is.pr ? ` (önce PR #${is.pr} incele)` : ''}${is.dal ? ` · dal ${is.dal}` : ''}\nKalan: ${is.not.kalan}`);
    }
    case 'not':
      degistir(kok, `${id} notu`, (d) => nabiz(d, { id, kim, oturum, dal: s.dal, not }, simdi));
      return yaz(`Not güncel: ${id}`);
    case 'birak': {
      const sonuc = s.sonuc ?? 'devir';
      degistir(kok, `${id} ${sonuc}`, (d) => birak(d, { id, kim, oturum, sonuc, neden: s.neden, pr: s.pr, dal: s.dal, not }, simdi));
      return yaz(`Bıraktın: ${id} → ${sonuc}`);
    }
    case 'limit': {
      if (!s.doldu === !s.acildi) throw new DevirHatasi('--doldu ya da --acildi yaz.');
      const ms = s.sifirlanma ? Date.parse(s.sifirlanma) : simdi + 5 * 3600_000;
      if (Number.isNaN(ms)) throw new DevirHatasi('--sifirlanma ISO tarih olmalı.');
      degistir(kok, s.doldu ? 'claude limiti doldu' : 'claude limiti açıldı', (d) => limitYaz(d, { doldu: Boolean(s.doldu), sifirlanma: ms }));
      return yaz(s.doldu ? 'Claude limiti dolu işaretlendi.' : 'Claude limiti açık işaretlendi.');
    }
    case 'gemini':
    case 'izle': {
      const sonuclar = await geminiSur(kok, { id: komut === 'gemini' ? id : null, enCok: komut === 'izle' ? 3 : 1, yaz });
      if (sonuclar.some((x) => x.sonuc !== 'pr')) process.exitCode = 1;
      return undefined;
    }
    case 'istem': {
      const is = isBul(oku(kok).durum, id);
      if (!notTamMi(is)) throw new DevirHatasi(`"${id}" için devir notu eksik.`);
      return yaz(istemYaz(is));
    }
    case 'kur':
      return kur(kok, { otomatik: s.otomatik ? true : s.elle ? false : null, izle: s.izle, esik: s.esik ? Number(s.esik) : null, model: s.model ?? null }).forEach(yaz);
    case 'kaldir':
      return kaldir(kok).forEach(yaz);
    case 'kontrol':
      return kontrol(kok, simdi);
    case 'kanca':
      return kanca(kok, id, simdi);
    default:
      throw new DevirHatasi(`Bilinmeyen komut: ${komut}\n\n${YARDIM}`);
  }
}

const argv = process.argv.slice(2);
try {
  await calis(argv);
} catch (e) {
  process.stderr.write(`${e.message}\n`);
  // Kanca hatası Claude Code'u durdurmasın (2 dışındaki kodlar engellemez).
  process.exitCode = argv[0] === 'kanca' ? 1 : e instanceof DevirHatasi ? e.kod : 4;
}
