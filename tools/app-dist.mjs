// tools/app-dist.mjs — 產生 Tauri 殼要吃的 dist-app/（docs/APP-PACKAGING.md §4）
//
//   node tools/app-dist.mjs
//
// 做的事：
//   1. node build.mjs --out dist-app      （暮影村.html + media/）
//   2. 暮影村.html → index.html（Tauri 的進入點一定要叫 index.html）
//   3. 刪掉 media/monsterdoll/（4 MB，只有 ?mdoll=1 實驗旗標會用）
//   4. 把 app/hook/main.js 用 esbuild 併成 dist-app/app-hook.js（只在 Tauri 殼裡跑）
//   5. 在 index.html 注入 <script defer src="app-hook.js">
//
// 網頁版（../../outputs/暮影村.html）完全不受影響：這個腳本只寫 dist-app/。
import { build } from 'esbuild';
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'dist-app');
const HOOK_SRC = path.join(ROOT, 'app/hook/main.js');
const HOOK_OUT = path.join(OUT, 'app-hook.js');
const HOOK_TAG = '<script defer src="app-hook.js"></script>';

const run = (args) => new Promise((resolve, reject) => {
  const p = spawn(process.execPath, args, { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'], shell: false });
  let out = '';
  p.stdout.on('data', d => { out += d; });
  p.stderr.on('data', d => { out += d; });
  p.on('close', code => (code === 0 ? resolve(out) : reject(new Error(`build.mjs exit ${code}\n${out}`))));
});

// 1. 遊戲本體
const buildLog = await run(['build.mjs', '--out', 'dist-app']);
const built = (buildLog.match(/Built (.+?) \(([\d.]+ MB)\)/) || [])[1];
if (!built) throw new Error('build.mjs 沒有輸出預期的 Built 行:\n' + buildLog);

// 2. 改名 index.html
const htmlPath = path.join(OUT, '暮影村.html');
const idxPath = path.join(OUT, 'index.html');
await fs.rename(htmlPath, idxPath);

// 3. 不打包 monsterdoll（實驗包）
await fs.rm(path.join(OUT, 'media/monsterdoll'), { recursive: true, force: true });

// 4. app hook（只在 Tauri 裡跑；用 app/ 的 node_modules 解依賴）
await build({
  entryPoints: [HOOK_SRC],
  outfile: HOOK_OUT,
  bundle: true,
  format: 'iife',
  target: ['es2020'],
  minify: true,
  absWorkingDir: path.join(ROOT, 'app'),
  logLevel: 'warning',
});

// 5. 注入 script（重複執行不會重複注入）
let html = await fs.readFile(idxPath, 'utf8');
if (!html.includes('app-hook.js')) {
  const at = html.lastIndexOf('</body>');
  const tag = HOOK_TAG + '\n';
  html = at >= 0 ? html.slice(0, at) + tag + html.slice(at) : html + tag;
  await fs.writeFile(idxPath, html, 'utf8');
}

// 摘要
const size = async (p) => {
  let total = 0;
  for (const f of await fs.readdir(p, { recursive: true, withFileTypes: true })) {
    if (f.isFile()) total += (await fs.stat(path.join(f.parentPath ?? f.path, f.name))).size;
  }
  return total;
};
const mb = (n) => (n / 1048576).toFixed(2) + ' MB';
console.log('dist-app ready');
console.log('  index.html   ', mb((await fs.stat(idxPath)).size), '(含 app hook)');
console.log('  app-hook.js  ', mb((await fs.stat(HOOK_OUT)).size));
console.log('  media/       ', mb(await size(path.join(OUT, 'media'))), '(已排除 monsterdoll)');
