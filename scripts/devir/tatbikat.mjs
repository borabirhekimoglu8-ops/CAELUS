/**
 * Limit devri tatbikatı: geçici bir depoda sahte limit ve sahte Gemini ile bütün akışı yürütür.
 * Gerçek depoya, ağa, Claude'a ve Gemini kotasına dokunmaz.
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { git, oku, yerelKlasor, yerelOku, yerelYaz } from './depo.mjs';

const DEVIR = fileURLToPath(new URL('devir.mjs', import.meta.url));

/** agy'nin belgelenen bayraklarını ve JSON zarfını taklit eder; davranışı SAHTE_AGY seçer. */
const SAHTE_AGY = `
import fs from 'node:fs';
const a = process.argv.slice(2);
const mod = fs.readFileSync(new URL('mod.txt', import.meta.url), 'utf8').trim();
if (a[0] === '--version') { console.log('sahte-agy 0'); process.exit(0); }
if (a[0] === 'login') process.exit(mod === 'girissiz' ? 1 : 0);
const al = (b) => a[a.indexOf(b) + 1];
fs.writeFileSync(new URL('son.json', import.meta.url), JSON.stringify({ args: a, ayar: JSON.parse(fs.readFileSync(al('--settings'), 'utf8')), ortam: Object.keys(process.env) }));
if (mod === 'kota') { console.log(JSON.stringify({ status: 'ERROR', error: 'quota exhausted' })); process.exit(1); }
if (mod === 'sinir') { fs.mkdirSync('.github/workflows', { recursive: true }); fs.writeFileSync('.github/workflows/x.yml', 'on: push'); }
else if (mod === 'gizli') fs.writeFileSync('ayar.txt', 'gh' + 'p_' + 'a1B2'.repeat(9));
else fs.appendFileSync('is.txt', 'gemini satiri\\n');
console.log(JSON.stringify({ status: 'SUCCESS', conversation_id: 'c1', response: '', structured_output: { ozet: 'Satir eklendi', kalan: '', bitti: true } }));
`;

