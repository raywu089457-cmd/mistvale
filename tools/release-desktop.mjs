// tools/release-desktop.mjs — 整理 Windows 外殼更新檔 + 產生 latest.json（docs/APP-PACKAGING.md §7.1）
//
//   node tools/release-desktop.mjs            # 從已建置的 bundle 產生 release/desktop/
//   node tools/release-desktop.mjs --upload   # 產完順便用 gh 上傳（需要 gh auth login）
//
// 上傳目標：同一個 repo 的固定 tag `desktop`（用 --clobber 覆蓋指標檔）。
// tauri.conf.json 的 updater endpoint 就是指著 releases/download/desktop/latest.json，
// 所以「新版本發布」= 覆蓋那個 release 裡的 latest.json + 安裝檔，不需要改 App。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BUNDLE = path.join(ROOT, 'app/src-tauri/target/release/bundle/nsis');
const OUT = path.join(ROOT, 'release/desktop');
const UPLOAD = process.argv.includes('--upload');

const conf = JSON.parse(await fs.readFile(path.join(ROOT, 'app/src-tauri/tauri.conf.json'), 'utf8'));
const version = conf.version;
const product = conf.productName.replace(/\s+/g, '');

// repo slug 從 git remote 推
const remote = execFileSync('git', ['remote', 'get-url', 'origin'], { cwd: ROOT, encoding: 'utf8' }).trim();
const slug = remote.replace(/^.*github\.com[:/]/, '').replace(/\.git$/, '');
const base = `https://github.com/${slug}/releases/download/desktop`;

// 找安裝檔與簽章
let files = [];
try { files = await fs.readdir(BUNDLE); } catch { }
const installer = files.find(f => /_x64-setup\.exe$/.test(f));
if (!installer) {
  console.error('找不到安裝檔。先跑：node tools/build-app.mjs');
  process.exit(1);
}
const sigFile = installer + '.sig';
const sig = (await fs.readFile(path.join(BUNDLE, sigFile), 'utf8')).trim();

await fs.mkdir(OUT, { recursive: true });
await fs.copyFile(path.join(BUNDLE, installer), path.join(OUT, installer));
await fs.copyFile(path.join(BUNDLE, sigFile), path.join(OUT, sigFile));

// Tauri 靜態 JSON（版本號只跟殼有關；內容版號不要填這裡）
const latest = {
  version,
  notes: `${product} ${version}`,
  pub_date: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
  platforms: {
    'windows-x86_64': {
      signature: sig,
      url: `${base}/${installer}`,
    },
  },
};
const latestPath = path.join(OUT, 'latest.json');
await fs.writeFile(latestPath, JSON.stringify(latest, null, 2) + '\n', 'utf8');

console.log(`外殼更新檔就緒（v${version}）`);
console.log(`  ${path.relative(ROOT, path.join(OUT, installer))}`);
console.log(`  ${path.relative(ROOT, latestPath)}`);
console.log(`  endpoint: ${base}/latest.json`);

if (!UPLOAD) {
  console.log('\n上傳（需要有 releases 權限的 gh）：');
  console.log(`  gh release view desktop --repo ${slug} >/dev/null 2>&1 || gh release create desktop --repo ${slug} --title "Desktop shell" --notes "Windows 安裝檔與更新指標（自動維護）"`);
  console.log(`  gh release upload desktop --repo ${slug} --clobber release/desktop/${installer} release/desktop/${sigFile} release/desktop/latest.json`);
} else {
  const run = (args) => execFileSync('gh', args, { cwd: ROOT, stdio: 'inherit' });
  try { run(['release', 'view', 'desktop', '--repo', slug]); }
  catch { run(['release', 'create', 'desktop', '--repo', slug, '--title', 'Desktop shell', '--notes', 'Windows 安裝檔與更新指標（自動維護）']); }
  run(['release', 'upload', 'desktop', '--repo', slug, '--clobber',
    path.join(OUT, installer), path.join(OUT, sigFile), latestPath]);
  console.log('\n已上傳。');
}
