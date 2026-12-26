/**
 * Limit devri: saf mantık. Dosya, ağ ve saat yok; hepsi dışarıdan verilir ki test edilebilsin.
 * Kullanım anlatımı: docs/devir.md
 */

export const SURUM = 1;
/**
 * Bir sahip bu kadar dakika hareketsiz kalırsa işi başkası alabilir. Gemini çalışırken nabız
 * yazılmaz (her yazma Cloudflare'de bir derleme başlatabilir); süresi en uzun çalışmadan uzundur.
 */
export const SURE_DK = { claude: 180, gemini: 180 };
export const EN_COK_DENEME = 3;
const GECMIS_SINIRI = 20;

export class DevirHatasi extends Error {
  /** @param {string} mesaj @param {number} kod 2: hatalı girdi, 3: iş başkasında */
  constructor(mesaj, kod = 2) {
    super(mesaj);
    this.name = 'DevirHatasi';
    this.kod = kod;
  }
}

export function bosDurum() {
  return { surum: SURUM, limit: null, isler: [] };
}

// --- Gizli bilgi taraması -------------------------------------------------

const GIZLI_KALIPLAR = [
  ['Anthropic anahtarı', /sk-ant-[\w-]{12,}/],
  ['OpenAI anahtarı', /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}/],
  ['GitHub belirteci', /\b(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,})/],
  ['AWS anahtarı', /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ['Google anahtarı', /\bAIza[\w-]{30,}|\bya29\.[\w-]{20,}/],
  ['Slack belirteci', /\bxox[abeoprs]-[\w-]{10,}/],
  ['NVIDIA anahtarı', /\bnvapi-[\w-]{20,}/],
  ['Hugging Face belirteci', /\bhf_[A-Za-z0-9]{20,}/],
  ['Özel anahtar', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['JWT', /\beyJ[\w-]{10,}\.eyJ[\w-]{10,}\.[\w-]{10,}/],
  ['Adreste parola', /\b[a-z][a-z+]*:\/\/[^\s/:@]+:[^\s/@]{4,}@/i],
  [
    'Anahtar ataması',
    /\b[\w-]*(?:api[_-]?key|token|secret|passw(?:or)?d|parola|sifre|şifre)["']?\s*[:=]\s*["'`]?(?=[^\s"'`]*\d)[\w+/=.-]{16,}/i,
  ],
];

/** Bulunan gizli bilgi türlerinin adları; değerin kendisi asla döndürülmez. */
export function gizliBul(metin) {
  return GIZLI_KALIPLAR.filter(([, kalip]) => kalip.test(metin)).map(([ad]) => ad);
}

const EPOSTA = /\b[\w.+-]+@[\w-]+(?:\.[\w-]+)+\b/;

function temizMetin(ad, deger, enCok) {
  const metin = String(deger ?? '').trim();
  if (metin.length > enCok) throw new DevirHatasi(`${ad} en çok ${enCok} karakter olabilir.`);
  const gizli = gizliBul(metin);
  if (gizli.length) {
    throw new DevirHatasi(`${ad} içinde gizli bilgi var (${gizli.join(', ')}). Devir notu herkese açık; çıkarıp yeniden dene.`);
  }
  if (EPOSTA.test(metin)) throw new DevirHatasi(`${ad} içinde e-posta adresi var. Devir notu herkese açık; çıkarıp yeniden dene.`);
  return metin;
}

function temizListe(ad, deger) {
  const liste = (Array.isArray(deger) ? deger : [deger]).filter((x) => x != null && String(x).trim());
  if (liste.length > 30) throw new DevirHatasi(`${ad} en çok 30 satır olabilir.`);
  return liste.map((x) => temizMetin(ad, x, 500));
}

// --- İş kaydı --------------------------------------------------------------

export function kimlikDogrula(id) {
  if (!/^[a-z0-9][a-z0-9-]{1,47}$/.test(String(id ?? ''))) {
    throw new DevirHatasi('İş kimliği yalnız küçük harf, rakam ve tire içerir (2-48 karakter), örneğin "uydurma-gemiler".');
  }
  return id;
}

function dalDogrula(dal) {
  if (dal == null || dal === '') return null;
  if (!/^[A-Za-z0-9][\w./-]{0,120}$/.test(dal) || /\.\.|\/\/|\.lock$|\/$/.test(dal)) {
    throw new DevirHatasi(`Dal adı geçersiz: ${dal}`);
  }
  return dal;
}

export function isBul(durum, id) {
  const is = durum.isler.find((x) => x.id === id);
  if (!is) throw new DevirHatasi(`"${id}" adında bir iş yok. Önce: devir.mjs ekle ${id} ...`);
  return is;
}

function gecmiseYaz(is, simdi, kim, olay) {
  is.gecmis = [...(is.gecmis ?? []), { zaman: iso(simdi), kim, olay }].slice(-GECMIS_SINIRI);
}

const iso = (ms) => new Date(ms).toISOString();

/** Devir notu: başkasının işi buradan sürdürebilmesi için gereken en az bilgi. */
export function notBirlestir(eski, yeni) {
  const not = { yapildi: '', kalan: '', kabul: [], dosyalar: [], uyari: '', ...eski };
  if (yeni.yapildi != null) not.yapildi = temizMetin('Yapılan', yeni.yapildi, 4000);
  if (yeni.kalan != null) not.kalan = temizMetin('Kalan', yeni.kalan, 4000);
  if (yeni.kabul != null) not.kabul = temizListe('Kabul ölçütü', yeni.kabul);
  if (yeni.dosyalar != null) not.dosyalar = temizListe('Dosya', yeni.dosyalar);
  if (yeni.uyari != null) not.uyari = temizMetin('Uyarı', yeni.uyari, 2000);
  return not;
}

export function notTamMi(is) {
  return Boolean(is.not?.kalan && is.not.kabul?.length);
}

export function ekle(durum, { id, baslik, defter, dal, geminiOlur = true, not = {} }, simdi) {
  kimlikDogrula(id);
  if (durum.isler.some((x) => x.id === id)) throw new DevirHatasi(`"${id}" zaten kayıtlı.`);
  const ad = temizMetin('Başlık', baslik, 200);
  if (!ad) throw new DevirHatasi('Başlık gerekli.');
  const is = {
    id,
    baslik: ad,
    defter: defter ? temizMetin('Defter', defter, 200) : null,
    durum: 'sirada',
    sahip: null,
    dal: dalDogrula(dal),
    geminiOlur: Boolean(geminiOlur),
    not: notBirlestir({}, not),
    pr: null,
    deneme: 0,
    neden: null,
    gecmis: [],
  };
  gecmiseYaz(is, simdi, 'claude', 'eklendi');
  durum.isler.push(is);
  return is;
}

/** Son hareket: nabız ile (biliniyorsa) dalın son commit zamanının yenisi. */
export function sureDolduMu(is, simdi, sonCommitMs = 0) {
  if (is.durum !== 'calisiliyor' || !is.sahip) return false;
  const son = Math.max(Date.parse(is.sahip.nabiz) || 0, sonCommitMs || 0);
  return simdi - son > (SURE_DK[is.sahip.kim] ?? 60) * 60_000;
}

/**
 * İşi üstüne al. Aynı anda iki kişinin alamaması depo.mjs'deki karşılaştır-ve-yaz ile sağlanır;
 * burada yalnız "alabilir mi" kuralı vardır.
 */
export function al(durum, { id, kim, oturum, yer = 'bilgisayar', zorla = false, sonCommitMs = 0 }, simdi) {
  const is = isBul(durum, id);
  if (!(kim in SURE_DK)) throw new DevirHatasi('Sahip "claude" ya da "gemini" olmalı.');
  if (!oturum) throw new DevirHatasi('Oturum adı gerekli (--oturum).');
  if (is.durum === 'bitti') throw new DevirHatasi(`"${id}" bitmiş; yeniden yapılmaz.`, 3);
  const bende = is.sahip?.kim === kim && is.sahip?.oturum === oturum;
  if (is.durum === 'calisiliyor' && !bende && !zorla && !sureDolduMu(is, simdi, sonCommitMs)) {
    throw new DevirHatasi(`"${id}" şu an ${is.sahip.kim} üzerinde (son hareket ${is.sahip.nabiz}). Bu işe dokunma, başka iş al.`, 3);
  }
  if (kim === 'gemini' && !zorla) {
    if (!is.geminiOlur) throw new DevirHatasi(`"${id}" Gemini'ye kapalı işaretlenmiş.`, 3);
    if (is.durum === 'pr') throw new DevirHatasi(`"${id}" incelemede; Gemini yeniden başlamaz.`, 3);
    if (is.durum === 'engelli') throw new DevirHatasi(`"${id}" engelli: ${is.neden}`, 3);
  }
  if (!notTamMi(is)) {
    throw new DevirHatasi(`"${id}" için devir notu eksik. Önce --kalan ve en az bir --kabul yaz; limit aniden biterse devir bu nottan yapılır.`);
  }
  if (is.durum === 'calisiliyor' && !bende) gecmiseYaz(is, simdi, is.sahip.kim, zorla ? 'elinden alındı' : 'süresi doldu');
  is.durum = 'calisiliyor';
  is.neden = null;
  is.sahip = { kim, oturum: temizMetin('Oturum', oturum, 100), yer, alindi: bende ? is.sahip.alindi : iso(simdi), nabiz: iso(simdi) };
  if (!bende) gecmiseYaz(is, simdi, kim, 'aldı');
  return is;
}

function sahibiOlmali(is, { kim, oturum }) {
  if (is.durum !== 'calisiliyor' || is.sahip?.kim !== kim || is.sahip?.oturum !== oturum) {
    throw new DevirHatasi(`"${is.id}" artık bu oturumda değil (durum: ${is.durum}${is.sahip ? `, sahip: ${is.sahip.kim}` : ''}).`, 3);
  }
}

export function nabiz(durum, { id, kim, oturum, dal, not }, simdi) {
  const is = isBul(durum, id);
  sahibiOlmali(is, { kim, oturum });
  is.sahip.nabiz = iso(simdi);
  if (dal) is.dal = dalDogrula(dal);
  if (not) is.not = notBirlestir(is.not, not);
  return is;
}

/** Elindeki işi bırak: "devir" Gemini'ye açar, "pr" incelemeye, "engelli" sahibine, "bitti" kapatır. */
export function birak(durum, { id, kim, oturum, sonuc = 'devir', neden, pr, dal, not }, simdi) {
  const is = isBul(durum, id);
  sahibiOlmali(is, { kim, oturum });
  if (!['devir', 'pr', 'engelli', 'bitti', 'sirada'].includes(sonuc)) throw new DevirHatasi(`Sonuç geçersiz: ${sonuc}`);
  if (dal) is.dal = dalDogrula(dal);
  if (not) is.not = notBirlestir(is.not, not);
  is.durum = sonuc;
  is.neden = neden ? temizMetin('Neden', neden, 500) : null;
  if (pr != null) is.pr = Number(pr) || null;
  is.sahip = null;
  gecmiseYaz(is, simdi, kim, `bıraktı: ${sonuc}`);
  return is;
}

/** Bir oturumun elindeki her işi Gemini'ye açar (limit bittiğinde kanca çağırır). */
export function oturumuBirak(durum, { kim, oturum, neden }, simdi) {
  const birakilan = durum.isler.filter((x) => x.durum === 'calisiliyor' && x.sahip?.kim === kim && x.sahip?.oturum === oturum);
  for (const is of birakilan) birak(durum, { id: is.id, kim, oturum, sonuc: 'devir', neden }, simdi);
  return birakilan;
}

// --- Limit -----------------------------------------------------------------

const PENCERELER = { five_hour: '5 saatlik', seven_day: 'haftalık' };

/** Claude Code durum satırı girdisindeki rate_limits alanından yalnız gerekenleri alır. */
export function limitOku(girdi, simdi) {
  const pencereler = [];
  for (const [anahtar, ad] of Object.entries(PENCERELER)) {
    const p = girdi?.rate_limits?.[anahtar];
    if (typeof p?.used_percentage !== 'number') continue;
    pencereler.push({ ad, yuzde: p.used_percentage, sifirlanma: typeof p.resets_at === 'number' ? p.resets_at * 1000 : null });
  }
  return pencereler.length ? { goruldu: simdi, pencereler } : null;
}

/** En dolu, hâlâ geçerli pencere. Ölçüm 30 dakikadan eskiyse bilinmiyor sayılır. */
export function limitDurumu(kayit, simdi, esik) {
  if (!kayit || simdi - kayit.goruldu > 30 * 60_000) return { seviye: 'bilinmiyor' };
  const gecerli = kayit.pencereler.filter((p) => !p.sifirlanma || p.sifirlanma > simdi).sort((a, b) => b.yuzde - a.yuzde);
  if (!gecerli.length) return { seviye: 'bilinmiyor' };
  const p = gecerli[0];
  return { seviye: p.yuzde >= 97 ? 'son' : p.yuzde >= esik ? 'yakin' : 'iyi', ...p };
}

/** rate_limit hatası geçici yavaşlatma da olabilir; yalnız plan limiti dolduysa devir yapılır. */
export function planLimitiMi(girdi, limit) {
  if (limit.seviye === 'son') return true;
  const metin = [girdi?.error, girdi?.error_details, girdi?.last_assistant_message].filter((x) => typeof x === 'string').join(' ');
  return /hit your (?:session|weekly|usage|opus|sonnet)[\w\s]* limit|usage limit reached/i.test(metin);
}

export function limitYaz(durum, { doldu, sifirlanma }) {
  durum.limit = doldu ? { doldu: true, sifirlanma: sifirlanma ? iso(sifirlanma) : null } : null;
  return durum.limit;
}

export function limitDoluMu(durum, simdi) {
  const l = durum.limit;
  if (!l?.doldu) return false;
  return l.sifirlanma ? Date.parse(l.sifirlanma) > simdi : true;
}

/**
 * Gemini'nin sıradaki işi: önce açıkça devredilenler, sonra sahibi hareketsiz kalan Claude işleri,
 * Claude'un limiti dolu işaretliyse en son sırada bekleyenler.
 */
export function geminiIcinSec(durum, simdi, sonCommitler = {}) {
  const uygun = durum.isler.filter((x) => x.geminiOlur && notTamMi(x) && x.deneme < EN_COK_DENEME);
  return (
    uygun.find((x) => x.durum === 'devir') ??
    uygun.find((x) => sureDolduMu(x, simdi, sonCommitler[x.id])) ??
    (limitDoluMu(durum, simdi) ? uygun.find((x) => x.durum === 'sirada') : undefined) ??
    null
  );
}

// --- Gemini'nin sınırları ---------------------------------------------------

/** Gemini'nin değiştiremeyeceği yollar: kurallar, iş akışları, bağımlılıklar, yayın ve kapılar. */
const YASAK_YOLLAR = [
  /^\.(?:github|claude|agents|cargo|vscode|storybook)\//,
  /^(?:AGENTS|CLAUDE)\.md$/,
  /^\.(?:mcp\.json|npmrc|gitattributes|gitignore|oxlintrc\.json)$/,
  /(?:^|\/)\.env/,
  /(?:^|\/)(?:package(?:-lock)?\.json|Cargo\.(?:toml|lock)|build\.rs|tsconfig[\w.]*\.json|wrangler[\w.]*\.jsonc?)$/,
  /^(?:deny|rust-toolchain)\.toml$/,
  /^[\w.-]+\.config\.ts$/,
  /^(?:deploy|db|verification|scripts\/devir)\//,
  /^crates\/caelus_spark_gate\//,
  /^(?:justfile|scripts\/(?:zero-fake-gate\.ts|audit-i18n\.mjs|generate-sbom\.mjs))$/,
  /^MANIFEST\.sha256$/,
  /^knip\.json$/,
  /^public\/brand\/caelus-logo(?:-day)?\.svg$/,
  /^design-canon\/symbols\/caelus_symbols_sprite\.svg$/,
  /^tests\/setup\.ts$/,
];

/** @param {{yol: string, tur: string, baglanti?: boolean}[]} degisenler tur: git durum harfi */
export function sinirIhlalleri(degisenler) {
  const ihlal = [];
  for (const { yol, tur, baglanti } of degisenler) {
    if (YASAK_YOLLAR.some((k) => k.test(yol))) ihlal.push(`${yol}: Gemini'ye kapalı dosya`);
    else if (baglanti) ihlal.push(`${yol}: sembolik bağlantı eklenemez`);
    else if (tur === 'D' && yol.startsWith('tests/')) ihlal.push(`${yol}: test silinemez`);
  }
  return ihlal;
}

export const GEMINI_AYARLARI = {
  agentMode: 'accept-edits',
  allowNonWorkspaceAccess: false,
  useG1Credits: false,
  permissions: { allow: [], ask: [], deny: ['command(*)', 'read_url(*)', 'mcp(*)'] },
};

export const YANIT_SEMASI = {
  type: 'object',
  properties: {
    ozet: { type: 'string' },
    kalan: { type: 'string' },
    bitti: { type: 'boolean' },
  },
  required: ['ozet', 'kalan', 'bitti'],
};

export function istemYaz(is) {
  const satirlar = (liste) => (liste.length ? liste.map((x) => `- ${x}`).join('\n') : '- (yazılmamış)');
  return `CAELUS deposunda yarım kalan bir işi sürdürüyorsun. İşe başlayan Claude'un kullanım limiti doldu.

Önce oku: AGENTS.md, .agents/rules/ altındaki dosyalar${is.defter ? `, ${is.defter}` : ''}.

İş: ${is.baslik} (${is.id})

Yapılan:
${is.not.yapildi || '(yazılmamış)'}

Kalan (yalnız bunu yap):
${is.not.kalan}

Kabul ölçütleri:
${satirlar(is.not.kabul)}

İlgili dosyalar:
${satirlar(is.not.dosyalar)}
${is.not.uyari ? `\nUyarı:\n${is.not.uyari}\n` : ''}
Sınırlar:
- Yalnız bu klasördeki dosyaları düzenle. Kabuk komutu, ağ ve MCP kapalı; deneme.
- Git işlemlerini, tip denetimini ve PR'ı devir modülü yapar. Testleri GitHub denetimleri çalıştırır.
- Şunlara dokunma: .github, .claude, .agents, AGENTS.md, CLAUDE.md, paket ve derleme ayarları, deploy, db, verification, crates/caelus_spark_gate, scripts/devir, logo dosyaları, MANIFEST.sha256, knip.json. Dokunursan değişikliğin tamamı durdurulur.
- Test silme, atlama ya da eşik gevşetme. Uydurma veri ekleme; bilinmeyen değer "bilinmiyor" kalır.
- Hiçbir dosyaya anahtar, belirteç, parola ya da kişisel bilgi yazma.
- İşi bitiremezsen kalan kısmı "kalan" alanına açıkça yaz; bitmemiş işe bitti deme.

Sonunda ozet, kalan ve bitti alanlarını doldur.`;
}
