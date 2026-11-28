// cw-toggle.mjs — Cinderwatch 渲染開關的行為:網址 ?cw=0／?cw=1 只決定開場預設；玩家在設定頁親手切換一定要生效，
//   而且開/關的畫面必須真的不一樣(同一頁同一世界切換，逐像素比對)。這支就是「有跟沒有 cw 看起來差不多」的回歸檢查。
//   2026-11-23:以前 setCinderwatch 看到 fromSettings && URL_CW_PINNED 就直接 return → 網址帶 ?cw=1 時設定頁切「關」完全沒反應。
import * as L from './fix-a-lib.mjs';
const srv = await L.startServer(); const browser = await L.launch();
const fails = [], oks = []; const fix = m => fails.push(m), ok = m => oks.push(m);
const BASE = srv.url.includes('?') ? srv.url : srv.url + '?';

async function open(qs) {
  const page = await L.newCtx(browser, L.VIEWS.desktop).then(c => c.newPage());
  await page.goto(`${BASE}preview=1&noscale=1${qs}`, { waitUntil: 'commit', timeout: 120000 });
  await page.waitForFunction(() => globalThis.__mistvaleGame, null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.querySelector('#title-screen')?.remove());
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('#modal-backdrop:not(.hidden) [data-action=close]')?.click());
  await page.evaluate(() => { const s = globalThis.__mistvaleGame.state; s.paused = true; s.time = 60; });
  await page.waitForTimeout(700);
  return page;
}
// 跟設定頁同一條路:setOpt → setSetting → applySettings({cwUser:true})
const userToggle = (page, on) => page.evaluate(on => {
  const b = document.createElement('button');
  b.dataset.action = 'setOpt'; b.dataset.key = 'cwMode'; b.dataset.value = on ? '1' : '0';
  b.style.display = 'none'; document.body.append(b); b.click(); b.remove();
  return globalThis.__mistvaleCW?.();
}, on);

// ── A. 網址 ?cw=1:開場是開；玩家切「關」要真的關 ──
{
  const page = await open('&cw=1');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  b.on === true && b.pinned === true ? ok('?cw=1 開場 cw 是開、pinned=true') : fix(`?cw=1 開場不對:${JSON.stringify(b)}`);
  const a = await userToggle(page, false);
  a.on === false ? ok('?cw=1 下玩家在設定頁切「關」→ 真的關掉(以前會被 URL 壓住)') : fix(`?cw=1 下切關無效，on 仍為 ${a.on}`);
  const again = await userToggle(page, true);
  again.on === true ? ok('同一個網址再切回「開」也生效') : fix('切回開無效');
  await page.close();
}
// ── B. 網址 ?cw=0:開場是關；玩家切「開」要真的開 ──
{
  const page = await open('&cw=0');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  b.on === false ? ok('?cw=0 開場 cw 是關') : fix(`?cw=0 開場不對:${JSON.stringify(b)}`);
  const a = await userToggle(page, true);
  a.on === true ? ok('?cw=0 下玩家切「開」→ 真的開起來') : fix('?cw=0 下切開無效');
  await page.close();
}
// ── C. 沒有網址 pin:玩家切換生效，而且開場不會被存檔以外的東西覆蓋 ──
{
  const page = await open('');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  b.pinned === false ? ok('沒有網址 pin(pinned=false)') : fix(`不該 pinned:${JSON.stringify(b)}`);
  const off = await userToggle(page, false);
  off.on === false ? ok('一般網址切「關」生效') : fix('一般網址切關無效');
  const on = await userToggle(page, true);
  on.on === true ? ok('一般網址切「開」生效') : fix('一般網址切開無效');
  await page.close();
}
// ── D. 開與關的畫面真的不同(不是「看起來差不多」) ──
{
  const page = await open('');
  await page.evaluate(() => globalThis.__mistvaleCW?.({ on: true, weather: false }));
  await page.waitForTimeout(900);
  const on = await page.screenshot();
  await page.evaluate(() => globalThis.__mistvaleCW?.({ on: false }));
  await page.waitForTimeout(900);
  const off = await page.screenshot();
  const sameBytes = on.length === off.length && on.equals(off);
  if (sameBytes) fix('cw 開與關的截圖位元組完全相同');
  else {
    // 粗算:兩張圖大小差別代表雜訊/細節量不同；再用頁內 canvas 取樣比對
    const diff = await page.evaluate(async ([a, b]) => {
      const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + src; });
      const [ia, ib] = await Promise.all([load(a), load(b)]);
      const c = document.createElement('canvas'); c.width = 360; c.height = 225;
      const g = c.getContext('2d', { willReadFrequently: true });
      const px = img => { g.clearRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height).data; };
      const A = px(ia), B = px(ib); let n = 0, sum = 0, big = 0;
      for (let i = 0; i < A.length; i += 4) { const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2])); sum += d; if (d > 8) big++; n++; }
      return { mean: sum / n, bigPct: big / n * 100 };
    }, [on.toString('base64'), off.toString('base64')]);
    diff.bigPct >= 40 ? ok(`cw 開/關畫面明顯不同(${diff.bigPct.toFixed(0)}% 像素差 >8、平均差 ${diff.mean.toFixed(1)}/255)`)
      : fix(`cw 開/關畫面太像(${diff.bigPct.toFixed(0)}% 像素差 >8、平均差 ${diff.mean.toFixed(1)}/255) — 預設調色又變回太保守`);
  }
  await page.close();
}
await browser.close(); srv.stop();
for (const m of oks) console.log('ok  ' + m);
for (const m of fails) console.log(' -  ' + m);
console.log(fails.length ? `\n${fails.length} FAILED` : '\nPASS cw-toggle: 網址 pin 只決定開場預設、玩家切換一定生效、開與關的畫面明顯不同');
process.exit(fails.length ? 1 : 0);
