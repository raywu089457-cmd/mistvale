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
      return { st: globalThis.__mistvaleNightStrength, on: globalThis.__mistvaleNight?.on, op: cs ? +cs.opacity : null, blend: cs?.mixBlendMode, pe: cs?.pointerEvents, z: cs?.zIndex,
        hudZ: getComputedStyle(document.querySelector('#topbar')).zIndex };
    });
  };
  const noon = await setPhase(12), dusk = await setPhase(18.5), mid = await setPhase(21), night = await setPhase(0), dawn = await setPhase(6);

  !noon.op && noon.st === 0 ? ok(`${label}: 中午 12:00 全亮(夜色 0)`) : fix(`${label}: 中午沒全亮 op=${noon.op} strength=${noon.st}`);

  // 2026-11-29:cw 開著時夜色改由著色器乘(CW_COMP 的 uNightMul，DOM 覆蓋層關掉)，窗光才不會被壓成灰
  await setPhase(0);
  const shaderNight = await page.evaluate(() => { const c = globalThis.__mistvaleCW?.(); return c ? { on: c.on, mul: c.nightMul, ok: c.nightMulOk } : null; });
  { const dark = night.st > 0.8 && (night.op > 0.8 || (shaderNight?.on && shaderNight.mul && shaderNight.mul[2] < 0.75));
    dark ? ok(`${label}: 午夜最深(${night.op > 0.8 ? 'DOM 覆蓋層 ' + night.op.toFixed(2) : '著色器夜色 ' + JSON.stringify(shaderNight.mul)})`) : fix(`${label}: 午夜不夠暗 op=${night.op} strength=${night.st} cw=${JSON.stringify(shaderNight)}`); }
  dusk.st > 0.02 && dusk.st < mid.st && mid.st < night.st ? ok(`${label}: 18:30 → 21:00 → 00:00 漸暗`) : fix(`${label}: 漸暗曲線不對 ${dusk.st}/${mid.st}/${night.st}`);
  !dawn.op ? ok(`${label}: 06:00 回到全亮`) : fix(`${label}: 06:00 還暗著 op=${dawn.op}`);
  night.blend === 'multiply' ? ok(`${label}: 夜色層是正片疊底(multiply)`) : fix(`${label}: blend=${night.blend}`);
  night.pe === 'none' ? ok(`${label}: 夜色層不吃點擊(pointer-events:none)`) : fix(`${label}: pointer-events=${night.pe}`);
  +night.z < +(night.hudZ || 10) ? ok(`${label}: 夜色層(z${night.z})在 HUD(z${night.hudZ})之下，HUD 不會跟著變暗`) : fix(`${label}: 夜色層蓋住 HUD(z${night.z} vs ${night.hudZ})`);

  // 畫面真的變暗:中午 vs 午夜的平均亮度
  // 新管線的色調/天空參數是指數趨近(幾秒才到位),固定等 650 ms 會量到過渡中的畫面:改成亮度連續兩次差 < 1.5 才算到位(最多 8 秒);門檻 0.80 不變
  const settled = async h => { await setPhase(h); let prev = -1e9, shot, b; for (let i = 0; i < 16; i++) { shot = await page.screenshot(); b = await brightness(page, shot); if (Math.abs(b - prev) < 1.5) break; prev = b; await page.waitForTimeout(500); } return { shot, b }; };
  const dayS = await settled(12), nightS = await settled(0);
  const bDay = dayS.b, bNight = nightS.b;
  bNight < bDay * 0.80 ? ok(`${label}: 夜裡畫面真的變暗(平均亮度 ${bDay} → ${bNight})`) : fix(`${label}: 夜色沒讓畫面變暗(${bDay} → ${bNight})`);

  // 2026-11-29 使用者:「在 3d 左下角按鈕區裡面做滑桿調整亮度 最大值用允許最大值」
  await page.evaluate(() => document.querySelector('#hd2d-cam [data-action=camMenu]').click());
  await page.waitForTimeout(350);
  const br = await page.evaluate(() => {
    const el = document.querySelector('#cam-night');
    if (!el) return null;
    const r = el.getBoundingClientRect(), o = el.parentElement.querySelector('output');
    return { type: el.type, min: +el.min, max: +el.max, val: +el.value, w: Math.round(r.width), h: Math.round(r.height),
      aria: el.getAttribute('aria-label') || '', out: o ? o.textContent : '', vis: getComputedStyle(el).display !== 'none' };
  });
  br && br.type === 'range' && br.min === 0 && br.max === 100 && br.h >= 43.5 && br.w > 80 && /亮度/.test(br.aria) && br.out
    ? ok(`${label}: 3D 膠囊有亮度拉桿 0~100(高 ${br.h}、預設 ${br.val}%、顯示 ${br.out})`) : fix(`${label}: 亮度拉桿不對 ${JSON.stringify(br)}`);
  const setBr = async v => { await page.evaluate(v => { const el = document.querySelector('#cam-night'); el.value = String(v); el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true })); }, v); await page.waitForTimeout(700); };
  await page.evaluate(() => { globalThis.__mistvaleNightPhase = 0.75; });
  await page.waitForTimeout(700);
  const mean = async () => {
    const png = await page.screenshot();
    return page.evaluate(async src => {
      const img = await new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + src; });
      const c = document.createElement('canvas'); c.width = 240; c.height = 150; const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(img, 0, 0, c.width, c.height); const px = g.getImageData(0, 0, c.width, c.height).data;
      let s = 0, n = 0; for (let i = 0; i < px.length; i += 4) { s += 0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]; n++; } return +(s / n).toFixed(1);
    }, png.toString('base64'));
  };
  const grab = async () => (await page.screenshot()).toString('base64');
  const diffPct = async (a, b) => page.evaluate(async ([sa, sb]) => {
    const load = src => new Promise(r => { const i = new Image(); i.onload = () => r(i); i.src = 'data:image/png;base64,' + src; });
    const [ia, ib] = await Promise.all([load(sa), load(sb)]);
    const c = document.createElement('canvas'); c.width = 320; c.height = 200; const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(ia, 0, 0, c.width, c.height); const da = g.getImageData(0, 0, c.width, c.height).data;
    g.clearRect(0, 0, c.width, c.height); g.drawImage(ib, 0, 0, c.width, c.height); const db = g.getImageData(0, 0, c.width, c.height).data;
    let hot = 0, n = 0;
    for (let i = 0; i < da.length; i += 4) {
      const la = 0.2126 * da[i] + 0.7152 * da[i + 1] + 0.0722 * da[i + 2], lb = 0.2126 * db[i] + 0.7152 * db[i + 1] + 0.0722 * db[i + 2];
      n++; if (lb - la > 10) hot++;   // 變亮的像素(窗光/燈火)
    }
    return +(hot / n * 1000).toFixed(1);
  }, [a, b]);
  await setBr(0); const shot0 = await grab();
  const at0 = await page.evaluate(() => { const c = globalThis.__mistvaleCW(); return { b: c.nightBright, lamp: c.lampGain }; });
  await setBr(100); const shot100 = await grab();
  const b0 = 0, b100 = await diffPct(shot0, shot100);
  const at100 = await page.evaluate(() => { const c = globalThis.__mistvaleCW(); return { b: c.nightBright, lamp: c.lampGain, mul: c.nightMul, ok: c.nightMulOk }; });
  at0.b === 0 && at100.b === 1 && at100.lamp >= 1.55 ? ok(`${label}: 拉到 100% 就是允許最大值(燈火 ${at0.lamp} → ${at100.lamp}，夜色乘數 ${JSON.stringify(at100.mul)})`) : fix(`${label}: 亮度最大值沒到上限 ${JSON.stringify([at0, at100])}`);
  b100 > 6 ? ok(`${label}: 100% 比 0% 明顯亮(${b100} 個像素變亮 / 千)`) : fix(`${label}: 亮度拉桿效果看不出來(只有 ${b100} / 千 個像素變亮)`);
  await page.evaluate(() => { try { localStorage.removeItem('mistvale-night-bright'); } catch (e) { } });

  // 2026-11-29 使用者:「在左下 3D 按鈕區新增四個時段切換按鈕」→ 四顆單字鈕，按了就換畫面夜色
  const camera = page.locator('#hd2d-cam');
  const toggle = camera.locator('[data-action=camMenu]');
  if (await toggle.getAttribute('aria-expanded') === 'true') await toggle.click();
  const visibleSlots = camera.locator('[data-action=nightSlot]:visible');
  if (view.mobile) {
    if (await visibleSlots.count()) fix('Phone: time buttons should collapse with the camera menu');
    await toggle.tap();
  }
  if (await visibleSlots.count() !== 4) fix(label + ': expected four visible time buttons');
  const slots = await page.evaluate(() => [...document.querySelectorAll('#hd2d-cam [data-action=nightSlot]')].map(b => {
    const r = b.getBoundingClientRect();
    return { s: b.dataset.slot, t: b.textContent.trim(), aria: b.getAttribute('aria-label') || '', tip: b.dataset.tip || '', on: b.classList.contains('on'), w: Math.round(r.width), h: Math.round(r.height), x: r.x, y: r.y, r: r.right };
  }));
  const want = [['day', '白', 0], ['dusk', '昏', 0.309], ['night', '夜', 0.844], ['late', '深', 1.0]];   // 夜色強度 0..1(世界那邊的夜色層再乘 0.85)
  slots.length === 4 ? ok(`${label}: 左下 3D 膠囊有時段鈕 4 顆(${slots.map(s => s.t).join(' ')})`) : fix(`${label}: 時段鈕 ${slots.length} 顆，應 4 顆`);
  const badSlot = want.filter(([k, ch]) => { const b = slots.find(s => s.s === k); return !b || b.t !== ch || !/時段/.test(b.aria) || !b.tip || b.w < 26; });
  badSlot.length ? fix(`${label}: 時段鈕缺漏/太小/沒標籤:${badSlot.map(b => b[0]).join(',')}`) : ok(`${label}: 時段鈕標籤齊全、尺寸 ${slots[0].w}×${slots[0].h}`);
  let overlap = '';
  for (let i = 1; i < slots.length; i++) if (slots[i].x < slots[i - 1].r - 0.5) overlap = slots[i].s;
  overlap ? fix(`${label}: 時段鈕重疊(${overlap})`) : ok(`${label}: 時段鈕沒有互相重疊`);
  const inView = slots.every(s => s.x >= 0 && s.r <= view.w && s.y >= 0 && s.y + s.h <= view.h);
  const hintTop = await page.evaluate(() => { const h = document.querySelector('.map-hint'); if (!h) return null; const cs = getComputedStyle(h); return cs.display === 'none' ? null : Math.round(h.getBoundingClientRect().top); });
  inView ? ok(`${label}: 時段鈕都在畫面內`) : fix(`${label}: 時段鈕跑出畫面`);
  !hintTop || slots.every(s => s.y + s.h <= hintTop + 1) ? ok(`${label}: 時段鈕沒有壓到左下提示條`) : fix(`${label}: 時段鈕壓到左下提示條(鈕底 ${slots[0].y + slots[0].h} vs 提示 ${hintTop})`);
  const selectSlot = async k => {
    const button = camera.locator('[data-slot=' + k + ']');
    if (view.mobile && !await button.isVisible()) await toggle.tap();
    if (view.mobile) await button.tap(); else await button.click();
  };
  for (const [k, ch, want3] of want) {
    await selectSlot(k);
    await page.waitForTimeout(420);
    const got = await page.evaluate(() => ({ st: globalThis.__mistvaleNightStrength, op: +getComputedStyle(document.querySelector('#night-tint')).opacity, on: [...document.querySelectorAll('#hd2d-cam [data-action=nightSlot].on')].map(b => b.dataset.slot) }));
    const near = (a, b) => Math.abs(a - b) <= 0.03;
    near(got.st, want3) && got.on.length === 1 && got.on[0] === k ? ok(`${label}: 按「${ch}」→ 夜色 ${got.st.toFixed(2)}(opacity ${got.op.toFixed(2)})`) : fix(`${label}: 按「${ch}」→ 夜色 ${got.st}(應 ${want3})、亮著 ${JSON.stringify(got.on)}`);
    if (k !== 'day') (await page.screenshot({ path: `output/ui-audit/cw/slot-${k}-${label}.png` })) && 0;
  }
  // 再按一次同一顆 → 回到跟真實時間
  await selectSlot('late');
  await page.waitForTimeout(300);
  await page.evaluate(() => { globalThis.__mistvaleNightPhase = 0.25; });
  await page.waitForTimeout(600);
  const back = await page.evaluate(() => ({ on: [...document.querySelectorAll('#hd2d-cam [data-action=nightSlot].on')].map(b => b.dataset.slot), st: globalThis.__mistvaleNightStrength }));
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
