// cw-toggle.mjs — Cinderwatch 渲染強度(0–100 拉桿)的行為:
//   網址 ?cw=0／?cw=1 只決定開場預設；玩家在設定頁拉過拉桿一定要生效，而且要記得。
//   開到滿與拉到 0 的畫面必須真的不一樣(同一頁同一世界切換，逐像素比對)。
//   2026-11-23:以前是開/關兩顆鈕，網址帶 ?cw=1 時設定頁切「關」被 setCinderwatch 靜默忽略 → 「有跟沒有看起來差不多」。
import * as L from './fix-a-lib.mjs';
const srv = await L.startServer(); const browser = await L.launch();
const fails = [], oks = []; const fix = m => fails.push(m), ok = m => oks.push(m);
const BASE = srv.url.includes('?') ? srv.url : srv.url + '?';
// 新管線(HD-2D 全套)沒有「關閉」狀態:效果強度 0 = 全部內插到中性(on 恆為 true)。舊管線拉到 0 = on:false。
// 兩者都算「關」:on===false 或 strength≈0;「開」:on===true 且 strength>0。驗的仍是同一件事——玩家拉的值一定生效、不被網址壓住。
const isOff = st => !!st && (st.on === false || (typeof st.strength === 'number' && st.strength <= 0.001));
const isOn = st => !!st && st.on === true && !(typeof st.strength === 'number' && st.strength <= 0.001);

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
// 玩家真正的路徑:設定 → 畫面與效能(展開) → 拉 #cw-strength → input(即時套用) + change(存)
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
  const st = await page.evaluate(() => globalThis.__mistvaleCW?.());
  await page.evaluate(() => document.querySelector('#modal-content [data-action=close],#modal-foot [data-action=close]')?.click());
  await page.waitForTimeout(250);
  return { okSlider, st };
}

