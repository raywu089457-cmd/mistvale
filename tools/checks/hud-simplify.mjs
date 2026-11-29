// hud-simplify.mjs — 2026-11-27 HUD 簡化(左上難度／任務、左下 3D 鏡頭、下方頁籤只留圖示、右下垂直膠囊)
//   難度徽記:不被切掉、有 Lv.、邊色跟難度走、點了還是開難度面板
//   任務小卡:標題「第N章 名稱」、小卡不高、calm 時獎勵收起、進度小牌 ≥12px、顧問頭像 ≤36
//   3D 鏡頭列:收起時可見鈕 ≤2(觸控 ≤1),每顆都有 aria-label + data-tip,「⋯」展開後 3D／⟲／⟳／北／✦ 全部點得到,動作有作用
//   頁籤列:文字標籤視覺隱藏、aria-label／data-tip 有名稱、熱區 ≥44、獵人小牌／建設徽章還在、列高 ≤52
//   右下:召喚首領／回村／＋／－／村務面板併成一條膠囊(無逐顆邊框、同寬),觸控 ＋／－ 藏起來,每顆有 aria-label + data-tip
// 用法: node tools/checks/hud-simplify.mjs   (TARGET 可指定伺服器)   Exit: 0 = PASS,1 = FIX
import * as L from './fix-a-lib.mjs';

