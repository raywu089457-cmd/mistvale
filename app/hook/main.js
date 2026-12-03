// Mistvale app hook — 只在 Tauri 殼裡執行，網頁版完全不受影響。
// 打包時由 tools/app-dist.mjs 用 esbuild 併成 dist-app/app-hook.js，index.html 用 <script defer> 載入。
import { notifyAppReady, check, download, currentBundle } from 'tauri-plugin-hot-update-api';
import { check as shellCheck } from '@tauri-apps/plugin-updater';

const log = (...a) => console.log('[mistvale-app]', ...a);

async function contentOta() {
  // 一定要先 ack：把「目前跑的這包」提交為 last-known-good，
  // 沒 ack 的包下次啟動會被判定失敗並回滾（docs/APP-PACKAGING.md §6.2）。
  try { await notifyAppReady(); } catch (e) { log('notifyAppReady failed', e); }

  const cur = await currentBundle().catch(() => null);
  if (cur) log('bundle', cur.source, 'v' + cur.version, 'seq', cur.seq);

  const r = await check();
  if (r.status !== 'available') { log('content', r.status); return; }

  log('content available', r.version);
  const d = await download();     // staged → 下次冷啟動生效
  log('content download', d.status, d.version || '');
  if (d.status === 'staged') document.documentElement.dataset.mistvaleUpdatePending = d.version || '1';
}

async function shellUpdate() {
  // 外殼（原生）更新只有桌機有。這裡只查、不自動安裝：Windows 安裝時行程會被結束，
  // 正在玩的玩家會被踢掉，所以只記錄下來，UI 之後再決定要不要提示（docs §7.1）。
  try {
    const u = await shellCheck();
    if (!u) { log('shell up to date'); return; }
    log('shell update available', u.version);
    window.__mistvaleShellUpdate = { version: u.version, notes: u.body, install: () => u.downloadAndInstall() };
  } catch (e) { log('shell check skipped', e && e.message ? e.message : e); }
}

(async () => {
  try { await contentOta(); } catch (e) { log('content OTA failed', e && e.message ? e.message : e); }
  try { await shellUpdate(); } catch (e) { log('shell update failed', e && e.message ? e.message : e); }
})();