// ── A. 網址 ?cw=1:開場是開；玩家拉到 0 要真的關 ──
{
  const page = await open('&cw=1');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  isOn(b) && b.pinned === true ? ok('?cw=1 開場 cw 是開、pinned=true') : fix(`?cw=1 開場不對:${JSON.stringify(b)}`);
  const a = await dragTo(page, 0);
  a.okSlider && isOff(a.st) ? ok('?cw=1 下拉到 0 → 真的關掉(以前會被 URL 壓住)') : fix(`?cw=1 下拉到 0 沒關:on=${a.st?.on}`);
  const again = await dragTo(page, 100);
  isOn(again.st) ? ok('同一個網址再拉到 100 也生效') : fix('再拉到 100 無效');
  await page.close();
}
// ── B. 網址 ?cw=0:開場是關；玩家拉到 100 要真的開 ──
{
  const page = await open('&cw=0');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  isOff(b) ? ok('?cw=0 開場 cw 是關') : fix(`?cw=0 開場不對:${JSON.stringify(b)}`);
  const a = await dragTo(page, 100);
  isOn(a.st) ? ok('?cw=0 下拉到 100 → 真的開起來') : fix('?cw=0 下拉到 100 無效');
  await page.close();
}
// ── C. 沒有網址 pin:拉桿生效、放開才存、重載後記得 ──
{
  const page = await open('');
  const b = await page.evaluate(() => globalThis.__mistvaleCW?.());
  b.pinned === false ? ok('沒有網址 pin(pinned=false)') : fix(`不該 pinned:${JSON.stringify(b)}`);
  const off = await dragTo(page, 0);
  isOff(off.st) ? ok('一般網址拉到 0 生效') : fix('拉到 0 無效');
  const stored0 = await page.evaluate(() => localStorage.getItem(__mistvaleView.hd2dRenderer()?.isFull ? 'mistvale-hd2d-strength' : 'mistvale-cw-strength'));
  stored0 === '0' ? ok('放開(change)才寫進 localStorage') : fix(`沒存:${stored0}`);
  const mid = await dragTo(page, 60);
  Math.abs((mid.st.strength ?? -1) - 0.6) < 0.01 ? ok('拉到 60 → strength=0.6') : fix(`60 的 strength=${mid.st?.strength}`);
  await page.reload({ waitUntil: 'commit' });
  await page.waitForFunction(() => globalThis.__mistvaleGame, null, { timeout: 90000 });
  await page.waitForTimeout(1500);
  const after = await page.evaluate(() => globalThis.__mistvaleCW?.());
  Math.abs((after.strength ?? -1) - 0.6) < 0.01 ? ok('重新載入後強度仍是 60') : fix(`重載後 strength=${after.strength}`);
  await page.close();
}
// ── E. 預設強度:新渲染器 100%(自己的 key),退路渲染器(?renderer=hd2d1)100%(mistvale-octopath-strength,2026-12-01 起);舊 key 有值時新渲染器仍是 100% ──
{
  const strengthOf = page => page.evaluate(() => { const h = __mistvaleView.hd2dRenderer?.(); return h ? { full: !!h.isFull, s: h.getCwStrength() } : null; });
  const fresh = async qs => { const page = await open(qs); const r = await strengthOf(page); return { page, r }; };
  { const { page, r } = await fresh(''); r?.full && Math.abs(r.s - 1) < 1e-6 ? ok('乾淨 localStorage 開機:新渲染器強度 = 1') : fix(`新渲染器預設強度不是 1:${JSON.stringify(r)}`); await page.close(); }
  { const { page } = await fresh('&renderer=hd2d1'); const o = await page.evaluate(() => { const h = __mistvaleView.hd2dRenderer?.(); return h ? { full: !!h.isFull, s: h.getOctopathStrength?.() } : null; }); o && !o.full && Math.abs(o.s - 1) < 1e-6 ? ok('乾淨 localStorage 開機:退路渲染器(hd2d1)強度 = 1(自己的 key),沒被動到') : fix(`退路渲染器預設強度不對:${JSON.stringify(o)}`); await page.close(); }
  { // 舊 key 有值(30、0)時,新渲染器仍是 100%;新 key 有值時照新 key
    const page = await open('');
    for (const old of ['30', '0']) {
      await page.evaluate(v => localStorage.setItem('mistvale-cw-strength', v), old);
      await page.reload({ waitUntil: 'commit' }); await page.waitForFunction(() => globalThis.__mistvaleGame, null, { timeout: 90000 }); await page.waitForTimeout(1500);
      const r = await strengthOf(page); r?.full && Math.abs(r.s - 1) < 1e-6 ? ok(`舊 key mistvale-cw-strength=${old} 時新渲染器仍是 1`) : fix(`舊 key ${old} 壓到新渲染器:${JSON.stringify(r)}`);
    }
    await page.evaluate(() => { localStorage.setItem('mistvale-hd2d-strength', '55'); });
    await page.reload({ waitUntil: 'commit' }); await page.waitForFunction(() => globalThis.__mistvaleGame, null, { timeout: 90000 }); await page.waitForTimeout(1500);
    const r2 = await strengthOf(page); r2?.full && Math.abs(r2.s - 0.55) < 1e-6 ? ok('新 key mistvale-hd2d-strength=55 → 0.55') : fix(`新 key 沒生效:${JSON.stringify(r2)}`);
    const keep = await page.evaluate(() => localStorage.getItem('mistvale-cw-strength')); keep === '0' ? ok('新渲染器不改寫舊 key') : fix(`舊 key 被改寫:${keep}`);
    await page.close();
  }
}
// ── D. 拉到 0 與拉到 100 的畫面真的不同(不是「看起來差不多」) ──
{
  const page = await open('');
  await page.evaluate(() => globalThis.__mistvaleCW?.({ on: true }) && globalThis.__mistvaleView === undefined);
  await dragTo(page, 100);
  await page.evaluate(() => globalThis.__mistvaleCW?.({ weather: false }));
  await page.waitForTimeout(900);
  const full = await page.screenshot();
  await dragTo(page, 0);
  await page.waitForTimeout(900);
  const zero = await page.screenshot();
  const sameBytes = full.length === zero.length && full.equals(zero);
  if (sameBytes) fix('強度 100 與 0 的截圖位元組完全相同');
  else {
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
    // 舊管線:≥40% 像素差 >8。新管線(只有後處理內插到中性,場景不變)實測 40–41%、平均差 8.6,在 40% 邊緣抖動,所以也接受「平均差 ≥ 6/255」
    diff.bigPct >= 40 || diff.mean >= 6 ? ok(`強度 100 與 0 的畫面明顯不同(${diff.bigPct.toFixed(0)}% 像素差 >8、平均差 ${diff.mean.toFixed(1)}/255)`)
      : fix(`強度 100 與 0 太像(${diff.bigPct.toFixed(0)}% 像素差 >8) — 內插區間又被調回太保守`);
  }
  await page.close();
}
await browser.close(); srv.stop();
for (const m of oks) console.log('ok  ' + m);
for (const m of fails) console.log(' -  ' + m);
console.log(fails.length ? `\n${fails.length} FAILED` : '\nPASS cw-toggle: 網址 pin 只決定開場預設、拉桿一定生效且記得、100 與 0 的畫面明顯不同');
process.exit(fails.length ? 1 : 0);
