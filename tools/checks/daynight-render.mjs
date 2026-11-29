// daynight-render.mjs — 2026-11-28 使用者:「只要渲染畫面要有白天黑夜，其他維持原狀」。
//   驗的是「畫面」:真實時鐘驅動的夜色覆蓋層(正片疊底)——
//     * 06:00–18:00 全亮(不透明度 0)
//     * 18:00 起漸暗，00:00 最深，06:00 回到全亮
//     * 覆蓋層 pointer-events:none、z-index 2(在畫布上、HUD 下)：HUD 不會跟著變暗、也不會擋點擊
//     * 夜裡畫面真的變暗變藍(截圖平均亮度明顯下降)
//     * 其他維持原狀:沒有晝夜時鐘、沒有「夜晚變暗」設定、不影響遊戲狀態
//   相位由 globalThis.__mistvaleNightPhase 固定(0 = 06:00、0.5 = 18:00、0.75 = 00:00)。
import * as L from './fix-a-lib.mjs';
const srv = await L.startServer(); const browser = await L.launch();
const fails = [], oks = []; const fix = m => fails.push(m), ok = m => oks.push(m);

const lum = buf => buf;   // 佔位:亮度在頁內用 canvas 算
async function brightness(page, png) {
  return page.evaluate(async src => {
    const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + src; });
    const c = document.createElement('canvas'); c.width = 240; c.height = 150;
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    const d = g.getImageData(0, 0, c.width, c.height).data;
    let sum = 0, n = 0;
    for (let i = 0; i < d.length; i += 4) { sum += 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]; n++; }
    return +(sum / n).toFixed(1);
  }, png.toString('base64'));
}