export async function tatbikat(yaz = console.log) {
  const kok = fs.mkdtempSync(path.join(os.tmpdir(), 'caelus-tatbikat-'));
  const adimlar = [];
  const adim = (ad) => {
    adimlar.push(ad);
    yaz(`tamam  ${ad}`);
  };
  try {
    const uzak = path.join(kok, 'uzak.git');
    const depo = path.join(kok, 'depo klasoru');
    const ikinci = path.join(kok, 'ikinci');
    git(kok, ['init', '--quiet', '--bare', '-b', 'main', uzak]);
    git(kok, ['init', '--quiet', '-b', 'main', depo]);
    for (const [a, d] of [['user.name', 'Tatbikat'], ['user.email', 'tatbikat@caelus.invalid'], ['commit.gpgsign', 'false']]) git(depo, ['config', a, d]);
    fs.writeFileSync(path.join(depo, 'is.txt'), 'ilk satir\n');
    fs.writeFileSync(path.join(depo, '.gitignore'), '.worktrees/\n.claude/settings.local.json\n');
    git(depo, ['add', '.']);
    git(depo, ['commit', '--quiet', '-m', 'ilk']);
    git(depo, ['remote', 'add', 'origin', uzak]);
    git(depo, ['push', '--quiet', 'origin', 'main']);
    git(kok, ['clone', '--quiet', uzak, ikinci]);

    const agy = path.join(kok, 'agy');
    fs.mkdirSync(agy);
    fs.writeFileSync(path.join(agy, 'agy.mjs'), SAHTE_AGY);
    const mod = (m) => fs.writeFileSync(path.join(agy, 'mod.txt'), m);
    mod('iyi');
    const ortam = { ...process.env, CLAUDE_CODE_SESSION_ID: 'claude-1', CLAUDE_CODE_REMOTE: '', DENEME_API_KEY: 'x', CAELUS_DEVIR_TATBIKAT: '1' };
    const cli = (args, { cwd = depo, stdin = '', kod = 0, oturum = 'claude-1' } = {}) => {
      const r = spawnSync(process.execPath, [DEVIR, ...args], { cwd, input: stdin, encoding: 'utf8', env: { ...ortam, CLAUDE_CODE_SESSION_ID: oturum } });
      assert.equal(r.status, kod, `devir ${args.join(' ')} → ${r.status}\n${r.stdout}${r.stderr}`);
      return r.stdout + r.stderr;
    };
    const is = (id) => oku(depo).durum.isler.find((x) => x.id === id);
    const isEkle = (id) => cli(['ekle', id, '--baslik', `Deneme ${id}`, '--yapildi', 'İlk satır yazıldı', '--kalan', 'İkinci satırı ekle', '--kabul', 'is.txt iki satır']);

    // Kurulum: kullanıcının kendi ayarı korunur.
    fs.mkdirSync(path.join(depo, '.claude'));
    fs.writeFileSync(path.join(depo, '.claude', 'settings.local.json'), JSON.stringify({ permissions: { allow: ['Read'] }, hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: 'echo kendi' }] }] } }));
    cli(['kur']);
    cli(['kur', '--esik', '85']);
    yerelYaz(depo, 'ayar.json', { ...yerelOku(depo, 'ayar.json'), agy: [process.execPath, path.join(agy, 'agy.mjs')], pr: false });
    const ayar = JSON.parse(fs.readFileSync(path.join(depo, '.claude', 'settings.local.json'), 'utf8'));
    assert.deepEqual(ayar.permissions, { allow: ['Read'] });
    assert.equal(ayar.hooks.PostToolUse.length, 2);
    assert.equal(ayar.hooks.PostToolUse[0].hooks[0].command, 'echo kendi');
    adim('Kurulum kendi ayarlarını korudu, iki kez kurulunca çoğalmadı');

    // Kancalar settings dosyasındaki komutla, kabuktan çalıştırılır.
    const kancaKomutu = (olay) => (olay === 'statusLine' ? ayar.statusLine.command : ayar.hooks[olay].at(-1).hooks[0].command);
    const kanca = (olay, girdi) => {
      const r = spawnSync(kancaKomutu(olay), { cwd: depo, input: JSON.stringify(girdi), encoding: 'utf8', shell: true, env: ortam });
      assert.equal(r.status, 0, r.stderr);
      return r.stdout;
    };
    const sifirlanma = Math.floor(Date.now() / 1000) + 3600;
    const limit = (yuzde) => ({ session_id: 'claude-1', rate_limits: { five_hour: { used_percentage: yuzde, resets_at: sifirlanma }, seven_day: { used_percentage: 20, resets_at: sifirlanma + 9e4 } } });

    isEkle('is-bir');
    cli(['al', 'is-bir']);
    cli(['al', 'is-bir'], { oturum: 'claude-2', kod: 3 });
    adim('Bir işi ikinci bir oturum alamadı');

    kanca('statusLine', limit(40));
    assert.equal(kanca('PostToolUse', { session_id: 'claude-1', hook_event_name: 'PostToolUse' }), '');
    assert.match(kanca('statusLine', limit(88)), /%88/);
    const uyari = JSON.parse(kanca('PostToolUse', { session_id: 'claude-1', hook_event_name: 'PostToolUse' }));
    assert.match(uyari.hookSpecificOutput.additionalContext, /%88/);
    assert.equal(kanca('PostToolUse', { session_id: 'claude-1', hook_event_name: 'PostToolUse' }), '');
    adim("Limit %40'ta sessiz, %88'de bir kez uyardı");

    kanca('StopFailure', { session_id: 'claude-1', hook_event_name: 'StopFailure', error: 'rate_limit' });
    assert.equal(is('is-bir').durum, 'calisiliyor');
    kanca('StopFailure', { session_id: 'claude-1', hook_event_name: 'StopFailure', error: 'rate_limit', last_assistant_message: "You've hit your session limit · resets 3:45pm" });
    assert.equal(is('is-bir').durum, 'devir');
    adim('Geçici yavaşlatma devretmedi; limit dolunca iş son notuyla devredildi');

    mod('girissiz');
    cli(['gemini'], { kod: 1 });
    assert.equal(is('is-bir').durum, 'devir');
    mod('iyi');
    cli(['gemini']);
    let bir = is('is-bir');
    assert.equal(bir.durum, 'pr');
    assert.equal(bir.dal, 'gemini/is-bir');
    git(ikinci, ['fetch', '--quiet', 'origin']);
    assert.match(git(ikinci, ['show', 'origin/gemini/is-bir:is.txt']), /ilk satir\r?\ngemini satiri/);
    assert.equal(git(ikinci, ['show', 'origin/main:is.txt']), 'ilk satir');
    const son = JSON.parse(fs.readFileSync(path.join(agy, 'son.json'), 'utf8'));
    assert.ok(son.ayar.permissions.deny.includes('command(*)'));
    assert.equal(son.args[son.args.indexOf('--mode') + 1], 'accept-edits');
    assert.ok(!son.args.includes('--dangerously-skip-permissions'));
    assert.ok(!son.ortam.includes('DENEME_API_KEY'));
    adim("Gemini işi kendi dalında bitirdi; ana dala ve anahtarlara dokunmadı");

    const donus = JSON.parse(kanca('UserPromptSubmit', { session_id: 'claude-1', hook_event_name: 'UserPromptSubmit' }));
    assert.match(donus.hookSpecificOutput.additionalContext, /is-bir: pr/);
    cli(['gemini', 'is-bir'], { kod: 3 });
    cli(['al', 'is-bir']);
    cli(['birak', 'is-bir', '--sonuc', 'bitti']);
    cli(['al', 'is-bir'], { oturum: 'claude-2', kod: 3 });
    adim('Limit açılınca Claude işin sonucunu gördü; biten iş yeniden alınamadı');

    for (const [ad, beklenen] of [['sinir', /kapalı dosya/], ['gizli', /gizli bilgi: GitHub/]]) {
      isEkle(`is-${ad}`);
      cli(['al', `is-${ad}`]);
      cli(['birak', `is-${ad}`]);
      mod(ad);
      cli(['gemini'], { kod: 1 });
      assert.equal(is(`is-${ad}`).durum, 'engelli');
      assert.match(is(`is-${ad}`).neden, beklenen);
      assert.equal(git(depo, ['ls-remote', 'origin', `refs/heads/gemini/is-${ad}`]), '');
    }
    adim('Yasak dosya ve gizli bilgi içeren değişiklik gönderilmeden durduruldu');

    isEkle('is-kota');
    cli(['al', 'is-kota']);
    cli(['birak', 'is-kota']);
    mod('kota');
    for (let i = 0; i < 3; i += 1) cli(['gemini'], { kod: 1 });
    assert.equal(is('is-kota').durum, 'engelli');
    adim('Gemini üç kez başaramayınca iş durdu, sonsuz döngüye girmedi');

    const gizli = cli(['ekle', 'is-anahtar', '--baslik', 'x', '--kalan', `gh${'p_'}${'a1B2'.repeat(9)}`, '--kabul', 'y'], { kod: 2 });
    assert.doesNotMatch(gizli, /a1B2a1B2/);
    adim('Anahtar içeren devir notu yazılamadı');

    isEkle('is-yaris');
    const yaris = await Promise.all(
      ['a', 'b', 'c', 'd'].map(
        (o, i) => new Promise((bitir) => {
          spawn(process.execPath, [DEVIR, 'al', 'is-yaris', '--oturum', o], { cwd: i % 2 ? depo : ikinci, stdio: 'ignore', env: ortam }).on('close', bitir);
        })
      )
    );
    assert.deepEqual([...yaris].sort((a, b) => a - b), [0, 3, 3, 3], `yarış sonucu: ${yaris}`);
    adim('Dört oturum aynı anda istedi, işi yalnız biri aldı');

    cli(['kaldir']);
    const sonAyar = JSON.parse(fs.readFileSync(path.join(depo, '.claude', 'settings.local.json'), 'utf8'));
    assert.deepEqual(sonAyar, { permissions: { allow: ['Read'] }, hooks: { PostToolUse: [{ hooks: [{ type: 'command', command: 'echo kendi' }] }] } });
    assert.ok(fs.existsSync(path.join(yerelKlasor(depo), 'program', 'devir.mjs')));
    adim('Kaldırma kendi ayarlarını olduğu gibi bıraktı');
    yaz(`\nTatbikat geçti: ${adimlar.length} adım.`);
    return adimlar;
  } finally {
    fs.rmSync(kok, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
}
