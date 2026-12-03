// tools/build-app.mjs — 建 Tauri 殼（Windows 安裝檔 + 更新簽章）
//
//   node tools/build-app.mjs                 # 出 dist-app + release 安裝檔
//   node tools/build-app.mjs --skip-dist     # 只重編殼（前端沒變時）
//   node tools/build-app.mjs -- --debug      # 傳給 tauri build 的其他旗標
//
// 沒設 TAURI_SIGNING_PRIVATE_KEY 時自動用 ~/.tauri/mistvale.key。
// 金鑰檔案路徑可用 MISTVALE_TAURI_KEY 覆寫（CI 用）。
import { spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const APP = path.join(ROOT, 'app');
const args = process.argv.slice(2);
const pass = args.includes('--') ? args.slice(args.indexOf('--') + 1) : [];
const skipDist = args.includes('--skip-dist');

// 一律用 node + tauri.js 直接跑：Windows 上 shell:true 會把 "C:\Program Files\..." 拆開
const run = (cmd, argv, opts = {}) => new Promise((resolve, reject) => {
  const p = spawn(cmd, argv, { cwd: opts.cwd || ROOT, stdio: 'inherit', ...opts });
  p.on('close', code => (code === 0 ? resolve() : reject(new Error(`${cmd} exit ${code}`))));
});

if (!skipDist) await run(process.execPath, ['tools/app-dist.mjs']);

const keyPath = process.env.MISTVALE_TAURI_KEY || path.join(os.homedir(), '.tauri', 'mistvale.key');
await fs.access(keyPath).catch(() => {
  console.error(`找不到更新簽章私鑰：${keyPath}`);
  console.error('先產生：cd app && ./node_modules/.bin/tauri signer generate -w ~/.tauri/mistvale.key --ci');
  process.exit(1);
});

const env = {
  ...process.env,
  TAURI_SIGNING_PRIVATE_KEY: process.env.TAURI_SIGNING_PRIVATE_KEY || keyPath,
  TAURI_SIGNING_PRIVATE_KEY_PASSWORD: process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD ?? '',
};

// app/ 自己的 tauri CLI（不要用全域/別的版本）
const cli = path.join(APP, 'node_modules', '@tauri-apps', 'cli', 'tauri.js');
await run(process.execPath, [cli, 'build', ...pass], { cwd: APP, env });

// 列出產物
const bundleDir = path.join(APP, 'src-tauri/target/release/bundle');
const list = async (dir) => {
  const out = [];
  const walk = async (d) => {
    let es = [];
    try { es = await fs.readdir(d, { withFileTypes: true }); } catch { return; }
    for (const e of es) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.(exe|msi|sig|app|dmg|apk|aab)$/i.test(e.name)) out.push(p);
    }
  };
  await walk(dir);
  return out;
};
const files = await list(bundleDir);
if (files.length) {
  console.log('\n產物：');
  for (const f of files) {
    const st = await fs.stat(f);
    console.log(`  ${(st.size / 1048576).toFixed(2).padStart(6)} MB  ${path.relative(ROOT, f)}`);
  }
  console.log('\n發布：node tools/release-desktop.mjs');
}
