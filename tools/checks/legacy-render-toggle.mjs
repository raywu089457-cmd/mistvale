// legacy-render-toggle.mjs — (退路渲染器 ?renderer=hd2d1;預設的 HD-2D 全套由 cw-toggle.mjs 驗)
// Octopath render strength plus legacy Cinderwatch URL behavior.
// The settings slider now controls Octopath; ?cw=1 remains a separate legacy comparison mode.
import * as L from './fix-a-lib.mjs';
const srv = await L.startServer(); const browser = await L.launch();
const fails = [], oks = []; const fix = m => fails.push(m), ok = m => oks.push(m);
const BASE = srv.url.includes('?') ? srv.url : srv.url + '?';

async function open(qs) {
  const page = await L.newCtx(browser, L.VIEWS.desktop).then(c => c.newPage());
  await page.goto(`${BASE}preview=1&noscale=1&renderer=hd2d1${qs}`, { waitUntil: 'commit', timeout: 120000 });
  await page.waitForFunction(() => globalThis.__mistvaleGame && globalThis.__mistvaleHD2D?.()?.mode !== 'gl2d', null, { timeout: 90000 });
  await page.waitForTimeout(1200);
  await page.evaluate(() => document.querySelector('#title-screen')?.remove());
  await page.waitForTimeout(400);
  await page.evaluate(() => document.querySelector('#modal-backdrop:not(.hidden) [data-action=close]')?.click());
  await page.evaluate(() => { const s = globalThis.__mistvaleGame.state; s.paused = true; s.time = 60; });
  await page.waitForTimeout(700);
  return page;
}

async function dragTo(page, v) {
  await L.act(page, 'settings'); await page.waitForTimeout(350);
  await page.evaluate(() => { const b = document.querySelector('#modal-content [data-action=toggleQuality]'); if (b && b.getAttribute('aria-expanded') !== 'true') b.click(); });
  await page.waitForTimeout(350);
  const okSlider = await page.evaluate(v => {
    const el = document.querySelector('#modal-content #cw-strength');
    if (!el) return false;
    el.value = String(v);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }, v);
  await page.waitForTimeout(500);
  const st = await page.evaluate(() => ({ hd: globalThis.__mistvaleHD2D?.(), cw: globalThis.__mistvaleCW?.() }));
  await page.evaluate(() => document.querySelector('#modal-content [data-action=close],#modal-foot [data-action=close]')?.click());
  await page.waitForTimeout(250);
  return { okSlider, ...st };
}

// A. Legacy Cinderwatch URLs still select the old pipeline.
{
  const page = await open('&cw=1');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  b.on === true && b.pinned === true ? ok('?cw=1 仍可開啟 legacy Cinderwatch') : fix(`?cw=1 開場不對:${JSON.stringify(b)}`);
  const off = await dragTo(page, 0);
  off.okSlider && off.hd?.octopathStrength === 0 && off.cw?.on === true
    ? ok('?cw=1 下拉桿只改 Octopath 強度，不會誤關 legacy Cinderwatch')
    : fix(`legacy 模式下滑桿狀態不對:${JSON.stringify(off)}`);
  await page.close();
}
{
  const page = await open('&cw=0');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  b.on === false ? ok('?cw=0 開場是 Octopath') : fix(`?cw=0 開場不對:${JSON.stringify(b)}`);
  await page.close();
}

// B. Default Octopath slider applies immediately and persists outside the save format.
{
  const page = await open('');
  const b = await page.evaluate(() => globalThis.__mistvaleHD2D?.());
  b.mode === 'hd2d-octopath' && b.octopath === true ? ok('?renderer=hd2d1 預設 hd2d-octopath') : fix(`預設模式不對:${JSON.stringify(b)}`);
  const off = await dragTo(page, 0);
  off.okSlider && off.hd?.octopathStrength === 0 ? ok('拉到 0 即時關閉 Octopath 後處理') : fix(`拉到 0 無效:${JSON.stringify(off.hd)}`);
  const stored0 = await page.evaluate(() => localStorage.getItem('mistvale-octopath-strength'));
  stored0 === '0' ? ok('change 後寫入 mistvale-octopath-strength') : fix(`沒存:${stored0}`);
  const mid = await dragTo(page, 60);
  Math.abs((mid.hd?.octopathStrength ?? -1) - 0.6) < 0.01 ? ok('拉到 60 → octopathStrength=0.6') : fix(`60 的強度=${mid.hd?.octopathStrength}`);
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => globalThis.__mistvaleGame && globalThis.__mistvaleHD2D?.()?.mode !== 'gl2d', null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => globalThis.__mistvaleHD2D?.());
  Math.abs((after.octopathStrength ?? -1) - 0.6) < 0.01 ? ok('重載後強度仍是 60') : fix(`重載後強度=${after.octopathStrength}`);
  await page.close();
}

// C. Strength 100 and 0 must produce visibly different frames.
{
  const page = await open('');
  await dragTo(page, 100);
  await page.waitForTimeout(900);
  const full = await page.screenshot();
  await dragTo(page, 0);
  await page.waitForTimeout(900);
  const zero = await page.screenshot();
  const diff = await page.evaluate(async ([a, b]) => {
    const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + src; });
    const [ia, ib] = await Promise.all([load(a), load(b)]);
    const c = document.createElement('canvas'); c.width = 360; c.height = 225;
    const g = c.getContext('2d', { willReadFrequently: true });
    const px = img => { g.clearRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height); return g.getImageData(0, 0, c.width, c.height).data; };
    const A = px(ia), B = px(ib); let n = 0, sum = 0, big = 0;
    for (let i = 0; i < A.length; i += 4) { const d = Math.max(Math.abs(A[i] - B[i]), Math.abs(A[i + 1] - B[i + 1]), Math.abs(A[i + 2] - B[i + 2])); sum += d; if (d > 8) big++; n++; }
    return { mean: sum / n, bigPct: big / n * 100 };
  }, [full.toString('base64'), zero.toString('base64')]);
  diff.bigPct >= 20 ? ok(`Octopath 100 與 0 明顯不同(${diff.bigPct.toFixed(0)}% 像素差 >8、平均差 ${diff.mean.toFixed(1)}/255)`)
    : fix(`Octopath 100 與 0 太像(${diff.bigPct.toFixed(0)}% 像素差 >8)`);
  await page.close();
}

await browser.close(); srv.stop();
for (const m of oks) console.log('ok  ' + m);
for (const m of fails) console.log(' -  ' + m);
console.log(fails.length ? `\n${fails.length} FAILED` : '\nPASS legacy-render-toggle: Octopath 拉桿生效、記得、畫面明顯不同；legacy Cinderwatch 網址仍可用');
process.exit(fails.length ? 1 : 0);
