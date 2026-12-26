/**
 * Limit devri: Claude Code tarafı (durum satırı ve kancalar) ile kurulum.
 *
 * Kullanıcı `devir.mjs kur` çalıştırmadıkça hiçbiri etkin değildir. Kancalar hata verse de
 * Claude Code'u durdurmaz.
 */
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { limitDurumu, limitOku, limitYaz, oturumuBirak, planLimitiMi } from './cekirdek.mjs';
import { degistir, oku, yerelKlasor, yerelOku, yerelYaz } from './depo.mjs';

export const GOREV_ADI = 'CAELUS-Devir';
const VARSAYILAN = { esik: 85, otomatik: false, pr: true, sureDk: 45, model: null };

export function ayarOku(kok) {
  return { ...VARSAYILAN, ...yerelOku(kok, 'ayar.json', {}) };
}

const saat = (ms) => (ms ? new Date(ms).toLocaleString('tr-TR', { dateStyle: 'short', timeStyle: 'short' }) : 'bilinmiyor');
const oturumDosyasi = (ad, oturum) => path.join(ad, `${String(oturum).replace(/[^\w-]/g, '')}.json`);

export function durumSatiri(kok, girdi, simdi) {
  const kayit = limitOku(girdi, simdi);
  if (!kayit) return 'CAELUS devir: limit bu oturumda okunamıyor';
  yerelYaz(kok, 'limit.json', kayit);
  return `Claude limiti: ${kayit.pencereler.map((p) => `${p.ad} %${Math.round(p.yuzde)}`).join(' · ')}`;
}

function baglam(olay, metin) {
  return JSON.stringify({ hookSpecificOutput: { hookEventName: olay, additionalContext: metin } });
}

/** UserPromptSubmit ve PostToolUse: limite yaklaşınca bir kez, limitten dönünce bir kez bilgi verir. */
export function uyariKancasi(kok, girdi, simdi) {
  const olay = girdi.hook_event_name ?? 'PostToolUse';
  const durduDosyasi = oturumDosyasi('durdu', girdi.session_id);
  const durdu = yerelOku(kok, durduDosyasi);
  if (durdu?.isler?.length) {
    const { durum } = oku(kok);
    fs.rmSync(path.join(yerelKlasor(kok), durduDosyasi), { force: true });
    const satirlar = durdu.isler.map((id) => {
      const is = durum.isler.find((x) => x.id === id);
      return `- ${id}: ${is ? `${is.durum}${is.sahip ? ` (${is.sahip.kim})` : ''}${is.pr ? `, PR #${is.pr}` : ''}` : 'kayıtta yok'}`;
    });
    return baglam(olay, `Bu oturum daha önce kullanım limitine takıldı ve elindeki işler devredildi. Şu anki durumları:\n${satirlar.join('\n')}\nBu oturum artık bu işlerin sahibi değil; bir iş ancak "devir.mjs al" başarılı olursa sürdürülür. Ayrıntı: limit-devri becerisi.`);
  }
  const { esik } = ayarOku(kok);
  const l = limitDurumu(yerelOku(kok, 'limit.json'), simdi, esik);
  if (l.seviye !== 'yakin' && l.seviye !== 'son') return '';
  const uyariDosyasi = oturumDosyasi('uyari', girdi.session_id);
  const damga = `${l.ad}|${l.sifirlanma}|${l.seviye}`;
  if (yerelOku(kok, uyariDosyasi)?.damga === damga) return '';
  yerelYaz(kok, uyariDosyasi, { damga });
  return baglam(olay, `Claude'un ${l.ad} limiti %${Math.round(l.yuzde)} dolu; ${saat(l.sifirlanma)} zamanında sıfırlanıyor. CAELUS'ta bu eşikten sonra yeni iş alınmaz: eldeki iş küçük bir noktada commit edilip gönderilir, notu güncellenir ve "devir.mjs birak <iş>" ile Gemini'ye açılır. Ayrıntı: limit-devri becerisi.`);
}

/** StopFailure: limit dolduğunda son nottan devreder; izin verildiyse Gemini'yi başlatır. */
export function limitDolduKancasi(kok, girdi, simdi, baslat = arkadaBaslat) {
  const ayar = ayarOku(kok);
  const limit = limitDurumu(yerelOku(kok, 'limit.json'), simdi, ayar.esik);
  if (!planLimitiMi(girdi, limit)) return { devredilen: [], neden: 'geçici yavaşlatma' };
  const oturum = String(girdi.session_id);
  const devredilen = degistir(kok, 'claude limiti doldu', (d) => {
    limitYaz(d, { doldu: true, sifirlanma: limit.sifirlanma ?? simdi + 5 * 3600_000 });
    return oturumuBirak(d, { kim: 'claude', oturum, neden: 'Claude limiti doldu; not son kaydedilen hâliyle.' }, simdi).map((x) => x.id);
  });
  if (devredilen.length) yerelYaz(kok, oturumDosyasi('durdu', oturum), { isler: devredilen });
  if (ayar.otomatik) baslat(kok);
  return { devredilen };
}

function arkadaBaslat(kok) {
  const kayit = fs.openSync(path.join(yerelKlasor(kok), 'izle.log'), 'a');
  spawn(process.execPath, [fileURLToPath(new URL('devir.mjs', import.meta.url)), 'izle'], {
    cwd: kok, detached: true, windowsHide: true, stdio: ['ignore', kayit, kayit],
  }).unref();
  fs.closeSync(kayit);
}

// --- Kurulum ---------------------------------------------------------------

const PROGRAM = ['cekirdek.mjs', 'depo.mjs', 'gemini.mjs', 'kancalar.mjs', 'devir.mjs', 'tatbikat.mjs'];
const duzCizgi = (p) => p.replaceAll('\\', '/');