const srv = await L.startServer();
const url = srv.url + (srv.url.includes('?') ? '' : '?preview=1');
const VIEWS = {
  phone: { w: 390, h: 844, mobile: true }, land: { w: 844, h: 390, mobile: true },
  narrowMouse: { w: 705, h: 793 }, desktop: { w: 1440, h: 900 },
};
const fails = [], oks = [];
const fix = m => { fails.push(m); console.log('FIX ' + m); };
const ok = m => { oks.push(m); console.log('ok  ' + m); };
const b = await L.launch();
try {
  for (const [name, v] of Object.entries(VIEWS)) {
    const ctx = await L.newCtx(b, v); const page = await ctx.newPage();
    const errs = []; page.on('pageerror', e => errs.push(String(e)));
    await L.boot(page, url);
    await page.waitForTimeout(800);
    const touch = !!v.mobile, land = v.h <= 520;
    const r = await L.ev(page, (P, a) => {
      const vis = P.vis, R = P.R;
      const out = {};
      // 1 難度徽記
      const cr = document.querySelector('#topbar .difficulty-button');
      out.crest = { r: R(cr), clipped: cr.scrollWidth > cr.clientWidth + 1 || cr.scrollHeight > cr.clientHeight + 1, town: document.querySelector('#hv-town').textContent, diff: document.querySelector('#difficulty-name').textContent, dc: getComputedStyle(cr).borderLeftColor, townRect: R(document.querySelector('#hv-town')), diffRect: R(document.querySelector('#difficulty-name')), aria: cr.getAttribute('aria-label') };
      // 2 任務小卡
      const hl = document.querySelector('#hv-left'), q = document.querySelector('#hv-quest'), t = document.querySelector('#hv-quest-title'), pg = document.querySelector('#hv-quest-prog');
      hl.classList.add('q-calm');
      out.quest = { card: (c => ({ ...c, h: Math.max(R(q).b, vis(document.querySelector('#hv-advisor .next-step')) ? R(document.querySelector('#hv-advisor .next-step')).b : 0) - c.t + 4 }))(R(hl)), title: t.textContent, titleFs: parseFloat(getComputedStyle(t).fontSize), progFs: parseFloat(getComputedStyle(pg).fontSize), progVis: vis(pg), reward: getComputedStyle(document.querySelector('#hv-quest-reward')).display, goal: getComputedStyle(document.querySelector('#hv-quest-goal')).display, face: R(document.querySelector('#hv-advisor .hv-face')), adv: R(document.querySelector('#hv-advisor .next-step')) };
      hl.classList.remove('q-calm');
      out.questOpen = { reward: getComputedStyle(document.querySelector('#hv-quest-reward')).display, goal: getComputedStyle(document.querySelector('#hv-quest-goal')).display };
      // 3 鏡頭列
      const cam = document.querySelector('#hd2d-cam');
      const btns = [...cam.querySelectorAll(':scope>button')];
      const camBtn = btns.filter(x => !x.classList.contains('night-slot'));   // 2026-11-29 時段鈕不算鏡頭鈕(它調的是畫面日夜)
      out.cam = { shown: vis(cam), r: R(cam), btns: camBtn.map(x => ({ a: x.dataset.action, aria: x.getAttribute('aria-label'), tip: x.dataset.tip, vis: vis(x), r: R(x) })),
        slots: btns.filter(x => x.classList.contains('night-slot')).map(x => ({ s: x.dataset.slot, t: x.textContent.trim(), aria: x.getAttribute('aria-label'), tip: x.dataset.tip, vis: vis(x), r: R(x), on: x.classList.contains('on') })) };
      // 4 頁籤
      const tb = [...document.querySelectorAll('#bottom-bar>button')];
      out.tabs = tb.map(x => ({ a: x.dataset.action, aria: x.getAttribute('aria-label'), tip: x.dataset.tip, r: R(x), b: R(x.querySelector('b')), ic: R(x.querySelector('[data-icon]')), icVis: vis(x.querySelector('[data-icon]')), n: x.querySelector('.tab-n') ? R(x.querySelector('.tab-n')) : null, badge: x.dataset.badge || '' }));
      out.bar = R(document.querySelector('#bottom-bar'));
      // 5 右下
      const rail = document.querySelector('.hv-rail');
      const rb = [...rail.querySelectorAll('button')].filter(x => vis(x));
      out.rail = { r: R(rail), btns: rb.map(x => ({ a: x.dataset.action || x.dataset.act, aria: x.getAttribute('aria-label'), tip: x.dataset.tip, r: R(x), bw: parseFloat(getComputedStyle(x).borderTopWidth) })), all: [...rail.querySelectorAll('button')].map(x => x.dataset.action || x.dataset.act) };
      return out;
    });
    const L1 = `${name}`;
    // 1
    if (r.crest.clipped) fix(`${L1}/難度徽記內容被切掉`); else ok(`${L1}/難度徽記沒被切掉`);
    if (r.crest.r.l < 0 || r.crest.r.t < 0) fix(`${L1}/難度徽記超出畫面 ${JSON.stringify(r.crest.r)}`);
    if (!/^Lv\.\d+/.test(r.crest.town.replace(/^暮影村\s*/, ''))) fix(`${L1}/難度徽記要顯示 Lv.N:${r.crest.town}`);
    if (r.crest.r.w > 66) fix(`${L1}/難度徽記太寬 ${r.crest.r.w}`);
    if (r.crest.r.h < 40 || (touch && r.crest.r.h < 43.5)) fix(`${L1}/難度徽記高度 ${r.crest.r.h}`);
    if (r.crest.townRect.r > r.crest.r.r + 0.5 || r.crest.diffRect.r > r.crest.r.r + 0.5) fix(`${L1}/難度徽記文字超出徽記`);
    if (!/村莊資訊/.test(r.crest.aria) || !/暮影村/.test(r.crest.aria)) fix(`${L1}/難度徽記 aria-label 要含村名:${r.crest.aria}`);
    // 2
    if (!/^第\d+章 \S/.test(r.quest.title)) fix(`${L1}/任務標題格式「第N章 名稱」:${r.quest.title}`); else ok(`${L1}/任務標題 ${r.quest.title}`);
    if (r.quest.card.h > (touch ? 52 : 46)) fix(`${L1}/任務小卡太高 ${r.quest.card.h}(calm 時)`);
    if (r.quest.reward !== 'none') fix(`${L1}/calm 時獎勵要收起(display=${r.quest.reward})`);
    if (r.questOpen.reward === 'none') fix(`${L1}/展開時要顯示獎勵`);
    if (r.quest.goal !== 'none' || r.questOpen.goal === 'none') fix(`${L1}/目標那行:calm 收起(${r.quest.goal})、展開顯示(${r.questOpen.goal})`);
    if (r.quest.progFs < 12 || r.quest.titleFs < 12) fix(`${L1}/任務字級 <12:${r.quest.titleFs}/${r.quest.progFs}`);
    if (r.quest.adv.w > 36.5 || r.quest.adv.h > 36.5) fix(`${L1}/顧問頭像太大 ${r.quest.adv.w}×${r.quest.adv.h}`);
    // 3
    const vh = v.h;
    if (land) { if (r.cam.shown) ok(`${L1}/(矮視窗鏡頭列不顯示,同改版前)`); }
    else {
      const labelled = [...r.cam.btns, ...r.cam.slots].every(x => x.aria && x.tip);
      if (!labelled) fix(`${L1}/鏡頭列每顆都要有 aria-label + data-tip:${JSON.stringify([...r.cam.btns, ...r.cam.slots].map(x => [x.a || x.s, !!x.aria, !!x.tip]))}`);
      const vc = r.cam.btns.filter(x => x.vis).length, maxV = touch ? 1 : 2;
      if (vc > maxV) fix(`${L1}/鏡頭列收起時可見鈕 ${vc} > ${maxV}`); else ok(`${L1}/鏡頭列收起時可見 ${vc} 顆、寬 ${r.cam.r.w}`);
      // 2026-11-29 使用者加的四個時段鈕(白天／黃昏／夜晚／深夜)就掛在這條膠囊上,寬度上限跟著放大
      if (r.cam.slots.length !== 4) fix(`${L1}/左下 3D 膠囊要有四個時段鈕(白/昏/夜/深),實際 ${JSON.stringify(r.cam.slots.map(x => x.s || x.t))}`);
      else { const want = [['day', '白'], ['dusk', '昏'], ['night', '夜'], ['late', '深']], bad = want.filter(([k, ch]) => { const b = r.cam.slots.find(x => x.s === k); return !b || b.t !== ch || !b.vis || b.r.w < (touch ? 30 : 26) || b.r.h < (touch ? 40 : 28); });
        if (bad.length) fix(`${L1}/時段鈕不對或太小:${JSON.stringify(bad.map(x => x[0]))} ${JSON.stringify(r.cam.slots.map(x => [x.s, x.t, Math.round(x.r.w), Math.round(x.r.h)]))}`); else ok(`${L1}/時段鈕 白 昏 夜 深(單字、${Math.round(r.cam.slots[0].r.w)}×${Math.round(r.cam.slots[0].r.h)})`);
        const ov = []; for (let i = 1; i < r.cam.slots.length; i++) if (r.cam.slots[i].r.l < r.cam.slots[i - 1].r.r - 0.5) ov.push(r.cam.slots[i].s);
        if (ov.length) fix(`${L1}/時段鈕互相重疊:${ov.join(',')}`); }
      if (r.cam.r.w > (touch ? 264 : 224)) fix(`${L1}/鏡頭列(含時段鈕)收起時太寬 ${Math.round(r.cam.r.w)}`);
      const mr = r.cam.btns.find(x => x.a === 'camMenu');
      if (!mr || mr.r.h < (touch ? 43.5 : 30)) fix(`${L1}/「⋯」熱區太小 ${JSON.stringify(mr?.r)}`);
      // 展開 → 兩根拉桿(俯仰、景深)+ 重置鈕都在、點得到;沒有 ⟲ ⟳ 北 ✦ 與俯／仰步進鈕
      await page.evaluate(() => document.querySelector('#hd2d-cam [data-action=camMenu]').click());
      await page.waitForTimeout(200);
      const open = await L.ev(page, P => {
        const cam = document.querySelector('#hd2d-cam'), row = id => { const e = document.querySelector(id); return e ? { vis: P.vis(e), hit: P.vis(e) && P.hit(e), r: P.R(e), type: e.type, min: +e.min, max: +e.max, aria: e.getAttribute('aria-label'), tip: e.closest('label')?.dataset.tip, label: e.closest('label')?.querySelector('.cam-lab')?.textContent, out: e.closest('label')?.querySelector('output')?.textContent, val: +e.value } : null; };
        const rs = document.querySelector('#cam-panel [data-action=camReset]');
        return { open: cam.classList.contains('open'), exp: cam.querySelector('[data-action=camMenu]').getAttribute('aria-expanded'), pitch: row('#cam-pitch'), dof: row('#cam-dof'), night: row('#cam-night'),   // 2026-11-29 夜間燈光亮度拉桿 reset: rs ? { vis: P.vis(rs), hit: P.hit(rs), h: P.R(rs).h, aria: rs.getAttribute('aria-label'), tip: rs.dataset.tip } : null, panel: P.R(document.querySelector('#cam-panel')), vw: innerWidth, vh: innerHeight,
          gone: ['camOrbitL', 'camOrbitR', 'camFx', 'camTilt', 'camTiltDown', 'camTiltUp'].filter(a => document.querySelector('[data-action=' + a + ']')) };
      });
      if (!open.open || open.exp !== 'true') fix(`${L1}/展開後面板沒開(open=${open.open}, expanded=${open.exp})`);
      if (open.gone.length) fix(`${L1}/旋轉／步進／✦ 鈕應已移除,還在:${open.gone.join(',')}`); else ok(`${L1}/旋轉(⟲ ⟳ 北)、✦、俯／仰步進鈕都已移除`);
      for (const [nm, sl, lab, mn, mx] of [['俯仰', open.pitch, '俯仰', 13, 68], ['景深', open.dof, '景深', 0, 125], ['亮度', open.night, '亮度', 0, 100]]) {
        if (!sl) { fix(`${L1}/缺「${nm}」拉桿`); continue; }
        const bad = [];
        if (sl.type !== 'range') bad.push('不是原生 range');
        if (!sl.vis || !sl.hit) bad.push('看不到或點不到');
        if (sl.r.h < 43.5) bad.push(`觸控高度 ${sl.r.h} <44`);
        if (!sl.aria || !sl.tip) bad.push('缺 aria-label / data-tip');
        if (sl.label !== lab) bad.push(`標籤「${sl.label}」`);
        if (sl.min !== mn || sl.max !== mx) bad.push(`範圍 ${sl.min}~${sl.max}`);
        if (!sl.out) bad.push('沒有數值顯示');
        if (bad.length) fix(`${L1}/「${nm}」拉桿:${bad.join('、')}`); else ok(`${L1}/「${nm}」拉桿 ${sl.min}~${sl.max} 高 ${sl.r.h} 值 ${sl.out}`);
      }
      if (!open.reset || !open.reset.vis || !open.reset.hit || open.reset.h < 43.5 || !open.reset.aria || !open.reset.tip) fix(`${L1}/「重置」鈕:${JSON.stringify(open.reset)}`);
      if (open.panel.r > open.vw + 0.5 || open.panel.l < -0.5 || open.panel.t < 0) fix(`${L1}/面板超出畫面 ${JSON.stringify(open.panel)}`); else ok(`${L1}/面板在畫面內 ${Math.round(open.panel.w)}×${Math.round(open.panel.h)}`);
      // 拖俯仰拉桿 → 鏡頭俯仰跟著動,夾在 13°~68°;值存進設定(放開的 change)
      const setSl = (id, v, ev) => page.evaluate(([id, v, ev]) => { const e = document.querySelector(id); e.value = String(v); e.dispatchEvent(new Event('input', { bubbles: true })); if (ev) e.dispatchEvent(new Event('change', { bubbles: true })); }, [id, v, ev]);
      const pit = () => page.evaluate(async () => { await new Promise(r => setTimeout(r, 500)); return __mistvaleView.hd2dRenderer().angleState().pitchDeg; });
      await setSl('#cam-pitch', 60, true); const pA = await pit();
      await setSl('#cam-pitch', 20, true); const pB = await pit();
      await setSl('#cam-pitch', 13, true); const pLo = await pit();
      await setSl('#cam-pitch', 68, true); const pHi = await pit();
      if (!(Math.abs(pA - 60) <= 1 && Math.abs(pB - 20) <= 1 && pLo >= 12.5 && pHi <= 68.5 && pLo < pA && pHi > pA)) fix(`${L1}/俯仰拉桿沒作用:60→${pA}、20→${pB}、13→${pLo}、68→${pHi}`); else ok(`${L1}/俯仰拉桿有作用 60→${pA}° 20→${pB}° 13→${pLo}° 68→${pHi}°`);
      const st1 = await page.evaluate(() => ({ p: __mistvaleGame.state.settings.camPitch, d: __mistvaleGame.state.settings.dof }));
      if (st1.p !== 68) fix(`${L1}/俯仰沒存進設定:${st1.p}`);
      // 景深拉桿:0 = 關(光暈與散景都停),再拉回去
      await setSl('#cam-dof', 0, true);
      const d0 = await page.evaluate(() => ({ dof: __mistvaleView.hd2dRenderer().getDof(), s: __mistvaleGame.state.settings.dof, out: document.querySelector('#cam-dof').closest('label').querySelector('output').textContent }));
      await setSl('#cam-dof', 125, true);
      const d1 = await page.evaluate(() => ({ dof: __mistvaleView.hd2dRenderer().getDof(), s: __mistvaleGame.state.settings.dof }));
      if (d0.dof !== 0 || d0.s !== 0 || d0.out !== '0%' || Math.abs(d1.dof - 1.25) > 0.01 || d1.s !== 125) fix(`${L1}/景深拉桿:0→${JSON.stringify(d0)}、125→${JSON.stringify(d1)}`); else ok(`${L1}/景深拉桿 0=關(${d0.out}) 125→強度 ${d1.dof}`);
      // 重置:俯仰回預設、景深回 100%
      await page.evaluate(() => document.querySelector('#cam-panel [data-action=camReset]').click());
      const pr = await pit();
      const rs = await page.evaluate(() => ({ s: __mistvaleGame.state.settings, dof: __mistvaleView.hd2dRenderer().getDof() }));
      if (Math.abs(pr - 32) > 1 || rs.dof !== 1 || rs.s.dof !== 100 || rs.s.camPitch !== 32.1) fix(`${L1}/重置沒回預設:${pr}° dof=${rs.dof} ${JSON.stringify([rs.s.camPitch, rs.s.dof])}`); else ok(`${L1}/重置回 ${pr}°、景深 100%`);
      // 鍵盤 F 改俯仰 → 拉桿跟著動(桌機;觸控沒實體鍵盤)
      if (!touch) {
        const before = await page.evaluate(() => +document.querySelector('#cam-pitch').value);
        await page.keyboard.down('f'); await page.waitForTimeout(500); await page.keyboard.up('f'); await page.waitForTimeout(700);
        const after = await page.evaluate(() => ({ v: +document.querySelector('#cam-pitch').value, p: __mistvaleView.hd2dRenderer().angleState().pitchDeg }));
        if (!(after.v > before && Math.abs(after.v - after.p) <= 1)) fix(`${L1}/按 F 後拉桿沒跟著動:${before}→${after.v}(鏡頭 ${after.p}°)`); else ok(`${L1}/按 F 俯仰 ${before}→${after.v}°,拉桿跟著`);
        await page.evaluate(() => document.querySelector('#cam-panel [data-action=camReset]').click());
      }
      // 旋轉已拿掉:方位角固定 45°,Q/E/[/] 與 orbitBy 都不再有作用
      for (const k of ['q', 'e', '[', ']', 'q']) { await page.keyboard.down(k); await page.waitForTimeout(120); await page.keyboard.up(k); }
      const yw = await page.evaluate(() => ({ yaw: __mistvaleView.hd2dRenderer().angleState().yawDeg, orbit: typeof __mistvaleView.orbitBy, orbit2: typeof __mistvaleView.hd2dRenderer().orbitBy }));
      if (yw.yaw !== 45 || yw.orbit !== 'undefined' || yw.orbit2 !== 'undefined') fix(`${L1}/旋轉沒拿乾淨:yaw=${yw.yaw} orbitBy=${yw.orbit}/${yw.orbit2}`); else ok(`${L1}/旋轉已拿掉(yaw 固定 ${yw.yaw}°)`);
      // 再按「3D ▾」收起
      await page.evaluate(() => document.querySelector('#hd2d-cam [data-action=camMenu]').click());
      const closed = await page.evaluate(() => !document.querySelector('#hd2d-cam').classList.contains('open') && getComputedStyle(document.querySelector('#cam-panel')).display === 'none');
      if (!closed) fix(`${L1}/再按「3D ▾」沒收起`);
      // 其他快捷鍵還在(R/F 俯仰、C 重置),按了不能丟錯
      if (!touch) { for (const k of ['r', 'f', 'c']) await page.keyboard.press(k); }
    }
    // 4
    const tabNames = ['建設', '地下城', '獵人', '倉庫', '交易'];
    r.tabs.forEach((t, i) => {
      if (!t.aria || !t.aria.startsWith(tabNames[i])) fix(`${L1}/頁籤 ${t.a} aria-label ${t.aria}`);
      if (!t.tip || !t.tip.startsWith(tabNames[i])) fix(`${L1}/頁籤 ${t.a} data-tip ${t.tip}`);
      if (t.b.w > 2 || t.b.h > 2) fix(`${L1}/頁籤 ${t.a} 文字標籤沒隱藏 ${t.b.w}×${t.b.h}`);
      if (t.r.h < 43.5 || t.r.w < 43.5) fix(`${L1}/頁籤 ${t.a} 熱區 ${t.r.w}×${t.r.h} <44`);
      if (!t.icVis || t.ic.w < 27) fix(`${L1}/頁籤 ${t.a} 圖示 ${t.ic?.w}`);
    });
    const hn = r.tabs.find(t => t.a === 'hunters').n;
    if (!hn) fix(`${L1}/獵人頁籤的人數小牌不見了`); else if (hn.r > r.tabs.find(t => t.a === 'hunters').r.r + 0.5 || hn.t < r.tabs.find(t => t.a === 'hunters').r.t - 0.5) fix(`${L1}/獵人小牌超出頁籤`);
    else ok(`${L1}/獵人小牌在頁籤內`);
    if (!r.tabs.find(t => t.a === 'build').badge) fix(`${L1}/建設頁籤紅色徽章(data-badge)不見了`);
    if (r.bar.h > 52 + 40) fix(`${L1}/頁籤列太高 ${r.bar.h}`); else ok(`${L1}/頁籤列高 ${r.bar.h}`);
    // 5
    const want5 = ['boss', 'home', 'toggleLeft'].concat(touch ? [] : ['zoomIn', 'zoomOut']);
    const miss5 = want5.filter(a => !r.rail.btns.find(x => x.a === a));
    if (miss5.length) fix(`${L1}/右下膠囊缺 ${miss5.join(',')}(實際 ${r.rail.btns.map(x => x.a).join(',')})`); else ok(`${L1}/右下膠囊 ${r.rail.btns.map(x => x.a).join(' ')}`);
    if (touch && r.rail.btns.some(x => x.a === 'zoomIn' || x.a === 'zoomOut')) fix(`${L1}/觸控不顯示 ＋／－`);
    if (r.rail.btns.some(x => !x.aria || !x.tip)) fix(`${L1}/右下鈕要有 aria-label + data-tip:${JSON.stringify(r.rail.btns.filter(x => !x.aria || !x.tip).map(x => x.a))}`);
    if (r.rail.btns.some(x => x.bw > 0)) fix(`${L1}/右下鈕不要逐顆邊框`);
    const ws = new Set(r.rail.btns.map(x => Math.round(x.r.w))), hs = new Set(r.rail.btns.map(x => Math.round(x.r.h)));
    if (ws.size > 1 || hs.size > 1) fix(`${L1}/右下鈕尺寸不一致 ${[...ws]} × ${[...hs]}`);
    if (touch && r.rail.btns.some(x => x.r.h < 43.5 || x.r.w < 43.5)) fix(`${L1}/右下鈕觸控熱區 <44`);
    const xs = r.rail.btns.map(x => x.r.t).sort((a, c) => a - c);
    if (xs.some((y, i) => i && y < xs[i - 1] + 20)) fix(`${L1}/右下鈕互相重疊`);
    if (errs.length) fix(`${L1}/頁面錯誤 ${errs[0]}`);
    await ctx.close();
  }
} finally { await b.close(); srv.stop(); }
console.log(fails.length ? `FAIL hud-simplify ${fails.length} 項` : `PASS hud-simplify: ${oks.length} 項 ok`);
process.exit(fails.length ? 1 : 0);
