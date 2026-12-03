// tools/release-content.mjs — 內容熱更新包（docs/APP-PACKAGING.md §6.2）
//
//   node tools/release-content.mjs --version 1.4.1          # 產生 release/content/
//   node tools/release-content.mjs --version 1.4.1 --upload  # 順便上傳
//
// 產出：bundle-<版號>.tar.gz、manifest.json、manifest.json.minisig
// 上傳目標：同一個 repo 的固定 tag `content`。
// tauri.conf.json 的 plugins.hot-update.manifestUrl 就是指著
// releases/download/content/manifest.json，所以發新版 = 覆蓋那三個檔。
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'release/content');
const UPLOAD = process.argv.includes('--upload');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(name);
  return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const version = arg('--version', null);
if (!version) {
  console.error('要指定內容版號：node tools/release-content.mjs --version 1.4.1');
  process.exit(1);
}

const conf = JSON.parse(await fs.readFile(path.join(ROOT, 'app/src-tauri/tauri.conf.json'), 'utf8'));
const minShell = arg('--min-shell', conf.version);

const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim();
const slug = remote.replace(/^.*github\.com[:/]/, '').replace(/\.git$/, '');
const baseUrl = `https://github.com/${slug}/releases/download/content`;

// 簽章 CLI（cargo install tauri-plugin-hot-update --features cli）
const keyPath = process.env.MISTVALE_HOT_UPDATE_KEY || path.join(os.homedir(), '.tauri', 'mistvale.key');
const which = (bin) => spawnSync(bin, ['--help'], { stdio: 'ignore' }).error ? null : bin;
let signer = which('hot-update-sign');
if (!signer) {
  const cargoBin = path.join(os.homedir(), '.cargo', 'bin', process.platform === 'win32' ? 'hot-update-sign.exe' : 'hot-update-sign');
  try { await fs.access(cargoBin); signer = cargoBin; } catch { }
}
if (!signer) {
  console.error('找不到 hot-update-sign。先安裝：');
  console.error('  cargo install tauri-plugin-hot-update --features cli');
  process.exit(1);
}

// tauri signer 產出的 .key 是 base64 包起來的 minisign 私鑰；hot-update-sign 要原文。
// 這裡自動判斷並解密到暫存檔（跑完就刪）。
let tempKey = null;
async function prepareKey(src) {
  const raw = (await fs.readFile(src, 'utf8')).trim();
  const looksMinisign = /untrusted comment|\bRW[A-Za-z0-9+/]{40,}/.test(raw) && raw.includes('\n');
  if (looksMinisign) return src;
  const decoded = Buffer.from(raw, 'base64').toString('utf8');
  if (!/untrusted comment|\bRW[A-Za-z0-9+/]{40,}/.test(decoded)) {
    console.error(`金鑰格式看不懂：${src}（既不是 minisign 原文，也不是 tauri 的 base64）`);
    process.exit(1);
  }
  tempKey = path.join(os.tmpdir(), `mistvale-ota-${process.pid}.key`);
  await fs.writeFile(tempKey, decoded, { mode: 0o600 });
  return tempKey;
}
const signKeyPath = await prepareKey(keyPath);

// dist-app 一定要是最新的（含 app hook）
await fs.access(path.join(ROOT, 'dist-app/index.html'));
await fs.rm(OUT, { recursive: true, force: true });
await fs.mkdir(OUT, { recursive: true });

const args = [
  '--dist', path.join(ROOT, 'dist-app'),
  '--version', version,
  '--min-shell', minShell,
  '--key', signKeyPath,
  '--base-url', baseUrl,
  '--out', OUT,
];
console.log('hot-update-sign ' + args.map(a => (a === signKeyPath ? '<key>' : a)).join(' '));
try {
  execFileSync(signer, args, {
    cwd: ROOT,
    stdio: 'inherit',
    // 金鑰是 rsign/minisign 加密格式時 CLI 會「互動問密碼」→ 在這裡一定要給（沒有密碼就給空字串），
    // 不然非互動執行會卡住/中止。
    env: { ...process.env, HOT_UPDATE_KEY_PASSWORD: process.env.HOT_UPDATE_KEY_PASSWORD ?? '' },
  });
} finally {
  if (tempKey) await fs.rm(tempKey, { force: true });
}

const files = await fs.readdir(OUT);
console.log('\n內容包就緒：');
for (const f of files) {
  const st = await fs.stat(path.join(OUT, f));
  console.log(`  ${(st.size / 1048576).toFixed(2).padStart(6)} MB  ${f}`);
}
console.log(`  manifest: ${baseUrl}/manifest.json`);

if (!UPLOAD) {
  console.log('\n上傳：');
  console.log(`  gh release view content --repo ${slug} >/dev/null 2>&1 || gh release create content --repo ${slug} --title "Content OTA" --notes "內容熱更新通道（自動維護）"`);
  console.log(`  gh release upload content --repo ${slug} --clobber ${files.map(f => 'release/content/' + f).join(' ')}`);
} else {
  const run = (a) => execFileSync('gh', a, { cwd: ROOT, stdio: 'inherit' });
  try { run(['release', 'view', 'content', '--repo', slug]); }
  catch { run(['release', 'create', 'content', '--repo', slug, '--title', 'Content OTA', '--notes', '內容熱更新通道（自動維護）']); }
  run(['release', 'upload', 'content', '--repo', slug, '--clobber', ...files.map(f => path.join(OUT, f))]);
  console.log('\n已上傳。舊版 bundle-*.tar.gz 可以之後用 gh release delete-asset 清掉。');
}
