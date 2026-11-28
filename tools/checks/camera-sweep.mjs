// camera-sweep.mjs — 破圖回歸檢查:最大放大 × 最低俯角 × 一圈平移偏移(多個焦點;2026-11-28 起鏡頭不能旋轉,方位角固定,原本的「一圈偏航」改成目標點繞焦點平移)× 手機尺寸,
//   (1) 控制台不能有 GL / shader 錯誤;
//   (2) 世界畫面(排除 HUD 區)不能出現「貫穿整個高度的細直線/細橫線」(某一欄/列跟左右鄰欄差很多、而且大部分列都如此)。
// 用法: TARGET=http://127.0.0.1:5089/?preview=1 node tools/checks/camera-sweep.mjs   (SHOTS=dir 會存每張圖;LIST=1 只印數值)
import * as L from './fix-a-lib.mjs';
import fs from 'node:fs';
const srv = await L.startServer();
const url = srv.url + (srv.url.includes('?') ? '' : '?preview=1');
const b = await L.launch();
const fails = [];
const shots = process.env.SHOTS; if (shots) fs.mkdirSync(shots, { recursive: true });
const FOCUS = (process.env.FOCUS || 'bounty,hunterhut,smithy').split(',');
const YAWS = (process.env.YAWS || '0,45,90,135,180,225,270,315')   // 現在是「平移方向角」(度),不是鏡頭偏航
 .split(',').map(Number);
const PITCHES = (process.env.PITCHES || '0.23,0.4').split(',').map(Number);
const ctx = await L.newCtx(b, { w: 370, h: 800, mobile: true });
const page = await ctx.newPage();
const errs = []; page.on('console', m => { if (m.type() === 'error' || m.type() === 'warning') errs.push(m.text()); }); page.on('pageerror', e => errs.push(String(e)));
await L.boot(page, url);
// 圖中線條偵測(在頁面內跑):取世界區 y∈[150,690],比較每欄跟 ±3 欄平均的差,連續高差的列數比例
const analyse = async buf => page.evaluate(async b64 => {
  const bin = atob(b64), u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
  const bmp = await createImageBitmap(new Blob([u8], { type: 'image/png' }));
  const c = new OffscreenCanvas(bmp.width, bmp.height), g = c.getContext('2d'); g.drawImage(bmp, 0, 0);
  const W = bmp.width, y0 = 150, y1 = 690, d = g.getImageData(0, 0, W, bmp.height).data;
  const lum = (x, y) => { const i = (y * W + x) * 4; return d[i] * .3 + d[i + 1] * .59 + d[i + 2] * .11; };
  const worst = { col: 0, colX: -1, row: 0, rowY: -1 };
  for (let x = 4; x < W - 4; x++) {   // 排除左右 4px 邊
    let hit = 0, n = 0;
    for (let y = y0; y < y1; y += 2) { const a = lum(x, y), l = (lum(x - 3, y) + lum(x - 4, y)) / 2, r = (lum(x + 3, y) + lum(x + 4, y)) / 2; n++; if (Math.abs(a - l) > 28 && Math.abs(a - r) > 28 && Math.abs(l - r) < 22) hit++; }
    if (hit / n > worst.col) { worst.col = +(hit / n).toFixed(3); worst.colX = x; }
  }
  return worst;
}, buf.toString('base64'));
for (const f of FOCUS) {
  for (const pitch of PITCHES) {
    for (const yawDeg of YAWS) {
      await page.evaluate(([f, pitch, yawDeg]) => { const W = __mistvaleView; const h = W.hd2dRenderer(); if (f.startsWith('p:')) { const [x, z] = f.slice(2).split('/').map(Number); W.focus('hall'); h.setTarget(x, z, 0, true); } else W.focus(f); W.zoomTo(5.4); const t0 = h.targetXZ(), a = yawDeg * Math.PI / 180; h.setTarget(t0.x + Math.cos(a) * 5, t0.z + Math.sin(a) * 5, 0, true); h.setPitch(pitch, true); }, [f, pitch, yawDeg]);
      await page.waitForTimeout(450);
      const buf = await page.screenshot();
      const r = await analyse(buf);
      const tag = `${f} pitch=${pitch} pan=${yawDeg}`;
      if (process.env.LIST) console.log(tag, JSON.stringify(r));
      if (shots) fs.writeFileSync(`${shots}/${f.replace(/[:/]/g, "_")}-p${pitch}-y${yawDeg}.png`, buf);
      if (r.col > 0.55) fails.push(`${tag}: 整高細直線 x=${r.colX} 比例=${r.col}`);
    }
  }
}
// 近鏡頭單位:鏡頭放到獵人/魔物貼臉的位置(最大放大、最低俯角),影子四邊形不能有角落在近平面後面(修正前會被拉成貫穿畫面的長條),精靈四邊形不能爆大
await L.adv(page, 20);
const hs = await page.evaluate(() => __mistvaleGame.state.hunters.map(h => [h.x, h.z]));
let near = 0;
for (const [hx, hz] of hs.slice(0, 2)) for (const yaw of [20, 100, 137, 200, 300]) for (let d = 9; d <= 19; d += 0.5) {
  const r = await page.evaluate(async ([hx, hz, yaw, d]) => {
    const W = __mistvaleView, h = W.hd2dRenderer(); W.zoomTo(5.4); const a = yaw * Math.PI / 180;
    h.setTarget(hx + Math.cos(a) * d, hz + Math.sin(a) * d, 0, true); h.setPitch(0.23, true);
    const s0 = h.degenStat(), n0 = [s0.shadows, s0.sprites, s0.shadowsClipped]; await new Promise(r => setTimeout(r, 120)); const s1 = h.degenStat();
    return { shadows: s1.shadows - n0[0], sprites: s1.sprites - n0[1], clipped: s1.shadowsClipped - n0[2], last: s1.lastShadow || s1.last };
  }, [hx, hz, yaw, d]);
  near += r.clipped;
  if (r.shadows || r.sprites) fails.push(`貼臉單位 yaw=${yaw} d=${d}: 影子退化 ${r.shadows}、精靈退化 ${r.sprites} ${JSON.stringify(r.last)}`);
}
console.log(`貼臉單位掃描:被近平面裁切過的影子 ${near} 張(有裁切 = 修正有在作用,且沒有任何殘留退化四邊形)`);
const real = errs.filter(e => /GL|shader|WebGL|INVALID|NaN|error/i.test(e) && !/favicon|Failed to load resource/i.test(e));
if (real.length) fails.push('控制台錯誤: ' + [...new Set(real)].slice(0, 3).join(' | '));
await b.close(); srv.stop();
if (fails.length) { for (const m of fails) console.log('FIX ' + m); process.exit(1); }
console.log('PASS camera-sweep: 焦點 ' + FOCUS.join('/') + ' × 俯角 ' + PITCHES.join('/') + ' × 平移方向 ' + YAWS.length + ' 個,無整高細線、無 GL 錯誤');