function ayarDosyasi(kok) {
  return path.join(kok, '.claude', 'settings.local.json');
}

function ayarJson(kok) {
  const dosya = ayarDosyasi(kok);
  if (!fs.existsSync(dosya)) return {};
  try {
    return JSON.parse(fs.readFileSync(dosya, 'utf8'));
  } catch {
    throw new Error(`${dosya} geçerli JSON değil; dokunmadım. Önce onu düzelt.`);
  }
}

const bizimMi = (komut) => typeof komut === 'string' && komut.includes('caelus-devir/program/devir.mjs');

function kancalariAyikla(json) {
  for (const [olay, gruplar] of Object.entries(json.hooks ?? {})) {
    const kalan = gruplar.map((g) => ({ ...g, hooks: (g.hooks ?? []).filter((h) => !bizimMi(h.command)) })).filter((g) => g.hooks.length);
    if (kalan.length) json.hooks[olay] = kalan;
    else delete json.hooks[olay];
  }
  if (json.hooks && !Object.keys(json.hooks).length) delete json.hooks;
  if (bizimMi(json.statusLine?.command)) delete json.statusLine;
  return json;
}

function ayarYaz(kok, json) {
  const dosya = ayarDosyasi(kok);
  fs.mkdirSync(path.dirname(dosya), { recursive: true });
  if (fs.existsSync(dosya)) fs.copyFileSync(dosya, path.join(yerelKlasor(kok), 'settings.local.yedek.json'));
  fs.writeFileSync(dosya, `${JSON.stringify(json, null, 2)}\n`);
}

function zamanla(kok, devir) {
  if (process.platform !== 'win32') return 'Zamanlanmış görev yalnız Windows için; burada "devir.mjs izle" komutunu cron ile çalıştırabilirsin.';
  // conhost --headless: her çalışmada pencere açılıp kapanmasın diye.
  const komut = `conhost.exe --headless "${process.execPath}" "${devir}" izle --klasor "${kok}"`;
  if (komut.length > 261) throw new Error('Klasör yolu zamanlanmış görev için fazla uzun (en çok 261 karakter).');
  const r = spawnSync('schtasks.exe', ['/Create', '/F', '/TN', GOREV_ADI, '/SC', 'MINUTE', '/MO', '15', '/TR', komut], { encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) throw new Error(`Zamanlanmış görev kurulamadı: ${(r.stderr || r.stdout || r.error?.message || '').trim()}`);
  return `Zamanlanmış görev kuruldu (${GOREV_ADI}, 15 dakikada bir).`;
}

export function kur(kok, { otomatik, izle, esik, model }) {
  const yerel = yerelKlasor(kok);
  const program = path.join(yerel, 'program');
  const kaynak = path.dirname(fileURLToPath(import.meta.url));
  // Kopya .git içinde durur: dal değişse de çalışır, Gemini de değiştiremez.
  fs.mkdirSync(program, { recursive: true });
  if (path.resolve(kaynak) !== path.resolve(program)) for (const ad of PROGRAM) fs.copyFileSync(path.join(kaynak, ad), path.join(program, ad));
  const devir = path.join(program, 'devir.mjs');
  const komut = (alt) => `node "${duzCizgi(devir)}" kanca ${alt}`;

  const ayar = ayarOku(kok);
  if (otomatik != null) ayar.otomatik = otomatik;
  if (esik != null) {
    if (!(esik >= 50 && esik <= 96)) throw new Error('Eşik 50 ile 96 arasında olmalı.');
    ayar.esik = esik;
  }
  if (model != null) ayar.model = model || null;
  yerelYaz(kok, 'ayar.json', ayar);

  const json = kancalariAyikla(ayarJson(kok));
  const satirlar = [`Program: ${program}`];
  if (json.statusLine) satirlar.push('Kendi durum satırın var, değiştirmedim. Limit yüzdesi okunamaz; devir yalnız limit dolunca çalışır.');
  else json.statusLine = { type: 'command', command: komut('durum-satiri') };
  json.hooks ??= {};
  const kancaEkle = (olay, alt, timeout, matcher) => {
    (json.hooks[olay] ??= []).push({ ...(matcher ? { matcher } : {}), hooks: [{ type: 'command', command: komut(alt), timeout }] });
  };
  kancaEkle('UserPromptSubmit', 'uyari', 20);
  kancaEkle('PostToolUse', 'uyari', 20);
  kancaEkle('StopFailure', 'limit-doldu', 90, 'rate_limit');
  ayarYaz(kok, json);
  satirlar.push(`Kancalar: ${ayarDosyasi(kok)}`);
  satirlar.push(`Eşik: %${ayar.esik} · Limit dolunca Gemini'yi kendisi başlatsın: ${ayar.otomatik ? 'açık' : 'kapalı'}`);
  if (izle) satirlar.push(zamanla(kok, devir));
  return satirlar;
}

export function kaldir(kok) {
  if (fs.existsSync(ayarDosyasi(kok))) ayarYaz(kok, kancalariAyikla(ayarJson(kok)));
  yerelYaz(kok, 'ayar.json', { ...ayarOku(kok), otomatik: false });
  const satirlar = ['Kancalar kaldırıldı, otomatik başlatma kapatıldı.'];
  // Tatbikat geçici depoda çalışır; gerçek zamanlanmış göreve dokunmamalı.
  if (process.platform === 'win32' && !process.env.CAELUS_DEVIR_TATBIKAT) {
    const r = spawnSync('schtasks.exe', ['/Delete', '/F', '/TN', GOREV_ADI], { encoding: 'utf8', windowsHide: true });
    satirlar.push(r.status === 0 ? 'Zamanlanmış görev silindi.' : 'Zamanlanmış görev yoktu.');
  }
  return satirlar;
}