for (const [label, view] of [['desktop', L.VIEWS.desktop], ['phone', L.VIEWS.phone]]) {
  const page = await L.newCtx(browser, view).then(c => c.newPage());
  const errs = []; page.on('pageerror', e => errs.push(String(e).slice(0, 160)));
  await L.boot(page, srv.url);
  await page.evaluate(() => { globalThis.__mistvaleGame.state.paused = true; });
  const setPhase = async h => {
    await page.evaluate(h => { globalThis.__mistvaleNightPhase = (((h - 6 + 24) % 24) / 24); }, h);
    await page.waitForTimeout(650);
    return page.evaluate(() => {
      const el = document.querySelector('#night-tint');
      const cs = el ? getComputedStyle(el) : null;
      return { st: globalThis.__mistvaleNight, op: cs ? +cs.opacity : null, blend: cs?.mixBlendMode, pe: cs?.pointerEvents, z: cs?.zIndex,
        hudZ: getComputedStyle(document.querySelector('#topbar')).zIndex };
    });
  };
  const noon = await setPhase(12), dusk = await setPhase(18.5), mid = await setPhase(21), night = await setPhase(0), dawn = await setPhase(6);

  !noon.op && noon.st?.strength === 0 ? ok(`${label}: 中午 12:00 全亮(夜色 0)`) : fix(`${label}: 中午沒全亮 op=${noon.op} strength=${noon.st?.strength}`);
  night.op > 0.8 && night.st.strength > 0.8 ? ok(`${label}: 午夜最深(opacity ${night.op.toFixed(2)})`) : fix(`${label}: 午夜不夠暗 op=${night.op} strength=${night.st?.strength}`);
  dusk.st.strength > 0.02 && dusk.st.strength < mid.st.strength && mid.st.strength < night.st.strength ? ok(`${label}: 18:30 → 21:00 → 00:00 漸暗`) : fix(`${label}: 漸暗曲線不對 ${dusk.st?.strength}/${mid.st?.strength}/${night.st?.strength}`);
  !dawn.op ? ok(`${label}: 06:00 回到全亮`) : fix(`${label}: 06:00 還暗著 op=${dawn.op}`);
  night.blend === 'multiply' ? ok(`${label}: 夜色用正片疊底(multiply)`) : fix(`${label}: blend=${night.blend}`);
  night.pe === 'none' ? ok(`${label}: 夜色層不吃點擊(pointer-events:none)`) : fix(`${label}: pointer-events=${night.pe}`);
  +night.z < +(night.hudZ || 10) ? ok(`${label}: 夜色層(z${night.z})在 HUD(z${night.hudZ})之下，HUD 不會跟著變暗`) : fix(`${label}: 夜色層蓋住 HUD(z${night.z} vs ${night.hudZ})`);

  // 畫面真的變暗:中午 vs 午夜的平均亮度
  await setPhase(12); const dayShot = await page.screenshot();
  await setPhase(0); const nightShot = await page.screenshot();
  const bDay = await brightness(page, dayShot), bNight = await brightness(page, nightShot);
  bNight < bDay * 0.72 ? ok(`${label}: 夜裡畫面真的變暗(平均亮度 ${bDay} → ${bNight})`) : fix(`${label}: 夜色沒讓畫面變暗(${bDay} → ${bNight})`);

  // 2026-11-29 使用者:「在左下 3D 按鈕區新增四個時段切換按鈕」→ 四顆單字鈕，按了就換畫面夜色
  const slots = await page.evaluate(() => [...document.querySelectorAll('#hd2d-cam [data-action=nightSlot]')].map(b => {
    const r = b.getBoundingClientRect();
    return { s: b.dataset.slot, t: b.textContent.trim(), aria: b.getAttribute('aria-label') || '', tip: b.dataset.tip || '', on: b.classList.contains('on'), w: Math.round(r.width), h: Math.round(r.height), x: r.x, y: r.y, r: r.right };
  }));
  const want = [['day', '白', 0], ['dusk', '昏', 0.263], ['night', '夜', 0.718], ['late', '深', 0.85]];
  slots.length === 4 ? ok(`${label}: 左下 3D 膠囊有時段鈕 4 顆(${slots.map(s => s.t).join(' ')})`) : fix(`${label}: 時段鈕 ${slots.length} 顆，應 4 顆`);
  const badSlot = want.filter(([k, ch]) => { const b = slots.find(s => s.s === k); return !b || b.t !== ch || !/時段/.test(b.aria) || !b.tip || b.w < 26; });
  badSlot.length ? fix(`${label}: 時段鈕缺漏/太小/沒標籤:${badSlot.map(b => b[0]).join(',')}`) : ok(`${label}: 時段鈕標籤齊全、尺寸 ${slots[0].w}×${slots[0].h}`);
  let overlap = '';
  for (let i = 1; i < slots.length; i++) if (slots[i].x < slots[i - 1].r - 0.5) overlap = slots[i].s;
  overlap ? fix(`${label}: 時段鈕重疊(${overlap})`) : ok(`${label}: 時段鈕沒有互相重疊`);
  const inView = slots.every(s => s.x >= 0 && s.r <= 1440 && s.y >= 0);
  const hintTop = await page.evaluate(() => { const h = document.querySelector('.map-hint'); if (!h) return null; const cs = getComputedStyle(h); return cs.display === 'none' ? null : Math.round(h.getBoundingClientRect().top); });
  inView ? ok(`${label}: 時段鈕都在畫面內`) : fix(`${label}: 時段鈕跑出畫面`);
  !hintTop || slots.every(s => s.y + s.h <= hintTop + 1) ? ok(`${label}: 時段鈕沒有壓到左下提示條`) : fix(`${label}: 時段鈕壓到左下提示條(鈕底 ${slots[0].y + slots[0].h} vs 提示 ${hintTop})`);
  for (const [k, ch, want3] of want) {
    await page.evaluate(k => document.querySelector(`#hd2d-cam [data-slot=${k}]`).click(), k);
    await page.waitForTimeout(420);
    const got = await page.evaluate(() => ({ st: globalThis.__mistvaleNight.strength, op: +getComputedStyle(document.querySelector('#night-tint')).opacity, on: [...document.querySelectorAll('#hd2d-cam [data-action=nightSlot].on')].map(b => b.dataset.slot) }));
    const near = (a, b) => Math.abs(a - b) <= 0.03;
    near(got.st, want3) && got.on.length === 1 && got.on[0] === k ? ok(`${label}: 按「${ch}」→ 夜色 ${got.st.toFixed(2)}(opacity ${got.op.toFixed(2)})`) : fix(`${label}: 按「${ch}」→ 夜色 ${got.st}(應 ${want3})、亮著 ${JSON.stringify(got.on)}`);
    if (k !== 'day') (await page.screenshot({ path: `output/ui-audit/cw/slot-${k}-${label}.png` })) && 0;
  }
  // 再按一次同一顆 → 回到跟真實時間
  await page.evaluate(() => document.querySelector('#hd2d-cam [data-slot=late]').click());
  await page.waitForTimeout(300);
  await page.evaluate(() => { globalThis.__mistvaleNightPhase = 0.25; });
  await page.waitForTimeout(600);
  const back = await page.evaluate(() => ({ on: [...document.querySelectorAll('#hd2d-cam [data-action=nightSlot].on')].map(b => b.dataset.slot), st: globalThis.__mistvaleNight.strength }));
  !back.on.length && back.st === 0 ? ok(`${label}: 再按一次 → 回到跟真實時間(自動模式)`) : fix(`${label}: 取消時段後沒回到自動(亮著 ${JSON.stringify(back.on)}, strength ${back.st})`);

  // 其他維持原狀:沒有晝夜時鐘、沒有「夜晚變暗」設定
  const extra = await page.evaluate(() => ({
    clock: !!document.querySelector('#day-clock,#day-num,#day-phase'),
    nightSetting: [...document.querySelectorAll('#modal-content strong')].some(e => /夜晚變暗/.test(e.textContent)),
  }));
  !extra.clock ? ok(`${label}: 沒有加回晝夜時鐘(其他維持原狀)`) : fix(`${label}: 又冒出晝夜時鐘`);
  !extra.nightSetting ? ok(`${label}: 設定頁沒有「夜晚變暗」(其他維持原狀)`) : fix(`${label}: 設定頁多了夜晚開關`);
  if (errs.length) fix(`${label}: 頁面錯誤 ${errs[0]}`);
  await page.close();
}
await browser.close(); srv.stop();
for (const m of oks) console.log('ok  ' + m);
for (const m of fails) console.log(' -  ' + m);
console.log(fails.length ? `\n${fails.length} FAILED` : '\nPASS daynight-render: 只有畫面有白天黑夜(真實時鐘)，其他維持原狀');
process.exit(fails.length ? 1 : 0);
